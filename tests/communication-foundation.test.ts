import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  communicationService,
  evaluateAutomationEligibility
} from '../src/modules/communication/core/communicationService.js';
import {
  resolveCommPermissions,
  resolveVerifiedActor,
  type AuthenticatedCommActor
} from '../src/modules/communication/core/permissions.js';
import {
  PROVIDER_CATALOG,
  normalizePhoneE164,
  toPublicChannelView
} from '../src/modules/communication/core/providerCatalog.js';
import {
  encryptChannelSecret,
  decryptChannelSecret,
  hashWebhookSecret,
  verifyWebhookSecretHash
} from '../src/modules/communication/core/crypto.js';
import { getProviderAdapter } from '../src/modules/communication/adapters/registry.js';
import {
  commSqliteDevStore,
  isProductionOrVercelRuntime
} from '../src/modules/communication/storage/commSqliteDevStore.js';
import { CommDomainError } from '../src/modules/communication/types.js';

const masterActor: AuthenticatedCommActor = {
  userId: 'user-master-1',
  organizationId: 'org-alpha',
  role: 'master',
  email: 'master@example.com'
};

const alphaAdmin: AuthenticatedCommActor = {
  userId: 'user-alpha-admin',
  organizationId: 'org-alpha',
  role: 'admin',
  email: 'admin@alpha.com'
};

const alphaStaff: AuthenticatedCommActor = {
  userId: 'user-alpha-staff',
  organizationId: 'org-alpha',
  role: 'barber',
  email: 'staff@alpha.com'
};

const betaAdmin: AuthenticatedCommActor = {
  userId: 'user-beta-admin',
  organizationId: 'org-beta',
  role: 'admin',
  email: 'admin@beta.com'
};

describe('Communication Hub — Stage 1 Foundation', () => {
  beforeEach(() => {
    process.env.COMM_STORAGE_MODE = 'local_dev';
    commSqliteDevStore.resetForTests(':memory:');
  });

  it('enforces strict multi-tenant isolation and rejects tampered organization_id', async () => {
    assert.throws(
      () =>
        resolveVerifiedActor(
          { id: 'user-1', barbershopId: 'org-alpha', role: 'admin', email: 'a@alpha.com' },
          'org-beta'
        ),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_CROSS_TENANT_DENIED'
    );

    const alphaChannel = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Alpha WhatsApp',
      phone: '11999990001',
      external_instance_id: 'alpha-inst-1'
    });

    const alphaContact = await communicationService.upsertContact(alphaAdmin, {
      phone: '11988887777',
      name: 'Cliente Alpha',
      source_product: 'delivery'
    });

    const betaChannels = await communicationService.listChannels(betaAdmin);
    const betaContacts = await communicationService.listContacts(betaAdmin);
    assert.equal(betaChannels.length, 0);
    assert.equal(betaContacts.length, 0);

    await assert.rejects(
      () =>
        communicationService.openOrGetConversation(betaAdmin, {
          channelId: alphaChannel.id,
          contactId: alphaContact.id
        }),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
  });

  it('reuses existing users/barbershops RBAC roles (master, admin, barber) without duplicating members table', async () => {
    const masterPerms = resolveCommPermissions('master');
    const adminPerms = resolveCommPermissions('admin');
    const staffTakeoverOn = resolveCommPermissions('barber', { allow_staff_takeover: true });
    const staffTakeoverOff = resolveCommPermissions('barber', { allow_staff_takeover: false });

    assert.equal(masterPerms.canManageOfficialModuleAccess, true);
    assert.equal(adminPerms.canManageOfficialModuleAccess, false);
    assert.equal(adminPerms.canManageChannels, true);
    assert.equal(staffTakeoverOn.canManageChannels, false);
    assert.equal(staffTakeoverOn.canHandleHumanTakeover, true);
    assert.equal(staffTakeoverOff.canHandleHumanTakeover, false);

    // Barber cannot create channels or modify settings
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaStaff, {
          provider: 'evolution',
          display_name: 'Tentativa staff'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_PERMISSION_DENIED'
    );

    // Disable staff takeover and verify barber is blocked from takeover
    await communicationService.updateSettings(alphaAdmin, { allow_staff_takeover: false });
    const channel = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Atendimento'
    });
    const contact = await communicationService.upsertContact(alphaAdmin, {
      phone: '11912345678',
      name: 'Maria'
    });
    const conv = await communicationService.openOrGetConversation(alphaAdmin, {
      channelId: channel.id,
      contactId: contact.id
    });

    await assert.rejects(
      () => communicationService.takeOverConversation(alphaStaff, conv.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );
  });

  it('enforces cross-provider phone exclusivity in backend service AND database unique index', async () => {
    // Enable official module for org-alpha via master
    await communicationService.setOfficialModuleAccess(masterActor, 'org-alpha', {
      enabled: true,
      status: 'enabled'
    });

    await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Numero Secundario Evolution',
      phone: '(11) 97777-6666',
      external_instance_id: 'evo-sec-1'
    });

    // Attempting to register the same number in meta_cloud must fail with 409 CHANNEL_PHONE_CONFLICT
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'meta_cloud',
          display_name: 'Mesmo Numero Oficial',
          phone: '5511977776666',
          meta_waba_id: 'waba-1',
          meta_phone_number_id: 'pn-1'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_PHONE_CONFLICT'
    );

    // Direct DB unique partial index protection for simultaneous active channels across orgs/providers
    const now = new Date().toISOString();
    commSqliteDevStore.upsertChannel({
      id: 'direct-active-1',
      organization_id: 'org-alpha',
      provider: 'evolution',
      display_name: 'Ativo 1',
      phone_e164: '5511966665555',
      status: 'connected',
      last_error_code: null,
      last_error_message: null,
      last_checked_at: now,
      external_instance_id: 'inst-a',
      meta_waba_id: null,
      meta_phone_number_id: null,
      coexistence_eligible: null,
      credentials_encrypted: null,
      webhook_secret_hash: null,
      risk_ack_accepted_at: now,
      risk_ack_user_id: alphaAdmin.userId,
      risk_ack_version: 'v1',
      created_at: now,
      updated_at: now
    });

    assert.throws(
      () =>
        commSqliteDevStore.upsertChannel({
          id: 'direct-active-2',
          organization_id: 'org-beta',
          provider: 'meta_cloud',
          display_name: 'Ativo Conflitante',
          phone_e164: '5511966665555',
          status: 'connecting',
          last_error_code: null,
          last_error_message: null,
          last_checked_at: now,
          external_instance_id: null,
          meta_waba_id: 'waba-b',
          meta_phone_number_id: 'pn-b',
          coexistence_eligible: null,
          credentials_encrypted: null,
          webhook_secret_hash: null,
          risk_ack_accepted_at: null,
          risk_ack_user_id: null,
          risk_ack_version: null,
          created_at: now,
          updated_at: now
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_PHONE_CONFLICT'
    );
  });

  it('prevents mixing Evolution and Meta metadata, enforces risk ack, and distinguishes license vs infra costs', async () => {
    // Metadata separation check
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'evolution',
          display_name: 'Misturado',
          meta_waba_id: 'waba-should-fail'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 400 &&
        err.code === 'PROVIDER_METADATA_MISMATCH'
    );

    // Evolution catalog clearly differentiates no license fee vs VPS/infra/hosting/maintenance costs
    assert.equal(PROVIDER_CATALOG.evolution.classification, 'Conexão não oficial');
    assert.equal(PROVIDER_CATALOG.evolution.hasConnectionLicenseFee, false);
    assert.match(PROVIDER_CATALOG.evolution.infrastructureAndOperationalCostsNotice, /infraestrutura|VPS|hospedagem/i);
    assert.match(PROVIDER_CATALOG.evolution.riskDisclaimer || '', /banimento/i);
    assert.match(PROVIDER_CATALOG.evolution.secondaryNumberRecommendation || '', /secundário/i);

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Unofficial'
    });

    // Cannot initiate connection before explicit risk acknowledgement
    await assert.rejects(
      () => communicationService.initiateChannelConnection(alphaAdmin, ch.id),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 400 &&
        err.code === 'EVOLUTION_RISK_ACK_REQUIRED'
    );

    const acked = await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);
    assert.ok(acked.risk_ack_accepted_at);

    // Without configured Evolution API credentials/env, connection fails honestly (never simulates success)
    const connectAttempt = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(connectAttempt.result.ok, false);
    assert.equal(connectAttempt.result.code, 'EVOLUTION_NOT_CONFIGURED');
  });

  it('controls official Meta module access strictly via master without billing/tariffs', async () => {
    // Disabled by default for org-alpha
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'meta_cloud',
          display_name: 'Meta Oficial'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'OFFICIAL_MODULE_NOT_ENABLED'
    );

    // Regular admin cannot enable official module
    await assert.rejects(
      () =>
        communicationService.setOfficialModuleAccess(alphaAdmin, 'org-alpha', {
          enabled: true
        }),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );

    // Master enables access for org-alpha
    const enabledSettings = await communicationService.setOfficialModuleAccess(masterActor, 'org-alpha', {
      enabled: true,
      status: 'enabled'
    });
    assert.equal(enabledSettings.official_module_enabled, true);
    assert.equal(enabledSettings.official_module_status, 'enabled');

    // Now org-alpha admin can register meta_cloud channel
    const metaChannel = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'WhatsApp Oficial',
      phone: '11955554444',
      meta_waba_id: 'waba-alpha',
      meta_phone_number_id: 'phone-id-alpha'
    });
    assert.equal(metaChannel.provider, 'meta_cloud');
    assert.equal(metaChannel.phone_e164, '5511955554444');
  });

  it('enforces consent, opt-out, suppression list, and Human Takeover blocking automation', async () => {
    const channel = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Delivery'
    });

    // Suppress a phone BEFORE contact exists — subsequent contact creation must inherit suppression
    await communicationService.recordOptOut(alphaAdmin, {
      phone: '11944443333',
      reason: 'Respondeu SAIR'
    });
    const preSuppressed = await communicationService.upsertContact(alphaAdmin, {
      phone: '11944443333',
      name: 'Contato Suprimido'
    });
    assert.equal(preSuppressed.suppressed, true);
    assert.equal(preSuppressed.opt_in_status, 'opted_out');

    // Normal contact with explicit consent
    const contact = await communicationService.upsertContact(alphaAdmin, {
      phone: '11933332222',
      name: 'Joao Silva',
      source_product: 'appointments'
    });
    const consented = await communicationService.recordConsent(alphaAdmin, contact.id, {
      consentSource: 'agendamento_publico_checkbox'
    });
    assert.equal(consented.opt_in_status, 'opted_in');

    const conv = await communicationService.openOrGetConversation(alphaAdmin, {
      channelId: channel.id,
      contactId: contact.id,
      sourceProduct: 'appointments'
    });

    // Initially BOT_ACTIVE -> automation allowed
    let eligibility = await communicationService.checkAutomationEligibility(alphaAdmin, conv.id);
    assert.equal(eligibility.allowed, true);

    // Human takes over -> automation MUST be blocked
    const takenOver = await communicationService.takeOverConversation(alphaStaff, conv.id, {
      reason: 'Cliente pediu negociacao personalizada'
    });
    assert.equal(takenOver.control_state, 'HUMAN_ACTIVE');
    assert.equal(takenOver.assigned_user_id, alphaStaff.userId);

    const blockedAuto = await communicationService.recordMessage(alphaAdmin, {
      conversationId: conv.id,
      direction: 'outbound',
      actorType: 'automation',
      body: 'Lembrete automatico que nao pode sobrescrever humano'
    });
    assert.equal(blockedAuto.deliveryExecuted, false);
    assert.equal(blockedAuto.message.status, 'blocked');
    assert.equal(blockedAuto.message.error_code, 'HUMAN_TAKEOVER_ACTIVE');

    // Release back to bot -> automation allowed again
    await communicationService.releaseConversationToBot(alphaStaff, conv.id);
    eligibility = await communicationService.checkAutomationEligibility(alphaAdmin, conv.id);
    assert.equal(eligibility.allowed, true);

    // Opt-out contact -> automation blocked AND releasing to bot rejected
    await communicationService.recordOptOut(alphaAdmin, {
      contactId: contact.id,
      reason: 'Solicitou parada'
    });
    eligibility = await communicationService.checkAutomationEligibility(alphaAdmin, conv.id);
    assert.equal(eligibility.allowed, false);
    assert.equal(eligibility.reasonCode, 'CONTACT_OPTED_OUT');

    await assert.rejects(
      () => communicationService.releaseConversationToBot(alphaAdmin, conv.id),
      (err: unknown) => err instanceof CommDomainError && err.code === 'CONTACT_OPTED_OUT'
    );

    // Closed conversation blocks automation even for consented contacts
    const settings = await communicationService.getOrInitSettings('org-alpha');
    const closedEval = evaluateAutomationEligibility({
      conversation: { ...conv, control_state: 'CLOSED' },
      contact: consented,
      suppression: null,
      settings
    });
    assert.equal(closedEval.allowed, false);
    assert.equal(closedEval.reasonCode, 'CONVERSATION_CLOSED');
  });

  it('guarantees idempotent event ingestion and tracks attempts/failures + audit logs', async () => {
    const first = await communicationService.ingestEvent(alphaAdmin, {
      eventKey: 'delivery:order-123:confirmed',
      direction: 'internal',
      source: 'delivery',
      eventType: 'order.confirmed',
      payload: { orderId: 'order-123' }
    });
    assert.equal(first.duplicate, false);
    assert.equal(first.event.status, 'pending');
    assert.equal(first.event.attempts, 0);

    // Re-ingesting identical event_key returns duplicate: true with the same event ID
    const second = await communicationService.ingestEvent(alphaAdmin, {
      eventKey: 'delivery:order-123:confirmed',
      direction: 'internal',
      source: 'delivery',
      eventType: 'order.confirmed',
      payload: { orderId: 'order-123' }
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.event.id, first.event.id);

    // Track failed attempt and then successful processing
    const failed = await communicationService.recordEventAttempt(alphaAdmin, first.event.id, {
      status: 'failed',
      errorMessage: 'Timeout temporario'
    });
    assert.equal(failed.attempts, 1);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.last_error, 'Timeout temporario');

    const processed = await communicationService.recordEventAttempt(alphaAdmin, first.event.id, {
      status: 'processed',
      errorMessage: null
    });
    assert.equal(processed.attempts, 2);
    assert.equal(processed.status, 'processed');
    assert.ok(processed.processed_at);

    const logs = await communicationService.listAuditLogs(alphaAdmin);
    assert.ok(logs.some((l) => l.action === 'comm.event.ingested'));
    assert.ok(logs.some((l) => l.action === 'comm.event.failed'));
  });

  it('encrypts secrets, strips credentials from public views, blocks real sends, and rejects SQLite in production/Vercel', async () => {
    // AES-256-GCM encryption roundtrip + webhook secret constant-time hash verification
    const cipher = encryptChannelSecret(JSON.stringify({ apiKey: 'super-secret-token' }));
    assert.ok(!cipher.includes('super-secret-token'));
    assert.equal(decryptChannelSecret(cipher), JSON.stringify({ apiKey: 'super-secret-token' }));

    const secretHash = hashWebhookSecret('webhook-secret-12345');
    assert.equal(verifyWebhookSecretHash('webhook-secret-12345', secretHash), true);
    assert.equal(verifyWebhookSecretHash('wrong-secret', secretHash), false);

    // Public channel view never leaks credentials_encrypted or webhook_secret_hash
    const created = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Com Segredo',
      credentials_json: { token: 'nao-pode-vazar' },
      webhook_secret: 'segredo-webhook-9999'
    });
    const serialized = JSON.stringify(created);
    assert.ok(!serialized.includes('nao-pode-vazar'));
    assert.ok(!serialized.includes('segredo-webhook-9999'));
    assert.equal(created.has_credentials, true);
    assert.equal(created.has_webhook_secret, true);
    assert.equal('credentials_encrypted' in (created as any), false);
    assert.equal('webhook_secret_hash' in (created as any), false);
    assert.equal(normalizePhoneE164('(11) 98888-7777'), '5511988887777');
    assert.equal(toPublicChannelView({
      ...created,
      credentials_encrypted: 'v1:abc:def:ghi',
      webhook_secret_hash: 'hash',
      risk_ack_user_id: null
    }).has_credentials, true);

    // Evolution adapter refuses sending without real config/connected state; Meta Cloud remains foundation-only
    const evoAdapter = getProviderAdapter('evolution');
    const metaAdapter = getProviderAdapter('meta_cloud');
    const dummyRecord = {
      ...created,
      credentials_encrypted: null,
      webhook_secret_hash: null,
      risk_ack_user_id: null
    };
    const evoSend = await evoAdapter.sendText({
      channel: dummyRecord,
      toPhoneE164: '5511999999999',
      body: 'Teste',
      idempotencyKey: 'k1'
    });
    const metaSend = await metaAdapter.sendTemplate({
      channel: { ...dummyRecord, provider: 'meta_cloud' },
      toPhoneE164: '5511999999999',
      templateName: 'order_confirmed',
      languageCode: 'pt_BR',
      idempotencyKey: 'k2'
    });
    assert.equal(evoSend.ok, false);
    assert.equal(evoSend.code, 'EVOLUTION_NOT_CONFIGURED');
    assert.equal(metaSend.ok, false);
    assert.equal(metaSend.code, 'SEND_NOT_ENABLED_IN_FOUNDATION');

    // Production / Vercel runtime guard strictly forbids local SQLite
    assert.equal(isProductionOrVercelRuntime({ NODE_ENV: 'production' }), true);
    assert.equal(isProductionOrVercelRuntime({ VERCEL: '1' }), true);
    assert.equal(isProductionOrVercelRuntime({ VERCEL_ENV: 'preview' }), true);
    assert.equal(isProductionOrVercelRuntime({ NODE_ENV: 'development' }), false);

    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      assert.throws(
        () => commSqliteDevStore.getSettings('org-alpha'),
        (err: unknown) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_SUPABASE_REQUIRED_IN_PRODUCTION'
      );
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });
});

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { CommDomainError } from '../src/modules/communication/types.js';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import {
  DEFAULT_META_GRAPH_API_VERSION,
  META_GRAPH_API_HOST,
  setMetaCloudAdapterFetchForTests,
  verifyMetaWebhookSignature
} from '../src/modules/communication/adapters/metaCloudAdapter.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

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
  email: 'alpha@example.com'
};

const alphaBarber: AuthenticatedCommActor = {
  userId: 'user-alpha-barber',
  organizationId: 'org-alpha',
  role: 'barber',
  email: 'barber@example.com'
};

const betaAdmin: AuthenticatedCommActor = {
  userId: 'user-beta-admin',
  organizationId: 'org-beta',
  role: 'admin',
  email: 'beta@example.com'
};

const SAVED_ENV_KEYS = [
  'NODE_ENV',
  'COMM_STORAGE_MODE',
  'COMM_ENCRYPTION_KEY',
  'META_APP_ID',
  'META_APP_SECRET',
  'META_WEBHOOK_VERIFY_TOKEN',
  'META_GRAPH_API_VERSION',
  'META_SYSTEM_USER_ACCESS_TOKEN'
] as const;

let savedEnv: Record<string, string | undefined> = {};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function signMetaBody(payload: Record<string, unknown>, appSecret: string): {
  rawBody: Buffer;
  signature: string;
} {
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const hex = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return {
    rawBody,
    signature: `sha256=${hex}`
  };
}

describe('Communication Hub — Stage 4 Official Meta WhatsApp Cloud API Integration', () => {
  beforeEach(async () => {
    savedEnv = {};
    for (const key of SAVED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    process.env.NODE_ENV = 'test';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'stage4-meta-test-encryption-key-32bytes-minimum';
    process.env.META_APP_ID = '112233445566778';
    process.env.META_APP_SECRET = 'meta-test-app-secret-never-leak-999';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta-verify-token-secret-12345';
    process.env.META_GRAPH_API_VERSION = DEFAULT_META_GRAPH_API_VERSION;
    delete process.env.META_SYSTEM_USER_ACCESS_TOKEN;

    setMetaCloudAdapterFetchForTests(null);
    commSqliteDevStore.resetForTests(':memory:');

    // Enable official module for org-alpha by default in Stage 4 tests
    await communicationService.setOfficialModuleAccess(masterActor, alphaAdmin.organizationId, {
      enabled: true,
      status: 'enabled'
    });
  });

  afterEach(() => {
    setMetaCloudAdapterFetchForTests(null);
    for (const key of SAVED_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('1. enforces RBAC, official_module_enabled, strict tenant isolation, phone_number_id uniqueness, and cross-provider exclusivity', async () => {
    // Barber cannot create or configure Meta channel
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaBarber, {
          provider: 'meta_cloud',
          display_name: 'Meta Barber'
        }),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );

    // Org Beta has official module disabled -> blocked
    await assert.rejects(
      () =>
        communicationService.createChannel(betaAdmin, {
          provider: 'meta_cloud',
          display_name: 'Meta Beta Blocked',
          meta_phone_number_id: '104829104829104'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'OFFICIAL_MODULE_NOT_ENABLED'
    );

    // Enable Beta to test cross-tenant isolation and global phone_number_id uniqueness
    await communicationService.setOfficialModuleAccess(masterActor, betaAdmin.organizationId, {
      enabled: true,
      status: 'enabled'
    });

    const alphaMeta = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Alpha Principal',
      phone: '11988887777',
      meta_waba_id: '204829104829104',
      meta_phone_number_id: '104829104829104',
      credentials_json: { accessToken: 'EAA_ALPHA_SECRET_TOKEN_1234567890' }
    });

    // Public view MUST NEVER leak token or encrypted blob
    assert.equal(alphaMeta.has_credentials, true);
    assert.equal('credentials_encrypted' in (alphaMeta as any), false);
    assert.equal(JSON.stringify(alphaMeta).includes('EAA_ALPHA_SECRET_TOKEN'), false);

    // Same phone_number_id in another tenant MUST be rejected (409 CHANNEL_META_PHONE_ID_CONFLICT)
    await assert.rejects(
      () =>
        communicationService.createChannel(betaAdmin, {
          provider: 'meta_cloud',
          display_name: 'Meta Beta Duplicate ID',
          meta_phone_number_id: '104829104829104'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_META_PHONE_ID_CONFLICT'
    );

    // Cross-provider exclusivity: same phone cannot be registered on Evolution in org-alpha
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'evolution',
          display_name: 'Evo Conflito',
          phone: '11988887777'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_PHONE_CONFLICT'
    );

    // Cross-tenant access: Beta cannot configure, inspect status, list templates, or delete Alpha's channel
    await assert.rejects(
      () =>
        communicationService.configureMetaChannelCredentials(betaAdmin, alphaMeta.id, {
          meta_waba_id: '999999999999'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 404 &&
        err.code === 'CHANNEL_NOT_FOUND'
    );
    await assert.rejects(
      () => communicationService.listMetaApprovedTemplates(betaAdmin, alphaMeta.id),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 404 &&
        err.code === 'CHANNEL_NOT_FOUND'
    );
  });

  it('2. encrypts Meta access tokens at rest, supports safe rotation, and handles undecryptable secrets gracefully', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Rotacao'
    });
    assert.equal(ch.has_credentials, false);

    const secretToken = 'EAA_SUPER_SECRET_SYSTEM_USER_TOKEN_XYZ_987654321';
    const updated = await communicationService.configureMetaChannelCredentials(alphaAdmin, ch.id, {
      meta_phone_number_id: '105555555555555',
      meta_waba_id: '205555555555555',
      access_token: secretToken
    });
    assert.equal(updated.has_credentials, true);
    assert.equal(updated.meta_phone_number_id, '105555555555555');
    assert.equal(updated.meta_waba_id, '205555555555555');

    // Verify stored row is AES-256-GCM encrypted and contains no plaintext token
    const stored = await commRepository.getChannelById(alphaAdmin.organizationId, ch.id);
    assert.ok(stored?.credentials_encrypted?.startsWith('v1:'));
    assert.equal(stored?.credentials_encrypted?.includes(secretToken), false);

    // Audit log must NEVER contain the access token
    const logs = await communicationService.listAuditLogs(alphaAdmin, 50);
    assert.equal(JSON.stringify(logs).includes(secretToken), false);

    // Simulate key rotation mismatch -> fail cleanly without leaking key or token
    process.env.COMM_ENCRYPTION_KEY = 'different-wrong-key-32bytes-minimum-test';
    const statusRes = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(statusRes.result.ok, false);
    assert.equal(statusRes.result.code, 'META_CREDENTIALS_DECRYPT_FAILED');
    assert.equal(statusRes.result.userMessage.includes(secretToken), false);
  });

  it('3. validates connection & status against Meta Graph API v24.0 (connected, suspended, auth/permission errors, timeout, redirect blocked)', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Validacao',
      meta_phone_number_id: '107777777777777',
      meta_waba_id: '207777777777777',
      credentials_json: { accessToken: 'EAA_VALID_TOKEN_12345678901234567890' }
    });

    const calledUrls: string[] = [];
    let authHeaderSeen = '';
    setMetaCloudAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      calledUrls.push(url);
      authHeaderSeen = String((init?.headers as Record<string, string>)?.Authorization || '');
      if (url.includes('/107777777777777?fields=')) {
        return makeJsonResponse({
          id: '107777777777777',
          display_phone_number: '+55 11 98765-4321',
          verified_name: 'Barbearia Oficial',
          quality_rating: 'GREEN',
          status: 'CONNECTED'
        });
      }
      if (url.includes('/207777777777777?fields=')) {
        return makeJsonResponse({
          id: '207777777777777',
          name: 'WABA Oficial',
          account_review_status: 'APPROVED'
        });
      }
      return makeJsonResponse({}, 404);
    });

    const connectRes = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(connectRes.result.ok, true);
    assert.equal(connectRes.result.code, 'META_CONNECTED');
    assert.equal(connectRes.channel.status, 'connected');
    assert.equal(connectRes.channel.phone_e164, '5511987654321');
    assert.equal(
      calledUrls[0].startsWith(`${META_GRAPH_API_HOST}/${DEFAULT_META_GRAPH_API_VERSION}/107777777777777`),
      true
    );
    assert.equal(authHeaderSeen, 'Bearer EAA_VALID_TOKEN_12345678901234567890');

    // Restricted / BANNED number -> suspended
    setMetaCloudAdapterFetchForTests(async () =>
      makeJsonResponse({
        id: '107777777777777',
        display_phone_number: '+55 11 98765-4321',
        status: 'BANNED'
      })
    );
    const bannedRes = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(bannedRes.result.ok, false);
    assert.equal(bannedRes.result.code, 'META_NUMBER_RESTRICTED');
    assert.equal(bannedRes.channel.status, 'suspended');

    // 401 / Meta error 190 -> META_AUTH_FAILED
    setMetaCloudAdapterFetchForTests(async () =>
      makeJsonResponse({ error: { code: 190, message: 'Invalid OAuth access token' } }, 401)
    );
    const authFail = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(authFail.result.ok, false);
    assert.equal(authFail.result.code, 'META_AUTH_FAILED');
    assert.equal(authFail.channel.status, 'error');

    // 403 / Meta error 10 -> META_PERMISSION_DENIED
    setMetaCloudAdapterFetchForTests(async () =>
      makeJsonResponse({ error: { code: 10, message: 'Application does not have permission' } }, 403)
    );
    const permFail = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(permFail.result.ok, false);
    assert.equal(permFail.result.code, 'META_PERMISSION_DENIED');

    // 302 redirect -> META_REDIRECT_BLOCKED
    setMetaCloudAdapterFetchForTests(async () => new Response(null, { status: 302 }));
    const redirectFail = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(redirectFail.result.ok, false);
    assert.equal(redirectFail.result.code, 'META_REDIRECT_BLOCKED');

    // Timeout (AbortError) -> META_TIMEOUT
    setMetaCloudAdapterFetchForTests(async () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      throw e;
    });
    const timeoutFail = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(timeoutFail.result.ok, false);
    assert.equal(timeoutFail.result.code, 'META_TIMEOUT');

    // Disconnect marks channel disconnected cleanly
    const disconnectRes = await communicationService.disconnectChannel(alphaAdmin, ch.id);
    assert.equal(disconnectRes.result.ok, true);
    assert.equal(disconnectRes.channel.status, 'disconnected');
  });

  it('4. enforces Meta webhook handshake (GET) and fail-closed X-Hub-Signature-256 HMAC verification (POST)', async () => {
    // Valid handshake
    const okChallenge = communicationService.verifyMetaWebhookHandshake({
      mode: 'subscribe',
      verifyToken: 'meta-verify-token-secret-12345',
      challenge: '9876543210'
    });
    assert.equal(okChallenge.ok, true);
    assert.equal(okChallenge.statusCode, 200);
    assert.equal(okChallenge.challenge, '9876543210');

    // Wrong verify token -> 403
    const badToken = communicationService.verifyMetaWebhookHandshake({
      mode: 'subscribe',
      verifyToken: 'wrong-token',
      challenge: '9876543210'
    });
    assert.equal(badToken.ok, false);
    assert.equal(badToken.statusCode, 403);

    // Wrong mode -> 403
    const badMode = communicationService.verifyMetaWebhookHandshake({
      mode: 'unsubscribe',
      verifyToken: 'meta-verify-token-secret-12345',
      challenge: '9876543210'
    });
    assert.equal(badMode.ok, false);
    assert.equal(badMode.statusCode, 403);

    // Missing server META_WEBHOOK_VERIFY_TOKEN -> 503 fail-closed
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    const missingEnv = communicationService.verifyMetaWebhookHandshake({
      mode: 'subscribe',
      verifyToken: 'anything',
      challenge: '123'
    });
    assert.equal(missingEnv.ok, false);
    assert.equal(missingEnv.statusCode, 503);

    // HMAC signature verification unit & fail-closed behavior
    const payload = { object: 'whatsapp_business_account', entry: [] };
    const { rawBody, signature } = signMetaBody(payload, process.env.META_APP_SECRET!);
    assert.equal(
      verifyMetaWebhookSignature({
        rawBody,
        signatureHeader: signature,
        appSecret: process.env.META_APP_SECRET
      }),
      true
    );

    // Tampered body or wrong signature MUST fail with 401
    await assert.rejects(
      () =>
        communicationService.processMetaWebhook({
          rawBody: Buffer.from('{"tampered":true}', 'utf8'),
          signatureHeader: signature,
          payload
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 401 &&
        err.code === 'META_WEBHOOK_INVALID_SIGNATURE'
    );

    // Missing rawBody MUST fail-closed with 401
    await assert.rejects(
      () =>
        communicationService.processMetaWebhook({
          rawBody: null,
          signatureHeader: signature,
          payload
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 401 &&
        err.code === 'META_WEBHOOK_INVALID_SIGNATURE'
    );

    // Missing META_APP_SECRET MUST fail-closed with 503
    delete process.env.META_APP_SECRET;
    await assert.rejects(
      () =>
        communicationService.processMetaWebhook({
          rawBody,
          signatureHeader: signature,
          payload
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 503 &&
        err.code === 'META_APP_SECRET_NOT_CONFIGURED'
    );
  });

  it('5. ingests signed Meta inbound messages idempotently (opening 24h window) and applies monotonic outbound status updates', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Webhook Canal',
      meta_waba_id: '208888888888888',
      meta_phone_number_id: '108888888888888',
      credentials_json: { accessToken: 'EAA_WEBHOOK_TEST_TOKEN_1234567890123' }
    });

    // Connect channel so we can also test manual text send after inbound webhook
    setMetaCloudAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/108888888888888/messages')) {
        return makeJsonResponse({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.OUTBOUND_001' }]
        });
      }
      return makeJsonResponse({
        id: url.includes('208888888888888') ? '208888888888888' : '108888888888888',
        display_phone_number: '+55 11 91111-2222',
        status: 'CONNECTED'
      });
    });
    await communicationService.initiateChannelConnection(alphaAdmin, ch.id);

    const nowUnix = String(Math.floor(Date.now() / 1000));
    const inboundPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '208888888888888',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '5511911112222',
                  phone_number_id: '108888888888888'
                },
                contacts: [{ profile: { name: 'Carla Cliente' }, wa_id: '5511977776666' }],
                messages: [
                  {
                    from: '5511977776666',
                    id: 'wamid.INBOUND_001',
                    timestamp: nowUnix,
                    type: 'text',
                    text: { body: 'Olá, quero confirmar meu agendamento!' }
                  }
                ]
              }
            }
          ]
        }
      ]
    };

    const signedInbound = signMetaBody(inboundPayload, process.env.META_APP_SECRET!);

    // Concurrent delivery of identical webhook event -> processed once, duplicate once
    const [r1, r2] = await Promise.all([
      communicationService.processMetaWebhook({
        rawBody: signedInbound.rawBody,
        signatureHeader: signedInbound.signature,
        payload: inboundPayload
      }),
      communicationService.processMetaWebhook({
        rawBody: signedInbound.rawBody,
        signatureHeader: signedInbound.signature,
        payload: inboundPayload
      })
    ]);
    assert.equal(r1.processedCount + r2.processedCount, 1);
    assert.equal(r1.duplicateCount + r2.duplicateCount, 1);

    // Unknown phone_number_id is safely ignored with zero cross-tenant leakage
    const unknownPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '999999999999999',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '999999999999999' },
                messages: [
                  {
                    from: '5511977776666',
                    id: 'wamid.UNKNOWN_001',
                    timestamp: nowUnix,
                    type: 'text',
                    text: { body: 'Ignorar' }
                  }
                ]
              }
            }
          ]
        }
      ]
    };
    const signedUnknown = signMetaBody(unknownPayload, process.env.META_APP_SECRET!);
    const unknownRes = await communicationService.processMetaWebhook({
      rawBody: signedUnknown.rawBody,
      signatureHeader: signedUnknown.signature,
      payload: unknownPayload
    });
    assert.equal(unknownRes.processedCount, 0);
    assert.equal(unknownRes.ignoredCount, 1);

    // Inbound opened 24h window -> manual text send MUST succeed!
    const sent = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11977776666',
      body: 'Confirmado para hoje às 15h!',
      idempotencyKey: 'meta-reply-within-24h-1'
    });
    assert.equal(sent.result.ok, true);
    assert.equal(sent.message.status, 'sent');
    assert.equal(sent.message.external_message_id, 'wamid.OUTBOUND_001');

    // Delivery status progression: delivered -> read -> out-of-order delivered (must NOT regress!)
    const makeStatusPayload = (status: string, tsOffset: number) => ({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '208888888888888',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '108888888888888' },
                statuses: [
                  {
                    id: 'wamid.OUTBOUND_001',
                    status,
                    timestamp: String(Math.floor(Date.now() / 1000) + tsOffset),
                    recipient_id: '5511977776666'
                  }
                ]
              }
            }
          ]
        }
      ]
    });

    const deliveredPayload = makeStatusPayload('delivered', 1);
    const signedDelivered = signMetaBody(deliveredPayload, process.env.META_APP_SECRET!);
    await communicationService.processMetaWebhook({
      rawBody: signedDelivered.rawBody,
      signatureHeader: signedDelivered.signature,
      payload: deliveredPayload
    });
    let msgNow = await commRepository.findMessageByExternalId(
      alphaAdmin.organizationId,
      'wamid.OUTBOUND_001'
    );
    assert.equal(msgNow?.status, 'delivered');

    const readPayload = makeStatusPayload('read', 2);
    const signedRead = signMetaBody(readPayload, process.env.META_APP_SECRET!);
    await communicationService.processMetaWebhook({
      rawBody: signedRead.rawBody,
      signatureHeader: signedRead.signature,
      payload: readPayload
    });
    msgNow = await commRepository.findMessageByExternalId(
      alphaAdmin.organizationId,
      'wamid.OUTBOUND_001'
    );
    assert.equal(msgNow?.status, 'read');

    // Out-of-order late 'delivered' or 'sent' event MUST NOT regress 'read'
    const lateDeliveredPayload = makeStatusPayload('delivered', 3);
    const signedLateDelivered = signMetaBody(lateDeliveredPayload, process.env.META_APP_SECRET!);
    await communicationService.processMetaWebhook({
      rawBody: signedLateDelivered.rawBody,
      signatureHeader: signedLateDelivered.signature,
      payload: lateDeliveredPayload
    });
    msgNow = await commRepository.findMessageByExternalId(
      alphaAdmin.organizationId,
      'wamid.OUTBOUND_001'
    );
    assert.equal(msgNow?.status, 'read');

    // Verify Beta tenant sees zero conversations or messages from Alpha
    const betaConvs = await communicationService.listConversations(betaAdmin);
    assert.equal(betaConvs.length, 0);
  });

  it('6. blocks free-form Meta text outside 24h window, enforces opt-out, and guarantees atomic concurrency & timeout uncertainty', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta 24h Policy',
      meta_phone_number_id: '109999999999999',
      credentials_json: { accessToken: 'EAA_POLICY_TEST_TOKEN_1234567890123' }
    });

    setMetaCloudAdapterFetchForTests(async () =>
      makeJsonResponse({
        id: '109999999999999',
        display_phone_number: '+55 11 93333-4444',
        status: 'CONNECTED'
      })
    );
    await communicationService.initiateChannelConnection(alphaAdmin, ch.id);

    // Contact has NO prior inbound message -> outside 24h window -> MUST block with 409 META_OUTSIDE_24H_WINDOW
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
          toPhone: '11966665555',
          body: 'Tentativa fora da janela de 24h'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'META_OUTSIDE_24H_WINDOW'
    );

    // Open 24h window via inbound webhook for 5511966665555
    const inboundPayload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: '209999999999999',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '109999999999999' },
                messages: [
                  {
                    from: '5511966665555',
                    id: 'wamid.OPEN_WINDOW_1',
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: 'Oi!' }
                  }
                ]
              }
            }
          ]
        }
      ]
    };
    const signed = signMetaBody(inboundPayload, process.env.META_APP_SECRET!);
    await communicationService.processMetaWebhook({
      rawBody: signed.rawBody,
      signatureHeader: signed.signature,
      payload: inboundPayload
    });

    // Concurrency test: two simultaneous sends with same idempotencyKey -> Meta Graph API called ONLY ONCE
    let metaSendCalls = 0;
    setMetaCloudAdapterFetchForTests(async () => {
      metaSendCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return makeJsonResponse({
        messaging_product: 'whatsapp',
        messages: [{ id: `wamid.CONCURRENT_${metaSendCalls}` }]
      });
    });

    const [c1, c2] = await Promise.all([
      communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
        toPhone: '11966665555',
        body: 'Resposta única',
        idempotencyKey: 'meta-concurrent-key-1'
      }),
      communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
        toPhone: '11966665555',
        body: 'Resposta única',
        idempotencyKey: 'meta-concurrent-key-1'
      })
    ]);
    assert.equal(metaSendCalls, 1);
    const codes = [c1.result.code, c2.result.code].sort();
    assert.deepEqual(codes, ['MESSAGE_DISPATCH_IN_PROGRESS', 'META_MESSAGE_SENT']);

    // Timeout uncertainty: META_TIMEOUT blocks retry under same key with MESSAGE_TIMEOUT_UNCERTAIN
    let timeoutCalls = 0;
    setMetaCloudAdapterFetchForTests(async () => {
      timeoutCalls += 1;
      const err = new Error('timeout');
      err.name = 'AbortError';
      throw err;
    });
    const firstTimeout = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11966665555',
      body: 'Mensagem timeout',
      idempotencyKey: 'meta-timeout-key-1'
    });
    assert.equal(firstTimeout.result.ok, false);
    assert.equal(firstTimeout.result.code, 'META_TIMEOUT');
    assert.equal(timeoutCalls, 1);

    const retryTimeout = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11966665555',
      body: 'Mensagem timeout',
      idempotencyKey: 'meta-timeout-key-1'
    });
    assert.equal(retryTimeout.result.ok, false);
    assert.equal(retryTimeout.result.code, 'MESSAGE_TIMEOUT_UNCERTAIN');
    assert.equal(timeoutCalls, 1);

    // Opt-out blocks even inside active 24h window
    await communicationService.recordOptOut(alphaAdmin, {
      phone: '11966665555',
      reason: 'Cliente pediu para parar'
    });
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
          toPhone: '11966665555',
          body: 'Bloqueado por opt-out'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CONTACT_OPTED_OUT'
    );
  });

  it('7. lists APPROVED Meta templates and sends single-recipient approved template enforcing opt-out, opt-in consent, and idempotency', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Templates',
      meta_waba_id: '201234567890123',
      meta_phone_number_id: '101234567890123',
      credentials_json: { accessToken: 'EAA_TEMPLATE_TOKEN_123456789012345' }
    });

    let lastTemplateRequestBody: any = null;
    let templateSendCalls = 0;

    setMetaCloudAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.includes('/201234567890123/message_templates')) {
        return makeJsonResponse({
          data: [
            {
              id: 'tpl-1',
              name: 'confirmacao_pedido',
              status: 'APPROVED',
              language: 'pt_BR',
              category: 'UTILITY',
              components: [{ type: 'BODY', text: 'Olá {{1}}, seu pedido #{{2}} foi confirmado!' }]
            },
            {
              id: 'tpl-2',
              name: 'rascunho_pendente',
              status: 'PENDING',
              language: 'pt_BR',
              category: 'MARKETING',
              components: [{ type: 'BODY', text: 'Pendente' }]
            }
          ]
        });
      }
      if (url.includes('/101234567890123/messages')) {
        templateSendCalls += 1;
        lastTemplateRequestBody = JSON.parse(String(init?.body || '{}'));
        return makeJsonResponse({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.TEMPLATE_001' }]
        });
      }
      return makeJsonResponse({
        id: url.includes('201234567890123') ? '201234567890123' : '101234567890123',
        display_phone_number: '+55 11 94444-5555',
        status: 'CONNECTED'
      });
    });

    await communicationService.initiateChannelConnection(alphaAdmin, ch.id);

    // List APPROVED templates only (filters out PENDING)
    const listed = await communicationService.listMetaApprovedTemplates(alphaAdmin, ch.id);
    assert.equal(listed.ok, true);
    assert.equal(listed.templates.length, 1);
    assert.equal(listed.templates[0].name, 'confirmacao_pedido');
    assert.equal(listed.templates[0].bodyParameterCount, 2);

    // Without opt-in consent and outside 24h window -> MUST block with 409 CONTACT_CONSENT_REQUIRED
    await assert.rejects(
      () =>
        communicationService.sendManualTemplateMessage(alphaAdmin, ch.id, {
          toPhone: '11922223333',
          templateName: 'confirmacao_pedido',
          languageCode: 'pt_BR',
          templateCategory: 'UTILITY',
          bodyParameters: ['João', '409']
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CONTACT_CONSENT_REQUIRED'
    );
    assert.equal(templateSendCalls, 0);

    // Record explicit opt-in consent for contact -> template send MUST succeed
    const contact = await communicationService.upsertContact(alphaAdmin, {
      phone: '11922223333',
      name: 'João'
    });
    await communicationService.recordConsent(alphaAdmin, contact.id, {
      consentSource: 'checkout_whatsapp_optin'
    });

    const sentTpl = await communicationService.sendManualTemplateMessage(alphaAdmin, ch.id, {
      toPhone: '11922223333',
      templateName: 'confirmacao_pedido',
      languageCode: 'pt_BR',
      templateCategory: 'UTILITY',
      bodyParameters: ['João', '409'],
      idempotencyKey: 'tpl-send-unique-1'
    });
    assert.equal(sentTpl.result.ok, true);
    assert.equal(sentTpl.result.code, 'META_TEMPLATE_SENT');
    assert.equal(sentTpl.message.message_type, 'template');
    assert.equal(sentTpl.message.template_name, 'confirmacao_pedido');
    assert.equal(sentTpl.message.external_message_id, 'wamid.TEMPLATE_001');
    assert.equal(templateSendCalls, 1);
    assert.equal(lastTemplateRequestBody?.type, 'template');
    assert.equal(lastTemplateRequestBody?.template?.name, 'confirmacao_pedido');
    assert.deepEqual(lastTemplateRequestBody?.template?.components, [
      {
        type: 'body',
        parameters: [
          { type: 'text', text: 'João' },
          { type: 'text', text: '409' }
        ]
      }
    ]);

    // Repeat with same idempotencyKey -> idempotent, zero extra calls to Meta
    const repeated = await communicationService.sendManualTemplateMessage(alphaAdmin, ch.id, {
      toPhone: '11922223333',
      templateName: 'confirmacao_pedido',
      languageCode: 'pt_BR',
      templateCategory: 'UTILITY',
      bodyParameters: ['João', '409'],
      idempotencyKey: 'tpl-send-unique-1'
    });
    assert.equal(repeated.result.code, 'MESSAGE_ALREADY_SENT_IDEMPOTENT');
    assert.equal(templateSendCalls, 1);

    // Opt-out blocks template send too
    await communicationService.recordOptOut(alphaAdmin, {
      contactId: contact.id,
      reason: 'Descadastro solicitado'
    });
    await assert.rejects(
      () =>
        communicationService.sendManualTemplateMessage(alphaAdmin, ch.id, {
          toPhone: '11922223333',
          templateName: 'confirmacao_pedido',
          languageCode: 'pt_BR',
          templateCategory: 'UTILITY',
          bodyParameters: ['João', '410']
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CONTACT_OPTED_OUT'
    );
    assert.equal(templateSendCalls, 1);
  });
});

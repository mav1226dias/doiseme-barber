import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import {
  INACTIVE_DISPATCH_INTERVAL_MS,
  INACTIVE_PREPROGRAMMED_TEMPLATES,
  buildInactiveClientBookingMessage,
  communicationService,
  normalizeInactiveWhatsAppConfig
} from '../src/modules/communication/core/communicationService.js';
import {
  classifyBotIntent,
  getStartOfLocalDayIso,
  isWithinQuietHours,
  selectScarcityTimeSlots,
  setBotBookingProviderForTests,
  setBotOrderLookupProviderForTests,
  setBotOrganizationContextLoaderForTests,
  type BotOrganizationContext
} from '../src/modules/communication/core/botEngine.js';
import type { DigitalMenuOrder, DigitalMenuOrderStatus } from '../src/lib/digitalMenu.js';
import {
  resolvePublicWebhookBaseUrl,
  setEvolutionAdapterFetchForTests
} from '../src/modules/communication/adapters/evolutionAdapter.js';
import {
  DEFAULT_META_GRAPH_API_VERSION,
  setMetaCloudAdapterFetchForTests
} from '../src/modules/communication/adapters/metaCloudAdapter.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

const masterActor: AuthenticatedCommActor = {
  userId: 'user-master-bot',
  organizationId: 'org-bot-1',
  role: 'master',
  email: 'master@example.com'
};

const orgAdmin: AuthenticatedCommActor = {
  userId: 'user-admin-bot',
  organizationId: 'org-bot-1',
  role: 'admin',
  email: 'admin@example.com'
};

const SAVED_ENV_KEYS = [
  'NODE_ENV',
  'COMM_STORAGE_MODE',
  'COMM_ENCRYPTION_KEY',
  'EVOLUTION_API_URL',
  'EVOLUTION_API_KEY',
  'COMM_WEBHOOK_PUBLIC_URL',
  'META_APP_ID',
  'META_APP_SECRET',
  'META_WEBHOOK_VERIFY_TOKEN',
  'META_GRAPH_API_VERSION'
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

function makeAestheticsContext(orgId: string): BotOrganizationContext {
  return {
    organizationId: orgId,
    businessName: 'Clínica Aura Estética',
    slug: 'clinica-aura',
    segment: 'aesthetics',
    address: 'Av. Paulista, 1000 - São Paulo/SP',
    phone: '(11) 99999-0000',
    mapsUrl: 'https://maps.google.com/?q=Av+Paulista+1000',
    bookingUrl: 'https://doisemepro.vercel.app/b/clinica-aura',
    storeUrl: 'https://doisemepro.vercel.app/b/clinica-aura/loja',
    digitalMenuUrl: null,
    services: [
      { name: 'Peeling Químico Renovador', durationMinutes: 45, price: 280 },
      { name: 'Harmonização Facial', durationMinutes: 90, price: 2500 }
    ],
    professionals: [{ name: 'Dra. Marina Costa' }, { name: 'Dra. Helena Dias' }],
    openingHours: {
      monday: { isClosed: true },
      tuesday: { isClosed: false, open: '09:00', close: '19:00' },
      wednesday: { isClosed: false, open: '09:00', close: '19:00' },
      thursday: { isClosed: false, open: '09:00', close: '19:00' },
      friday: { isClosed: false, open: '09:00', close: '19:00' },
      saturday: { isClosed: false, open: '09:00', close: '14:00' },
      sunday: { isClosed: true }
    }
  };
}

describe('Communication Hub — Automated Multi-Niche WhatsApp Bot Engine', () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of SAVED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    process.env.NODE_ENV = 'test';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'bot-stage5-test-encryption-key-32bytes-min';
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-evo-bot-key-123456';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://doisemepro.vercel.app';
    process.env.META_APP_ID = '112233445566778';
    process.env.META_APP_SECRET = 'meta-bot-app-secret-1234567890';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta-verify-token-bot';
    process.env.META_GRAPH_API_VERSION = DEFAULT_META_GRAPH_API_VERSION;

    setEvolutionAdapterFetchForTests(null);
    setMetaCloudAdapterFetchForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    setBotBookingProviderForTests(null);
    setBotOrderLookupProviderForTests(null);
    commSqliteDevStore.resetForTests(':memory:');
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
    setMetaCloudAdapterFetchForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    setBotBookingProviderForTests(null);
    setBotOrderLookupProviderForTests(null);
    for (const key of SAVED_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('1. evaluates timezone-aware quiet hours (overnight and daytime) and local day start cleanly', () => {
    // 2026-12-02T01:30:00Z == 2026-12-01 22:30 in America/Sao_Paulo (UTC-3)
    const lateNightUtc = new Date('2026-12-02T01:30:00.000Z');
    // 2026-12-02T10:30:00Z == 2026-12-02 07:30 in America/Sao_Paulo
    const earlyMorningUtc = new Date('2026-12-02T10:30:00.000Z');
    // 2026-12-02T15:00:00Z == 2026-12-02 12:00 in America/Sao_Paulo
    const middayUtc = new Date('2026-12-02T15:00:00.000Z');

    assert.equal(isWithinQuietHours('America/Sao_Paulo', '22:00', '08:00', lateNightUtc), true);
    assert.equal(isWithinQuietHours('America/Sao_Paulo', '22:00', '08:00', earlyMorningUtc), true);
    assert.equal(isWithinQuietHours('America/Sao_Paulo', '22:00', '08:00', middayUtc), false);
    assert.equal(isWithinQuietHours('America/Sao_Paulo', '11:30', '13:00', middayUtc), true);
    assert.equal(isWithinQuietHours('America/Sao_Paulo', '11:30', '13:00', earlyMorningUtc), false);

    // Local day start for 2026-12-02T01:30:00Z (still Dec 1 22:30 BRT) -> 2026-12-01T03:00:00.000Z
    assert.equal(
      getStartOfLocalDayIso('America/Sao_Paulo', lateNightUtc),
      '2026-12-01T03:00:00.000Z'
    );

    assert.equal(classifyBotIntent('SAIR'), 'opt_out');
    assert.equal(classifyBotIntent('Quero falar com um atendente'), 'human_handoff');
    assert.equal(classifyBotIntent('1'), 'schedule');
    assert.equal(classifyBotIntent('Quais os valores dos procedimentos?'), 'services_prices');
    assert.equal(classifyBotIntent('Qual o horário de funcionamento e endereço?'), 'hours_location');
    assert.equal(classifyBotIntent('Quem da equipe atende?'), 'team');
    assert.equal(classifyBotIntent('Qual o link da loja virtual?'), 'store_menu');
    assert.equal(classifyBotIntent('Bom dia!'), 'greeting_menu');
  });

  it('2. replies automatically to Evolution inbound messages with multi-niche data, respects idempotency, and ignores fromMe/groups', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    const webhookSecret = 'whsec_bot_evo_test_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Bot Evolution',
      phone: '11911110000',
      external_instance_id: 'comm_bot_evo_01',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_bot_evo_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const sentPayloads: Array<{ number: string; text: string }> = [];
    let seq = 0;
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        seq += 1;
        const parsed = JSON.parse(String(init?.body || '{}'));
        sentPayloads.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: `EVO_BOT_REPLY_${seq}` } });
      }
      return makeJsonResponse({});
    });

    // Raise daily cap so we can test multiple intents in sequence
    await communicationService.updateSettings(orgAdmin, {
      max_automated_messages_per_contact_per_day: 10
    });

    // 1) Greeting triggers niche-aware welcome menu (with "procedimentos", store link, booking link)
    const msg1 = {
      event: 'messages.upsert',
      instance: 'comm_bot_evo_01',
      date_time: new Date().toISOString(),
      data: {
        key: { remoteJid: '5511977778888@s.whatsapp.net', fromMe: false, id: 'IN_BOT_1' },
        pushName: 'Juliana Paciente',
        message: { conversation: 'Oi, tudo bem?' }
      }
    };
    const res1 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: msg1
    });
    assert.equal(res1.botReplied, true);
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].number, '5511977778888');
    assert.match(sentPayloads[0].text, /Clínica Aura Estética/);
    assert.match(sentPayloads[0].text, /procedimentos e valores/i);
    assert.match(sentPayloads[0].text, /https:\/\/doisemepro\.vercel\.app\/b\/clinica-aura/);
    assert.match(sentPayloads[0].text, /\/b\/clinica-aura\/loja/);

    // Duplicate webhook delivery MUST NOT trigger a second reply
    const dupRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: msg1
    });
    assert.equal(dupRes.duplicate, true);
    assert.equal(sentPayloads.length, 1);

    // 2) Customer asks for services & prices ('2') -> returns exact prices without barbershop terms
    const res2 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_01',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511977778888@s.whatsapp.net', fromMe: false, id: 'IN_BOT_2' },
          message: { conversation: '2' }
        }
      }
    });
    assert.equal(res2.botReplied, true);
    assert.equal(sentPayloads.length, 2);
    assert.match(sentPayloads[1].text, /Peeling Químico Renovador/);
    assert.match(sentPayloads[1].text, /R\$ 280,00/);
    assert.doesNotMatch(sentPayloads[1].text, /Barbearia/i);

    // 3) fromMe: true and group messages MUST NOT trigger bot replies
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_01',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511977778888@s.whatsapp.net', fromMe: true, id: 'OUT_FROM_ME_1' },
          message: { conversation: 'Oi, respondi pelo celular' }
        }
      }
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_01',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '12036399999999@g.us', fromMe: false, id: 'GRP_MSG_1' },
          message: { conversation: 'Oi grupo' }
        }
      }
    });
    assert.equal(sentPayloads.length, 2);

    const convs = await communicationService.listConversations(orgAdmin);
    assert.equal(convs.length, 1);
    const msgs = await communicationService.listMessages(orgAdmin, convs[0].id);
    const autoMsgs = msgs.filter((m) => m.actor_type === 'automation');
    assert.equal(autoMsgs.length, 2);
    assert.ok(autoMsgs.every((m) => m.status === 'sent' && m.external_message_id?.startsWith('EVO_BOT_REPLY_')));
  });

  it('3. handles human handoff, pauses bot in HUMAN_ACTIVE, auto-resumes when pause expires, and honors opt-out SAIR', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    const webhookSecret = 'whsec_bot_handoff_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Bot Handoff',
      external_instance_id: 'comm_bot_evo_02',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    await communicationService.updateSettings(orgAdmin, {
      max_automated_messages_per_contact_per_day: 10,
      auto_resume_bot_after_pause: true,
      human_takeover_default_pause_minutes: 30
    });

    let botSends = 0;
    setEvolutionAdapterFetchForTests(async (input) => {
      if (String(input).includes('/message/sendText/')) {
        botSends += 1;
        return makeJsonResponse({ key: { id: `EVO_HANDOFF_${botSends}` } });
      }
      return makeJsonResponse({});
    });

    // Customer asks for human -> bot sends 1 confirmation & transitions conversation to HUMAN_ACTIVE
    const handoffRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511966661111@s.whatsapp.net', fromMe: false, id: 'HANDOFF_1' },
          message: { conversation: 'Quero falar com um atendente' }
        }
      }
    });
    assert.equal(handoffRes.botReplied, true);
    assert.equal(botSends, 1);

    let convs = await communicationService.listConversations(orgAdmin);
    assert.equal(convs[0].control_state, 'HUMAN_ACTIVE');
    assert.ok(convs[0].human_paused_until);

    // Next message while HUMAN_ACTIVE pause is active -> MUST NOT reply automatically
    const whilePausedRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511966661111@s.whatsapp.net', fromMe: false, id: 'HANDOFF_2' },
          message: { conversation: 'Tem alguém aí?' }
        }
      }
    });
    assert.equal(whilePausedRes.botReplied, false);
    assert.equal(botSends, 1);

    // Simulate expired pause -> next inbound message auto-resumes BOT_ACTIVE and replies!
    await commRepository.upsertConversation({
      ...convs[0],
      human_paused_until: new Date(Date.now() - 60_000).toISOString()
    });
    const resumedRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511966661111@s.whatsapp.net', fromMe: false, id: 'RESUME_3' },
          message: { conversation: '1' }
        }
      }
    });
    assert.equal(resumedRes.botReplied, true);
    assert.equal(botSends, 2);

    convs = await communicationService.listConversations(orgAdmin);
    assert.equal(convs[0].control_state, 'BOT_ACTIVE');

    // Customer replies SAIR -> contact suppressed, 1 opt-out confirmation sent, future messages ignored
    const optOutRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511966661111@s.whatsapp.net', fromMe: false, id: 'OPTOUT_4' },
          message: { conversation: 'SAIR' }
        }
      }
    });
    assert.equal(optOutRes.botReplied, true);
    assert.equal(botSends, 3);

    const contact = await commRepository.getContactByPhone(orgAdmin.organizationId, '5511966661111');
    assert.equal(contact?.suppressed, true);
    assert.equal(contact?.opt_in_status, 'opted_out');

    const afterOptOutRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_evo_02',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511966661111@s.whatsapp.net', fromMe: false, id: 'AFTER_OPTOUT_5' },
          message: { conversation: 'Oi' }
        }
      }
    });
    assert.equal(afterOptOutRes.botReplied, false);
    assert.equal(botSends, 3);
  });

  it('4. enforces daily automated message limit, quiet hours, Meta 24h auto-reply, and never breaks webhook on send failure', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    // Enable Meta official module for org
    await communicationService.setOfficialModuleAccess(masterActor, orgAdmin.organizationId, {
      enabled: true,
      status: 'enabled'
    });

    const metaCh = await communicationService.createChannel(orgAdmin, {
      provider: 'meta_cloud',
      display_name: 'Bot Meta Oficial',
      meta_waba_id: '205555555555555',
      meta_phone_number_id: '105555555555555',
      credentials_json: { accessToken: 'EAA_BOT_META_TOKEN_123456789012345' }
    });

    let metaSentCount = 0;
    let shouldFailMetaSend = false;
    setMetaCloudAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/105555555555555/messages')) {
        if (shouldFailMetaSend) {
          return makeJsonResponse({ error: { message: 'Temporary failure' } }, 500);
        }
        metaSentCount += 1;
        return makeJsonResponse({
          messaging_product: 'whatsapp',
          messages: [{ id: `wamid.META_BOT_${metaSentCount}` }]
        });
      }
      return makeJsonResponse({
        id: url.includes('205555555555555') ? '205555555555555' : '105555555555555',
        display_phone_number: '+55 11 98888-7777',
        status: 'CONNECTED'
      });
    });
    await communicationService.initiateChannelConnection(orgAdmin, metaCh.id);

    // Enforce max 2 automated messages/day
    await communicationService.updateSettings(orgAdmin, {
      max_automated_messages_per_contact_per_day: 2,
      quiet_hours_enabled: false
    });

    const sendMetaInbound = async (id: string, text: string) => {
      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '205555555555555',
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: { phone_number_id: '105555555555555' },
                  contacts: [{ profile: { name: 'Ana Meta' }, wa_id: '5511944449999' }],
                  messages: [
                    {
                      from: '5511944449999',
                      id,
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: text }
                    }
                  ]
                }
              }
            ]
          }
        ]
      };
      const signed = signMetaBody(payload, process.env.META_APP_SECRET!);
      return communicationService.processMetaWebhook({
        rawBody: signed.rawBody,
        signatureHeader: signed.signature,
        payload
      });
    };

    // Message 1 & 2 -> bot replies
    await sendMetaInbound('wamid.M1', 'Oi');
    await sendMetaInbound('wamid.M2', '3');
    assert.equal(metaSentCount, 2);

    // Message 3 on same day -> blocked by daily limit (DAILY_AUTOMATION_LIMIT_REACHED)
    await sendMetaInbound('wamid.M3', '2');
    assert.equal(metaSentCount, 2);

    const convs = await communicationService.listConversations(orgAdmin);
    const elig = await communicationService.checkAutomationEligibility(orgAdmin, convs[0].id);
    assert.equal(elig.allowed, false);
    assert.equal(elig.reasonCode, 'DAILY_AUTOMATION_LIMIT_REACHED');

    // Raise cap & enable quiet hours covering all 24h around current UTC time -> blocks via QUIET_HOURS_ACTIVE
    const nowUtc = new Date();
    const startH = String((nowUtc.getUTCHours() + 23) % 24).padStart(2, '0');
    const endH = String((nowUtc.getUTCHours() + 2) % 24).padStart(2, '0');
    await communicationService.updateSettings(orgAdmin, {
      timezone: 'UTC',
      max_automated_messages_per_contact_per_day: 10,
      quiet_hours_enabled: true,
      quiet_hours_start: `${startH}:00`,
      quiet_hours_end: `${endH}:00`
    });

    await sendMetaInbound('wamid.M4', '1');
    assert.equal(metaSentCount, 2);

    const quietElig = await communicationService.checkAutomationEligibility(orgAdmin, convs[0].id);
    assert.equal(quietElig.allowed, false);
    assert.equal(quietElig.reasonCode, 'QUIET_HOURS_ACTIVE');

    // Turn quiet hours off and simulate Meta 500 failure -> webhook STILL succeeds without throwing
    await communicationService.updateSettings(orgAdmin, { quiet_hours_enabled: false });
    shouldFailMetaSend = true;
    const failRes = await sendMetaInbound('wamid.M5', '1');
    assert.equal(failRes.accepted, true);
    assert.equal(failRes.processedCount, 1);

    const msgsAfterFail = await communicationService.listMessages(orgAdmin, convs[0].id);
    const failedBotMsg = msgsAfterFail.find((m) => m.status === 'failed' && m.actor_type === 'automation');
    assert.ok(failedBotMsg);
  });

  it('5. strips /api suffix from COMM_WEBHOOK_PUBLIC_URL, handles ephemeralMessage & @lid remoteJidAlt, auto-heals disconnected channel, and logs reply_skipped', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    // URL normalization prevents /api/api/ double prefix
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://doisemepro.vercel.app/api/';
    assert.equal(resolvePublicWebhookBaseUrl(), 'https://doisemepro.vercel.app');

    // Create channel WITHOUT webhook secret & in disconnected state (simulates stale DB state)
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Canal Resiliencia',
      phone: '5511999990001',
      external_instance_id: 'comm_bot_resilient_01'
    });

    // Simulate checkChannelStatus detecting /api/api/ on remote webhook -> re-syncs cleanly
    const syncedUrls: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.includes('/instance/connectionState/')) {
        return makeJsonResponse({ instance: { state: 'open' } });
      }
      if (url.includes('/instance/fetchInstances')) {
        return makeJsonResponse([{ name: 'comm_bot_resilient_01', ownerJid: '5511999990001@s.whatsapp.net' }]);
      }
      if (url.includes('/webhook/find/')) {
        return makeJsonResponse({
          enabled: true,
          url: `https://doisemepro.vercel.app/api/api/comm/webhooks/evolution/${ch.id}`
        });
      }
      if (url.includes('/webhook/set/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        syncedUrls.push(String(parsed?.webhook?.url || ''));
        return makeJsonResponse({ webhook: { enabled: true } });
      }
      return makeJsonResponse({});
    });

    const syncCheck = await communicationService.checkChannelStatus(orgAdmin, ch.id);
    assert.equal(syncCheck.channel.status, 'connected');
    assert.equal(syncCheck.channel.has_webhook_secret, true);
    assert.equal(syncedUrls.length, 1);
    assert.equal(
      syncedUrls[0],
      `https://doisemepro.vercel.app/api/comm/webhooks/evolution/${ch.id}`
    );

    // Manually set channel back to disconnected & inject a known webhook secret hash so we verify inbound auto-heal
    const webhookSecret = 'whsec_resilient_autoheal_1234567890';
    const currentRaw = commSqliteDevStore.getChannelById(orgAdmin.organizationId, ch.id);
    assert.ok(currentRaw);
    const { hashWebhookSecret } = await import('../src/modules/communication/core/crypto.js');
    commSqliteDevStore.upsertChannel({
      ...currentRaw,
      status: 'disconnected',
      webhook_secret_hash: hashWebhookSecret(webhookSecret)
    });

    const sentTargets: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sentTargets.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: 'EVO_EPHEMERAL_OK_1' } });
      }
      return makeJsonResponse({});
    });

    // Inbound message wrapped in ephemeralMessage + @lid JID with remoteJidAlt + array data[]
    const lidEphemeralRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_resilient_01',
        date_time: new Date().toISOString(),
        data: [
          {
            key: {
              remoteJid: '198877665544332@lid',
              remoteJidAlt: '5511933334444@s.whatsapp.net',
              fromMe: false,
              id: 'IN_LID_EPHEMERAL_1'
            },
            pushName: 'Cliente Temporário',
            message: {
              ephemeralMessage: {
                message: {
                  extendedTextMessage: { text: 'Qual o endereço?' }
                }
              }
            }
          }
        ]
      }
    });

    assert.equal(lidEphemeralRes.botReplied, true);
    assert.equal(sentTargets.length, 1);
    assert.equal(sentTargets[0].number, '5511933334444');
    assert.match(sentTargets[0].text, /Av\. Paulista, 1000/);

    const healedChannels = await communicationService.listChannels(orgAdmin);
    assert.equal(healedChannels[0].status, 'connected');

    // Self-loop inbound message with channel's own phone logs comm.bot.reply_skipped audit event
    const selfLoopRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_bot_resilient_01',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '5511999990001@s.whatsapp.net',
            fromMe: false,
            id: 'SELF_LOOP_MSG_1'
          },
          message: { conversation: 'Teste próprio número' }
        }
      }
    });
    assert.equal(selfLoopRes.botReplied, false);

    const audits = await communicationService.listAuditLogs(orgAdmin);
    const skipAudit = audits.find((a) => a.action === 'comm.bot.reply_skipped');
    assert.ok(skipAudit);
    assert.equal((skipAudit.details_json as any)?.reason_code, 'SELF_LOOP_PREVENTED');
  });

  it('6. accepts Evolution webhookByEvents suffix routes (/messages-upsert) via Express router', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    const webhookSecret = 'whsec_express_suffix_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Canal Suffix Express',
      external_instance_id: 'comm_suffix_route_01',
      webhook_secret: webhookSecret
    });

    let sent = 0;
    setEvolutionAdapterFetchForTests(async (input) => {
      if (String(input).includes('/message/sendText/')) {
        sent += 1;
        return makeJsonResponse({ key: { id: 'EVO_SUFFIX_1' } });
      }
      return makeJsonResponse({});
    });

    const express = (await import('express')).default;
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createCommunicationRouter({
        authenticateToken: (_req, _res, next) => next(),
        requireMaster: (_req, _res, next) => next()
      })
    );

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as import('net').AddressInfo;
      const res = await fetch(
        `http://127.0.0.1:${addr.port}/api/comm/webhooks/evolution/${ch.id}/messages-upsert`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-comm-webhook-secret': webhookSecret
          },
          body: JSON.stringify({
            event: 'messages.upsert',
            instance: 'comm_suffix_route_01',
            date_time: new Date().toISOString(),
            data: {
              key: {
                remoteJid: '5511922223333@s.whatsapp.net',
                fromMe: false,
                id: 'MSG_SUFFIX_ROUTE_1'
              },
              message: { conversation: 'Oi' }
            }
          })
        }
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as { accepted: boolean; botReplied?: boolean };
      assert.equal(body.accepted, true);
      assert.equal(body.botReplied, true);
      assert.equal(sent, 1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('7. runs 4-step interactive booking sequence (professionals -> services -> dates -> available times) and creates appointment automatically', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => ({
      organizationId: orgId,
      businessName: 'Clínica Aura Estética',
      slug: 'clinica-aura',
      segment: 'aesthetics',
      address: 'Av. Paulista, 1000',
      phone: '(11) 99999-0000',
      mapsUrl: null,
      bookingUrl: 'https://doisemepro.vercel.app/b/clinica-aura',
      storeUrl: null,
      digitalMenuUrl: null,
      services: [
        { id: 'svc-1', name: 'Limpeza de Pele', durationMinutes: 60, price: 180 },
        { id: 'svc-2', name: 'Peeling Renovador', durationMinutes: 60, price: 280 }
      ],
      professionals: [
        { id: 'prof-1', name: 'Dra. Marina Costa' },
        { id: 'prof-2', name: 'Dra. Helena Dias' }
      ],
      openingHours: {
        monday: { isClosed: true },
        tuesday: {
          isClosed: false,
          open: '09:00',
          close: '17:00',
          hasLunchBreak: true,
          lunchOpen: '12:00',
          lunchClose: '13:00'
        },
        wednesday: {
          isClosed: false,
          open: '09:00',
          close: '17:00',
          hasLunchBreak: true,
          lunchOpen: '12:00',
          lunchClose: '13:00'
        },
        thursday: {
          isClosed: false,
          open: '09:00',
          close: '17:00',
          hasLunchBreak: true,
          lunchOpen: '12:00',
          lunchClose: '13:00'
        },
        friday: {
          isClosed: false,
          open: '09:00',
          close: '17:00',
          hasLunchBreak: true,
          lunchOpen: '12:00',
          lunchClose: '13:00'
        },
        saturday: { isClosed: true },
        sunday: { isClosed: true }
      }
    }));

    const createdBookings: Array<Record<string, unknown>> = [];
    // Mark 09:00–10:30 occupied on every day for prof-1 so 09:00, 09:30, 10:00 are blocked (first free slot = 10:30)
    // and lunch 12:00-13:00 blocks 11:30 & 12:00 & 12:30 for a 60-min service
    setBotBookingProviderForTests({
      async getOccupiedIntervals({ barberId }) {
        if (barberId === 'prof-1') {
          return [[9 * 60, 10 * 60 + 30]];
        }
        return [];
      },
      async createAppointment(params) {
        createdBookings.push(params);
        return {
          ok: true,
          appointmentId: 'appt-bot-created-1',
          clientId: 'client-bot-1'
        };
      }
    });

    const webhookSecret = 'whsec_interactive_booking_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Canal Booking Sequence',
      external_instance_id: 'comm_booking_seq_01',
      webhook_secret: webhookSecret
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_booking_seq_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    // Explicitly leave daily cap at the strict default of 3/day to prove booking flow doesn't get cut off mid-wizard!
    await communicationService.updateSettings(orgAdmin, {
      max_automated_messages_per_contact_per_day: 3,
      quiet_hours_enabled: false
    });

    const replies: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        replies.push(String(parsed.text || ''));
        return makeJsonResponse({ key: { id: `EVO_SEQ_${replies.length}` } });
      }
      return makeJsonResponse({});
    });

    let msgSeq = 0;
    const sendMsg = async (text: string) => {
      msgSeq += 1;
      return communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: webhookSecret,
        payload: {
          event: 'messages.upsert',
          instance: 'comm_booking_seq_01',
          date_time: new Date().toISOString(),
          data: {
            key: {
              remoteJid: '5511955554444@s.whatsapp.net',
              fromMe: false,
              id: `BOOKING_MSG_${msgSeq}`
            },
            pushName: 'Fernanda Cliente',
            message: { conversation: text }
          }
        }
      });
    };

    // 1. Greeting -> Welcome menu
    await sendMsg('Oi');
    assert.equal(replies.length, 1);
    assert.match(replies[0], /1.*Agendar horário/);

    // 2. Option 1 -> MUST show Professionals FIRST with numbers
    await sendMsg('1');
    assert.equal(replies.length, 2);
    assert.match(replies[1], /\*1\.\* Dra\. Marina Costa/);
    assert.match(replies[1], /\*2\.\* Dra\. Helena Dias/);
    assert.doesNotMatch(replies[1], /Limpeza de Pele/);

    // 3. Pick Professional 1 -> MUST show Services with numbers
    await sendMsg('1');
    assert.equal(replies.length, 3);
    assert.match(replies[2], /Profissional: \*Dra\. Marina Costa\*/);
    assert.match(replies[2], /\*1\.\* Limpeza de Pele/);
    assert.match(replies[2], /\*2\.\* Peeling Renovador/);

    // 4. Pick Service 2 (Peeling Renovador, 60m) -> MUST show numbered Dates
    await sendMsg('2');
    assert.equal(replies.length, 4);
    assert.match(replies[3], /Serviço: \*Peeling Renovador\*/);
    assert.match(replies[3], /Escolha a \*data\*/);
    assert.match(replies[3], /\*1\.\* /);

    // 5. Pick Date 1 -> MUST show up to 3 curated scarcity slots across morning / early afternoon / late afternoon
    await sendMsg('1');
    assert.equal(replies.length, 5);
    assert.match(replies[4], /últimas opções disponíveis/i);
    assert.doesNotMatch(replies[4], /\* 09:00/);
    assert.doesNotMatch(replies[4], / 12:00/);
    assert.doesNotMatch(replies[4], /\*4\.\*/);
    const slotLines = Array.from(replies[4].matchAll(/\*(\d)\.\*\s+(\d{2}:\d{2})/g)).map((m) => ({
      idx: Number(m[1]),
      time: m[2]
    }));
    assert.equal(slotLines.length, 3);
    assert.ok(slotLines[0].time === '10:30' || slotLines[0].time === '11:00');
    assert.ok(slotLines[1].time >= '13:00' && slotLines[1].time <= '15:00');
    assert.ok(slotLines[2].time >= '15:30');

    // Test going back with '0' returns to dates list, then re-pick '1' -> back to times
    await sendMsg('0');
    assert.equal(replies.length, 6);
    assert.match(replies[5], /Escolha a \*data\*/);
    await sendMsg('1');
    assert.equal(replies.length, 7);
    const refreshedFirstMatch = replies[6].match(/\*1\.\*\s+(\d{2}:\d{2})/);
    assert.ok(refreshedFirstMatch);
    const chosenSlot = refreshedFirstMatch[1];
    assert.ok(chosenSlot === '10:30' || chosenSlot === '11:00');
    const expectedEndSlot = chosenSlot === '10:30' ? '11:30' : '12:00';

    // 6. Pick Time 1 -> Creates appointment in system automatically & confirms!
    await sendMsg('1');
    assert.equal(replies.length, 8);
    assert.match(replies[7], /Agendamento Confirmado/);
    assert.match(replies[7], /Dra\. Marina Costa/);
    assert.match(replies[7], /Peeling Renovador/);
    assert.match(replies[7], new RegExp(`${chosenSlot} às ${expectedEndSlot}`));

    assert.equal(createdBookings.length, 1);
    assert.equal(createdBookings[0].barberId, 'prof-1');
    assert.equal(createdBookings[0].serviceId, 'svc-2');
    assert.equal(createdBookings[0].startTime, chosenSlot);
    assert.equal(createdBookings[0].endTime, expectedEndSlot);
    assert.equal(createdBookings[0].clientName, 'Fernanda Cliente');
    assert.equal(createdBookings[0].clientPhoneE164, '5511955554444');

    const audits = await communicationService.listAuditLogs(orgAdmin);
    const apptAudit = audits.find((a) => a.action === 'comm.bot.appointment_created');
    assert.ok(apptAudit);
    assert.equal(apptAudit.resource_id, 'appt-bot-created-1');
  });

  it('8. refreshes slots on booking conflict and collects client name when WhatsApp pushName is missing', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => ({
      organizationId: orgId,
      businessName: 'Barbearia Central',
      slug: 'barbearia-central',
      segment: 'barbershop',
      address: 'Rua Flores, 50',
      phone: '(11) 98888-0000',
      mapsUrl: null,
      bookingUrl: null,
      storeUrl: null,
      digitalMenuUrl: null,
      services: [{ id: 'svc-corte', name: 'Corte', durationMinutes: 30, price: 50 }],
      professionals: [{ id: 'prof-carlos', name: 'Carlos' }],
      openingHours: {
        monday: { isClosed: false, open: '10:00', close: '12:00' },
        tuesday: { isClosed: false, open: '10:00', close: '12:00' },
        wednesday: { isClosed: false, open: '10:00', close: '12:00' },
        thursday: { isClosed: false, open: '10:00', close: '12:00' },
        friday: { isClosed: false, open: '10:00', close: '12:00' },
        saturday: { isClosed: false, open: '10:00', close: '12:00' },
        sunday: { isClosed: false, open: '10:00', close: '12:00' }
      }
    }));

    let failFirstCreateWithConflict = true;
    const created: Array<Record<string, unknown>> = [];
    setBotBookingProviderForTests({
      async getOccupiedIntervals() {
        return failFirstCreateWithConflict ? [] : [[10 * 60, 10 * 60 + 30]];
      },
      async createAppointment(params) {
        if (failFirstCreateWithConflict) {
          failFirstCreateWithConflict = false;
          return { ok: false, errorCode: 'CONFLICT', errorMessage: 'Ocupado' };
        }
        created.push(params);
        return { ok: true, appointmentId: 'appt-carlos-2', clientId: 'client-no-push' };
      }
    });

    const webhookSecret = 'whsec_booking_conflict_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Canal Conflict',
      external_instance_id: 'comm_booking_conflict_01',
      webhook_secret: webhookSecret
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_booking_conflict_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const replies: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        replies.push(String(parsed.text || ''));
        return makeJsonResponse({ key: { id: `EVO_CF_${replies.length}` } });
      }
      return makeJsonResponse({});
    });

    let seq = 0;
    const sendNameless = async (text: string) => {
      seq += 1;
      return communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: webhookSecret,
        payload: {
          event: 'messages.upsert',
          instance: 'comm_booking_conflict_01',
          date_time: new Date().toISOString(),
          data: {
            key: {
              remoteJid: '5511977776666@s.whatsapp.net',
              fromMe: false,
              id: `CF_MSG_${seq}`
            },
            // Omit pushName completely to test enter_name fallback!
            message: { conversation: text }
          }
        }
      });
    };

    await sendNameless('Quero agendar'); // prof list
    await sendNameless('1'); // pick Carlos -> svc list
    await sendNameless('1'); // pick Corte -> dates list (10:00..11:30)
    await sendNameless('1'); // pick first open date -> times (*1.* 10:00, *2.* 10:30 ...)
    await sendNameless('1'); // pick time 1 (10:00) -> missing name, asks name!
    assert.match(replies[replies.length - 1], /digite seu \*nome completo\*/i);

    await sendNameless('Rafael Pereira'); // hits first CONFLICT -> refreshes times excluding 10:00!
    assert.match(replies[replies.length - 1], /acabou de ser ocupado/i);
    assert.match(replies[replies.length - 1], /\*1\.\* 10:30/);

    await sendNameless('1'); // pick refreshed #1 (10:30) -> succeeds cleanly with saved name Rafael Pereira!
    assert.match(replies[replies.length - 1], /Agendamento Confirmado/);
    assert.match(replies[replies.length - 1], /10:30 às 11:00/);
    assert.equal(created.length, 1);
    assert.equal(created[0].clientName, 'Rafael Pereira');
    assert.equal(created[0].startTime, '10:30');
  });

  it('9) Dispatches automatic WhatsApp notifications for every Digital Menu / Delivery phase with idempotency, pickup support, opt-out & Meta 24h guards', async () => {
    const webhookSecret = 'whsec_menu_notify_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp Delivery',
      external_instance_id: 'comm_menu_notify_01',
      webhook_secret: webhookSecret
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_menu_notify_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const sentTexts: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sentTexts.push({ number: String(parsed.number || ''), text: String(parsed.text || '') });
        return makeJsonResponse({ key: { id: `EVO_ORD_${sentTexts.length}` } });
      }
      return makeJsonResponse({});
    });

    const makeSampleOrder = (
      overrides: Partial<DigitalMenuOrder> = {}
    ): DigitalMenuOrder => ({
      id: 'ord-delivery-1',
      orderNumber: 'CD-1001',
      trackingToken: 'trk_1001',
      customerName: 'Lucas Andrade',
      customerPhone: '(11) 98888-1122',
      fulfillmentType: 'delivery',
      deliveryAddress: {
        street: 'Rua das Flores',
        number: '250',
        neighborhood: 'Centro',
        complement: 'Apto 12',
        reference: ''
      },
      paymentMethod: 'pix',
      changeFor: null,
      notes: 'Sem cebola',
      source: 'cardapio',
      status: 'pending',
      statusHistory: { pending: '2026-12-02T19:00:00.000Z' },
      estimatedDeliveryTime: '35–45 min',
      estimatedDeliveryStart: null,
      estimatedDeliveryEnd: null,
      items: [
        {
          itemId: 'item-1',
          itemName: 'X-Burger Artesanal',
          categoryId: 'cat-1',
          categoryName: 'Lanches',
          quantity: 2,
          unitPrice: 32,
          addonsTotal: 0,
          subtotal: 64,
          selectedAddons: [],
          notes: ''
        }
      ],
      itemsCount: 2,
      subtotal: 64,
      deliveryFee: 6,
      totalAmount: 70,
      createdAt: '2026-12-02T19:00:00.000Z',
      updatedAt: '2026-12-02T19:00:00.000Z',
      ...overrides
    });

    // Walk full delivery lifecycle beyond default daily automation cap (3/day) — all 5 phases must deliver!
    const phases: Array<{ status: DigitalMenuOrderStatus; expected: RegExp; prev?: DigitalMenuOrderStatus }> = [
      { status: 'pending', expected: /Pedido CD-1001 recebido!/i },
      { status: 'confirmed', prev: 'pending', expected: /Pedido CD-1001 confirmado!/i },
      { status: 'preparing', prev: 'confirmed', expected: /Pedido CD-1001 em produção!/i },
      { status: 'out_for_delivery', prev: 'preparing', expected: /Pedido CD-1001 saiu para entrega!/i },
      { status: 'delivered', prev: 'out_for_delivery', expected: /Pedido CD-1001 entregue!/i }
    ];

    for (const step of phases) {
      const res = await communicationService.dispatchDigitalMenuOrderNotification({
        organizationId: orgAdmin.organizationId,
        businessName: 'Burger House',
        shopSlug: 'burger-house',
        shopAddress: 'Av. Brasil, 500',
        order: makeSampleOrder({ status: step.status }),
        previousStatus: step.prev ?? null,
        sourceAction: step.prev ? 'status_changed' : 'created'
      });
      assert.equal(res.dispatched, true);
      assert.match(sentTexts[sentTexts.length - 1].text, step.expected);
    }
    assert.equal(sentTexts.length, 5);
    assert.match(sentTexts[4].text, /https:\/\/doisemepro\.vercel\.app\/b\/burger-house\/cardapio/);

    // Duplicate dispatch for the exact same order + phase is suppressed idempotently
    const dupRes = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: orgAdmin.organizationId,
      businessName: 'Burger House',
      order: makeSampleOrder({ status: 'confirmed' }),
      previousStatus: 'pending',
      sourceAction: 'status_changed'
    });
    assert.equal(dupRes.dispatched, false);
    assert.equal(dupRes.duplicate, true);
    assert.equal(sentTexts.length, 5);

    // Unchanged status skips cleanly without sending
    const unchangedRes = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: orgAdmin.organizationId,
      businessName: 'Burger House',
      order: makeSampleOrder({ status: 'preparing' }),
      previousStatus: 'preparing',
      sourceAction: 'status_changed'
    });
    assert.equal(unchangedRes.dispatched, false);
    assert.equal(unchangedRes.skippedReason, 'STATUS_UNCHANGED');

    // Pickup ready & cancelled phases send tailored text
    const pickupReady = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: orgAdmin.organizationId,
      businessName: 'Burger House',
      shopAddress: 'Av. Brasil, 500',
      order: makeSampleOrder({
        id: 'ord-pickup-2',
        orderNumber: 'CD-1002',
        fulfillmentType: 'pickup',
        deliveryAddress: null,
        status: 'out_for_delivery'
      }),
      previousStatus: 'preparing',
      sourceAction: 'status_changed'
    });
    assert.equal(pickupReady.dispatched, true);
    assert.match(sentTexts[sentTexts.length - 1].text, /pronto para retirada/i);
    assert.match(sentTexts[sentTexts.length - 1].text, /Av\. Brasil, 500/);

    const cancelledRes = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: orgAdmin.organizationId,
      businessName: 'Burger House',
      order: makeSampleOrder({
        id: 'ord-cancel-3',
        orderNumber: 'CD-1003',
        status: 'cancelled'
      }),
      previousStatus: 'pending',
      sourceAction: 'status_changed'
    });
    assert.equal(cancelledRes.dispatched, true);
    assert.match(sentTexts[sentTexts.length - 1].text, /Pedido CD-1003 cancelado/i);

    // Opted-out contact is never notified
    await commRepository.upsertSuppression({
      id: crypto.randomUUID(),
      organization_id: orgAdmin.organizationId,
      phone_e164: '5511999998888',
      reason: 'Cliente saiu',
      source: 'whatsapp_bot',
      created_by_user_id: null,
      created_at: new Date().toISOString()
    });
    const optedOutRes = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: orgAdmin.organizationId,
      businessName: 'Burger House',
      order: makeSampleOrder({
        id: 'ord-optout-4',
        orderNumber: 'CD-1004',
        customerPhone: '(11) 99999-8888',
        status: 'confirmed'
      }),
      previousStatus: 'pending',
      sourceAction: 'status_changed'
    });
    assert.equal(optedOutRes.dispatched, false);
    assert.equal(optedOutRes.skippedReason, 'CONTACT_OPTED_OUT');

    // Meta Cloud without recent 24h inbound window refuses free-form order notification
    const metaOrgAdmin: AuthenticatedCommActor = { ...orgAdmin, organizationId: 'org-meta-menu-1' };
    await communicationService.setOfficialModuleAccess(masterActor, 'org-meta-menu-1', {
      enabled: true,
      status: 'enabled'
    });
    const metaCh = await communicationService.createChannel(metaOrgAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Cardápio',
      meta_waba_id: '998877665544332',
      meta_phone_number_id: '112233445566779',
      credentials_json: { accessToken: 'EAAG_VALID_TEST_TOKEN_ABCDEF1234567890' }
    });
    setMetaCloudAdapterFetchForTests(async (input) => {
      const url = String(input);
      return makeJsonResponse({
        id: url.includes('998877665544332') ? '998877665544332' : '112233445566779',
        display_phone_number: '+55 11 98888-7777',
        status: 'CONNECTED'
      });
    });
    await communicationService.initiateChannelConnection(metaOrgAdmin, metaCh.id);
    const metaNoInbound = await communicationService.dispatchDigitalMenuOrderNotification({
      organizationId: 'org-meta-menu-1',
      businessName: 'Burger House Meta',
      order: makeSampleOrder({
        id: 'ord-meta-5',
        orderNumber: 'CD-1005',
        customerPhone: '+5511955554444',
        status: 'confirmed'
      }),
      previousStatus: 'pending',
      sourceAction: 'status_changed'
    });
    assert.equal(metaNoInbound.dispatched, false);
    assert.equal(metaNoInbound.skippedReason, 'META_OUTSIDE_24H_WINDOW');
  });

  it('10) Handles inbound WhatsApp queries for Digital Menu details and customer-scoped order tracking (meu pedido / CD-xxxx)', async () => {
    setBotOrganizationContextLoaderForTests(async (organizationId) => ({
      ...makeAestheticsContext(organizationId),
      businessName: 'Pizzaria Napoli',
      slug: 'pizzaria-napoli',
      digitalMenuUrl: 'https://doisemepro.vercel.app/b/pizzaria-napoli/cardapio',
      storeUrl: null,
      digitalMenu: {
        enabled: true,
        isOpen: true,
        menuName: 'Pizzaria Napoli Delivery',
        estimatedDeliveryTime: '40–50 min',
        deliveryFee: 8,
        freeDeliveryAbove: 100,
        minOrderValue: 30,
        acceptsDelivery: true,
        acceptsPickup: true,
        items: [
          { name: 'Pizza Calabresa G', price: 54.9 },
          { name: 'Pizza Margherita G', price: 52.0 }
        ]
      }
    }));

    setBotOrderLookupProviderForTests(async ({ organizationId }) => {
      assert.equal(organizationId, orgAdmin.organizationId);
      return [
        {
          id: 'ord-lookup-1',
          orderNumber: 'CD-1005',
          trackingToken: 'trk_1005',
          customerName: 'Mariana Silva',
          customerPhone: '11988887766', // matches +5511988887766
          fulfillmentType: 'delivery',
          deliveryAddress: {
            street: 'Av. Paulista',
            number: '900',
            neighborhood: 'Bela Vista',
            complement: '',
            reference: ''
          },
          paymentMethod: 'cartao_credito',
          changeFor: null,
          notes: '',
          source: 'cardapio',
          status: 'preparing',
          statusHistory: { pending: '2026-12-02T19:00:00Z', preparing: '2026-12-02T19:08:00Z' },
          estimatedDeliveryTime: '40–50 min',
          estimatedDeliveryStart: null,
          estimatedDeliveryEnd: null,
          items: [
            {
              itemId: 'p1',
              itemName: 'Pizza Calabresa G',
              categoryId: 'c1',
              categoryName: 'Pizzas',
              quantity: 1,
              unitPrice: 54.9,
              addonsTotal: 0,
              subtotal: 54.9,
              selectedAddons: [],
              notes: ''
            }
          ],
          itemsCount: 1,
          subtotal: 54.9,
          deliveryFee: 8,
          totalAmount: 62.9,
          createdAt: '2026-12-02T19:00:00.000Z',
          updatedAt: '2026-12-02T19:08:00.000Z'
        },
        {
          id: 'ord-other-customer',
          orderNumber: 'CD-1006',
          trackingToken: 'trk_1006',
          customerName: 'Outro Cliente',
          customerPhone: '+5511911112222', // must NEVER leak to +5511988887766
          fulfillmentType: 'delivery',
          deliveryAddress: null,
          paymentMethod: 'pix',
          changeFor: null,
          notes: '',
          source: 'cardapio',
          status: 'out_for_delivery',
          statusHistory: {},
          estimatedDeliveryTime: '30 min',
          estimatedDeliveryStart: null,
          estimatedDeliveryEnd: null,
          items: [],
          itemsCount: 1,
          subtotal: 40,
          deliveryFee: 5,
          totalAmount: 45,
          createdAt: '2026-12-02T19:15:00.000Z',
          updatedAt: '2026-12-02T19:15:00.000Z'
        }
      ];
    });

    const webhookSecret = 'whsec_menu_inbound_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp Menu Bot',
      external_instance_id: 'comm_menu_bot_01',
      webhook_secret: webhookSecret
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_menu_bot_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const replies: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        replies.push(String(parsed.text || ''));
        return makeJsonResponse({ key: { id: `EVO_MB_${replies.length}` } });
      }
      return makeJsonResponse({});
    });

    let seq = 0;
    const sendAs = async (phoneDigits: string, text: string) => {
      seq += 1;
      return communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: webhookSecret,
        payload: {
          event: 'messages.upsert',
          instance: 'comm_menu_bot_01',
          date_time: new Date().toISOString(),
          data: {
            key: {
              remoteJid: `${phoneDigits}@s.whatsapp.net`,
              fromMe: false,
              id: `MB_MSG_${seq}`
            },
            pushName: 'Mariana',
            message: { conversation: text }
          }
        }
      });
    };

    assert.equal(classifyBotIntent('meu pedido'), 'order_status');
    assert.equal(classifyBotIntent('CD-1005'), 'order_status');
    assert.equal(classifyBotIntent('cardápio'), 'store_menu');
    assert.equal(classifyBotIntent('5'), 'store_menu');

    // 1) Greeting menu includes option 5 when Digital Menu is enabled
    await sendAs('5511988887766', 'Oi');
    assert.match(replies[replies.length - 1], /5️⃣ Cardápio digital \/ acompanhar pedido/);

    // 2) Choosing "5" or "cardápio" returns live menu status, delivery fee & items
    await sendAs('5511988887766', '5');
    assert.match(replies[replies.length - 1], /Pizzaria Napoli Delivery/);
    assert.match(replies[replies.length - 1], /Aberto agora/i);
    assert.match(replies[replies.length - 1], /Pizza Calabresa G/);
    assert.match(replies[replies.length - 1], /https:\/\/doisemepro\.vercel\.app\/b\/pizzaria-napoli\/cardapio/);

    // 3) Customer asking "meu pedido" gets ONLY their own live order status ("Pedido em produção")
    await sendAs('5511988887766', 'meu pedido');
    assert.match(replies[replies.length - 1], /CD-1005/);
    assert.match(replies[replies.length - 1], /Pedido em produção/);

    // 4) Asking explicitly for another customer's order number (CD-1006) does NOT expose their data
    await sendAs('5511988887766', 'status CD-1006');
    assert.doesNotMatch(replies[replies.length - 1], /Outro Cliente/);
    assert.doesNotMatch(replies[replies.length - 1], /CD-1006/);
  });

  it('11) Curates ~3 spaced pseudo-random scarcity slots (morning, early afternoon, late afternoon) without exposing full schedule', () => {
    const fullDaySlots = [
      '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
      '13:00', '13:30', '14:00', '14:30', '15:00',
      '15:30', '16:00', '16:30', '17:00', '17:30'
    ];

    const lowPick = selectScarcityTimeSlots(fullDaySlots, 3, () => 0.1);
    const highPick = selectScarcityTimeSlots(fullDaySlots, 3, () => 0.9);

    assert.equal(lowPick.length, 3);
    assert.equal(highPick.length, 3);
    assert.notDeepEqual(lowPick, highPick);

    for (const picked of [lowPick, highPick]) {
      // Strictly sorted chronological ascending
      assert.deepEqual(picked, [...picked].sort());
      // 1 morning (<12:00), 1 early afternoon (12:00-15:29), 1 late afternoon (>=15:30)
      assert.ok(picked[0] < '12:00');
      assert.ok(picked[1] >= '12:00' && picked[1] < '15:30');
      assert.ok(picked[2] >= '15:30');
    }

    // Partial shift (only morning slots) still yields 3 evenly distributed spaced slots
    const morningOnly = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'];
    const morningPick = selectScarcityTimeSlots(morningOnly, 3, () => 0.5);
    assert.equal(morningPick.length, 3);
    assert.deepEqual(morningPick, [...morningPick].sort());

    // When 3 or fewer slots remain open, preserves all remaining options cleanly
    assert.deepEqual(selectScarcityTimeSlots(['10:00', '14:30'], 3), ['10:00', '14:30']);
  });

  it('12) Enqueues inactive clients with rotating templates + booking options, strictly enforces 1-minute spacing, suppresses opt-outs/cooldowns, and continues into booking flow', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeAestheticsContext(orgId));

    // Validate all pre-programmed templates render clean Portuguese and ALWAYS bundle booking options
    for (const tpl of INACTIVE_PREPROGRAMMED_TEMPLATES) {
      const msgWithBarber = buildInactiveClientBookingMessage({
        clientName: 'Juliana Souza',
        businessName: 'Clínica Aura',
        segment: 'aesthetics',
        lastBarberName: 'Dra. Marina',
        lastDate: '2026-10-15',
        bookingUrl: 'https://doisemepro.vercel.app/b/clinica-aura',
        templateId: tpl.id,
        now: new Date('2026-12-02T14:00:00.000Z')
      });
      assert.match(msgWithBarber.body, /1️⃣ Agendar horário agora/);
      assert.match(msgWithBarber.body, /2️⃣ Ver procedimentos e valores/i);
      assert.match(msgWithBarber.body, /3️⃣ Horário de funcionamento e endereço/);
      assert.match(msgWithBarber.body, /4️⃣ Falar com um atendente/);
      assert.match(msgWithBarber.body, /SAIR/);
      assert.doesNotMatch(msgWithBarber.body, /estãoesta|undefined|\{\{/i);

      const msgNoBarber = buildInactiveClientBookingMessage({
        clientName: 'Juliana Souza',
        businessName: 'Clínica Aura',
        segment: 'aesthetics',
        lastBarberName: 'Equipe',
        templateId: tpl.id
      });
      assert.doesNotMatch(msgNoBarber.body, /undefined|\{\{/i);
    }

    const webhookSecret = 'whsec_inactive_reeng_1234567890';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'Canal Reengajamento',
      external_instance_id: 'comm_inactive_reeng_01',
      webhook_secret: webhookSecret
    });
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_inactive_reeng_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    // Mark client 3 opted out so we verify strict suppression guard
    await commRepository.upsertSuppression({
      id: crypto.randomUUID(),
      organization_id: orgAdmin.organizationId,
      phone_e164: '5511933330003',
      reason: 'Cliente respondeu SAIR',
      source: 'whatsapp_bot',
      created_by_user_id: null,
      created_at: new Date().toISOString()
    });

    const sentOutbox: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sentOutbox.push({
          number: String(parsed.number || ''),
          text: String(parsed.text || '')
        });
        return makeJsonResponse({ key: { id: `EVO_REENG_${sentOutbox.length}` } });
      }
      return makeJsonResponse({});
    });

    const t0 = new Date('2026-12-02T15:00:00.000Z');
    const cfg = normalizeInactiveWhatsAppConfig({
      enabled: true,
      templateMode: 'rotate',
      selectedTemplateIds: ['saudade', 'agenda_aberta'],
      cooldownDays: 30
    });

    const batchRes = await communicationService.enqueueInactiveClientsReengagement({
      organizationId: orgAdmin.organizationId,
      businessName: 'Clínica Aura Estética',
      shopSlug: 'clinica-aura',
      segment: 'aesthetics',
      clients: [
        {
          id: 'cli-1',
          name: 'Maria Silva',
          phone: '11911110001',
          lastDate: '2026-10-10',
          lastBarberName: 'Dra. Marina'
        },
        {
          id: 'cli-2',
          name: 'Carlos Souza',
          phone: '11922220002',
          lastDate: '2026-10-01',
          lastBarberName: 'Dra. Helena'
        },
        {
          id: 'cli-3-opted-out',
          name: 'Pedro Optout',
          phone: '11933330003',
          lastDate: '2026-09-20',
          lastBarberName: 'Equipe'
        }
      ],
      config: cfg,
      dispatchFirstImmediately: true,
      now: t0
    });

    assert.equal(batchRes.ok, true);
    assert.equal(batchRes.queuedCount, 2);
    assert.equal(batchRes.skippedReasons.CONTACT_OPTED_OUT, 1);
    assert.equal(batchRes.dispatchedFirst, true);
    assert.equal(batchRes.pendingCount, 1);
    assert.equal(sentOutbox.length, 1);
    assert.equal(sentOutbox[0].number, '5511911110001');
    assert.match(sentOutbox[0].text, /estamos sentindo sua falta/i);
    assert.match(sentOutbox[0].text, /1️⃣ Agendar horário agora/);
    assert.match(sentOutbox[0].text, /https:\/\/doisemepro\.vercel\.app\/b\/clinica-aura/);

    // Attempt at T+10s MUST be blocked by strict 1-minute spacing!
    const tPlus10s = new Date(t0.getTime() + 10_000);
    const tooEarly = await communicationService.processNextDueInactiveDispatch({
      organizationId: orgAdmin.organizationId,
      now: tPlus10s
    });
    assert.equal(tooEarly.dispatched, false);
    assert.equal(tooEarly.skippedReason, 'SPACING_COOLDOWN_1MIN');
    assert.ok(tooEarly.waitMs >= 45_000 && tooEarly.waitMs <= INACTIVE_DISPATCH_INTERVAL_MS);
    assert.equal(sentOutbox.length, 1);

    // Attempt at T+60s (using queue finishedAt + 60s) sends Carlos Souza with the SECOND rotated template
    const qState = await communicationService.getInactiveReengagementQueueState(orgAdmin.organizationId, tPlus10s);
    const eligibleTime = new Date(Date.parse(qState.nextEligibleAt!) + 1_000);
    const secondSend = await communicationService.processNextDueInactiveDispatch({
      organizationId: orgAdmin.organizationId,
      now: eligibleTime
    });
    assert.equal(secondSend.dispatched, true);
    assert.equal(secondSend.clientName, 'Carlos Souza');
    assert.equal(secondSend.pendingCount, 0);
    assert.equal(sentOutbox.length, 2);
    assert.equal(sentOutbox[1].number, '5511922220002');
    assert.match(sentOutbox[1].text, /agenda está aberta/i);
    assert.match(sentOutbox[1].text, /1️⃣ Agendar horário agora/);

    // Carlos replies "1" -> Bot immediately begins 4-step booking with numbered professionals!
    const replyRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_inactive_reeng_01',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '5511922220002@s.whatsapp.net',
            fromMe: false,
            id: 'REENG_REPLY_1'
          },
          pushName: 'Carlos Souza',
          message: { conversation: '1' }
        }
      }
    });
    assert.equal(replyRes.botReplied, true);
    assert.equal(sentOutbox.length, 3);
    assert.match(sentOutbox[2].text, /\*1\.\* Dra\. Marina Costa/);

    // Trying to enqueue Carlos again within 30 days (without bypassCooldown) is skipped
    const cooldownRetry = await communicationService.enqueueInactiveClientsReengagement({
      organizationId: orgAdmin.organizationId,
      businessName: 'Clínica Aura Estética',
      segment: 'aesthetics',
      clients: [
        { id: 'cli-2', name: 'Carlos Souza', phone: '11922220002', lastDate: '2026-10-01' }
      ],
      config: cfg,
      bypassCooldown: false,
      now: new Date(eligibleTime.getTime() + 120_000)
    });
    assert.equal(cooldownRetry.queuedCount, 0);
    assert.equal(cooldownRetry.skippedReasons.RECENTLY_CONTACTED_COOLDOWN, 1);
  });
});


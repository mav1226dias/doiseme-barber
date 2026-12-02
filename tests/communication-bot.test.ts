import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import {
  classifyBotIntent,
  getStartOfLocalDayIso,
  isWithinQuietHours,
  setBotBookingProviderForTests,
  setBotOrganizationContextLoaderForTests,
  type BotOrganizationContext
} from '../src/modules/communication/core/botEngine.js';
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
    bookingUrl: 'https://doisemepro.vercel.app/clinica-aura',
    storeUrl: 'https://doisemepro.vercel.app/clinica-aura/loja',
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
    commSqliteDevStore.resetForTests(':memory:');
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
    setMetaCloudAdapterFetchForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    setBotBookingProviderForTests(null);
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
    assert.match(sentPayloads[0].text, /https:\/\/doisemepro\.vercel\.app\/clinica-aura/);
    assert.match(sentPayloads[0].text, /clinica-aura\/loja/);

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
      bookingUrl: 'https://doisemepro.vercel.app/clinica-aura',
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

    // 5. Pick Date 1 -> MUST show numbered Available Times on that day (10:30 first, lunch 11:30..12:30 excluded)
    await sendMsg('1');
    assert.equal(replies.length, 5);
    assert.match(replies[4], /Escolha o \*horário disponível\*/);
    assert.doesNotMatch(replies[4], /\* 09:00/);
    assert.doesNotMatch(replies[4], / 12:00/);
    assert.match(replies[4], /\*1\.\* 10:30/);

    // Test going back with '0' returns to dates list, then re-pick '1' -> back to times
    await sendMsg('0');
    assert.equal(replies.length, 6);
    assert.match(replies[5], /Escolha a \*data\*/);
    await sendMsg('1');
    assert.equal(replies.length, 7);
    assert.match(replies[6], /\*1\.\* 10:30/);

    // 6. Pick Time 1 (10:30) -> Creates appointment in system automatically & confirms!
    await sendMsg('1');
    assert.equal(replies.length, 8);
    assert.match(replies[7], /Agendamento Confirmado/);
    assert.match(replies[7], /Dra\. Marina Costa/);
    assert.match(replies[7], /Peeling Renovador/);
    assert.match(replies[7], /10:30 às 11:30/);

    assert.equal(createdBookings.length, 1);
    assert.equal(createdBookings[0].barberId, 'prof-1');
    assert.equal(createdBookings[0].serviceId, 'svc-2');
    assert.equal(createdBookings[0].startTime, '10:30');
    assert.equal(createdBookings[0].endTime, '11:30');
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
});

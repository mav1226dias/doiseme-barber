import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import { masterProspectingService } from '../src/modules/communication/core/masterProspectingService.js';
import {
  hasServerGeminiApiKey,
  resolveServerGeminiApiKey,
  setMasterProspectingAiGeneratorForTests,
  type ProspectAiTurnInput
} from '../src/modules/communication/core/masterProspectingAi.js';
import { setBotOrganizationContextLoaderForTests } from '../src/modules/communication/core/botEngine.js';
import { setEvolutionAdapterFetchForTests } from '../src/modules/communication/adapters/evolutionAdapter.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

const b2bCommercialAdmin: AuthenticatedCommActor = {
  userId: 'user-commercial-admin',
  organizationId: 'org-doiseme-comercial',
  role: 'admin',
  email: 'comercial@doiseme.com'
};

const regularTenantAdmin: AuthenticatedCommActor = {
  userId: 'user-tenant-admin',
  organizationId: 'org-barbearia-cliente',
  role: 'admin',
  email: 'dono@cliente.com'
};

const SAVED_ENV_KEYS = [
  'NODE_ENV',
  'COMM_STORAGE_MODE',
  'COMM_ENCRYPTION_KEY',
  'EVOLUTION_API_URL',
  'EVOLUTION_API_KEY',
  'COMM_WEBHOOK_PUBLIC_URL',
  'GEMINI_API_KEY'
] as const;

let savedEnv: Record<string, string | undefined> = {};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

async function setupConnectedEvolutionChannel(
  actor: AuthenticatedCommActor,
  opts: { instance: string; phone: string; secret: string }
) {
  const ch = await communicationService.createChannel(actor, {
    provider: 'evolution',
    display_name: `WhatsApp ${opts.instance}`,
    phone: opts.phone,
    external_instance_id: opts.instance,
    webhook_secret: opts.secret
  });
  await communicationService.acceptEvolutionRisk(actor, ch.id, true);
  await communicationService.processEvolutionWebhook({
    channelId: ch.id,
    incomingSecret: opts.secret,
    payload: {
      event: 'connection.update',
      instance: opts.instance,
      date_time: new Date().toISOString(),
      data: { state: 'open' }
    }
  });
  return ch;
}

describe('Master B2B Prospecting AI — RBAC, Manus Ingest, Cadence, Pre-AI Opt-out & Owner Handoff', () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of SAVED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    process.env.NODE_ENV = 'test';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'master-prospecting-test-encryption-key-32';
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-evo-b2b-key-123456';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://doisemepro.vercel.app';
    delete process.env.GEMINI_API_KEY;

    setEvolutionAdapterFetchForTests(null);
    setMasterProspectingAiGeneratorForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    commSqliteDevStore.resetForTests(':memory:');
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
    setMasterProspectingAiGeneratorForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    for (const key of SAVED_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('1. enforces Master-only RBAC on /admin/master/prospecting/* and fail-closed SHA-256 token on Manus webhook', async () => {
    let activeUser: { id: string; barbershopId: string; role: string; email: string } | null = null;
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createCommunicationRouter({
        authenticateToken: (req, res, next) => {
          if (!activeUser) {
            res.status(401).json({ error: 'Token ausente.' });
            return;
          }
          (req as any).user = activeUser;
          next();
        },
        requireMaster: (req, res, next) => {
          if ((req as any).user?.role !== 'master') {
            res.status(403).json({ error: 'Acesso restrito ao master.' });
            return;
          }
          next();
        }
      })
    );

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as import('net').AddressInfo;
      const base = `http://127.0.0.1:${addr.port}/api`;

      // Unauthenticated caller -> 401
      const unauthState = await fetch(`${base}/admin/master/prospecting/state`);
      assert.equal(unauthState.status, 401);

      // Admin and barber -> 403
      activeUser = { id: 'u-admin', barbershopId: 'org-a', role: 'admin', email: 'a@a.com' };
      const adminState = await fetch(`${base}/admin/master/prospecting/state`);
      assert.equal(adminState.status, 403);

      activeUser = { id: 'u-barber', barbershopId: 'org-a', role: 'barber', email: 'b@b.com' };
      const barberConfig = await fetch(`${base}/admin/master/prospecting/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, organizationId: 'org-a' })
      });
      assert.equal(barberConfig.status, 403);

      // Manus webhook before token rotation -> 401 fail-closed
      const unauthIngest = await fetch(`${base}/comm/webhooks/b2b-prospecting/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-prospecting-token': 'invalid_token_value' },
        body: JSON.stringify({ businessName: 'Barbearia Alpha', phone: '11999998888' })
      });
      assert.equal(unauthIngest.status, 401);

      // Master accesses state & rotates Manus token
      activeUser = { id: 'u-master', barbershopId: 'org-master', role: 'master', email: 'm@m.com' };
      const masterStateRes = await fetch(`${base}/admin/master/prospecting/state`);
      assert.equal(masterStateRes.status, 200);
      const initialState = (await masterStateRes.json()) as any;
      assert.equal(initialState.config.hasIngestToken, false);
      assert.equal(initialState.config.ingestTokenHash, undefined);
      assert.equal(initialState.config.geminiServerConfigured, false);

      const rotateRes = await fetch(`${base}/admin/master/prospecting/ingest-token/rotate`, {
        method: 'POST'
      });
      assert.equal(rotateRes.status, 200);
      const rotated = (await rotateRes.json()) as { token: string; config: any };
      assert.ok(rotated.token.startsWith('dsm_b2b_'));
      assert.equal(rotated.config.hasIngestToken, true);
      assert.equal(rotated.config.ingestTokenHash, undefined);

      // Wrong token still rejected with 401
      const wrongTokenIngest = await fetch(`${base}/comm/webhooks/b2b-prospecting/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-prospecting-token': `${rotated.token}_bad` },
        body: JSON.stringify({ businessName: 'Barbearia Alpha', phone: '11999998888' })
      });
      assert.equal(wrongTokenIngest.status, 401);

      // Valid token ingests leads and deduplicates Brazilian 9th-digit phone variants
      const validIngest = await fetch(`${base}/comm/webhooks/b2b-prospecting/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-prospecting-token': rotated.token },
        body: JSON.stringify({
          leads: [
            { businessName: 'Barbearia Viking', phone: '(41) 99888-7766', city: 'Curitiba', neighborhood: 'Batel' },
            { businessName: 'Barbearia Viking Duplicada', phone: '554198887766', city: 'Curitiba' },
            { businessName: 'Barbearia Sem Telefone', phone: '123' }
          ]
        })
      });
      assert.equal(validIngest.status, 200);
      const ingestJson = (await validIngest.json()) as any;
      assert.equal(ingestJson.accepted, true);
      assert.equal(ingestJson.addedCount, 1);
      assert.equal(ingestJson.duplicateCount, 1);
      assert.equal(ingestJson.invalidCount, 1);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('2. dispatches 1st outreach without calling Gemini and respects daily cap & cooldown', async () => {
    let aiCalls = 0;
    setMasterProspectingAiGeneratorForTests(async () => {
      aiCalls += 1;
      return {
        reply: 'Não deveria rodar',
        stage: 'qualifying',
        handoffToOwner: false,
        summaryForOwner: '',
        discoveredContactName: null
      };
    });

    await setupConnectedEvolutionChannel(b2bCommercialAdmin, {
      instance: 'comm_b2b_outreach_01',
      phone: '41911110000',
      secret: 'whsec_b2b_01'
    });

    await masterProspectingService.updateConfig({
      enabled: true,
      organizationId: b2bCommercialAdmin.organizationId,
      ownerAlertWhatsapp: '41999991111',
      dailyOutreachLimit: 2,
      minDelayMinutes: 5,
      firstApproachTemplate: 'Olá *{barbearia}* em {cidade}!'
    });

    await masterProspectingService.ingestLeads(
      [
        { businessName: 'Corte Nobre', phone: '41988881111', city: 'Curitiba' },
        { businessName: 'Navalha Ouro', phone: '41988882222', city: 'Curitiba' },
        { businessName: 'Barba Real', phone: '41988883333', city: 'Curitiba' }
      ],
      'manual'
    );

    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const body = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: body.number, text: body.text });
        return makeJsonResponse({ key: { id: `OUT_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    // Dispatch #1 (bypass business-hour check so test passes regardless of UTC/BRT hour)
    const d1 = await masterProspectingService.dispatchNextOutreach({ bypassCadenceCheck: true });
    assert.equal(d1.dispatched, true);
    assert.equal(d1.lead?.status, 'contacted');
    assert.equal(aiCalls, 0);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Corte Nobre/);
    assert.match(sent[0].text, /Curitiba/);

    // Immediately trying without bypass hits cadence cooldown
    const cooldown = await masterProspectingService.dispatchNextOutreach();
    assert.ok(cooldown.dispatched === false);
    assert.ok(
      cooldown.reasonCode === 'CADENCE_COOLDOWN' || cooldown.reasonCode === 'OUTSIDE_BUSINESS_HOURS'
    );

    // Dispatch #2 reaches daily limit of 2
    const d2 = await masterProspectingService.dispatchNextOutreach({ bypassCadenceCheck: true });
    assert.equal(d2.dispatched, true);
    assert.equal(sent.length, 2);

    // Dispatch #3 blocked by DAILY_LIMIT_REACHED
    const d3 = await masterProspectingService.dispatchNextOutreach({ bypassCadenceCheck: true });
    assert.equal(d3.dispatched, false);
    assert.equal(d3.reasonCode, 'DAILY_LIMIT_REACHED');
    assert.equal(aiCalls, 0);
  });

  it('3. handles opt-out with 0 Gemini calls, omits PII in prompts, triggers single Master WhatsApp handoff, and isolates normal tenant bots', async () => {
    const commercialSecret = 'whsec_b2b_inbound_01';
    const commercialChannel = await setupConnectedEvolutionChannel(b2bCommercialAdmin, {
      instance: 'comm_b2b_inbound_01',
      phone: '41911110001',
      secret: commercialSecret
    });

    const tenantSecret = 'whsec_tenant_01';
    const tenantChannel = await setupConnectedEvolutionChannel(regularTenantAdmin, {
      instance: 'comm_tenant_01',
      phone: '11922220001',
      secret: tenantSecret
    });

    await communicationService.updateSettings(regularTenantAdmin, {
      quiet_hours_enabled: false,
      timezone: 'America/Sao_Paulo'
    });

    setBotOrganizationContextLoaderForTests(async (orgId) => ({
      organizationId: orgId,
      businessName: orgId === regularTenantAdmin.organizationId ? 'Barbearia Cliente' : 'Doiseme Comercial',
      slug: orgId === regularTenantAdmin.organizationId ? 'cliente' : 'doiseme-comercial',
      segment: 'barbershop',
      address: 'Av. Principal, 100',
      phone: '(11) 92222-0001',
      mapsUrl: null,
      bookingUrl: 'https://doisemepro.vercel.app/b/cliente',
      storeUrl: null,
      digitalMenuUrl: null,
      services: [{ id: 's1', name: 'Corte', durationMinutes: 30, price: 50 }],
      professionals: [{ id: 'p1', name: 'Carlos' }],
      openingHours: {}
    }));

    await masterProspectingService.updateConfig({
      enabled: true,
      organizationId: b2bCommercialAdmin.organizationId,
      ownerAlertWhatsapp: '41999990000',
      maxAiTurnsPerLead: 6
    });

    const { leads } = await masterProspectingService.ingestLeads(
      [
        { businessName: 'Barbearia OptOut', phone: '41977771111', city: 'Curitiba', notes: 'Sem bio' },
        { businessName: 'Barbearia Interessada', phone: '41977772222', city: 'Curitiba', notes: '3 cadeiras' }
      ],
      'manus'
    );
    const optOutLead = leads.find((l) => l.businessName === 'Barbearia OptOut')!;
    const hotLead = leads.find((l) => l.businessName === 'Barbearia Interessada')!;

    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const body = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: body.number, text: body.text });
        return makeJsonResponse({ key: { id: `INB_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    const capturedAiInputs: ProspectAiTurnInput[] = [];
    setMasterProspectingAiGeneratorForTests(async (input) => {
      capturedAiInputs.push(input);
      if (input.latestUserMessage.toLowerCase().includes('quero testar')) {
        return {
          reply: 'Show! Já vou pedir para nosso especialista te chamar agora no WhatsApp e liberar seu teste.',
          stage: 'hot_handoff',
          handoffToOwner: true,
          summaryForOwner: 'Dono (Marcos) quer testar o sistema com bot e agenda para 3 cadeiras.',
          discoveredContactName: 'Marcos'
        };
      }
      return {
        reply: 'Oi! Aqui é da Doiseme Pro. Hoje vocês já usam link de agendamento ou anotam tudo no WhatsApp?',
        stage: 'qualifying',
        handoffToOwner: false,
        summaryForOwner: 'Lead respondeu primeira abordagem.',
        discoveredContactName: null
      };
    });

    // A) Opt-out message MUST NOT invoke Gemini generator (0 tokens)
    await communicationService.processEvolutionWebhook({
      channelId: commercialChannel.id,
      incomingSecret: commercialSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_b2b_inbound_01',
        data: {
          key: { id: 'MSG_OPT_OUT_1', fromMe: false, remoteJid: '5541977771111@s.whatsapp.net' },
          pushName: 'Paulo',
          message: { conversation: 'Não tenho interesse, obrigado' }
        }
      }
    });
    assert.equal(capturedAiInputs.length, 0);
    const stateAfterOptOut = await masterProspectingService.getPublicState();
    const updatedOptOut = stateAfterOptOut.leads.find((l) => l.id === optOutLead.id)!;
    assert.equal(updatedOptOut.status, 'opted_out');
    assert.equal(updatedOptOut.aiTurnsCount, 0);
    const suppression = await commRepository.getSuppression(
      b2bCommercialAdmin.organizationId,
      optOutLead.phoneE164
    );
    assert.ok(suppression);

    // B) Qualifying message invokes Gemini WITHOUT PII phone number in prompt input
    await communicationService.processEvolutionWebhook({
      channelId: commercialChannel.id,
      incomingSecret: commercialSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_b2b_inbound_01',
        data: {
          key: { id: 'MSG_HOT_1', fromMe: false, remoteJid: '5541977772222@s.whatsapp.net' },
          pushName: 'Marcos',
          message: { conversation: 'Oi, quem é? Como funciona?' }
        }
      }
    });
    assert.equal(capturedAiInputs.length, 1);
    assert.equal(JSON.stringify(capturedAiInputs[0]).includes('977772222'), false);
    let stateAfterTurn1 = await masterProspectingService.getPublicState();
    let updatedHot = stateAfterTurn1.leads.find((l) => l.id === hotLead.id)!;
    assert.equal(updatedHot.status, 'talking');
    assert.equal(updatedHot.aiTurnsCount, 1);

    // C) Hot interest triggers handoff -> HUMAN_ACTIVE + WhatsApp alert to Master ownerAlertWhatsapp
    const sentBeforeHandoff = sent.length;
    await communicationService.processEvolutionWebhook({
      channelId: commercialChannel.id,
      incomingSecret: commercialSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_b2b_inbound_01',
        data: {
          key: { id: 'MSG_HOT_2', fromMe: false, remoteJid: '5541977772222@s.whatsapp.net' },
          pushName: 'Marcos',
          message: { conversation: 'Legal! Quero testar sim, como faz?' }
        }
      }
    });
    assert.equal(capturedAiInputs.length, 2);
    stateAfterTurn1 = await masterProspectingService.getPublicState();
    updatedHot = stateAfterTurn1.leads.find((l) => l.id === hotLead.id)!;
    assert.equal(updatedHot.status, 'hot_handoff');
    assert.equal(updatedHot.discoveredContactName, 'Marcos');
    assert.ok(updatedHot.ownerAlertSentAt);

    const ownerAlerts = sent
      .slice(sentBeforeHandoff)
      .filter((m) => m.number.includes('41999990000'));
    assert.equal(ownerAlerts.length, 1);
    assert.match(ownerAlerts[0].text, /LEAD QUENTE/);
    assert.match(ownerAlerts[0].text, /https:\/\/wa\.me\/5541977772222/);
    assert.match(ownerAlerts[0].text, /Barbearia Interessada/);

    // Verify conversation switched to HUMAN_ACTIVE
    const convs = await commRepository.listConversations(b2bCommercialAdmin.organizationId, 20);
    const hotConv = convs.find((c) => c.id === updatedHot.conversationId);
    assert.equal(hotConv?.control_state, 'HUMAN_ACTIVE');

    // D) Subsequent message from handed-off lead MUST NOT trigger Gemini again
    await communicationService.processEvolutionWebhook({
      channelId: commercialChannel.id,
      incomingSecret: commercialSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_b2b_inbound_01',
        data: {
          key: { id: 'MSG_HOT_3', fromMe: false, remoteJid: '5541977772222@s.whatsapp.net' },
          pushName: 'Marcos',
          message: { conversation: 'Fico no aguardo aqui' }
        }
      }
    });
    assert.equal(capturedAiInputs.length, 2);

    // E) Normal tenant organization inbound message bypasses B2B prospecting and runs regular customer bot
    const sentBeforeTenant = sent.length;
    await communicationService.processEvolutionWebhook({
      channelId: tenantChannel.id,
      incomingSecret: tenantSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_tenant_01',
        data: {
          key: { id: 'MSG_TENANT_1', fromMe: false, remoteJid: '5511966665555@s.whatsapp.net' },
          pushName: 'Cliente Normal',
          message: { conversation: 'Oi, quero agendar um corte' }
        }
      }
    });
    assert.equal(capturedAiInputs.length, 2);
    const tenantReplies = sent.slice(sentBeforeTenant);
    assert.ok(tenantReplies.length >= 1);
  });

  it('4. supports live Gemini AI Simulator via testSalesAgentSimulation', async () => {
    setMasterProspectingAiGeneratorForTests(async (input) => ({
      reply: `Perfeito ${input.businessName}! Posso te liberar ${input.trialDays} dias grátis.`,
      stage: 'pitching',
      handoffToOwner: false,
      summaryForOwner: 'Simulação de resposta comercial.',
      discoveredContactName: null
    }));

    await masterProspectingService.updateConfig({
      trialDays: 14,
      offerUrl: 'https://doisemepro.vercel.app/admin/register'
    });

    const decision = await masterProspectingService.testSalesAgentSimulation({
      businessName: 'Barbearia Modelo',
      city: 'Curitiba',
      message: 'Quanto custa por mês?'
    });
    assert.equal(decision.stage, 'pitching');
    assert.match(decision.reply, /Barbearia Modelo/);
    assert.match(decision.reply, /14 dias/);

    // Verify GOOGLE_GEMINI_API_KEY fallback resolution (non-reserved name in AI Studio Secrets)
    assert.equal(hasServerGeminiApiKey({}), false);
    assert.equal(
      resolveServerGeminiApiKey({ GOOGLE_GEMINI_API_KEY: 'custom_secret_value_123' }),
      'custom_secret_value_123'
    );
    assert.equal(
      resolveServerGeminiApiKey({
        GEMINI_API_KEY: 'primary_key_123',
        GOOGLE_GEMINI_API_KEY: 'fallback_key_456'
      }),
      'primary_key_123'
    );
  });
});

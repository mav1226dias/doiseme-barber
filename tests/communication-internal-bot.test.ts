import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import {
  setBotBookingProviderForTests,
  setBotOrganizationContextLoaderForTests,
  type BotOrganizationContext
} from '../src/modules/communication/core/botEngine.js';
import { parseTypedDateToIso } from '../src/modules/communication/core/botBookingFlow.js';
import {
  extractAppointmentLocalDateAndTime,
  parseInternalPeriodInput,
  parseInternalSingleDate,
  setInternalBotDataProviderForTests
} from '../src/modules/communication/core/botInternalCommands.js';
import { setEvolutionAdapterFetchForTests } from '../src/modules/communication/adapters/evolutionAdapter.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import type { AuthenticatedCommActor } from '../src/modules/communication/core/permissions.js';

const orgAdmin: AuthenticatedCommActor = {
  userId: 'user-admin-internal',
  organizationId: 'org-internal-1',
  role: 'admin',
  email: 'admin@doiseme.com'
};

const orgBarber: AuthenticatedCommActor = {
  userId: 'user-barber-internal',
  organizationId: 'org-internal-1',
  role: 'barber',
  email: 'barber@doiseme.com'
};

const SAVED_ENV_KEYS = [
  'NODE_ENV',
  'COMM_STORAGE_MODE',
  'COMM_ENCRYPTION_KEY',
  'EVOLUTION_API_URL',
  'EVOLUTION_API_KEY',
  'COMM_WEBHOOK_PUBLIC_URL'
] as const;

let savedEnv: Record<string, string | undefined> = {};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function makeBarberContext(orgId: string): BotOrganizationContext {
  return {
    organizationId: orgId,
    businessName: 'Doiseme Barber Shop',
    slug: 'doiseme',
    segment: 'barbershop',
    address: 'Rua Augusta, 500 - São Paulo/SP',
    phone: '(11) 99999-0000',
    mapsUrl: null,
    bookingUrl: 'https://doisemepro.vercel.app/b/doiseme',
    storeUrl: 'https://doisemepro.vercel.app/b/doiseme/loja',
    digitalMenuUrl: null,
    services: [
      { id: 'svc-1', name: 'Corte Degradê', durationMinutes: 45, price: 65 },
      { id: 'svc-2', name: 'Barba Terapia', durationMinutes: 30, price: 45 }
    ],
    professionals: [
      { id: 'barber-1', name: 'Lucas Navalha' },
      { id: 'barber-2', name: 'Rafael Tesoura' }
    ],
    openingHours: {
      monday: { isClosed: false, open: '09:00', close: '19:00' },
      tuesday: { isClosed: false, open: '09:00', close: '19:00' },
      wednesday: { isClosed: false, open: '09:00', close: '19:00' },
      thursday: { isClosed: false, open: '09:00', close: '19:00' },
      friday: { isClosed: false, open: '09:00', close: '19:00' },
      saturday: { isClosed: false, open: '09:00', close: '17:00' },
      sunday: { isClosed: true }
    }
  };
}

describe('Communication Hub — Internal Company Bot Mode, Self-Chat / Commands & Strict DD/MM/AAAA', () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of SAVED_ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    process.env.NODE_ENV = 'test';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'internal-bot-test-encryption-key-32bytes';
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-evo-internal-key-123456';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://doisemepro.vercel.app';

    setEvolutionAdapterFetchForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    setBotBookingProviderForTests(null);
    setInternalBotDataProviderForTests(null);
    commSqliteDevStore.resetForTests(':memory:');
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
    setBotOrganizationContextLoaderForTests(null);
    setBotBookingProviderForTests(null);
    setInternalBotDataProviderForTests(null);
    for (const key of SAVED_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('1. enforces RBAC and validation on GET/PUT /api/comm/bot-internal-access', async () => {
    let activeActor: AuthenticatedCommActor = orgBarber;
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).user = {
        id: activeActor.userId,
        barbershopId: activeActor.organizationId,
        role: activeActor.role,
        email: activeActor.email
      };
      next();
    });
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
      const base = `http://127.0.0.1:${addr.port}/api`;

      // Barber MUST get 403 on GET and PUT
      const barberGet = await fetch(`${base}/comm/bot-internal-access`);
      assert.equal(barberGet.status, 403);

      const barberPut = await fetch(`${base}/comm/bot-internal-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          allowSelfChatSlashCommands: true,
          authorizedNumbers: [
            { name: 'Barbeiro Esperto', phoneE164: '11988887777', role: 'manager', active: true }
          ]
        })
      });
      assert.equal(barberPut.status, 403);

      // Admin can read default, reject duplicates, and save valid config
      activeActor = orgAdmin;
      const adminGet1 = await fetch(`${base}/comm/bot-internal-access`);
      assert.equal(adminGet1.status, 200);
      const getBody1 = (await adminGet1.json()) as { config: { enabled: boolean } };
      assert.equal(getBody1.config.enabled, false);

      const dupPut = await fetch(`${base}/comm/bot-internal-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          allowSelfChatSlashCommands: true,
          authorizedNumbers: [
            { name: 'Dono 1', phoneE164: '(11) 98888-7777', role: 'manager', active: true },
            { name: 'Dono 2', phoneE164: '5511988887777', role: 'staff', active: true }
          ]
        })
      });
      assert.equal(dupPut.status, 400);

      const validPut = await fetch(`${base}/comm/bot-internal-access`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          allowSelfChatSlashCommands: true,
          authorizedNumbers: [
            { name: 'Matheus Dono', phoneE164: '11988887777', role: 'manager', active: true },
            { name: 'Ana Recepção', phoneE164: '11977776666', role: 'staff', active: true }
          ]
        })
      });
      assert.equal(validPut.status, 200);
      const savedBody = (await validPut.json()) as {
        config: {
          enabled: boolean;
          allowSelfChatSlashCommands: boolean;
          authorizedNumbers: Array<{ name: string; phoneE164: string; role: string }>;
        };
      };
      assert.equal(savedBody.config.enabled, true);
      assert.equal(savedBody.config.allowSelfChatSlashCommands, true);
      assert.equal(savedBody.config.authorizedNumbers.length, 2);
      assert.equal(savedBody.config.authorizedNumbers[0].phoneE164, '5511988887777');
      assert.equal(savedBody.config.authorizedNumbers[1].role, 'staff');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('2. strictly requires DD/MM/AAAA with 4-digit year across agenda, resultado, and booking parsers', () => {
    const todayIso = '2026-12-03';

    // Rejects DD/MM and DD/MM/AA in single-date agenda parser
    const shortAgenda = parseInternalSingleDate('15/12', todayIso);
    assert.equal(shortAgenda.ok, false);
    if (!shortAgenda.ok) assert.match(shortAgenda.message, /DD\/MM\/AAAA/);

    const twoDigitAgenda = parseInternalSingleDate('15/12/26', todayIso);
    assert.equal(twoDigitAgenda.ok, false);

    const validAgenda = parseInternalSingleDate('15/12/2026', todayIso);
    assert.equal(validAgenda.ok, true);
    if (validAgenda.ok) assert.equal(validAgenda.dateStr, '2026-12-15');

    const tomorrowAgenda = parseInternalSingleDate('amanhã', todayIso);
    assert.equal(tomorrowAgenda.ok, true);
    if (tomorrowAgenda.ok) assert.equal(tomorrowAgenda.dateStr, '2026-12-04');

    // Rejects DD/MM and DD/MM/AA in period parser (/resultado)
    const shortRange = parseInternalPeriodInput('01/12 a 31/12', todayIso);
    assert.equal(shortRange.ok, false);
    if (!shortRange.ok) assert.match(shortRange.message, /4 dígitos no ano/i);

    const twoDigitRange = parseInternalPeriodInput('01/12/26 a 31/12/26', todayIso);
    assert.equal(twoDigitRange.ok, false);

    const invertedRange = parseInternalPeriodInput('31/12/2026 a 01/12/2026', todayIso);
    assert.equal(invertedRange.ok, false);

    const validRange = parseInternalPeriodInput('01/12/2026 a 31/12/2026', todayIso);
    assert.equal(validRange.ok, true);
    if (validRange.ok) {
      assert.equal(validRange.startDateStr, '2026-12-01');
      assert.equal(validRange.endDateStr, '2026-12-31');
    }

    const weekRange = parseInternalPeriodInput('semana', todayIso);
    assert.equal(weekRange.ok, true);
    if (weekRange.ok) {
      // 2026-12-03 is Thursday -> Mon 2026-11-30 to Sun 2026-12-06
      assert.equal(weekRange.startDateStr, '2026-11-30');
      assert.equal(weekRange.endDateStr, '2026-12-06');
    }

    // Shared customer + internal booking parser also requires 4-digit year
    assert.equal(parseTypedDateToIso('15/12', todayIso), null);
    assert.equal(parseTypedDateToIso('15/12/26', todayIso), null);
    assert.equal(parseTypedDateToIso('15/12/2026', todayIso), '2026-12-15');

    // Appointment date/time extractor handles plain HH:MM and UTC ISO timestamps in local timezone
    const plainClock = extractAppointmentLocalDateAndTime(
      { date: '2026-12-03', start_time: '14:30:00', end_time: '15:15:00' },
      '2026-12-03',
      'America/Sao_Paulo'
    );
    assert.deepEqual(plainClock, { dateStr: '2026-12-03', startTime: '14:30', endTime: '15:15' });

    const isoTimestamp = extractAppointmentLocalDateAndTime(
      { start_time: '2026-12-04T01:30:00.000Z', end_time: '2026-12-04T02:15:00.000Z' },
      '2026-12-04',
      'America/Sao_Paulo'
    );
    assert.deepEqual(isoTimestamp, { dateStr: '2026-12-03', startTime: '22:30', endTime: '23:15' });
  });

  it('3. allows authorized manager & staff numbers with role permissions, handles 6-step /agendar with client phone/name, and blocks unauthorized users', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeBarberContext(orgId));

    const createdBookings: Array<Record<string, unknown>> = [];
    setBotBookingProviderForTests({
      async getOccupiedIntervals() {
        return [[9 * 60, 10 * 60]];
      },
      async createAppointment(input) {
        createdBookings.push(input as unknown as Record<string, unknown>);
        return {
          ok: true,
          appointmentId: `appt-internal-${createdBookings.length}`,
          clientId: 'cli-internal-99'
        };
      }
    });

    setInternalBotDataProviderForTests({
      async getDayAgenda({ dateStr }) {
        return [
          {
            id: 'ag-1',
            dateStr,
            startTime: '10:30',
            endTime: '11:15',
            status: 'confirmed',
            professionalName: 'Lucas Navalha',
            serviceName: 'Corte Degradê',
            servicePrice: 65,
            clientName: 'Pedro Henrique',
            clientPhone: '11981234567'
          }
        ];
      },
      async getPeriodSummary({ startDateStr, endDateStr }) {
        return {
          startDateStr,
          endDateStr,
          totalAppointments: 24,
          completedOrConfirmedCount: 20,
          scheduledCount: 3,
          cancelledCount: 1,
          serviceRevenue: 1850,
          totalCommissions: 925,
          totalExpenses: 300,
          totalDraws: 100,
          netProfit: 725,
          deliveryOrdersCount: 4,
          deliveryRevenue: 240,
          storeOrdersCount: 2,
          storeRevenue: 190,
          appointmentsByBarber: [{ name: 'Lucas Navalha', count: 14, revenue: 1120 }]
        };
      }
    });

    await communicationService.updateBotInternalAccess(orgAdmin, {
      enabled: true,
      allowSelfChatSlashCommands: false,
      authorizedNumbers: [
        { name: 'Matheus Dono', phoneE164: '11988887777', role: 'manager', active: true },
        { name: 'Ana Recepção', phoneE164: '11977776666', role: 'staff', active: true }
      ]
    });

    const webhookSecret = 'whsec_internal_numbers_123456';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp Doiseme',
      phone: '11911110000',
      external_instance_id: 'comm_internal_evo_01',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_internal_evo_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: `EVO_INT_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    const sendFromPhone = async (phone: string, text: string, msgId: string) =>
      communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: webhookSecret,
        payload: {
          event: 'messages.upsert',
          instance: 'comm_internal_evo_01',
          date_time: new Date().toISOString(),
          data: {
            key: { remoteJid: `${phone}@s.whatsapp.net`, fromMe: false, id: msgId },
            message: { conversation: text }
          }
        }
      });

    // A) Unauthorized customer sends /resultado mes -> NEVER leaks revenue or client data
    await sendFromPhone('5511955554444', '/resultado mes', 'UNAUTH_1');
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0].text, /1\.850|Faturamento|Saldo líquido|Pedro Henrique/i);
    assert.match(sent[0].text, /Doiseme Barber Shop/);

    // B) Manager queries /resultado 01/12/2026 a 31/12/2026 -> full financial report
    await sendFromPhone('5511988887777', '/resultado 01/12/2026 a 31/12/2026', 'MGR_RES_1');
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /01\/12\/2026 a 31\/12\/2026/);
    assert.match(sent[1].text, /R\$ 1850,00/);
    assert.match(sent[1].text, /Saldo líquido estimado:.*R\$ 725,00/);
    assert.match(sent[1].text, /Cardápio \/ Delivery:.*4 pedido\(s\)/);

    // C) Staff queries /resultado -> denied cleanly; queries /agenda hoje -> sees client name & phone
    await sendFromPhone('5511977776666', '/resultado hoje', 'STAFF_RES_1');
    assert.equal(sent.length, 3);
    assert.match(sent[2].text, /restrito.*Gestor\/Dono/i);
    assert.doesNotMatch(sent[2].text, /1850/);

    await sendFromPhone('5511977776666', '/agenda hoje', 'STAFF_AG_1');
    assert.equal(sent.length, 4);
    assert.match(sent[3].text, /Pedro Henrique/);
    assert.match(sent[3].text, /\(11\) 98123-4567/);
    assert.match(sent[3].text, /Lucas Navalha/);

    // D) Staff completes 6-step /agendar for a new client (validating DD/MM/AAAA rejection first)
    await sendFromPhone('5511977776666', '/agendar', 'STAFF_BK_1');
    assert.match(sent[sent.length - 1].text, /1\/6 · Escolha/);

    await sendFromPhone('5511977776666', '1', 'STAFF_BK_2');
    assert.match(sent[sent.length - 1].text, /2\/6 · Escolha/);

    await sendFromPhone('5511977776666', '1', 'STAFF_BK_3');
    assert.match(sent[sent.length - 1].text, /3\/6 · Escolha.*DD\/MM\/AAAA/);

    // Short date without year MUST be rejected with DD/MM/AAAA reminder
    await sendFromPhone('5511977776666', '20/12', 'STAFF_BK_BAD_DATE');
    assert.match(sent[sent.length - 1].text, /DD\/MM\/AAAA/);

    // Valid DD/MM/AAAA date advances to step 4 (open times)
    const futureYear = new Date().getUTCFullYear() + 1;
    const targetBrDate = `15/06/${futureYear}`;
    await sendFromPhone('5511977776666', targetBrDate, 'STAFF_BK_4');
    assert.match(sent[sent.length - 1].text, /4\/6 · Todos os horários livres/);

    await sendFromPhone('5511977776666', '14:00', 'STAFF_BK_5');
    assert.match(sent[sent.length - 1].text, /5\/6 · Digite o \*nome completo do cliente\*/);

    await sendFromPhone('5511977776666', 'Bruno Oliveira', 'STAFF_BK_6');
    assert.match(sent[sent.length - 1].text, /6\/6 · Agora digite o \*WhatsApp\/telefone com DDD do cliente\*/);

    await sendFromPhone('5511977776666', '11965432100', 'STAFF_BK_7');
    assert.match(sent[sent.length - 1].text, /Confirme os dados do agendamento/);
    assert.match(sent[sent.length - 1].text, /Bruno Oliveira/);
    assert.match(sent[sent.length - 1].text, /\(11\) 96543-2100/);

    await sendFromPhone('5511977776666', '1', 'STAFF_BK_8');
    assert.match(sent[sent.length - 1].text, /Agendamento criado pelo Modo Empresa/);
    assert.equal(createdBookings.length, 1);
    assert.equal(createdBookings[0].clientName, 'Bruno Oliveira');
    assert.equal(createdBookings[0].clientPhoneE164, '5511965432100');
    assert.equal(createdBookings[0].dateStr, `${futureYear}-06-15`);
    assert.equal(createdBookings[0].startTime, '14:00');
  });

  it('4. supports self-chat / commands (even on QR channels without pre-saved phone via payload.sender), ignores non-slash personal notes, and prevents echo loops', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeBarberContext(orgId));
    setInternalBotDataProviderForTests({
      async getDayAgenda({ dateStr }) {
        return [
          {
            id: 'ag-self-1',
            dateStr,
            startTime: '09:00',
            endTime: '09:45',
            status: 'scheduled',
            professionalName: 'Lucas Navalha',
            serviceName: 'Corte Degradê',
            servicePrice: 65,
            clientName: 'Fernanda Lima',
            clientPhone: '11991112222'
          }
        ];
      },
      async getPeriodSummary({ startDateStr, endDateStr }) {
        return {
          startDateStr,
          endDateStr,
          totalAppointments: 5,
          completedOrConfirmedCount: 4,
          scheduledCount: 1,
          cancelledCount: 0,
          serviceRevenue: 320,
          totalCommissions: 160,
          totalExpenses: 40,
          totalDraws: 0,
          netProfit: 120,
          deliveryOrdersCount: 0,
          deliveryRevenue: 0,
          storeOrdersCount: 0,
          storeRevenue: 0,
          appointmentsByBarber: []
        };
      }
    });

    await communicationService.updateBotInternalAccess(orgAdmin, {
      enabled: true,
      allowSelfChatSlashCommands: true,
      authorizedNumbers: []
    });

    // Create channel WITHOUT phone (simulating QR code connection)
    const webhookSecret = 'whsec_selfchat_evo_123456';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp QR Principal',
      phone: null,
      external_instance_id: 'comm_selfchat_01',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_selfchat_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: `ECHO_BOT_MSG_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    // 1) Self-chat personal note WITHOUT '/' MUST be ignored
    const personalNoteRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_selfchat_01',
        sender: '5511911110000@s.whatsapp.net',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511911110000@s.whatsapp.net', fromMe: true, id: 'SELF_NOTE_1' },
          message: { conversation: 'Lembrar de comprar toalhas amanhã' }
        }
      }
    });
    assert.equal(personalNoteRes.botReplied, false);
    assert.equal(sent.length, 0);

    // 2) Outbound fromMe message to a CUSTOMER phone starting with '/' MUST NOT reply to customer
    const customerSlashRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_selfchat_01',
        sender: '5511911110000@s.whatsapp.net',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511977778888@s.whatsapp.net', fromMe: true, id: 'CUST_OUT_1' },
          message: { conversation: '/agenda hoje' }
        }
      }
    });
    assert.equal(customerSlashRes.botReplied, false);
    assert.equal(sent.length, 0);

    // 3) Self-chat '/agenda hoje' triggers internal reply with client name & phone
    const selfAgendaRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_selfchat_01',
        sender: '5511911110000@s.whatsapp.net',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511911110000@s.whatsapp.net', fromMe: true, id: 'SELF_AG_1' },
          message: { conversation: '/agenda hoje' }
        }
      }
    });
    assert.equal(selfAgendaRes.botReplied, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].number, '5511911110000');
    assert.match(sent[0].text, /Fernanda Lima/);
    assert.match(sent[0].text, /\(11\) 99111-2222/);

    // 4) Evolution echoes back the bot's own reply -> MUST NOT loop!
    const echoRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_selfchat_01',
        sender: '5511911110000@s.whatsapp.net',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '5511911110000@s.whatsapp.net',
            fromMe: true,
            id: 'ECHO_BOT_MSG_1'
          },
          message: { conversation: sent[0].text }
        }
      }
    });
    assert.equal(echoRes.botReplied, false);
    assert.equal(sent.length, 1);

    // 5) Self-chat '/resultado hoje' works seamlessly too
    const selfRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_selfchat_01',
        sender: '5511911110000@s.whatsapp.net',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '5511911110000@s.whatsapp.net', fromMe: true, id: 'SELF_RES_1' },
          message: { conversation: '/resultado hoje' }
        }
      }
    });
    assert.equal(selfRes.botReplied, true);
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /R\$ 320,00/);
  });

  it('5. tolerates Brazil 9th-digit mismatch on authorized & self-chat phones and blocks serverless echo loops via repository history', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeBarberContext(orgId));
    setInternalBotDataProviderForTests({
      async getDayAgenda({ dateStr }) {
        return [
          {
            id: 'ag-br9-1',
            dateStr,
            startTime: '15:00',
            endTime: '15:45',
            status: 'confirmed',
            professionalName: 'Rafael Tesoura',
            serviceName: 'Corte Degradê',
            servicePrice: 65,
            clientName: 'Carlos Eduardo',
            clientPhone: '41988887777'
          }
        ];
      },
      async getPeriodSummary({ startDateStr, endDateStr }) {
        return {
          startDateStr,
          endDateStr,
          totalAppointments: 2,
          completedOrConfirmedCount: 2,
          scheduledCount: 0,
          cancelledCount: 0,
          serviceRevenue: 130,
          totalCommissions: 65,
          totalExpenses: 0,
          totalDraws: 0,
          netProfit: 65,
          deliveryOrdersCount: 0,
          deliveryRevenue: 0,
          storeOrdersCount: 0,
          storeRevenue: 0,
          appointmentsByBarber: []
        };
      }
    });

    await communicationService.updateBotInternalAccess(orgAdmin, {
      enabled: true,
      allowSelfChatSlashCommands: true,
      authorizedNumbers: [
        { name: 'Gestor Paraná', phoneE164: '41988887777', role: 'manager', active: true }
      ]
    });

    const webhookSecret = 'whsec_br9_echo_123456';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp BR9',
      phone: '41999998888',
      external_instance_id: 'comm_br9_01',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_br9_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      if (String(input).includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: `BR9_MSG_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    // A) Authorized manager registered WITH 9th digit (5541988887777), WhatsApp sends WITHOUT 9th digit (554188887777)
    const authRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_br9_01',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '554188887777@s.whatsapp.net', fromMe: false, id: 'BR9_AUTH_IN_1' },
          message: { conversation: '/agenda hoje' }
        }
      }
    });
    assert.equal(authRes.botReplied, true);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Carlos Eduardo/);

    // B) Self-chat where channel phone has 9th digit (5541999998888) and remoteJid lacks 9th digit (554199998888)
    const selfBr9Res = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_br9_01',
        date_time: new Date().toISOString(),
        data: {
          key: { remoteJid: '554199998888@s.whatsapp.net', fromMe: true, id: 'BR9_SELF_1' },
          message: { conversation: '/resultado hoje' }
        }
      }
    });
    assert.equal(selfBr9Res.botReplied, true);
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /R\$ 130,00/);

    // C) Simulate serverless cold lambda where recentBotOutboundCache does NOT have the body and external_message_id was not saved yet,
    //    but commRepository already has a recent outbound automation message with the same body
    const convs = await commRepository.listConversations(orgAdmin.organizationId);
    const selfConv = convs.find((c) => c.channel_id === ch.id && c.last_outbound_at);
    assert.ok(selfConv);
    const coldBotBody = '*Doiseme Barber Shop*\n\n1️⃣ Agendar horário';
    await commRepository.insertMessageIdempotent({
      id: 'cold-lambda-bot-msg-1',
      organization_id: orgAdmin.organizationId,
      conversation_id: selfConv.id,
      channel_id: ch.id,
      contact_id: selfConv.contact_id,
      provider: 'evolution',
      external_message_id: null,
      direction: 'outbound',
      message_type: 'text',
      body: coldBotBody,
      template_name: null,
      template_category: null,
      status: 'sent',
      error_code: null,
      error_message: null,
      actor_type: 'automation',
      actor_user_id: null,
      idempotency_key: 'cold-lambda-bot-msg-1',
      metadata_json: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    const coldEchoRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_br9_01',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '554199998888@s.whatsapp.net',
            fromMe: true,
            id: 'ECHO_UNSAVED_EXT_ID_99'
          },
          message: { conversation: coldBotBody }
        }
      }
    });
    assert.equal(coldEchoRes.botReplied, false);
    assert.equal(sent.length, 2);
  });

  it('6. resolves Evolution v2 @lid self-chat without remoteJidAlt via /chat/whatsappNumbers, caches flag, and replies to owner phone', async () => {
    setBotOrganizationContextLoaderForTests(async (orgId) => makeBarberContext(orgId));
    setInternalBotDataProviderForTests({
      async getDayAgenda({ dateStr }) {
        return [
          {
            id: 'ag-lid-1',
            dateStr,
            startTime: '11:00',
            endTime: '11:45',
            status: 'scheduled',
            professionalName: 'Lucas Navalha',
            serviceName: 'Barba Terapia',
            servicePrice: 45,
            clientName: 'Marcos Vinícius',
            clientPhone: '11990001122'
          }
        ];
      },
      async getPeriodSummary({ startDateStr, endDateStr }) {
        return {
          startDateStr,
          endDateStr,
          totalAppointments: 1,
          completedOrConfirmedCount: 1,
          scheduledCount: 0,
          cancelledCount: 0,
          serviceRevenue: 45,
          totalCommissions: 22.5,
          totalExpenses: 0,
          totalDraws: 0,
          netProfit: 22.5,
          deliveryOrdersCount: 0,
          deliveryRevenue: 0,
          storeOrdersCount: 0,
          storeRevenue: 0,
          appointmentsByBarber: []
        };
      }
    });

    await communicationService.updateBotInternalAccess(orgAdmin, {
      enabled: true,
      allowSelfChatSlashCommands: true,
      authorizedNumbers: []
    });

    const webhookSecret = 'whsec_lid_self_123456';
    const ch = await communicationService.createChannel(orgAdmin, {
      provider: 'evolution',
      display_name: 'WhatsApp LID Self',
      phone: '11911110000',
      external_instance_id: 'comm_lid_01',
      webhook_secret: webhookSecret
    });

    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_lid_01',
        date_time: new Date().toISOString(),
        data: { state: 'open' }
      }
    });

    let lidLookupCalls = 0;
    const sent: Array<{ number: string; text: string }> = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.includes('/chat/whatsappNumbers/')) {
        lidLookupCalls += 1;
        return makeJsonResponse([
          {
            exists: true,
            jid: '5511911110000@s.whatsapp.net',
            lid: '198765432109876@lid',
            number: '5511911110000'
          }
        ]);
      }
      if (url.includes('/message/sendText/')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        sent.push({ number: parsed.number, text: parsed.text });
        return makeJsonResponse({ key: { id: `LID_REPLY_${sent.length}` } });
      }
      return makeJsonResponse({});
    });

    // Turn 1: Evolution sends @lid without remoteJidAlt
    const turn1 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_lid_01',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '198765432109876@lid',
            fromMe: true,
            id: 'LID_SELF_1'
          },
          message: { conversation: '/agenda hoje' }
        }
      }
    });

    assert.equal(turn1.botReplied, true);
    assert.equal(lidLookupCalls, 1);
    assert.equal(sent.length, 1);
    // Must send to resolved owner phone E164 instead of raw @lid
    assert.equal(sent[0].number, '5511911110000');
    assert.match(sent[0].text, /Marcos Vinícius/);

    // Turn 2: Cached contact.metadata_json.is_self_chat_lid skips extra /chat/whatsappNumbers lookup
    const turn2 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: webhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_lid_01',
        date_time: new Date().toISOString(),
        data: {
          key: {
            remoteJid: '198765432109876@lid',
            fromMe: true,
            id: 'LID_SELF_2'
          },
          message: { conversation: '/resultado hoje' }
        }
      }
    });

    assert.equal(turn2.botReplied, true);
    assert.equal(lidLookupCalls, 1);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].number, '5511911110000');
    assert.match(sent[1].text, /R\$ 45,00/);
  });
});

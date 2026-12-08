import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import {
  setEvolutionAdapterFetchForTests,
  setRuntimePlatformEvolutionConfig,
  resolvePublicWebhookBaseUrl,
  inspectEvolutionWebhook,
  validateEvolutionBaseUrl,
  buildHubInstanceName,
  isLegacyInstanceName,
  extractValidQrDataUrl,
  parseEvolutionWebhookPayload,
  sanitizeEvolutionPayloadForStorage
} from '../src/modules/communication/adapters/evolutionAdapter.js';
import {
  resolveVerifiedActor,
  type AuthenticatedCommActor
} from '../src/modules/communication/core/permissions.js';
import { commSqliteDevStore } from '../src/modules/communication/storage/commSqliteDevStore.js';
import { CommDomainError } from '../src/modules/communication/types.js';
import {
  buildInstanceName as legacyBuildInstanceName,
  normalizeWhatsAppNumber as legacyNormalizeWhatsAppNumber,
  formatBrDate as legacyFormatBrDate,
  renderWhatsAppTemplate as legacyRenderWhatsAppTemplate,
  testEvolutionServer as legacyTestEvolutionServer
} from '../src/services/evolutionService.js';

const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_QR_DATA_URL = `data:image/png;base64,${VALID_PNG_BASE64}`;

const alphaAdmin: AuthenticatedCommActor = {
  userId: 'user-alpha-admin',
  organizationId: 'org-alpha-1111',
  role: 'admin',
  email: 'admin@alpha.com'
};

const alphaBarber: AuthenticatedCommActor = {
  userId: 'user-alpha-barber',
  organizationId: 'org-alpha-1111',
  role: 'barber',
  email: 'barber@alpha.com'
};

const betaAdmin: AuthenticatedCommActor = {
  userId: 'user-beta-admin',
  organizationId: 'org-beta-2222',
  role: 'admin',
  email: 'admin@beta.com'
};

const masterActor: AuthenticatedCommActor = {
  userId: 'user-master-1',
  organizationId: 'org-alpha-1111',
  role: 'master',
  email: 'master@platform.com'
};

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

describe('Communication Hub — Stage 3 Real Evolution API v2 Integration', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'COMM_STORAGE_MODE',
    'EVOLUTION_API_URL',
    'EVOLUTION_API_KEY',
    'COMM_WEBHOOK_PUBLIC_URL',
    'APP_URL',
    'VERCEL_URL',
    'COMM_ENCRYPTION_KEY'
  ];

  beforeEach(() => {
    for (const key of envKeys) {
      savedEnv[key] = process.env[key];
    }
    process.env.COMM_STORAGE_MODE = 'local_dev';
    delete process.env.EVOLUTION_API_URL;
    delete process.env.EVOLUTION_API_KEY;
    delete process.env.COMM_WEBHOOK_PUBLIC_URL;
    delete process.env.APP_URL;
    delete process.env.VERCEL_URL;
    delete process.env.COMM_ENCRYPTION_KEY;
    commSqliteDevStore.resetForTests(':memory:');
    setEvolutionAdapterFetchForTests(null);
    setRuntimePlatformEvolutionConfig(null);
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
    setRuntimePlatformEvolutionConfig(null);
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  it('1. enforces authentication/RBAC and strict cross-tenant isolation across Evolution operations', async () => {
    // Tampered organization_id rejected
    assert.throws(
      () =>
        resolveVerifiedActor(
          { id: 'u1', barbershopId: 'org-alpha-1111', role: 'admin', email: 'a@a.com' },
          'org-beta-2222'
        ),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_CROSS_TENANT_DENIED'
    );

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Alpha Secundario'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    // Barber cannot connect, disconnect, delete, or send manual text
    await assert.rejects(
      () => communicationService.initiateChannelConnection(alphaBarber, ch.id),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_PERMISSION_DENIED'
    );
    await assert.rejects(
      () => communicationService.disconnectChannel(alphaBarber, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () => communicationService.deleteChannel(alphaBarber, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaBarber, ch.id, {
          toPhone: '11988887777',
          body: 'Oi'
        }),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 403
    );

    // Beta org admin cannot access, connect, check, disconnect, delete, or send on Alpha channel
    await assert.rejects(
      () => communicationService.initiateChannelConnection(betaAdmin, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
    await assert.rejects(
      () => communicationService.checkChannelStatus(betaAdmin, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
    await assert.rejects(
      () => communicationService.disconnectChannel(betaAdmin, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
    await assert.rejects(
      () => communicationService.deleteChannel(betaAdmin, ch.id),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(betaAdmin, ch.id, {
          toPhone: '11988887777',
          body: 'Cross tenant'
        }),
      (err: unknown) => err instanceof CommDomainError && err.statusCode === 404
    );
  });

  it('2. validates SSRF/URL safety, handles missing config and undecryptable encrypted credentials cleanly', async () => {
    // SSRF & malformed URL validation
    const unsafeUrls = [
      'http://localhost:8080',
      'http://127.0.0.1:8080',
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.5:8080',
      'http://192.168.1.50:8080',
      'http://172.16.0.10:8080',
      'ftp://evo.example.com',
      'https://user:pass@evo.example.com',
      'not-a-url'
    ];
    for (const url of unsafeUrls) {
      const check = validateEvolutionBaseUrl(url);
      assert.equal(check.ok, false, `Expected unsafe URL to be rejected: ${url}`);
    }
    const safeCheck = validateEvolutionBaseUrl('https://evo.example.com///');
    assert.equal(safeCheck.ok, true);
    if (safeCheck.ok) {
      assert.equal(safeCheck.normalizedUrl, 'https://evo.example.com');
    }

    // Missing server env config returns EVOLUTION_NOT_CONFIGURED
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Sem Env'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    const noEnvRes = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(noEnvRes.result.ok, false);
    assert.equal(noEnvRes.result.code, 'EVOLUTION_NOT_CONFIGURED');
    assert.equal(noEnvRes.channel.status, 'error');

    // Undecryptable / corrupted encrypted credentials return safe error without crashing or leaking ciphertext
    const rawRecord = commSqliteDevStore.getChannelById(alphaAdmin.organizationId, ch.id);
    assert.ok(rawRecord);
    commSqliteDevStore.upsertChannel({
      ...rawRecord,
      credentials_encrypted: 'v1:corrupted-iv:corrupted-tag:corrupted-ciphertext'
    });

    const corruptRes = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(corruptRes.result.ok, false);
    assert.equal(corruptRes.result.code, 'COMM_CREDENTIALS_DECRYPT_FAILED');
    assert.ok(!corruptRes.result.userMessage.includes('corrupted-ciphertext'));
  });

  it('3. prevents legacy doiseme_* collision and preserves legacy evolutionService.ts behavior intact', async () => {
    // Auto-generated instance name uses comm_ prefix, never doiseme_
    const autoName = buildHubInstanceName('org-alpha-1111', 'channel-uuid-9999');
    assert.ok(autoName.startsWith('comm_'));
    assert.equal(isLegacyInstanceName(autoName), false);
    assert.equal(isLegacyInstanceName('doiseme_barbearia_abc12345'), true);

    // Reject explicit doiseme_* instance name on Hub channel creation
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'evolution',
          display_name: 'Tentativa colisao legado',
          external_instance_id: 'doiseme_loja_12345678'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 400 &&
        err.code === 'LEGACY_INSTANCE_COLLISION_FORBIDDEN'
    );

    // Reject duplicate instance name across channels
    await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Unico',
      external_instance_id: 'comm_unique_inst_01'
    });
    await assert.rejects(
      () =>
        communicationService.createChannel(betaAdmin, {
          provider: 'evolution',
          display_name: 'Outro Canal Mesmo Nome',
          external_instance_id: 'comm_unique_inst_01'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_INSTANCE_CONFLICT'
    );

    // Legacy evolutionService.ts regression checks
    assert.equal(legacyBuildInstanceName('Barbearia Top!', 'abc123456789'), 'doiseme_barbeariatop_abc12345');
    assert.equal(legacyNormalizeWhatsAppNumber('(11) 98888-7777'), '5511988887777');
    assert.equal(legacyFormatBrDate('2026-12-02'), '02/12/2026');
    assert.equal(
      legacyRenderWhatsAppTemplate('Oi {cliente}, agendado em {estabelecimento} às {horario}', {
        cliente: 'Carlos',
        estabelecimento: 'Barbearia Central',
        horario: '14:00'
      }),
      'Oi Carlos, agendado em Barbearia Central às 14:00'
    );
    const legacyTestRes = await legacyTestEvolutionServer({
      apiUrl: '',
      apiKey: '',
      source: 'none'
    });
    assert.equal(legacyTestRes.ok, false);
  });

  it('4. connects via Evolution v2 endpoints, extracts real QR/pairing code, configures authenticated webhook, and updates state', async () => {
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-evo-api-key-987654';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://saas.example.com';

    const calls: Array<{ url: string; method: string; body?: any; headers: Record<string, string> }> = [];
    let webhookSecretSent = '';

    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      const headers = (init?.headers || {}) as Record<string, string>;
      const parsedBody = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body: parsedBody, headers });

      if (url.includes('/instance/connectionState/')) {
        return makeJsonResponse({ error: 'Not Found' }, 404);
      }
      if (url.endsWith('/instance/create')) {
        assert.equal(parsedBody.integration, 'WHATSAPP-BAILEYS');
        assert.equal(headers.apikey, 'secret-evo-api-key-987654');
        return makeJsonResponse({ instance: { instanceName: parsedBody.instanceName, status: 'created' } }, 201);
      }
      if (url.includes('/instance/connect/')) {
        return makeJsonResponse({
          base64: VALID_QR_DATA_URL,
          pairingCode: 'ABCD-1234'
        });
      }
      if (url.includes('/webhook/set/')) {
        webhookSecretSent = parsedBody?.webhook?.headers?.['x-comm-webhook-secret'] || '';
        assert.ok(webhookSecretSent.length >= 32);
        assert.ok(String(parsedBody?.webhook?.url || '').startsWith('https://saas.example.com/api/comm/webhooks/evolution/'));
        assert.deepEqual(parsedBody?.webhook?.events, [
          'CONNECTION_UPDATE',
          'MESSAGES_UPSERT',
          'QRCODE_UPDATED'
        ]);
        return makeJsonResponse({ webhook: { enabled: true } });
      }
      return makeJsonResponse({ ok: true });
    });

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Atendimento Secundario'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    const connectOut = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(connectOut.result.ok, true);
    assert.equal(connectOut.result.code, 'EVOLUTION_QR_READY');
    assert.equal(connectOut.channel.status, 'connecting');
    assert.equal(connectOut.channel.has_webhook_secret, true);
    assert.equal(connectOut.result.details?.qrBase64, VALID_QR_DATA_URL);
    assert.equal(connectOut.result.details?.pairingCode, 'ABCD-1234');
    assert.equal(connectOut.result.details?.webhookConfigured, true);

    // Ensure QR validation helper accepts valid base64 and rejects dangerous schemes
    assert.equal(extractValidQrDataUrl({ base64: VALID_PNG_BASE64 }), VALID_QR_DATA_URL);
    assert.equal(extractValidQrDataUrl({ base64: 'javascript:alert(1)' }), null);

    // Now simulate status check when phone has scanned QR -> state: open + ownerJid discovered
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/instance/connectionState/')) {
        return makeJsonResponse({ instance: { instanceName: ch.external_instance_id, state: 'open' } });
      }
      if (url.includes('/instance/fetchInstances')) {
        return makeJsonResponse([
          {
            name: ch.external_instance_id,
            ownerJid: '5511977771111@s.whatsapp.net'
          }
        ]);
      }
      return makeJsonResponse({});
    });

    const statusOut = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(statusOut.result.ok, true);
    assert.equal(statusOut.channel.status, 'connected');
    assert.equal(statusOut.channel.phone_e164, '5511977771111');

    // Verify no leakage of apiKey, raw webhookSecret, or QR base64 in audit logs or public channel view
    const logs = await communicationService.listAuditLogs(alphaAdmin);
    const serializedAll = JSON.stringify({ ch: statusOut.channel, logs });
    assert.ok(!serializedAll.includes('secret-evo-api-key-987654'));
    assert.ok(!serializedAll.includes(webhookSecretSent));
    assert.ok(!serializedAll.includes(VALID_PNG_BASE64));
  });

  it('5. executes safe remote logout on disconnect and remote logout+delete on channel removal', async () => {
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-evo-key-delete-test';

    const hitPaths: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      hitPaths.push(`${String(init?.method || 'GET').toUpperCase()} ${new URL(url).pathname}`);
      return makeJsonResponse({ status: 'SUCCESS' });
    });

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Remover',
      external_instance_id: 'comm_test_del_01'
    });

    const discOut = await communicationService.disconnectChannel(alphaAdmin, ch.id);
    assert.equal(discOut.result.ok, true);
    assert.equal(discOut.channel.status, 'disconnected');
    assert.ok(hitPaths.includes('DELETE /instance/logout/comm_test_del_01'));

    // Failed remote logout reflects real error instead of faking disconnected success
    setEvolutionAdapterFetchForTests(async () => makeJsonResponse({ message: 'Internal failure' }, 500));
    const failedDisc = await communicationService.disconnectChannel(alphaAdmin, ch.id);
    assert.equal(failedDisc.result.ok, false);
    assert.equal(failedDisc.channel.status, 'error');

    // Safe delete calls remote logout + remote delete before deleting DB record
    const delPaths: string[] = [];
    setEvolutionAdapterFetchForTests(async (input, init) => {
      delPaths.push(`${String(init?.method || 'GET').toUpperCase()} ${new URL(String(input)).pathname}`);
      return makeJsonResponse({ status: 'SUCCESS' });
    });
    const delOut = await communicationService.deleteChannel(alphaAdmin, ch.id);
    assert.equal(delOut.remoteResult?.ok, true);
    assert.ok(delPaths.includes('DELETE /instance/logout/comm_test_del_01'));
    assert.ok(delPaths.includes('DELETE /instance/delete/comm_test_del_01'));

    const remaining = await communicationService.listChannels(alphaAdmin);
    assert.equal(remaining.length, 0);
  });

  it('6. verifies webhook secret (fail-closed), instance binding, idempotency, out-of-order guard, messages & QR scrubbing', async () => {
    const rawWebhookSecret = 'whsec_test_99887766554433221100';
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Webhook',
      external_instance_id: 'comm_webhook_inst_01',
      webhook_secret: rawWebhookSecret
    });

    // Reject unknown channel -> 401
    await assert.rejects(
      () =>
        communicationService.processEvolutionWebhook({
          channelId: 'nonexistent-channel',
          incomingSecret: rawWebhookSecret,
          payload: { event: 'connection.update' }
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 401 &&
        err.code === 'COMM_WEBHOOK_UNAUTHORIZED'
    );

    // Reject wrong secret -> 401
    await assert.rejects(
      () =>
        communicationService.processEvolutionWebhook({
          channelId: ch.id,
          incomingSecret: 'wrong-secret',
          payload: { event: 'connection.update', instance: 'comm_webhook_inst_01' }
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 401 &&
        err.code === 'COMM_WEBHOOK_UNAUTHORIZED'
    );

    // Reject mismatched instance name -> 403
    await assert.rejects(
      () =>
        communicationService.processEvolutionWebhook({
          channelId: ch.id,
          incomingSecret: rawWebhookSecret,
          payload: {
            event: 'connection.update',
            instance: 'comm_other_tenant_instance',
            data: { state: 'open' }
          }
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_WEBHOOK_INSTANCE_MISMATCH'
    );

    // Valid connection.update -> connected
    const connRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_webhook_inst_01',
        date_time: '2026-12-02T12:00:00.000Z',
        apikey: 'must-never-be-stored-in-events',
        data: { state: 'open' }
      }
    });
    assert.equal(connRes.accepted, true);
    assert.equal(connRes.duplicate, false);
    assert.equal(connRes.ignored, false);

    let channels = await communicationService.listChannels(alphaAdmin);
    assert.equal(channels[0].status, 'connected');

    // Out-of-order older connection.update ('close' from 11:55) MUST NOT regress status
    const staleRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_webhook_inst_01',
        date_time: '2026-12-02T11:55:00.000Z',
        data: { state: 'close', statusReason: 408 }
      }
    });
    assert.equal(staleRes.accepted, true);
    assert.equal(staleRes.ignored, true);
    channels = await communicationService.listChannels(alphaAdmin);
    assert.equal(channels[0].status, 'connected');

    // Valid inbound messages.upsert -> creates contact, conversation, message
    const msgPayload = {
      event: 'messages.upsert',
      instance: 'comm_webhook_inst_01',
      date_time: '2026-12-02T12:05:00.000Z',
      data: {
        key: {
          remoteJid: '5511966664444@s.whatsapp.net',
          fromMe: false,
          id: 'WAMID_INBOUND_001'
        },
        pushName: 'Fernanda Cliente',
        message: { conversation: 'Olá, gostaria de agendar!' },
        messageTimestamp: 1796213100
      }
    };
    const msgRes1 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: msgPayload
    });
    assert.equal(msgRes1.accepted, true);
    assert.equal(msgRes1.duplicate, false);

    // Duplicate delivery of same webhook event -> idempotent duplicate: true
    const msgRes2 = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: msgPayload
    });
    assert.equal(msgRes2.accepted, true);
    assert.equal(msgRes2.duplicate, true);

    const convs = await communicationService.listConversations(alphaAdmin);
    assert.equal(convs.length, 1);
    const msgs = await communicationService.listMessages(alphaAdmin, convs[0].id);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].direction, 'inbound');
    assert.equal(msgs[0].body, 'Olá, gostaria de agendar!');

    // Group message (@g.us) is safely ignored
    const groupRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'messages.upsert',
        instance: 'comm_webhook_inst_01',
        data: {
          key: { remoteJid: '12036304444444@g.us', fromMe: false, id: 'WAMID_GROUP_1' },
          message: { conversation: 'Mensagem de grupo' }
        }
      }
    });
    assert.equal(groupRes.ignored, true);

    // qrcode.updated scrubs QR base64 and apikey before persisting comm_events
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'qrcode.updated',
        instance: 'comm_webhook_inst_01',
        date_time: '2026-12-02T12:06:00.000Z',
        apikey: 'secret-in-qr-webhook',
        data: { qrcode: { base64: VALID_QR_DATA_URL } }
      }
    });

    const events = await communicationService.listEvents(alphaAdmin);
    const eventsJson = JSON.stringify(events);
    assert.ok(!eventsJson.includes('must-never-be-stored-in-events'));
    assert.ok(!eventsJson.includes('secret-in-qr-webhook'));
    assert.ok(!eventsJson.includes(VALID_PNG_BASE64));
    assert.ok(!eventsJson.includes(rawWebhookSecret));

    // Also test direct sanitizer
    const sanitized = sanitizeEvolutionPayloadForStorage({
      apikey: 'abc',
      nested: { base64: VALID_QR_DATA_URL, token: 'xyz', ok: 'keep' }
    });
    assert.equal(sanitized.apikey, '[REDACTED]');
    assert.equal((sanitized.nested as any).base64, '[REDACTED]');
    assert.equal((sanitized.nested as any).token, '[REDACTED]');
    assert.equal((sanitized.nested as any).ok, 'keep');
  });

  it('7. handles Evolution API failures (401, 500, timeout, invalid non-JSON, empty QR) honestly', async () => {
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-key-failure-tests';

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Falhas'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    // HTTP 401
    setEvolutionAdapterFetchForTests(async () => makeJsonResponse({ error: 'Unauthorized' }, 401));
    let out = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_AUTH_FAILED');

    // Timeout (AbortError)
    setEvolutionAdapterFetchForTests(async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    });
    out = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_TIMEOUT');

    // JSON HTTP 500 error -> EVOLUTION_HTTP_ERROR
    setEvolutionAdapterFetchForTests(async () => makeJsonResponse({ message: 'Server error' }, 500));
    out = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_HTTP_ERROR');

    // Non-JSON HTML 502 response -> EVOLUTION_INVALID_RESPONSE
    setEvolutionAdapterFetchForTests(async () => {
      return new Response('<html><body>502 Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' }
      });
    });
    out = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_INVALID_RESPONSE');

    // Non-JSON 200 HTML (e.g. proxy landing page instead of Evolution JSON)
    setEvolutionAdapterFetchForTests(async () => {
      return new Response('<html>Not Evolution JSON</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' }
      });
    });
    out = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_INVALID_RESPONSE');

    // Empty QR response
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/instance/connectionState/')) return makeJsonResponse({}, 404);
      if (url.endsWith('/instance/create')) return makeJsonResponse({ instance: {} }, 201);
      if (url.includes('/instance/connect/')) return makeJsonResponse({ count: 0 });
      return makeJsonResponse({});
    });
    out = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(out.result.ok, false);
    assert.equal(out.result.code, 'EVOLUTION_QR_UNAVAILABLE');
  });

  it('8. executes safe manual individual text sending only on connected Evolution channels, respecting opt-out & idempotency', async () => {
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-key-send-test';

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Envio Manual'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    // Disconnected channel MUST block sending
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
          toPhone: '11988887777',
          body: 'Teste desconectado'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_NOT_CONNECTED'
    );

    // Mark channel connected via status check
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/instance/connectionState/')) {
        return makeJsonResponse({ instance: { state: 'open' } });
      }
      if (url.includes('/instance/fetchInstances')) {
        return makeJsonResponse([]);
      }
      return makeJsonResponse({});
    });
    const connectedCheck = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(connectedCheck.channel.status, 'connected');

    // Opted-out / suppressed contact MUST be blocked BEFORE calling Evolution
    await communicationService.recordOptOut(alphaAdmin, {
      phone: '11911112222',
      reason: 'Cliente pediu SAIR'
    });
    let evolutionCalledForOptOut = false;
    setEvolutionAdapterFetchForTests(async () => {
      evolutionCalledForOptOut = true;
      return makeJsonResponse({});
    });
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
          toPhone: '11911112222',
          body: 'Nao pode enviar'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CONTACT_OPTED_OUT'
    );
    assert.equal(evolutionCalledForOptOut, false);

    // Connected channel + valid recipient -> sends once and persists message + respects idempotency
    let sendCalls = 0;
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.includes('/message/sendText/')) {
        sendCalls += 1;
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.number, '5511955556666');
        assert.equal(body.text, 'Olá! Seu pedido está pronto.');
        return makeJsonResponse({ key: { id: 'EVO_MSG_OUT_777' } });
      }
      return makeJsonResponse({});
    });

    const firstSend = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '(11) 95555-6666',
      body: 'Olá! Seu pedido está pronto.',
      idempotencyKey: 'manual-send-unique-1'
    });
    assert.equal(firstSend.result.ok, true);
    assert.equal(firstSend.message.status, 'sent');
    assert.equal(firstSend.message.external_message_id, 'EVO_MSG_OUT_777');
    assert.equal(sendCalls, 1);

    // Same idempotencyKey MUST NOT call Evolution again
    const secondSend = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11955556666',
      body: 'Olá! Seu pedido está pronto.',
      idempotencyKey: 'manual-send-unique-1'
    });
    assert.equal(secondSend.result.code, 'MESSAGE_ALREADY_SENT_IDEMPOTENT');
    assert.equal(secondSend.message.id, firstSend.message.id);
    assert.equal(sendCalls, 1);

    // Disconnected Meta Cloud channel rejects manual send with 409 CHANNEL_NOT_CONNECTED
    await communicationService.setOfficialModuleAccess(masterActor, alphaAdmin.organizationId, {
      enabled: true,
      status: 'enabled'
    });
    const metaCh = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Desconectado'
    });
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, metaCh.id, {
          toPhone: '11955556666',
          body: 'Tentativa Meta'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 409 &&
        err.code === 'CHANNEL_NOT_CONNECTED'
    );
  });

  it('9. guarantees atomic pre-send idempotency under concurrency and blocks duplicate resend after EVOLUTION_TIMEOUT', async () => {
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-key-concurrency-test';

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Concorrencia'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    setEvolutionAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/instance/connectionState/')) {
        return makeJsonResponse({ instance: { state: 'open' } });
      }
      return makeJsonResponse([]);
    });
    await communicationService.checkChannelStatus(alphaAdmin, ch.id);

    // Simultaneous duplicate requests with same idempotencyKey MUST invoke Evolution ONLY ONCE
    let sendHttpCalls = 0;
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes('/message/sendText/')) {
        sendHttpCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 40));
        return makeJsonResponse({ key: { id: 'EVO_CONCURRENT_001' } });
      }
      return makeJsonResponse({});
    });

    const [resA, resB] = await Promise.all([
      communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
        toPhone: '11944445555',
        body: 'Mensagem concorrente',
        idempotencyKey: 'concurrent-key-001'
      }),
      communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
        toPhone: '11944445555',
        body: 'Mensagem concorrente',
        idempotencyKey: 'concurrent-key-001'
      })
    ]);

    assert.equal(sendHttpCalls, 1, 'Evolution API sendText must only be invoked once under concurrent duplicate requests');
    const results = [resA, resB];
    const sentOne = results.find((r) => r.result.ok);
    const inProgressOne = results.find((r) => !r.result.ok);
    assert.ok(sentOne);
    assert.ok(inProgressOne);
    assert.equal(inProgressOne.result.code, 'MESSAGE_DISPATCH_IN_PROGRESS');
    assert.equal(sentOne.message.id, inProgressOne.message.id);

    const msgsAfterConcurrent = await communicationService.listMessages(alphaAdmin, sentOne.conversation.id);
    assert.equal(msgsAfterConcurrent.length, 1);

    // Timeout uncertainty: AbortError marks dispatch_state=timeout_uncertain and prevents automatic duplicate resend
    let timeoutCalls = 0;
    setEvolutionAdapterFetchForTests(async () => {
      timeoutCalls += 1;
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    });

    const timeoutFirst = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11944445555',
      body: 'Mensagem com timeout',
      idempotencyKey: 'timeout-key-001'
    });
    assert.equal(timeoutFirst.result.ok, false);
    assert.equal(timeoutFirst.result.code, 'EVOLUTION_TIMEOUT');
    assert.equal(timeoutFirst.message.status, 'failed');
    assert.equal((timeoutFirst.message.metadata_json as any)?.dispatch_state, 'timeout_uncertain');
    assert.equal(timeoutCalls, 1);

    // Retry with the same key MUST return MESSAGE_TIMEOUT_UNCERTAIN without calling Evolution again
    const timeoutRetry = await communicationService.sendManualTextMessage(alphaAdmin, ch.id, {
      toPhone: '11944445555',
      body: 'Mensagem com timeout',
      idempotencyKey: 'timeout-key-001'
    });
    assert.equal(timeoutRetry.result.ok, false);
    assert.equal(timeoutRetry.result.code, 'MESSAGE_TIMEOUT_UNCERTAIN');
    assert.equal(timeoutCalls, 1);
  });

  it('10. hardens webhooks against concurrent duplicates, missing instance, future timestamp poisoning, failed-event retry & malformed payloads', async () => {
    const rawWebhookSecret = 'whsec_audit_hardening_1234567890';
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Audit Webhook',
      external_instance_id: 'comm_audit_wh_01',
      webhook_secret: rawWebhookSecret
    });

    // Missing instance on actionable connection.update -> rejected with 403
    await assert.rejects(
      () =>
        communicationService.processEvolutionWebhook({
          channelId: ch.id,
          incomingSecret: rawWebhookSecret,
          payload: {
            event: 'connection.update',
            data: { state: 'open' }
          }
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 403 &&
        err.code === 'COMM_WEBHOOK_INSTANCE_MISMATCH'
    );

    // Future-skewed timestamp (year 2099) is clamped so last_checked_at cannot be poisoned
    await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_audit_wh_01',
        date_time: '2099-01-01T00:00:00.000Z',
        data: { state: 'open' }
      }
    });
    let updatedChannels = await communicationService.listChannels(alphaAdmin);
    assert.equal(updatedChannels[0].status, 'connected');
    assert.ok(
      Date.parse(updatedChannels[0].last_checked_at || '') < Date.now() + 60_000,
      'last_checked_at must be clamped to server time when payload timestamp is far in the future'
    );

    // Subsequent real disconnect event with current timestamp is NOT falsely discarded as stale
    const nextIso = new Date(Date.now() + 2000).toISOString();
    const realClose = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: {
        event: 'connection.update',
        instance: 'comm_audit_wh_01',
        date_time: nextIso,
        data: { state: 'close' }
      }
    });
    assert.equal(realClose.ignored, false);
    updatedChannels = await communicationService.listChannels(alphaAdmin);
    assert.equal(updatedChannels[0].status, 'disconnected');

    // Concurrent duplicate webhook deliveries create ONLY 1 event and 1 message
    const concurrentMsgPayload = {
      event: 'messages.upsert',
      instance: 'comm_audit_wh_01',
      date_time: new Date().toISOString(),
      data: {
        key: {
          remoteJid: '5511933332222@s.whatsapp.net',
          fromMe: false,
          id: 'WAMID_CONCURRENT_999'
        },
        pushName: 'Cliente Concorrente',
        message: { conversation: 'Mensagem duplicada simultanea' }
      }
    };

    const [whA, whB] = await Promise.all([
      communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: rawWebhookSecret,
        payload: concurrentMsgPayload
      }),
      communicationService.processEvolutionWebhook({
        channelId: ch.id,
        incomingSecret: rawWebhookSecret,
        payload: concurrentMsgPayload
      })
    ]);
    assert.equal([whA.duplicate, whB.duplicate].filter(Boolean).length, 1);

    const convs = await communicationService.listConversations(alphaAdmin);
    assert.equal(convs.length, 1);
    const msgs = await communicationService.listMessages(alphaAdmin, convs[0].id);
    assert.equal(msgs.length, 1);

    // Failed event retry recovery: pre-seed a failed event with attempts=1 and re-deliver same webhook
    const retryTimestamp = new Date(Date.now() + 5000).toISOString();
    const retryPayload = {
      event: 'connection.update',
      instance: 'comm_audit_wh_01',
      date_time: retryTimestamp,
      data: { state: 'open' }
    };
    const eventKey = parseEvolutionWebhookPayload(ch.id, retryPayload).eventKey;
    commSqliteDevStore.recordEventIdempotent({
      id: 'evt-failed-retry-1',
      organization_id: alphaAdmin.organizationId,
      event_key: eventKey,
      direction: 'inbound',
      source: 'evolution_webhook',
      provider: 'evolution',
      event_type: 'connection.update',
      payload_json: {},
      status: 'failed',
      attempts: 1,
      max_attempts: 3,
      next_retry_at: null,
      last_error: 'Transient DB outage',
      processed_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });

    const retryRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: retryPayload
    });
    assert.equal(retryRes.accepted, true);
    assert.equal(retryRes.duplicate, false);
    const eventsAfterRetry = await communicationService.listEvents(alphaAdmin);
    const retriedEvent = eventsAfterRetry.find((e) => e.id === 'evt-failed-retry-1');
    assert.ok(retriedEvent);
    assert.equal(retriedEvent.status, 'processed');
    assert.equal(retriedEvent.attempts, 2);

    // Malformed non-actionable payload handled safely without crashing
    const malformedRes = await communicationService.processEvolutionWebhook({
      channelId: ch.id,
      incomingSecret: rawWebhookSecret,
      payload: { event: 12345 as any, data: null as any }
    });
    assert.equal(malformedRes.accepted, true);
    assert.equal(malformedRes.ignored, true);
  });

  it('11. blocks SSRF redirects and IPv6/CGNAT hosts, skips duplicate /instance/create on QR refresh, and supports v2.0 webhook fallback', async () => {
    // Extended SSRF checks: IPv6 loopback/ULA/link-local/IPv4-mapped, CGNAT, *.localhost
    const extraUnsafeUrls = [
      'http://[::1]:8080',
      'http://[fc00::1]:8080',
      'http://[fe80::1]:8080',
      'http://[::ffff:127.0.0.1]:8080',
      'http://100.64.0.15:8080',
      'http://evil.localhost:8080'
    ];
    for (const url of extraUnsafeUrls) {
      const check = validateEvolutionBaseUrl(url);
      assert.equal(check.ok, false, `Expected private/IPv6/CGNAT URL to be blocked: ${url}`);
    }
    // Public VPS domain and public IPv4 remain allowed
    assert.equal(validateEvolutionBaseUrl('https://evo.minhavps.com.br').ok, true);
    assert.equal(validateEvolutionBaseUrl('http://203.0.113.10:8080').ok, true);

    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'secret-key-ssrf-and-qr-test';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://saas.example.com';

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal SSRF e QR Refresh',
      external_instance_id: 'comm_qr_refresh_01'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    // HTTP 302 redirect MUST be blocked with EVOLUTION_REDIRECT_BLOCKED and redirect: 'manual'
    setEvolutionAdapterFetchForTests(async (_input, init) => {
      assert.equal(init?.redirect, 'manual');
      return new Response('', {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data' }
      });
    });
    const redirectCheck = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(redirectCheck.result.ok, false);
    assert.equal(redirectCheck.result.code, 'EVOLUTION_REDIRECT_BLOCKED');

    // QR refresh on an already-existing instance skips POST /instance/create and falls back to v2.0 webhook schema on HTTP 400
    const calledEndpoints: string[] = [];
    let webhookAttempts = 0;
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      const pathname = new URL(url).pathname;
      calledEndpoints.push(`${method} ${pathname}`);

      if (pathname.startsWith('/instance/connectionState/')) {
        return makeJsonResponse({ instance: { state: 'connecting' } }, 200);
      }
      if (pathname.startsWith('/instance/connect/')) {
        return makeJsonResponse({ base64: VALID_QR_DATA_URL, pairingCode: 'EFGH-5678' }, 200);
      }
      if (pathname.startsWith('/webhook/set/')) {
        webhookAttempts += 1;
        const parsedBody = JSON.parse(String(init?.body || '{}'));
        if (webhookAttempts === 1) {
          assert.ok(parsedBody.webhook, 'First attempt should use v2.1/v2.2 wrapped webhook payload');
          return makeJsonResponse({ status: 400, message: 'Bad Request' }, 400);
        }
        assert.equal(parsedBody.enabled, true, 'Second attempt should fall back to v2.0 top-level payload');
        assert.equal(parsedBody.webhook_by_events, false);
        assert.ok(parsedBody.headers?.['x-comm-webhook-secret']);
        return makeJsonResponse({ enabled: true }, 200);
      }
      return makeJsonResponse({});
    });

    const refreshOut = await communicationService.initiateChannelConnection(alphaAdmin, ch.id);
    assert.equal(refreshOut.result.ok, true);
    assert.equal(refreshOut.result.code, 'EVOLUTION_QR_READY');
    assert.equal(refreshOut.result.details?.qrTtlSeconds, 55);
    assert.equal(refreshOut.result.details?.webhookConfigured, true);
    assert.equal(webhookAttempts, 2);
    assert.ok(
      !calledEndpoints.some((ep) => ep.includes('/instance/create')),
      'QR refresh on an existing instance must NOT call POST /instance/create again'
    );
  });

  it('12. enforces backend-only Evolution server configuration (blocks client apiUrl/apiKey overrides)', async () => {
    await assert.rejects(
      () =>
        communicationService.createChannel(alphaAdmin, {
          provider: 'evolution',
          display_name: 'Tentativa Override URL',
          credentials_json: {
            apiUrl: 'https://attacker.example.com',
            apiKey: 'stolen-key'
          }
        }),
      (err: unknown) => {
        assert.ok(err instanceof CommDomainError);
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, 'EVOLUTION_BACKEND_ONLY_CONFIG');
        return true;
      }
    );

    // Express router blocks ANY client-supplied credentials_json on POST /comm/channels for evolution
    const { createCommunicationRouter } = await import('../src/modules/communication/routes.js');
    const router = createCommunicationRouter({
      authenticateToken: (req: any, _res, next) => {
        req.user = {
          id: alphaAdmin.userId,
          barbershopId: alphaAdmin.organizationId,
          role: alphaAdmin.role,
          email: alphaAdmin.email
        };
        next();
      },
      requireMaster: (_req, _res, next) => next()
    });

    const expressApp = (await import('express')).default();
    expressApp.use( (await import('express')).default.json() );
    expressApp.use('/api', router);

    const server = await new Promise<import('http').Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as import('net').AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/comm/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'evolution',
          display_name: 'Canal com credencial no client',
          credentials_json: { token: 'client-supplied-secret' }
        })
      });
      assert.equal(res.status, 400);
      const body = (await res.json()) as { code?: string };
      assert.equal(body.code, 'EVOLUTION_BACKEND_ONLY_CONFIG');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('13. runs non-secret Evolution v2 diagnostics and explicit reconnect (restart + QR + webhook sync) with strict tenant isolation', async () => {
    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Diagnostico',
      external_instance_id: 'comm_diag_01'
    });

    // Cross-tenant access to diagnose/reconnect MUST return 404
    await assert.rejects(
      () => communicationService.diagnoseChannel(betaAdmin, ch.id),
      (err: unknown) => {
        assert.ok(err instanceof CommDomainError);
        assert.equal(err.statusCode, 404);
        return true;
      }
    );
    await assert.rejects(
      () => communicationService.reconnectChannel(betaAdmin, ch.id),
      (err: unknown) => {
        assert.ok(err instanceof CommDomainError);
        assert.equal(err.statusCode, 404);
        return true;
      }
    );

    // 1) Diagnose when EVOLUTION_API_URL / EVOLUTION_API_KEY are missing
    const missingDiag = await communicationService.diagnoseChannel(alphaAdmin, ch.id);
    assert.equal(missingDiag.diagnostics.overallStatus, 'error');
    assert.equal(
      missingDiag.diagnostics.checks.find((c) => c.key === 'backend_config')?.code,
      'EVOLUTION_NOT_CONFIGURED'
    );

    // 2) Configure backend-only env vars and mock remote 401 auth failure
    process.env.EVOLUTION_API_URL = 'https://evo.example.com';
    process.env.EVOLUTION_API_KEY = 'super-secret-evo-key-987654';
    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://saas.example.com';

    setEvolutionAdapterFetchForTests(async () =>
      makeJsonResponse({ error: 'Unauthorized super-secret-evo-key-987654' }, 401)
    );
    const authFailDiag = await communicationService.diagnoseChannel(alphaAdmin, ch.id);
    assert.equal(authFailDiag.diagnostics.overallStatus, 'error');
    assert.equal(
      authFailDiag.diagnostics.checks.find((c) => c.key === 'remote_connection')?.code,
      'EVOLUTION_AUTH_FAILED'
    );
    const serializedDiag = JSON.stringify(authFailDiag);
    assert.equal(serializedDiag.includes('super-secret-evo-key-987654'), false);
    assert.equal(serializedDiag.includes('evo.example.com'), false);

    // 3) Reconnect blocked before risk acknowledgement
    await assert.rejects(
      () => communicationService.reconnectChannel(alphaAdmin, ch.id),
      (err: unknown) => {
        assert.ok(err instanceof CommDomainError);
        assert.equal(err.code, 'EVOLUTION_RISK_ACK_REQUIRED');
        return true;
      }
    );

    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    // 4) Reconnect triggers PUT /instance/restart and falls back to /instance/connect QR + /webhook/set
    const calls: string[] = [];
    let stateQueryCount = 0;
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = new URL(String(input));
      const method = String(init?.method || 'GET').toUpperCase();
      calls.push(`${method} ${url.pathname}`);

      if (url.pathname === '/instance/connectionState/comm_diag_01') {
        stateQueryCount += 1;
        return makeJsonResponse({ instance: { state: 'close' } }, 200);
      }
      if (url.pathname === '/instance/restart/comm_diag_01') {
        assert.equal(method, 'PUT');
        return makeJsonResponse({ restarted: true }, 200);
      }
      if (url.pathname === '/instance/connect/comm_diag_01') {
        return makeJsonResponse({ base64: VALID_QR_DATA_URL, pairingCode: 'RECN-4321' }, 200);
      }
      if (url.pathname === '/webhook/set/comm_diag_01') {
        return makeJsonResponse({ enabled: true }, 200);
      }
      return makeJsonResponse({});
    });

    const reconnectQrOut = await communicationService.reconnectChannel(alphaAdmin, ch.id);
    assert.equal(reconnectQrOut.result.ok, true);
    assert.equal(reconnectQrOut.result.code, 'EVOLUTION_QR_READY');
    assert.equal(reconnectQrOut.result.details?.restarted, true);
    assert.equal(reconnectQrOut.result.details?.webhookConfigured, true);
    assert.equal(reconnectQrOut.channel.status, 'connecting');
    assert.ok(calls.includes('PUT /instance/restart/comm_diag_01'));
    assert.ok(calls.includes('GET /instance/connect/comm_diag_01'));
    assert.ok(calls.includes('POST /webhook/set/comm_diag_01'));
    assert.ok(stateQueryCount >= 2);

    // 5) Healthy diagnostic once COMM_ENCRYPTION_KEY is set, Evolution instance is open, and remote webhook matches channel
    process.env.COMM_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/instance/connectionState/comm_diag_01') {
        return makeJsonResponse({ instance: { state: 'open' } }, 200);
      }
      if (url.pathname === '/webhook/find/comm_diag_01') {
        return makeJsonResponse(
          {
            enabled: true,
            url: `https://saas.example.com/api/comm/webhooks/evolution/${ch.id}`
          },
          200
        );
      }
      return makeJsonResponse({});
    });

    const healthyDiag = await communicationService.diagnoseChannel(alphaAdmin, ch.id);
    assert.equal(healthyDiag.diagnostics.overallStatus, 'healthy');
    assert.equal(healthyDiag.diagnostics.liveState, 'open');
    assert.equal(healthyDiag.diagnostics.webhookReady, true);
    assert.ok(healthyDiag.diagnostics.checks.every((c) => c.status === 'ok'));
  });

  it('14. ignores AI Studio preview APP_URL, heals preview/origin/event-desynced webhooks, and honors Master platform_settings Evolution credentials', async () => {
    // 1) Ephemeral AI Studio preview hosts (cookie-gated) MUST NOT be used as webhook targets
    process.env.APP_URL = 'https://ais-dev-abc123456.us-west1.run.app';
    delete process.env.COMM_WEBHOOK_PUBLIC_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    assert.equal(resolvePublicWebhookBaseUrl(), null);

    process.env.APP_URL = 'https://ais-pre-xyz987654.us-west1.run.app';
    process.env.VERCEL_URL = 'doisemepro.vercel.app';
    assert.equal(resolvePublicWebhookBaseUrl(), 'https://doisemepro.vercel.app');

    // 2) Master platform_settings credentials work even when process.env.EVOLUTION_API_* are unset
    delete process.env.EVOLUTION_API_URL;
    delete process.env.EVOLUTION_API_KEY;
    setRuntimePlatformEvolutionConfig({
      apiUrl: 'https://evo-master-db.example.com/',
      apiKey: 'master-db-secret-key-554433'
    });

    process.env.COMM_WEBHOOK_PUBLIC_URL = 'https://doisemepro.vercel.app';

    const ch = await communicationService.createChannel(alphaAdmin, {
      provider: 'evolution',
      display_name: 'Canal Agendamento AutoHeal',
      external_instance_id: 'comm_autoheal_01',
      webhook_secret: 'whsec_initial_1234567890abcdef'
    });
    await communicationService.acceptEvolutionRisk(alphaAdmin, ch.id, true);

    const rawChannel = commSqliteDevStore.getChannelById(alphaAdmin.organizationId, ch.id);
    assert.ok(rawChannel);

    // 3) inspectEvolutionWebhook detects preview host, origin mismatch, AND missing MESSAGES_UPSERT event
    setEvolutionAdapterFetchForTests(async (input) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://evo-master-db.example.com');
      if (url.pathname === '/webhook/find/comm_autoheal_01') {
        return makeJsonResponse({
          enabled: true,
          url: `https://ais-dev-abc123456.us-west1.run.app/api/comm/webhooks/evolution/${ch.id}`,
          events: ['CONNECTION_UPDATE', 'MESSAGES_UPSERT']
        });
      }
      return makeJsonResponse({});
    });

    const previewInspection = await inspectEvolutionWebhook(rawChannel);
    assert.equal(previewInspection.needsSync, true);
    assert.equal(previewInspection.reason, 'EVOLUTION_WEBHOOK_PREVIEW_HOST');

    // Missing MESSAGES_UPSERT event must also trigger needsSync
    setEvolutionAdapterFetchForTests(async () =>
      makeJsonResponse({
        enabled: true,
        url: `https://doisemepro.vercel.app/api/comm/webhooks/evolution/${ch.id}`,
        events: ['CONNECTION_UPDATE']
      })
    );
    const missingEventInspection = await inspectEvolutionWebhook(rawChannel);
    assert.equal(missingEventInspection.needsSync, true);
    assert.equal(missingEventInspection.reason, 'EVOLUTION_WEBHOOK_MISSING_MESSAGES_EVENT');

    // 4) checkChannelStatus automatically re-syncs webhook from poisoned preview URL back to production HTTPS
    let syncedWebhookUrl = '';
    setEvolutionAdapterFetchForTests(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/instance/connectionState/comm_autoheal_01') {
        return makeJsonResponse({ instance: { state: 'open' } });
      }
      if (url.pathname === '/instance/fetchInstances') {
        return makeJsonResponse([{ name: 'comm_autoheal_01', ownerJid: '5511999887766@s.whatsapp.net' }]);
      }
      if (url.pathname === '/webhook/find/comm_autoheal_01') {
        return makeJsonResponse({
          enabled: true,
          url: `https://ais-dev-abc123456.us-west1.run.app/api/comm/webhooks/evolution/${ch.id}`,
          events: ['CONNECTION_UPDATE', 'MESSAGES_UPSERT']
        });
      }
      if (url.pathname === '/webhook/set/comm_autoheal_01') {
        const parsed = JSON.parse(String(init?.body || '{}'));
        syncedWebhookUrl = String(parsed?.webhook?.url || '');
        return makeJsonResponse({ webhook: { enabled: true } });
      }
      return makeJsonResponse({});
    });

    const healedStatus = await communicationService.checkChannelStatus(alphaAdmin, ch.id);
    assert.equal(healedStatus.result.ok, true);
    assert.equal(healedStatus.channel.status, 'connected');
    assert.equal(healedStatus.result.details?.webhookConfigured, true);
    assert.equal(
      syncedWebhookUrl,
      `https://doisemepro.vercel.app/api/comm/webhooks/evolution/${ch.id}`
    );
  });
});

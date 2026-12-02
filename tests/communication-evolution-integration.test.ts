import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { communicationService } from '../src/modules/communication/core/communicationService.js';
import {
  setEvolutionAdapterFetchForTests,
  validateEvolutionBaseUrl,
  buildHubInstanceName,
  isLegacyInstanceName,
  extractValidQrDataUrl,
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
  });

  afterEach(() => {
    setEvolutionAdapterFetchForTests(null);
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

    // Meta Cloud channel cannot use Evolution manual send route (remains Stage 4)
    await communicationService.setOfficialModuleAccess(masterActor, alphaAdmin.organizationId, {
      enabled: true,
      status: 'enabled'
    });
    const metaCh = await communicationService.createChannel(alphaAdmin, {
      provider: 'meta_cloud',
      display_name: 'Meta Futuro'
    });
    await assert.rejects(
      () =>
        communicationService.sendManualTextMessage(alphaAdmin, metaCh.id, {
          toPhone: '11955556666',
          body: 'Tentativa Meta'
        }),
      (err: unknown) =>
        err instanceof CommDomainError &&
        err.statusCode === 400 &&
        err.code === 'SEND_ONLY_SUPPORTED_ON_EVOLUTION_IN_STAGE_3'
    );
  });
});

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import type { AddressInfo } from 'node:net';
import {
  isExplicitLocalDevMode,
  isMachineWebhookPath,
  isStrictStagingOrProductionRuntime,
  resolveBackendSupabaseConfig,
  sanitizeUrlForLog,
  validateCommEncryptionKey,
  validateRuntimeConfiguration
} from '../src/config/envConfig.js';
import {
  SupabaseConfigError,
  assertBackendSupabaseConfigured,
  getBackendSupabaseStatus,
  isBackendSupabaseConfigured,
  supabaseAdmin
} from '../src/db/supabaseAdmin.js';
import {
  decryptChannelSecret,
  encryptChannelSecret,
  isEncryptionKeyConfigured
} from '../src/modules/communication/core/crypto.js';
import { commRepository } from '../src/modules/communication/storage/commRepository.js';
import {
  commSqliteDevStore,
  isProductionOrVercelRuntime
} from '../src/modules/communication/storage/commSqliteDevStore.js';
import { createCommunicationRouter } from '../src/modules/communication/routes.js';
import { CommDomainError } from '../src/modules/communication/types.js';
import { buildInstanceName, renderWhatsAppTemplate } from '../src/services/evolutionService.js';

const MANAGED_ENV_KEYS = [
  'NODE_ENV',
  'APP_ENV',
  'VERCEL',
  'VERCEL_ENV',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'JWT_SECRET',
  'COMM_ENCRYPTION_KEY',
  'COMM_STORAGE_MODE',
  'COMM_LOCAL_DEV_DB_PATH',
  'APP_URL',
  'META_APP_SECRET',
  'META_WEBHOOK_VERIFY_TOKEN',
  'EVOLUTION_API_URL',
  'EVOLUTION_API_KEY'
] as const;

let savedEnv: Record<string, string | undefined> = {};

function snapshotEnv() {
  savedEnv = {};
  for (const key of MANAGED_ENV_KEYS) {
    savedEnv[key] = process.env[key];
  }
}

function restoreEnv() {
  for (const key of MANAGED_ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
}

function clearManagedEnv() {
  for (const key of MANAGED_ENV_KEYS) {
    delete process.env[key];
  }
}

function signMetaPayload(rawBody: string, appSecret: string): string {
  const digest = crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

async function startTestServer(app: express.Express): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  };
}

describe('Etapa 4.5 — Prontidão de Homologação Segura', () => {
  beforeEach(() => {
    snapshotEnv();
    clearManagedEnv();
  });

  afterEach(() => {
    restoreEnv();
    if (!isStrictStagingOrProductionRuntime(process.env)) {
      commSqliteDevStore.resetForTests(':memory:');
    }
  });

  it('1. Ausência de Supabase em staging/produção não usa fallback embutido nem VITE_SUPABASE_* e não faz chamadas de rede', async () => {
    const originalFetch = globalThis.fetch;
    let outboundFetchCalls = 0;
    globalThis.fetch = (async () => {
      outboundFetchCalls += 1;
      throw new Error('Nenhuma requisição externa deveria ocorrer sem configuração do Supabase.');
    }) as typeof fetch;

    try {
      const strictProfiles: Array<Partial<NodeJS.ProcessEnv>> = [
        { NODE_ENV: 'production' },
        { APP_ENV: 'staging', NODE_ENV: 'development' },
        { VERCEL: '1' },
        { VERCEL_ENV: 'preview' }
      ];

      for (const profile of strictProfiles) {
        clearManagedEnv();
        Object.assign(process.env, profile);
        // Mesmo com variáveis VITE_* preenchidas, backend administrativo NÃO pode usá-las como fallback
        process.env.VITE_SUPABASE_URL = 'https://staging-frontend-only.supabase.co';
        process.env.VITE_SUPABASE_ANON_KEY = 'synthetic-frontend-anon-key-not-for-admin';

        assert.equal(isStrictStagingOrProductionRuntime(process.env), true);
        assert.equal(isBackendSupabaseConfigured(process.env), false);

        const resolved = resolveBackendSupabaseConfig(process.env);
        assert.equal(resolved.configured, false);
        assert.equal(resolved.url, undefined);
        assert.equal(resolved.serviceRoleKey, undefined);
        assert.deepEqual(resolved.missing, ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);

        const queryResult = await supabaseAdmin.from('barbershops').select('id').limit(1);
        assert.equal(queryResult.data, null);
        assert.ok(queryResult.error);
        assert.equal(queryResult.error.code, 'SUPABASE_CONFIG_MISSING');
        assert.ok(!queryResult.error.message.includes('omirtjuxuornolywneak'));
        assert.ok(!queryResult.error.message.includes('staging-frontend-only'));

        assert.throws(() => assertBackendSupabaseConfigured(process.env), SupabaseConfigError);
      }

      assert.equal(outboundFetchCalls, 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('2. Ausência ou incoerência de configuração administrativa produz erro explícito 503 sanitizado e relatório claro', async () => {
    process.env.APP_ENV = 'staging';
    process.env.NODE_ENV = 'production';
    process.env.SUPABASE_URL = 'https://staging-a.supabase.co';
    process.env.VITE_SUPABASE_URL = 'https://staging-b.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key-synthetic-value-abc123456';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'anon-key-synthetic-value-abc123456'; // erro: igual à ANON
    process.env.VITE_SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';
    process.env.JWT_SECRET = 'CHANGE_ME_TO_A_LONG_RANDOM_SECRET';
    process.env.APP_URL = 'http://insecure-staging.example.org';

    const report = validateRuntimeConfiguration(process.env);
    assert.equal(report.ok, false);
    assert.equal(report.isStrictRuntime, true);
    assert.equal(report.runtimeLabel, 'staging');
    assert.ok(report.missing.includes('COMM_ENCRYPTION_KEY'));

    const issueVars = new Set(report.issues.map((i) => i.variable));
    assert.ok(issueVars.has('SUPABASE_SERVICE_ROLE_KEY'));
    assert.ok(issueVars.has('VITE_SUPABASE_URL'));
    assert.ok(issueVars.has('VITE_SUPABASE_ANON_KEY'));
    assert.ok(issueVars.has('JWT_SECRET'));
    assert.ok(issueVars.has('COMM_ENCRYPTION_KEY'));
    assert.ok(issueVars.has('APP_URL'));

    // Meta e Evolution NÃO são obrigatórios para subir a aplicação
    const validStagingEnv: NodeJS.ProcessEnv = {
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      SUPABASE_URL: 'https://isolated-homolog.supabase.co',
      SUPABASE_ANON_KEY: 'synthetic-anon-token-staging-0001',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role-token-staging-9999',
      VITE_SUPABASE_URL: 'https://isolated-homolog.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'synthetic-anon-token-staging-0001',
      JWT_SECRET: 'synthetic-jwt-secret-with-strong-entropy-0123456789',
      COMM_ENCRYPTION_KEY: 'a'.repeat(64),
      APP_URL: 'https://homolog.doiseme.internal'
    };
    const validReport = validateRuntimeConfiguration(validStagingEnv);
    assert.equal(validReport.ok, true);
    assert.equal(validReport.missing.length, 0);
    assert.equal(validReport.issues.length, 0);
    assert.equal(validReport.optionalProviders.evolutionConfigured, false);
    assert.equal(validReport.optionalProviders.metaWebhookConfigured, false);

    // commRepository falha explicitamente com 503 SUPABASE_CONFIG_MISSING quando não configurado
    clearManagedEnv();
    process.env.APP_ENV = 'staging';
    await assert.rejects(
      () => commRepository.getSettings('org-staging-1'),
      (err: any) => err instanceof CommDomainError && err.statusCode === 503 && err.code === 'SUPABASE_CONFIG_MISSING'
    );

    const storageStatus = await commRepository.getStorageStatus();
    assert.equal(storageStatus.mode, 'supabase');
    assert.equal(storageStatus.isProductionOrVercel, true);
    assert.equal(storageStatus.hasServiceRoleKey, false);
    assert.ok(storageStatus.tables.every((t) => !t.ready && t.error?.startsWith('SUPABASE_CONFIG_MISSING:')));
  });

  it('3. Modo local SQLite só funciona quando ativado explicitamente em ambiente local e é bloqueado em staging/produção/Vercel', async () => {
    // 3a. Em dev local SEM COMM_STORAGE_MODE=local_dev -> modo local desativado; ausência de Supabase falha explicitamente
    process.env.NODE_ENV = 'development';
    assert.equal(isExplicitLocalDevMode(process.env), false);
    await assert.rejects(
      () => commRepository.getSettings('org-local-implicit'),
      (err: any) => err instanceof CommDomainError && err.statusCode === 503 && err.code === 'SUPABASE_CONFIG_MISSING'
    );

    // 3b. Mesmo com NODE_ENV=test SEM COMM_STORAGE_MODE=local_dev -> NÃO ativa modo local implicitamente
    process.env.NODE_ENV = 'test';
    assert.equal(isExplicitLocalDevMode(process.env), false);

    // 3c. Com COMM_STORAGE_MODE=local_dev em ambiente local -> funciona normalmente com SQLite em memória
    process.env.NODE_ENV = 'development';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    commSqliteDevStore.resetForTests(':memory:');
    assert.equal(isExplicitLocalDevMode(process.env), true);
    const localSettings = await commRepository.getSettings('org-local-explicit');
    assert.equal(localSettings, null);
    const localStatus = await commRepository.getStorageStatus();
    assert.equal(localStatus.mode, 'local_dev');
    assert.equal(localStatus.tables.every((t) => t.ready), true);

    // 3d. Em staging/produção/Vercel, mesmo com COMM_STORAGE_MODE=local_dev -> estritamente bloqueado
    const strictEnvs: Array<Partial<NodeJS.ProcessEnv>> = [
      { NODE_ENV: 'production', COMM_STORAGE_MODE: 'local_dev' },
      { APP_ENV: 'staging', NODE_ENV: 'development', COMM_STORAGE_MODE: 'local_dev' },
      { VERCEL: '1', COMM_STORAGE_MODE: 'local_dev' },
      { VERCEL_ENV: 'preview', COMM_STORAGE_MODE: 'local_dev' }
    ];

    for (const envCase of strictEnvs) {
      clearManagedEnv();
      Object.assign(process.env, envCase);
      assert.equal(isProductionOrVercelRuntime(process.env), true);
      assert.equal(isExplicitLocalDevMode(process.env), false);
      assert.throws(
        () => commSqliteDevStore.getSettings('org-blocked'),
        (err: any) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_SUPABASE_REQUIRED_IN_PRODUCTION'
      );
      const report = validateRuntimeConfiguration(process.env);
      assert.ok(report.issues.some((i) => i.variable === 'COMM_STORAGE_MODE' && i.code === 'LOCAL_MODE_FORBIDDEN'));
    }
  });

  it('4. Ausência, placeholder ou fraqueza de COMM_ENCRYPTION_KEY em staging/produção bloqueia criptografia e descriptografia', () => {
    // Primeiro cifra em modo local com chave fixa para testar bloqueio também na descriptografia
    process.env.NODE_ENV = 'development';
    process.env.COMM_ENCRYPTION_KEY = 'f'.repeat(64);
    const ciphertext = encryptChannelSecret('synthetic-channel-token');
    assert.equal(decryptChannelSecret(ciphertext), 'synthetic-channel-token');

    const strictEnvs: Array<Partial<NodeJS.ProcessEnv>> = [
      { NODE_ENV: 'production' },
      { APP_ENV: 'staging', NODE_ENV: 'development' },
      { VERCEL: '1' },
      { VERCEL_ENV: 'preview' }
    ];

    for (const strictProfile of strictEnvs) {
      // 4a. Ausente -> 503 COMM_ENCRYPTION_KEY_MISSING
      clearManagedEnv();
      Object.assign(process.env, strictProfile);
      assert.equal(isEncryptionKeyConfigured(), false);
      assert.throws(
        () => encryptChannelSecret('token-test'),
        (err: any) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_ENCRYPTION_KEY_MISSING'
      );
      assert.throws(
        () => decryptChannelSecret(ciphertext),
        (err: any) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_ENCRYPTION_KEY_MISSING'
      );

      // 4b. Placeholder -> 503 COMM_ENCRYPTION_KEY_INVALID
      process.env.COMM_ENCRYPTION_KEY = 'CHANGE_ME_ENCRYPTION_KEY_VALUE_1234567890';
      assert.equal(validateCommEncryptionKey(process.env).valid, false);
      assert.throws(
        () => encryptChannelSecret('token-test'),
        (err: any) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_ENCRYPTION_KEY_INVALID'
      );

      // 4c. Chave curta (< 32 chars e não hex-64) -> 503 COMM_ENCRYPTION_KEY_INVALID
      process.env.COMM_ENCRYPTION_KEY = 'short-weak-key';
      assert.throws(
        () => encryptChannelSecret('token-test'),
        (err: any) =>
          err instanceof CommDomainError &&
          err.statusCode === 503 &&
          err.code === 'COMM_ENCRYPTION_KEY_INVALID'
      );

      // 4d. Chave válida 64-hex funciona normalmente em staging/produção
      process.env.COMM_ENCRYPTION_KEY = 'f'.repeat(64);
      assert.equal(isEncryptionKeyConfigured(), true);
      assert.equal(decryptChannelSecret(ciphertext), 'synthetic-channel-token');
    }

    // 4e. Em desenvolvimento local sem chave, chave efêmera continua permitida
    clearManagedEnv();
    process.env.NODE_ENV = 'development';
    const devEncrypted = encryptChannelSecret('dev-only-secret');
    assert.equal(decryptChannelSecret(devEncrypted), 'dev-only-secret');
  });

  it('5. Segredos nunca aparecem em relatórios de validação, mensagens de erro, logs sanitizados ou respostas HTTP', async () => {
    const syntheticSecrets = {
      serviceRole: 'SYNTH_SERVICE_ROLE_SECRET_9876543210_DO_NOT_LEAK',
      anonKey: 'SYNTH_ANON_KEY_SECRET_1122334455_DO_NOT_LEAK',
      jwtSecret: 'SYNTH_JWT_SHORT_999',
      encKey: 'SYNTH_ENC_SHORT_888',
      urlPassword: 'SYNTH_URL_PASS_777',
      metaAppSecret: 'SYNTH_META_APP_SECRET_666'
    };

    process.env.APP_ENV = 'staging';
    process.env.NODE_ENV = 'production';
    process.env.SUPABASE_URL = `https://admin:${syntheticSecrets.urlPassword}@staging.supabase.co`;
    process.env.SUPABASE_ANON_KEY = syntheticSecrets.anonKey;
    process.env.SUPABASE_SERVICE_ROLE_KEY = syntheticSecrets.anonKey; // força erro de colisão
    process.env.VITE_SUPABASE_URL = 'https://other-project.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = syntheticSecrets.serviceRole;
    process.env.JWT_SECRET = syntheticSecrets.jwtSecret;
    process.env.COMM_ENCRYPTION_KEY = syntheticSecrets.encKey;
    process.env.APP_URL = `https://user:${syntheticSecrets.urlPassword}@homolog.doiseme.internal`;
    process.env.META_APP_SECRET = syntheticSecrets.metaAppSecret;

    const report = validateRuntimeConfiguration(process.env);
    const backendStatus = getBackendSupabaseStatus(process.env);
    const configError = new SupabaseConfigError(backendStatus);
    const sanitizedLogUrl = sanitizeUrlForLog(process.env.SUPABASE_URL);

    // Também verifica resposta HTTP de erro da Central quando Supabase está mal configurado
    const app = express();
    app.use(express.json());
    const commRouter = createCommunicationRouter({
      authenticateToken: (req: any, _res, next) => {
        req.user = { id: 'usr-1', role: 'admin', barbershopId: 'org-1', email: 'owner@test.local' };
        next();
      },
      requireMaster: (_req, _res, next) => next()
    });
    app.use('/api', commRouter);
    const srv = await startTestServer(app);
    try {
      const resp = await fetch(`${srv.baseUrl}/api/comm/overview`);
      assert.equal(resp.status, 503);
      const httpBody = await resp.text();

      const serializedArtifacts = [
        JSON.stringify(report),
        JSON.stringify({ missing: backendStatus.missing, issues: backendStatus.issues }),
        configError.message,
        sanitizedLogUrl,
        httpBody
      ].join('\n');

      for (const secretVal of Object.values(syntheticSecrets)) {
        assert.ok(
          !serializedArtifacts.includes(secretVal),
          `Segredo vazou em resposta/relatório sanitizado.`
        );
      }
      assert.equal(sanitizedLogUrl, 'https://staging.supabase.co');
    } finally {
      await srv.close();
    }
  });

  it('6. Webhooks preservam validação HMAC/token/fail-closed e são separados do globalApiLimiter mantendo limitadores dedicados', async () => {
    process.env.NODE_ENV = 'development';
    process.env.COMM_STORAGE_MODE = 'local_dev';
    process.env.COMM_ENCRYPTION_KEY = 'b'.repeat(64);
    process.env.META_APP_SECRET = 'meta-test-hmac-secret-0123456789';
    process.env.META_WEBHOOK_VERIFY_TOKEN = 'meta-verify-token-012345';
    commSqliteDevStore.resetForTests(':memory:');

    // Verifica helper de separação de rotas webhook vs rotas comuns
    assert.equal(isMachineWebhookPath('/comm/webhooks/meta'), true);
    assert.equal(isMachineWebhookPath('/comm/webhooks/meta/'), true);
    assert.equal(isMachineWebhookPath('/comm/webhooks/evolution/chan-123'), true);
    assert.equal(isMachineWebhookPath('/webhooks/mercadopago'), true);
    assert.equal(isMachineWebhookPath('/comm/overview'), false);
    assert.equal(isMachineWebhookPath('/admin/whatsapp/status'), false);
    assert.equal(isMachineWebhookPath('/health'), false);

    // Monta app espelhando exatamente o padrão do server.ts:
    // globalApiLimiter muito baixo (max: 2) com skip para webhooks + commRouter com limitadores dedicados
    const app = express();
    app.use(
      express.json({
        verify: (req: any, _res, buf) => {
          const rawTarget =
            typeof req.originalUrl === 'string' && req.originalUrl
              ? req.originalUrl
              : typeof req.url === 'string'
                ? req.url
                : '';
          const pathname = rawTarget.split('?')[0];
          if (pathname === '/api/comm/webhooks/meta' || pathname === '/api/comm/webhooks/meta/') {
            req.rawBody = Buffer.from(buf);
          }
        }
      })
    );

    const api = express.Router();
    const tightGlobalLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 2,
      standardHeaders: true,
      legacyHeaders: false,
      validate: false,
      skip: (req) => isMachineWebhookPath(req.path),
      handler: (_req, res) => {
        res.status(429).json({ error: 'Global limit reached', code: 'GLOBAL_RATE_LIMITED' });
      }
    });
    api.use(tightGlobalLimiter);

    // Rota comum e rota legada simulada sob o globalApiLimiter
    api.get('/admin/whatsapp/status', (_req, res) => {
      res.status(200).json({ legacy: true, status: 'ok' });
    });

    api.use(
      createCommunicationRouter({
        authenticateToken: (req: any, _res, next) => {
          req.user = { id: 'usr-1', role: 'admin', barbershopId: 'org-1', email: 'owner@test.local' };
          next();
        },
        requireMaster: (_req, _res, next) => next()
      })
    );
    app.use('/api', api);

    const srv = await startTestServer(app);
    try {
      // 6a. Meta GET handshake válido e inválido (executa 4 vezes > max: 2 do globalApiLimiter sem cair no global!)
      for (let i = 0; i < 4; i++) {
        const challenge = `challenge-${i}`;
        const okResp = await fetch(
          `${srv.baseUrl}/api/comm/webhooks/meta?hub.mode=subscribe&hub.verify_token=${process.env.META_WEBHOOK_VERIFY_TOKEN}&hub.challenge=${challenge}`
        );
        assert.equal(okResp.status, 200);
        assert.equal(await okResp.text(), challenge);
      }

      const badTokenResp = await fetch(
        `${srv.baseUrl}/api/comm/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123`
      );
      assert.equal(badTokenResp.status, 403);

      // 6b. Meta POST HMAC-SHA256 rejeita assinatura inválida e aceita assinatura válida
      const payload = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: []
      });
      const badSigResp = await fetch(`${srv.baseUrl}/api/comm/webhooks/meta`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': 'sha256=' + '0'.repeat(64)
        },
        body: payload
      });
      assert.equal(badSigResp.status, 401);

      const goodSigResp = await fetch(`${srv.baseUrl}/api/comm/webhooks/meta`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hub-signature-256': signMetaPayload(payload, process.env.META_APP_SECRET!)
        },
        body: payload
      });
      assert.equal(goodSigResp.status, 200);
      const goodSigJson = (await goodSigResp.json()) as any;
      assert.equal(goodSigJson.accepted, true);

      // 6c. Evolution POST webhook continua fail-closed (rejeita sem segredo / canal inexistente) e não cai no globalApiLimiter
      const evoResp = await fetch(`${srv.baseUrl}/api/comm/webhooks/evolution/chan-nonexistent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ event: 'connection.update', data: {} })
      });
      assert.ok([401, 403, 404].includes(evoResp.status));

      // 7. Rotas normais / legadas continuam protegidas pelo globalApiLimiter (1ª e 2ª OK, 3ª -> 429)
      const r1 = await fetch(`${srv.baseUrl}/api/admin/whatsapp/status`);
      const r2 = await fetch(`${srv.baseUrl}/api/admin/whatsapp/status`);
      const r3 = await fetch(`${srv.baseUrl}/api/admin/whatsapp/status`);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      const r3Json = (await r3.json()) as any;
      assert.equal(r3Json.code, 'GLOBAL_RATE_LIMITED');
    } finally {
      await srv.close();
    }
  });

  it('7. Módulo legado da Evolution API preserva convenção doiseme_* e templates sem alteração', () => {
    const instanceName = buildInstanceName('Shop Alpha', 'shop-01');
    assert.ok(instanceName.startsWith('doiseme_'));
    const rendered = renderWhatsAppTemplate('Olá {cliente}, seu horário é {horario}.', {
      cliente: 'Cliente Teste',
      horario: '14:00'
    });
    assert.equal(rendered, 'Olá Cliente Teste, seu horário é 14:00.');
  });

  it('8. Endpoints de status não expõem segredos e webhook Meta preserva idempotência e isolamento sem envio externo', async () => {
    const originalFetch = globalThis.fetch;
    let outboundExternalCalls = 0;
    globalThis.fetch = (async (input: any, init?: any) => {
      const target = typeof input === 'string' ? input : input?.url || '';
      if (!target.startsWith('http://127.0.0.1:')) {
        outboundExternalCalls += 1;
        throw new Error('Nenhuma chamada externa deveria ocorrer durante teste seguro de idempotência.');
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      process.env.NODE_ENV = 'development';
      process.env.COMM_STORAGE_MODE = 'local_dev';
      process.env.COMM_ENCRYPTION_KEY = 'c'.repeat(64);
      process.env.META_APP_SECRET = 'SYNTH_META_WEBHOOK_SECRET_STAGE46_ONLY';
      process.env.META_WEBHOOK_VERIFY_TOKEN = 'SYNTH_META_VERIFY_TOKEN_STAGE46_ONLY';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'SYNTH_SERVICE_ROLE_KEY_STAGE46_ONLY';
      commSqliteDevStore.resetForTests(':memory:');

      // Configura organização isolada com módulo oficial habilitado e canal Meta conectado em memória
      const now = new Date().toISOString();
      await commRepository.upsertSettings({
        organization_id: 'org-staging-iso',
        timezone: 'America/Sao_Paulo',
        quiet_hours_enabled: false,
        quiet_hours_start: '22:00',
        quiet_hours_end: '08:00',
        max_automated_messages_per_contact_per_day: 3,
        human_takeover_default_pause_minutes: 60,
        allow_staff_takeover: true,
        auto_resume_bot_after_pause: false,
        official_module_enabled: true,
        official_module_status: 'enabled',
        official_module_updated_by: 'master-1',
        official_module_updated_at: now,
        created_at: now,
        updated_at: now
      });

      await commRepository.upsertChannel({
        id: 'chan-meta-iso',
        organization_id: 'org-staging-iso',
        provider: 'meta_cloud',
        display_name: 'Meta Staging Iso',
        phone_e164: '+5511999990001',
        status: 'connected',
        last_error_code: null,
        last_error_message: null,
        last_checked_at: now,
        external_instance_id: null,
        meta_waba_id: 'waba-iso-001',
        meta_phone_number_id: 'pnid-iso-001',
        coexistence_eligible: null,
        credentials_encrypted: encryptChannelSecret(JSON.stringify({ access_token: 'SYNTH_META_CHANNEL_TOKEN_STAGE46' })),
        webhook_secret_hash: null,
        risk_ack_accepted_at: null,
        risk_ack_user_id: null,
        risk_ack_version: null,
        created_at: now,
        updated_at: now
      });

      const app = express();
      app.use(
        express.json({
          verify: (req: any, _res, buf) => {
            const rawTarget = (req.originalUrl || req.url || '').split('?')[0];
            if (rawTarget === '/api/comm/webhooks/meta' || rawTarget === '/api/comm/webhooks/meta/') {
              req.rawBody = Buffer.from(buf);
            }
          }
        })
      );
      app.use(
        '/api',
        createCommunicationRouter({
          authenticateToken: (req: any, _res, next) => {
            req.user = {
              id: 'usr-admin-iso',
              role: 'admin',
              barbershopId: 'org-staging-iso',
              email: 'admin@iso.local'
            };
            next();
          },
          requireMaster: (_req, _res, next) => next()
        })
      );

      const srv = await startTestServer(app);
      try {
        // 8a. /api/comm/storage-status e /api/comm/overview nunca vazam segredos
        const [statusResp, overviewResp, crossTenantResp] = await Promise.all([
          fetch(`${srv.baseUrl}/api/comm/storage-status`),
          fetch(`${srv.baseUrl}/api/comm/overview`),
          fetch(`${srv.baseUrl}/api/comm/overview?organization_id=org-other-tenant`)
        ]);
        assert.equal(statusResp.status, 200);
        assert.equal(overviewResp.status, 200);
        assert.equal(crossTenantResp.status, 403);

        const combinedBody = `${await statusResp.text()}\n${await overviewResp.text()}\n${await crossTenantResp.text()}`;
        for (const secret of [
          'SYNTH_META_WEBHOOK_SECRET_STAGE46_ONLY',
          'SYNTH_META_VERIFY_TOKEN_STAGE46_ONLY',
          'SYNTH_SERVICE_ROLE_KEY_STAGE46_ONLY',
          'SYNTH_META_CHANNEL_TOKEN_STAGE46',
          'c'.repeat(64)
        ]) {
          assert.ok(!combinedBody.includes(secret), 'Segredo vazou em endpoint de status/overview.');
        }

        // 8b. Idempotência de webhook Meta assinado (mesmo wamid enviado 2x -> 1 processado, 1 duplicado)
        const webhookPayload = JSON.stringify({
          object: 'whatsapp_business_account',
          entry: [
            {
              id: 'waba-iso-001',
              changes: [
                {
                  field: 'messages',
                  value: {
                    messaging_product: 'whatsapp',
                    metadata: {
                      display_phone_number: '5511999990001',
                      phone_number_id: 'pnid-iso-001'
                    },
                    contacts: [{ profile: { name: 'Contato Teste' }, wa_id: '5511988887777' }],
                    messages: [
                      {
                        from: '5511988887777',
                        id: 'wamid.STAGE46_IDEMPOTENCY_001',
                        timestamp: String(Math.floor(Date.now() / 1000)),
                        type: 'text',
                        text: { body: 'Teste inbound idempotente' }
                      }
                    ]
                  }
                }
              ]
            }
          ]
        });

        const sig = signMetaPayload(webhookPayload, process.env.META_APP_SECRET!);
        const first = await fetch(`${srv.baseUrl}/api/comm/webhooks/meta`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
          body: webhookPayload
        });
        assert.equal(first.status, 200);
        const firstJson = (await first.json()) as any;
        assert.equal(firstJson.accepted, true);
        assert.equal(firstJson.processedCount, 1);
        assert.equal(firstJson.duplicateCount, 0);

        const second = await fetch(`${srv.baseUrl}/api/comm/webhooks/meta`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig },
          body: webhookPayload
        });
        assert.equal(second.status, 200);
        const secondJson = (await second.json()) as any;
        assert.equal(secondJson.accepted, true);
        assert.equal(secondJson.processedCount, 0);
        assert.equal(secondJson.duplicateCount, 1);

        assert.equal(outboundExternalCalls, 0);
      } finally {
        await srv.close();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});


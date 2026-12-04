import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EVOLUTION_KEEPALIVE_INTERVAL_MS,
  createEvolutionKeepaliveRunner,
  resolveEvolutionKeepaliveTarget,
  sanitizeKeepaliveError
} from '../src/services/evolutionKeepaliveService.js';

test('Intervalo configurado da checagem silenciosa é exatamente 10 minutos', () => {
  assert.equal(EVOLUTION_KEEPALIVE_INTERVAL_MS, 10 * 60 * 1000);
});

test('Checagem silenciosa envia exatamente 1 GET / sem apikey, sem payload e sem mensagens WhatsApp', async () => {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const infoLogs: string[] = [];
  let now = 1_700_000_000_000;

  const runner = createEvolutionKeepaliveRunner({
    env: {
      NODE_ENV: 'production',
      EVOLUTION_API_URL: 'https://evolution-api-v2-3-8-bro2.onrender.com/message/sendText/abc?leak=secret'
    } as NodeJS.ProcessEnv,
    nowFn: () => {
      now += 25;
      return now;
    },
    logger: {
      info: (prefix, msg) => infoLogs.push(`${prefix} ${msg}`),
      warn: () => {}
    },
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), init });
      return new Response(
        JSON.stringify({ status: 200, message: 'Welcome to the Evolution API, it is working!' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch
  });

  const result = await runner.runCheck();

  assert.equal(result.ok, true);
  assert.equal(result.skipped, undefined);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.targetOrigin, 'https://evolution-api-v2-3-8-bro2.onrender.com');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://evolution-api-v2-3-8-bro2.onrender.com/');
  assert.equal(requests[0].init?.method, 'GET');
  assert.equal(requests[0].init?.redirect, 'manual');
  assert.equal(requests[0].init?.body, undefined);

  const hdrs = requests[0].init?.headers as Record<string, string>;
  assert.equal(hdrs.apikey, undefined);
  assert.equal(hdrs.Authorization, undefined);
  assert.equal(infoLogs.length, 1);
  assert.equal(infoLogs[0].includes('leak=secret'), false);

  const status = await runner.getStatus();
  assert.equal(status.totalChecks, 1);
  assert.equal(status.totalFailures, 0);
  assert.equal(status.consecutiveFailures, 0);
  assert.equal(status.lastOk, true);
  assert.equal(status.source, 'env_evolution');
});

test('Bloqueia URLs locais, privadas, credenciais embutidas e HTTP inseguro em produção (SSRF/TLS)', async () => {
  const blockedUrls = [
    'http://127.0.0.1:10000',
    'http://localhost:8080',
    'http://169.254.169.254/latest/meta-data',
    'https://10.0.0.5',
    'https://192.168.1.10',
    'https://user:pass@evolution-api-v2-3-8-bro2.onrender.com',
    'http://evolution-api-v2-3-8-bro2.onrender.com',
    'https://example.com'
  ];

  let called = 0;
  for (const badUrl of blockedUrls) {
    const resolved = await resolveEvolutionKeepaliveTarget({
      env: { NODE_ENV: 'production', EVOLUTION_API_URL: badUrl } as NodeJS.ProcessEnv
    });
    assert.equal(resolved.configured, false, `URL bloqueada deveria ser rejeitada: ${badUrl}`);

    const runner = createEvolutionKeepaliveRunner({
      env: { NODE_ENV: 'production', EVOLUTION_API_URL: badUrl } as NodeJS.ProcessEnv,
      fetchFn: (async () => {
        called += 1;
        return new Response('ok', { status: 200 });
      }) as typeof fetch
    });
    const check = await runner.runCheck();
    assert.equal(check.skipped, true);
  }
  assert.equal(called, 0);
});

test('Protege contra execuções simultâneas e aplica cooldown configurável', async () => {
  let fetchCount = 0;
  let now = 1_700_000_000_000;
  const pendingResolvers: Array<(res: Response) => void> = [];

  const runner = createEvolutionKeepaliveRunner({
    env: {
      NODE_ENV: 'production',
      EVOLUTION_KEEPALIVE_URL: 'https://evolution-api-v2-3-8-bro2.onrender.com'
    } as NodeJS.ProcessEnv,
    nowFn: () => now,
    logger: { info: () => {}, warn: () => {} },
    fetchFn: (async () => {
      fetchCount += 1;
      return new Promise<Response>((resolve) => {
        pendingResolvers.push(resolve);
      });
    }) as typeof fetch
  });

  const firstPromise = runner.runCheck({ minIntervalMs: 60_000 });
  // Disparo concorrente síncrono enquanto o primeiro ainda está em andamento
  const concurrentResult = await runner.runCheck({ minIntervalMs: 60_000 });
  assert.equal(concurrentResult.skipped, true);
  assert.equal(concurrentResult.reason, 'already_running');
  assert.equal(fetchCount, 1);

  now += 500;
  pendingResolvers.shift()!(new Response('ok', { status: 200 }));
  const firstResult = await firstPromise;
  assert.equal(firstResult.ok, true);
  assert.equal(firstResult.skipped, undefined);

  // Disparo imediato dentro da janela de cooldown (60s)
  now += 5_000;
  const cooldownResult = await runner.runCheck({ minIntervalMs: 60_000 });
  assert.equal(cooldownResult.skipped, true);
  assert.equal(cooldownResult.reason, 'cooldown_active');
  assert.equal(fetchCount, 1);

  // Após expirar cooldown, executa novamente
  now += 61_000;
  const secondPromise = runner.runCheck({ minIntervalMs: 60_000 });
  // Aguarda um microtask caso resolveTarget seja async
  await Promise.resolve();
  pendingResolvers.shift()!(new Response('ok', { status: 200 }));
  const afterCooldown = await secondPromise;
  assert.equal(afterCooldown.ok, true);
  assert.equal(fetchCount, 2);
});

test('Trata timeout/erro HTTP 503 sem lançar exceção e oculta segredos nos logs', async () => {
  const warnLogs: string[] = [];
  let mode: 'abort' | '503' | '200' = 'abort';

  const runner = createEvolutionKeepaliveRunner({
    env: {
      NODE_ENV: 'production',
      EVOLUTION_API_URL: 'https://evolution-api-v2-3-8-bro2.onrender.com'
    } as NodeJS.ProcessEnv,
    logger: { info: () => {}, warn: (p, m) => warnLogs.push(`${p} ${m}`) },
    fetchFn: (async () => {
      if (mode === 'abort') {
        const err = new Error('The operation was aborted Bearer secret-token-123');
        err.name = 'AbortError';
        throw err;
      }
      if (mode === '503') {
        return new Response('Service Waking Up', { status: 503 });
      }
      return new Response('OK', { status: 200 });
    }) as typeof fetch
  });

  const timeoutRes = await runner.runCheck();
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.httpStatus, null);
  assert.equal(timeoutRes.errorSummary, 'timeout');

  mode = '503';
  const coldStartRes = await runner.runCheck();
  assert.equal(coldStartRes.ok, false);
  assert.equal(coldStartRes.httpStatus, 503);
  assert.equal(coldStartRes.errorSummary, 'HTTP 503');

  let status = await runner.getStatus();
  assert.equal(status.consecutiveFailures, 2);
  assert.equal(status.totalFailures, 2);

  mode = '200';
  const recovered = await runner.runCheck();
  assert.equal(recovered.ok, true);
  assert.equal(recovered.httpStatus, 200);

  status = await runner.getStatus();
  assert.equal(status.consecutiveFailures, 0);
  assert.equal(status.totalChecks, 3);
  assert.equal(warnLogs.every((l) => !l.includes('secret-token-123')), true);
  assert.equal(
    sanitizeKeepaliveError(new Error('Falha em https://evo.teste.com/path?apikey=ABC123 Bearer XYZ999')).includes(
      'ABC123'
    ),
    false
  );
});

test('Respeita EVOLUTION_KEEPALIVE_ENABLED=false sem disparar requisições', async () => {
  let calls = 0;
  const runner = createEvolutionKeepaliveRunner({
    env: {
      NODE_ENV: 'production',
      EVOLUTION_API_URL: 'https://evolution-api-v2-3-8-bro2.onrender.com',
      EVOLUTION_KEEPALIVE_ENABLED: 'false'
    } as NodeJS.ProcessEnv,
    fetchFn: (async () => {
      calls += 1;
      return new Response('ok', { status: 200 });
    }) as typeof fetch
  });

  const res = await runner.runCheck();
  assert.equal(res.skipped, true);
  assert.equal(res.reason, 'keepalive_disabled');
  assert.equal(calls, 0);
});

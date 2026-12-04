import {
  cleanEnvValue,
  isPlaceholderValue,
  isStrictStagingOrProductionRuntime,
  sanitizeUrlForLog,
  validateUrlEnvValue
} from '../config/envConfig.js';
import { validateEvolutionBaseUrl } from '../modules/communication/adapters/evolutionAdapter.js';

export const EVOLUTION_KEEPALIVE_INTERVAL_MS = 10 * 60 * 1000;
export const EVOLUTION_KEEPALIVE_DEFAULT_TIMEOUT_MS = 10_000;
export const EVOLUTION_KEEPALIVE_DEFAULT_COOLDOWN_MS = 60_000;

export type KeepaliveFetchLike = typeof fetch;

export interface EvolutionKeepaliveLogEntry {
  checkedAt: string;
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  httpStatus: number | null;
  durationMs: number;
  targetOrigin: string;
  errorSummary?: string;
}

export interface EvolutionKeepaliveStatusSnapshot {
  enabled: boolean;
  configured: boolean;
  source: 'env_keepalive' | 'env_evolution' | 'database' | 'none';
  targetOrigin: string;
  intervalMs: number;
  running: boolean;
  lastCheckedAt: string | null;
  lastOk: boolean | null;
  lastHttpStatus: number | null;
  lastDurationMs: number | null;
  lastErrorSummary: string | null;
  consecutiveFailures: number;
  totalChecks: number;
  totalFailures: number;
}

export interface EvolutionKeepaliveDeps {
  fetchFn?: KeepaliveFetchLike;
  env?: NodeJS.ProcessEnv;
  resolveDbUrl?: () => Promise<string | null | undefined>;
  nowFn?: () => number;
  logger?: {
    info: (prefix: string, payload: string) => void;
    warn: (prefix: string, payload: string) => void;
  };
  timeoutMs?: number;
}

export interface ResolvedKeepaliveTarget {
  configured: boolean;
  url?: string;
  targetOrigin: string;
  source: 'env_keepalive' | 'env_evolution' | 'database' | 'none';
  reason?: string;
}

export function isEvolutionKeepaliveEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = cleanEnvValue(env.EVOLUTION_KEEPALIVE_ENABLED)?.toLowerCase();
  return raw !== 'false' && raw !== '0' && raw !== 'off';
}

export function sanitizeKeepaliveError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.name === 'AbortError'
        ? 'timeout'
        : err.message
      : String(err || 'unknown_error');

  return String(raw || 'unknown_error')
    .replace(/https?:\/\/[^\s]+/gi, (matched) => sanitizeUrlForLog(matched))
    .replace(/(bearer\s+|apikey[=:\s]+|token[=:\s]+)\S+/gi, '$1[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 140) || 'request_failed';
}

export async function resolveEvolutionKeepaliveTarget(
  deps: Pick<EvolutionKeepaliveDeps, 'env' | 'resolveDbUrl'> = {}
): Promise<ResolvedKeepaliveTarget> {
  const env = deps.env || process.env;
  const strict = isStrictStagingOrProductionRuntime(env);

  let rawUrl = cleanEnvValue(env.EVOLUTION_KEEPALIVE_URL);
  let source: ResolvedKeepaliveTarget['source'] = rawUrl ? 'env_keepalive' : 'none';

  if (!rawUrl) {
    rawUrl = cleanEnvValue(env.EVOLUTION_API_URL);
    if (rawUrl) source = 'env_evolution';
  }

  if (!rawUrl && deps.resolveDbUrl) {
    try {
      const dbRaw = cleanEnvValue((await deps.resolveDbUrl()) || undefined);
      if (dbRaw) {
        rawUrl = dbRaw;
        source = 'database';
      }
    } catch {
      // Never block or leak DB resolution error details
    }
  }

  if (!rawUrl || isPlaceholderValue(rawUrl)) {
    return {
      configured: false,
      targetOrigin: '<nao-configurada>',
      source: 'none',
      reason: 'evolution_url_not_configured'
    };
  }

  const envUrlCheck = validateUrlEnvValue(rawUrl, {
    requireHttps: strict,
    allowLocalhostHttp: false
  });
  if (!envUrlCheck.valid) {
    return {
      configured: false,
      targetOrigin: sanitizeUrlForLog(rawUrl),
      source: 'none',
      reason: envUrlCheck.code || 'invalid_evolution_url'
    };
  }

  const validation = validateEvolutionBaseUrl(rawUrl);
  if (!validation.ok || !validation.normalizedUrl) {
    return {
      configured: false,
      targetOrigin: sanitizeUrlForLog(rawUrl),
      source: 'none',
      reason: validation.code || 'invalid_evolution_url'
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(validation.normalizedUrl);
  } catch {
    return {
      configured: false,
      targetOrigin: '<url-invalida>',
      source: 'none',
      reason: 'invalid_evolution_url'
    };
  }

  if (strict && parsed.protocol !== 'https:') {
    return {
      configured: false,
      targetOrigin: sanitizeUrlForLog(validation.normalizedUrl),
      source: 'none',
      reason: 'https_required'
    };
  }

  const safeOrigin = `${parsed.protocol}//${parsed.host}`;
  return {
    configured: true,
    url: `${safeOrigin}/`,
    targetOrigin: safeOrigin,
    source
  };
}

export function createEvolutionKeepaliveRunner(deps: EvolutionKeepaliveDeps = {}) {
  let inFlight: Promise<EvolutionKeepaliveLogEntry> | null = null;
  let lastCompletedAtMs = 0;

  const statusState: Omit<EvolutionKeepaliveStatusSnapshot, 'enabled' | 'configured' | 'source' | 'targetOrigin' | 'running'> = {
    intervalMs: EVOLUTION_KEEPALIVE_INTERVAL_MS,
    lastCheckedAt: null,
    lastOk: null,
    lastHttpStatus: null,
    lastDurationMs: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    totalChecks: 0,
    totalFailures: 0
  };

  const getNow = () => (deps.nowFn ? deps.nowFn() : Date.now());
  const getFetch = (): KeepaliveFetchLike => deps.fetchFn || fetch;
  const logInfo = deps.logger?.info || ((prefix, msg) => console.info(prefix, msg));
  const logWarn = deps.logger?.warn || ((prefix, msg) => console.warn(prefix, msg));

  async function runCheck(options: { minIntervalMs?: number } = {}): Promise<EvolutionKeepaliveLogEntry> {
    const env = deps.env || process.env;
    const nowStart = getNow();
    const checkedAt = new Date(nowStart).toISOString();

    if (!isEvolutionKeepaliveEnabled(env)) {
      return {
        checkedAt,
        ok: true,
        skipped: true,
        reason: 'keepalive_disabled',
        httpStatus: null,
        durationMs: 0,
        targetOrigin: '<desativado>'
      };
    }

    if (inFlight) {
      return {
        checkedAt,
        ok: true,
        skipped: true,
        reason: 'already_running',
        httpStatus: statusState.lastHttpStatus,
        durationMs: 0,
        targetOrigin: '<em-execucao>'
      };
    }

    const minIntervalMs = Number(options.minIntervalMs || 0);
    if (minIntervalMs > 0 && lastCompletedAtMs > 0 && nowStart - lastCompletedAtMs < minIntervalMs) {
      return {
        checkedAt: statusState.lastCheckedAt || checkedAt,
        ok: statusState.lastOk ?? true,
        skipped: true,
        reason: 'cooldown_active',
        httpStatus: statusState.lastHttpStatus,
        durationMs: statusState.lastDurationMs ?? 0,
        targetOrigin: '<cooldown>'
      };
    }

    const timeoutMs = Math.max(
      1_000,
      Math.min(30_000, Number(deps.timeoutMs || env.EVOLUTION_KEEPALIVE_TIMEOUT_MS || EVOLUTION_KEEPALIVE_DEFAULT_TIMEOUT_MS))
    );

    const execPromise = (async (): Promise<EvolutionKeepaliveLogEntry> => {
      const target = await resolveEvolutionKeepaliveTarget({
        env,
        resolveDbUrl: deps.resolveDbUrl
      });

      if (!target.configured || !target.url) {
        return {
          checkedAt,
          ok: true,
          skipped: true,
          reason: target.reason || 'evolution_url_not_configured',
          httpStatus: null,
          durationMs: 0,
          targetOrigin: target.targetOrigin
        };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let httpStatus: number | null = null;
      let ok = false;
      let errorSummary: string | undefined;

      try {
        const res = await getFetch()(target.url!, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Accept: 'application/json, text/plain, */*',
            'User-Agent': 'Doiseme-Keepalive/1.0'
          }
        });
        httpStatus = res.status;
        // Drain/cancel body immediately to release socket cleanly without retaining payload
        await res.body?.cancel?.().catch(() => {});

        ok = res.status >= 200 && res.status < 400;
        if (!ok) {
          errorSummary = `HTTP ${res.status}`;
        }
      } catch (err) {
        ok = false;
        errorSummary = sanitizeKeepaliveError(err);
      } finally {
        clearTimeout(timer);
      }

      const endMs = getNow();
      const durationMs = Math.max(0, endMs - nowStart);
      lastCompletedAtMs = endMs;

      statusState.lastCheckedAt = checkedAt;
      statusState.lastOk = ok;
      statusState.lastHttpStatus = httpStatus;
      statusState.lastDurationMs = durationMs;
      statusState.lastErrorSummary = errorSummary || null;
      statusState.totalChecks += 1;
      if (ok) {
        statusState.consecutiveFailures = 0;
      } else {
        statusState.consecutiveFailures += 1;
        statusState.totalFailures += 1;
      }

      const entry: EvolutionKeepaliveLogEntry = {
        checkedAt,
        ok,
        httpStatus,
        durationMs,
        targetOrigin: target.targetOrigin,
        ...(errorSummary ? { errorSummary } : {})
      };

      if (ok) {
        logInfo('[EVOLUTION_KEEPALIVE]', JSON.stringify(entry));
      } else {
        logWarn('[EVOLUTION_KEEPALIVE]', JSON.stringify(entry));
      }

      return entry;
    })();

    inFlight = execPromise;
    try {
      return await execPromise;
    } finally {
      inFlight = null;
    }
  }

  async function getStatus(): Promise<EvolutionKeepaliveStatusSnapshot> {
    const env = deps.env || process.env;
    const enabled = isEvolutionKeepaliveEnabled(env);
    const target = await resolveEvolutionKeepaliveTarget({
      env,
      resolveDbUrl: deps.resolveDbUrl
    });

    return {
      enabled,
      configured: target.configured,
      source: target.source,
      targetOrigin: target.targetOrigin,
      running: Boolean(inFlight),
      ...statusState
    };
  }

  return {
    runCheck,
    getStatus
  };
}

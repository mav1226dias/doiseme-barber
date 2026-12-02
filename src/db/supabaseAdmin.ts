import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  resolveBackendSupabaseConfig,
  type BackendSupabaseConfigResult
} from '../config/envConfig.js';

export class SupabaseConfigError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'SUPABASE_CONFIG_MISSING';
  public readonly missing: string[];
  public readonly issues: string[];

  constructor(status: BackendSupabaseConfigResult) {
    const details: string[] = [];
    if (status.missing.length > 0) {
      details.push(`ausentes: ${status.missing.join(', ')}`);
    }
    if (status.issues.length > 0) {
      details.push(`inválidas: ${status.issues.join('; ')}`);
    }
    const suffix = details.length > 0 ? ` (${details.join(' | ')})` : '';
    super(
      `Configuração administrativa do Supabase incompleta no backend${suffix}. Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente; não há fallback para VITE_SUPABASE_* ou projeto embutido.`
    );
    this.name = 'SupabaseConfigError';
    this.missing = [...status.missing];
    this.issues = [...status.issues];
  }
}

export function getBackendSupabaseStatus(
  env: NodeJS.ProcessEnv = process.env
): BackendSupabaseConfigResult {
  return resolveBackendSupabaseConfig(env);
}

export function isBackendSupabaseConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveBackendSupabaseConfig(env).configured;
}

export function assertBackendSupabaseConfigured(env: NodeJS.ProcessEnv = process.env): {
  url: string;
  serviceRoleKey: string;
} {
  const status = resolveBackendSupabaseConfig(env);
  if (!status.configured || !status.url || !status.serviceRoleKey) {
    throw new SupabaseConfigError(status);
  }
  return { url: status.url, serviceRoleKey: status.serviceRoleKey };
}

function buildConfigErrorPayload(status: BackendSupabaseConfigResult) {
  const err = new SupabaseConfigError(status);
  return {
    data: null,
    count: null,
    error: {
      code: err.code,
      message: err.message
    }
  };
}

function createFailClosedQueryBuilder(status: BackendSupabaseConfigResult): any {
  const payload = buildConfigErrorPayload(status);
  const builder: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (val: any) => any, reject?: (reason: any) => any) =>
            Promise.resolve(payload).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (onRejected: (reason: any) => any) => Promise.resolve(payload).catch(onRejected);
        }
        if (prop === 'finally') {
          return (onFinally: () => void) => Promise.resolve(payload).finally(onFinally);
        }
        if (prop === Symbol.toStringTag) {
          return 'SupabaseFailClosedQueryBuilder';
        }
        return () => builder;
      }
    }
  );
  return builder;
}

function createFailClosedStorageClient(status: BackendSupabaseConfigResult): any {
  const payload = buildConfigErrorPayload(status);
  return {
    from() {
      return {
        upload: async () => payload,
        remove: async () => payload,
        download: async () => payload,
        list: async () => payload,
        createSignedUrl: async () => payload,
        getPublicUrl: () => ({ data: { publicUrl: '' } })
      };
    }
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedCacheKey: string | null = null;

function resolveActiveAdminClient(): SupabaseClient | null {
  const status = resolveBackendSupabaseConfig(process.env);
  if (!status.configured || !status.url || !status.serviceRoleKey) {
    return null;
  }

  const key = `${status.url}\0${status.serviceRoleKey}`;
  if (!cachedClient || cachedCacheKey !== key) {
    cachedClient = createClient(status.url, status.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    cachedCacheKey = key;
  }
  return cachedClient;
}

export const hasServiceRoleKey = isBackendSupabaseConfigured();

/**
 * Lazy, fail-closed Supabase administrative client for server-side operations.
 * - Reads ONLY SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 * - Never falls back to VITE_SUPABASE_* or any embedded Supabase URL/key.
 * - When misconfigured, queries return an explicit sanitized SUPABASE_CONFIG_MISSING error
 *   without initiating any network connection.
 */
export const supabaseAdmin: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = resolveActiveAdminClient();
    if (client) {
      const value = (client as any)[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    }

    const status = resolveBackendSupabaseConfig(process.env);
    if (prop === 'from' || prop === 'rpc') {
      return () => createFailClosedQueryBuilder(status);
    }
    if (prop === 'storage') {
      return createFailClosedStorageClient(status);
    }
    if (prop === Symbol.toStringTag) {
      return 'SupabaseFailClosedAdminProxy';
    }
    return () => {
      throw new SupabaseConfigError(status);
    };
  }
});

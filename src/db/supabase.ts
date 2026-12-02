import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const PLACEHOLDER_RE = /^(change_me|your_|replace_me|example|placeholder)/i;

const getEnv = (key: string): string | undefined => {
  let value: unknown = undefined;
  if (typeof process !== 'undefined' && process.env?.[key]) {
    value = process.env[key];
  } else {
    // @ts-ignore - import.meta.env is injected by Vite in browser builds
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as any).env : undefined;
    if (metaEnv?.[key]) {
      value = metaEnv[key];
    }
  }

  if (typeof value === 'string') {
    const cleaned = value.replace(/^["'](.+)["']$/, '$1').trim();
    if (!cleaned || PLACEHOLDER_RE.test(cleaned)) return undefined;
    return cleaned;
  }
  return undefined;
};

const normalizeSupabaseUrl = (value?: string): string | undefined => {
  if (!value || typeof value !== 'string') return undefined;
  const normalized = value
    .replace(/\/(rest|auth|storage|realtime|functions)\/v1(\/.*)?$/i, '')
    .replace(/\/+$/, '');
  try {
    const parsed = new URL(normalized);
    if (parsed.username || parsed.password) return undefined;
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (/your[_-]?project/i.test(parsed.hostname)) return undefined;
    return normalized;
  } catch {
    return undefined;
  }
};

const supabaseUrl =
  normalizeSupabaseUrl(getEnv('VITE_SUPABASE_URL')) ||
  normalizeSupabaseUrl(getEnv('SUPABASE_URL'));

const supabaseKey =
  getEnv('VITE_SUPABASE_ANON_KEY') ||
  getEnv('SUPABASE_ANON_KEY');

export const isClientSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

function createFailClosedBrowserClient(): SupabaseClient {
  const errorPayload = {
    data: null,
    count: null,
    error: {
      code: 'SUPABASE_CONFIG_MISSING',
      message:
        'Supabase não configurado no frontend. Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
    }
  };

  const queryBuilder: any = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (v: any) => any, reject?: (r: any) => any) =>
            Promise.resolve(errorPayload).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (onRejected: (r: any) => any) => Promise.resolve(errorPayload).catch(onRejected);
        }
        if (prop === 'finally') {
          return (onFinally: () => void) => Promise.resolve(errorPayload).finally(onFinally);
        }
        return () => queryBuilder;
      }
    }
  );

  const noopChannel: any = {
    on() {
      return noopChannel;
    },
    subscribe() {
      return noopChannel;
    },
    unsubscribe: async () => 'ok'
  };

  return {
    from: () => queryBuilder,
    rpc: () => queryBuilder,
    channel: () => noopChannel,
    removeChannel: async () => 'ok',
    storage: {
      from: () => ({
        upload: async () => errorPayload,
        remove: async () => errorPayload,
        download: async () => errorPayload,
        list: async () => errorPayload,
        createSignedUrl: async () => errorPayload,
        getPublicUrl: () => ({ data: { publicUrl: '' } })
      })
    }
  } as unknown as SupabaseClient;
}

export const supabase: SupabaseClient = isClientSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!)
  : createFailClosedBrowserClient();

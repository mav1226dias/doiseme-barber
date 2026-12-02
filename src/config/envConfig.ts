export interface BackendSupabaseConfigResult {
  configured: boolean;
  url?: string;
  serviceRoleKey?: string;
  missing: string[];
  issues: string[];
}

export interface EncryptionKeyValidationResult {
  valid: boolean;
  configured: boolean;
  code?: 'COMM_ENCRYPTION_KEY_MISSING' | 'COMM_ENCRYPTION_KEY_INVALID';
  message?: string;
}

export interface RuntimeConfigIssue {
  variable: string;
  code: string;
  message: string;
}

export interface RuntimeConfigValidationReport {
  ok: boolean;
  isStrictRuntime: boolean;
  runtimeLabel: 'production' | 'staging' | 'vercel_preview' | 'development' | 'test';
  missing: string[];
  issues: RuntimeConfigIssue[];
  optionalProviders: {
    evolutionConfigured: boolean;
    metaWebhookConfigured: boolean;
  };
}

const STRICT_APP_ENVS = new Set(['production', 'staging', 'homolog', 'homologation']);
const STRICT_NODE_ENVS = new Set(['production', 'staging']);
const VALID_NODE_ENVS = new Set(['development', 'test', 'staging', 'production']);

const PLACEHOLDER_PATTERNS = [
  /^change_me/i,
  /^your_/i,
  /^replace_me/i,
  /^example/i,
  /^placeholder/i,
  /^my_app_url$/i,
  /^<[^>]+>$/
];

const PLACEHOLDER_HOST_PATTERNS = [
  /your[_-]?project/i,
  /seu[_-]?dominio/i,
  /example\.(com|org|net)/i,
  /placeholder/i
];

export function cleanEnvValue(value?: string): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const unquoted = trimmed.replace(/^["'](.+)["']$/, '$1').trim();
  return unquoted || undefined;
}

export function normalizeSupabaseUrl(value?: string): string | undefined {
  const cleaned = cleanEnvValue(value);
  if (!cleaned) return undefined;
  return cleaned
    .replace(/\/(rest|auth|storage|realtime|functions)\/v1(\/.*)?$/i, '')
    .replace(/\/+$/, '');
}

export function isPlaceholderValue(value?: string): boolean {
  const cleaned = cleanEnvValue(value);
  if (!cleaned) return false;
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(cleaned));
}

export function isStrictStagingOrProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = cleanEnvValue(env.NODE_ENV)?.toLowerCase() || '';
  const appEnv = cleanEnvValue(env.APP_ENV)?.toLowerCase() || '';
  const vercelFlag = cleanEnvValue(env.VERCEL);
  const vercelEnv = cleanEnvValue(env.VERCEL_ENV)?.toLowerCase() || '';

  return (
    STRICT_NODE_ENVS.has(nodeEnv) ||
    STRICT_APP_ENVS.has(appEnv) ||
    vercelFlag === '1' ||
    Boolean(vercelEnv)
  );
}

export function resolveRuntimeLabel(
  env: NodeJS.ProcessEnv = process.env
): RuntimeConfigValidationReport['runtimeLabel'] {
  const nodeEnv = cleanEnvValue(env.NODE_ENV)?.toLowerCase() || '';
  const appEnv = cleanEnvValue(env.APP_ENV)?.toLowerCase() || '';
  const vercelEnv = cleanEnvValue(env.VERCEL_ENV)?.toLowerCase() || '';

  if (appEnv === 'staging' || appEnv === 'homolog' || appEnv === 'homologation' || nodeEnv === 'staging') {
    return 'staging';
  }
  if (vercelEnv === 'preview') {
    return 'vercel_preview';
  }
  if (nodeEnv === 'production' || appEnv === 'production' || vercelEnv === 'production' || cleanEnvValue(env.VERCEL) === '1') {
    return 'production';
  }
  if (nodeEnv === 'test') {
    return 'test';
  }
  return 'development';
}

export function isExplicitLocalDevMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isStrictStagingOrProductionRuntime(env)) {
    return false;
  }
  return cleanEnvValue(env.COMM_STORAGE_MODE)?.toLowerCase() === 'local_dev';
}

export function sanitizeUrlForLog(raw?: string): string {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) return '<nao-configurada>';
  try {
    const parsed = new URL(cleaned);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '<url-invalida>';
  }
}

export function validateUrlEnvValue(
  raw: string | undefined,
  options: { requireHttps: boolean; allowLocalhostHttp?: boolean }
): { valid: boolean; normalized?: string; origin?: string; code?: string; message?: string } {
  const cleaned = cleanEnvValue(raw);
  if (!cleaned) {
    return { valid: false, code: 'MISSING', message: 'Variável obrigatória não configurada.' };
  }
  if (isPlaceholderValue(cleaned)) {
    return { valid: false, code: 'PLACEHOLDER', message: 'Valor de exemplo/placeholder não permitido.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { valid: false, code: 'INVALID_URL', message: 'Formato de URL inválido.' };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      code: 'URL_CONTAINS_CREDENTIALS',
      message: 'A URL não pode conter credenciais embutidas.'
    };
  }

  if (PLACEHOLDER_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
    return {
      valid: false,
      code: 'PLACEHOLDER',
      message: 'Host de exemplo/placeholder não permitido.'
    };
  }

  const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      code: 'INVALID_PROTOCOL',
      message: 'Protocolo de URL não suportado (use https://).'
    };
  }

  if (options.requireHttps && parsed.protocol !== 'https:' && !(options.allowLocalhostHttp && isLocalhost)) {
    return {
      valid: false,
      code: 'HTTPS_REQUIRED',
      message: 'URL HTTPS obrigatória neste ambiente.'
    };
  }

  return {
    valid: true,
    normalized: cleaned.replace(/\/+$/, ''),
    origin: parsed.origin
  };
}

export function resolveBackendSupabaseConfig(
  env: NodeJS.ProcessEnv = process.env
): BackendSupabaseConfigResult {
  const strict = isStrictStagingOrProductionRuntime(env);
  const missing: string[] = [];
  const issues: string[] = [];

  const rawUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  const serviceRoleKey = cleanEnvValue(env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = cleanEnvValue(env.SUPABASE_ANON_KEY);
  const viteAnonKey = cleanEnvValue(env.VITE_SUPABASE_ANON_KEY);

  let validUrl: string | undefined;
  if (!rawUrl) {
    missing.push('SUPABASE_URL');
  } else {
    const urlCheck = validateUrlEnvValue(rawUrl, {
      requireHttps: strict,
      allowLocalhostHttp: !strict
    });
    if (!urlCheck.valid) {
      issues.push(`SUPABASE_URL: ${urlCheck.message}`);
    } else {
      validUrl = normalizeSupabaseUrl(urlCheck.normalized);
    }
  }

  let validServiceRoleKey: string | undefined;
  if (!serviceRoleKey) {
    missing.push('SUPABASE_SERVICE_ROLE_KEY');
  } else if (isPlaceholderValue(serviceRoleKey)) {
    issues.push('SUPABASE_SERVICE_ROLE_KEY: valor de exemplo/placeholder não permitido.');
  } else if (
    (anonKey && serviceRoleKey === anonKey) ||
    (viteAnonKey && serviceRoleKey === viteAnonKey)
  ) {
    issues.push('SUPABASE_SERVICE_ROLE_KEY: não pode ser idêntica à chave pública ANON.');
  } else {
    validServiceRoleKey = serviceRoleKey;
  }

  return {
    configured: Boolean(validUrl && validServiceRoleKey && missing.length === 0 && issues.length === 0),
    url: validUrl,
    serviceRoleKey: validServiceRoleKey,
    missing,
    issues
  };
}

export function validateCommEncryptionKey(
  env: NodeJS.ProcessEnv = process.env
): EncryptionKeyValidationResult {
  const strict = isStrictStagingOrProductionRuntime(env);
  const raw = cleanEnvValue(env.COMM_ENCRYPTION_KEY);

  if (!raw) {
    if (strict) {
      return {
        valid: false,
        configured: false,
        code: 'COMM_ENCRYPTION_KEY_MISSING',
        message:
          'A variável de ambiente COMM_ENCRYPTION_KEY é obrigatória em staging/produção para proteger credenciais de canais.'
      };
    }
    return { valid: true, configured: false };
  }

  if (isPlaceholderValue(raw)) {
    return {
      valid: false,
      configured: false,
      code: 'COMM_ENCRYPTION_KEY_INVALID',
      message: 'COMM_ENCRYPTION_KEY contém valor de exemplo/placeholder inválido.'
    };
  }

  const isHex64 = /^[0-9a-fA-F]{64}$/.test(raw);
  if (strict && !isHex64 && raw.length < 32) {
    return {
      valid: false,
      configured: false,
      code: 'COMM_ENCRYPTION_KEY_INVALID',
      message:
        'COMM_ENCRYPTION_KEY não atende ao padrão mínimo de entropia exigido em staging/produção (use 64 caracteres hexadecimais ou segredo forte com pelo menos 32 caracteres).'
    };
  }

  return { valid: true, configured: true };
}

export function isMachineWebhookPath(reqPath: string): boolean {
  const cleanPath = String(reqPath || '').split('?')[0];
  return (
    cleanPath === '/comm/webhooks/meta' ||
    cleanPath === '/comm/webhooks/meta/' ||
    cleanPath.startsWith('/comm/webhooks/evolution/') ||
    cleanPath === '/webhooks/mercadopago'
  );
}

export function validateRuntimeConfiguration(
  env: NodeJS.ProcessEnv = process.env
): RuntimeConfigValidationReport {
  const isStrictRuntime = isStrictStagingOrProductionRuntime(env);
  const runtimeLabel = resolveRuntimeLabel(env);
  const missing: string[] = [];
  const issues: RuntimeConfigIssue[] = [];

  const addMissing = (variable: string, message = 'Variável obrigatória não configurada.') => {
    if (!missing.includes(variable)) missing.push(variable);
    issues.push({ variable, code: 'MISSING', message });
  };

  // 1. NODE_ENV
  const nodeEnv = cleanEnvValue(env.NODE_ENV)?.toLowerCase();
  if (!nodeEnv) {
    if (isStrictRuntime) {
      addMissing('NODE_ENV', 'NODE_ENV deve ser definido explicitamente em staging/produção.');
    }
  } else if (!VALID_NODE_ENVS.has(nodeEnv)) {
    issues.push({
      variable: 'NODE_ENV',
      code: 'INVALID_VALUE',
      message: 'NODE_ENV possui valor não reconhecido (use development, test, staging ou production).'
    });
  }

  // 2. Backend Supabase (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY — sem fallback para VITE_*)
  const backendSupabase = resolveBackendSupabaseConfig(env);
  for (const m of backendSupabase.missing) {
    if (!missing.includes(m)) missing.push(m);
    issues.push({
      variable: m,
      code: 'MISSING',
      message: `${m} é obrigatório no backend (não há fallback para VITE_SUPABASE_* ou projeto embutido).`
    });
  }
  for (const issueMsg of backendSupabase.issues) {
    const colonIdx = issueMsg.indexOf(':');
    const variable = colonIdx > 0 ? issueMsg.slice(0, colonIdx).trim() : 'SUPABASE_URL';
    const message = colonIdx > 0 ? issueMsg.slice(colonIdx + 1).trim() : issueMsg;
    issues.push({ variable, code: 'INVALID_CONFIG', message });
  }

  // 3. SUPABASE_ANON_KEY
  const supabaseAnonKey = cleanEnvValue(env.SUPABASE_ANON_KEY);
  if (!supabaseAnonKey) {
    if (isStrictRuntime) {
      addMissing('SUPABASE_ANON_KEY');
    }
  } else if (isPlaceholderValue(supabaseAnonKey)) {
    issues.push({
      variable: 'SUPABASE_ANON_KEY',
      code: 'PLACEHOLDER',
      message: 'Valor de exemplo/placeholder não permitido.'
    });
  }

  // 4. VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY (frontend) + coherence with backend
  const rawViteUrl = normalizeSupabaseUrl(env.VITE_SUPABASE_URL);
  let viteUrlOrigin: string | undefined;
  if (!rawViteUrl) {
    if (isStrictRuntime) {
      addMissing('VITE_SUPABASE_URL');
    }
  } else {
    const viteUrlCheck = validateUrlEnvValue(rawViteUrl, {
      requireHttps: isStrictRuntime,
      allowLocalhostHttp: !isStrictRuntime
    });
    if (!viteUrlCheck.valid) {
      issues.push({
        variable: 'VITE_SUPABASE_URL',
        code: viteUrlCheck.code || 'INVALID_URL',
        message: viteUrlCheck.message || 'URL inválida.'
      });
    } else {
      viteUrlOrigin = viteUrlCheck.origin;
    }
  }

  const viteAnonKey = cleanEnvValue(env.VITE_SUPABASE_ANON_KEY);
  if (!viteAnonKey) {
    if (isStrictRuntime) {
      addMissing('VITE_SUPABASE_ANON_KEY');
    }
  } else if (isPlaceholderValue(viteAnonKey)) {
    issues.push({
      variable: 'VITE_SUPABASE_ANON_KEY',
      code: 'PLACEHOLDER',
      message: 'Valor de exemplo/placeholder não permitido.'
    });
  }

  if (backendSupabase.url && viteUrlOrigin) {
    try {
      const backendOrigin = new URL(backendSupabase.url).origin;
      if (backendOrigin !== viteUrlOrigin) {
        issues.push({
          variable: 'VITE_SUPABASE_URL',
          code: 'ENV_MISMATCH',
          message:
            'SUPABASE_URL e VITE_SUPABASE_URL apontam para projetos diferentes. Ambos devem referenciar o mesmo ambiente Supabase.'
        });
      }
    } catch {
      // Already reported above
    }
  }

  if (
    supabaseAnonKey &&
    viteAnonKey &&
    !isPlaceholderValue(supabaseAnonKey) &&
    !isPlaceholderValue(viteAnonKey) &&
    supabaseAnonKey !== viteAnonKey
  ) {
    issues.push({
      variable: 'VITE_SUPABASE_ANON_KEY',
      code: 'ENV_MISMATCH',
      message:
        'SUPABASE_ANON_KEY e VITE_SUPABASE_ANON_KEY divergem entre backend e frontend.'
    });
  }

  // 5. JWT_SECRET
  const jwtSecret = cleanEnvValue(env.JWT_SECRET);
  if (!jwtSecret) {
    if (isStrictRuntime) {
      addMissing('JWT_SECRET');
    }
  } else if (isPlaceholderValue(jwtSecret)) {
    issues.push({
      variable: 'JWT_SECRET',
      code: 'PLACEHOLDER',
      message: 'JWT_SECRET contém valor de exemplo/placeholder inválido.'
    });
  } else if (isStrictRuntime && jwtSecret.length < 32) {
    issues.push({
      variable: 'JWT_SECRET',
      code: 'WEAK_SECRET',
      message: 'JWT_SECRET não atende ao padrão mínimo de segurança exigido em staging/produção.'
    });
  }

  // 6. COMM_ENCRYPTION_KEY
  const encValidation = validateCommEncryptionKey(env);
  if (!encValidation.valid) {
    if (encValidation.code === 'COMM_ENCRYPTION_KEY_MISSING') {
      addMissing('COMM_ENCRYPTION_KEY', encValidation.message);
    } else {
      issues.push({
        variable: 'COMM_ENCRYPTION_KEY',
        code: encValidation.code || 'INVALID_CONFIG',
        message: encValidation.message || 'COMM_ENCRYPTION_KEY inválida.'
      });
    }
  }

  // 7. APP_URL
  const appUrlRaw = cleanEnvValue(env.APP_URL);
  if (!appUrlRaw) {
    if (isStrictRuntime) {
      addMissing('APP_URL');
    }
  } else {
    const appUrlCheck = validateUrlEnvValue(appUrlRaw, {
      requireHttps: isStrictRuntime,
      allowLocalhostHttp: !isStrictRuntime
    });
    if (!appUrlCheck.valid) {
      issues.push({
        variable: 'APP_URL',
        code: appUrlCheck.code || 'INVALID_URL',
        message: appUrlCheck.message || 'APP_URL inválida.'
      });
    }
  }

  // 8. Guard against COMM_STORAGE_MODE=local_dev in strict runtime
  if (isStrictRuntime && cleanEnvValue(env.COMM_STORAGE_MODE)?.toLowerCase() === 'local_dev') {
    issues.push({
      variable: 'COMM_STORAGE_MODE',
      code: 'LOCAL_MODE_FORBIDDEN',
      message: 'COMM_STORAGE_MODE=local_dev não é permitido em staging/produção/Vercel.'
    });
  }

  // Optional providers (never required for application boot)
  const evolutionConfigured = Boolean(
    cleanEnvValue(env.EVOLUTION_API_URL) && cleanEnvValue(env.EVOLUTION_API_KEY)
  );
  const metaWebhookConfigured = Boolean(
    cleanEnvValue(env.META_APP_SECRET) && cleanEnvValue(env.META_WEBHOOK_VERIFY_TOKEN)
  );

  return {
    ok: issues.length === 0,
    isStrictRuntime,
    runtimeLabel,
    missing,
    issues,
    optionalProviders: {
      evolutionConfigured,
      metaWebhookConfigured
    }
  };
}

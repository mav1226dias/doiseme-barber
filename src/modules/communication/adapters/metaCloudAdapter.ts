import crypto from 'crypto';
import type {
  CommChannelRecord,
  CommChannelStatus,
  CommMessageStatus,
  CommunicationProviderAdapter,
  ProviderActionResult
} from '../types.js';
import { decryptChannelSecret } from '../core/crypto.js';
import { normalizePhoneE164 } from '../core/providerCatalog.js';

export const META_GRAPH_API_HOST = 'https://graph.facebook.com';
export const DEFAULT_META_GRAPH_API_VERSION = 'v24.0';

const GRAPH_API_VERSION_REGEX = /^v\d{2}\.\d+$/;
const META_NUMERIC_ID_REGEX = /^\d{5,32}$/;
const META_TEMPLATE_NAME_REGEX = /^[a-z0-9_]{1,512}$/;
const META_LANGUAGE_CODE_REGEX = /^[a-z]{2,3}(_[A-Z]{2})?$/;

type FetchLike = typeof fetch;
let fetchOverrideForTests: FetchLike | null = null;

export function setMetaCloudAdapterFetchForTests(fn: FetchLike | null): void {
  fetchOverrideForTests = fn;
}

export function resolveMetaGraphApiVersion(): string {
  const configured = String(process.env.META_GRAPH_API_VERSION || '').trim();
  if (configured && GRAPH_API_VERSION_REGEX.test(configured)) {
    return configured;
  }
  return DEFAULT_META_GRAPH_API_VERSION;
}

export function isValidMetaNumericId(value: string | null | undefined): boolean {
  const trimmed = String(value || '').trim();
  return META_NUMERIC_ID_REGEX.test(trimmed);
}

export function isValidMetaTemplateName(value: string | null | undefined): boolean {
  const trimmed = String(value || '').trim();
  return META_TEMPLATE_NAME_REGEX.test(trimmed);
}

export function isValidMetaLanguageCode(value: string | null | undefined): boolean {
  const trimmed = String(value || '').trim();
  return META_LANGUAGE_CODE_REGEX.test(trimmed);
}

export interface MetaChannelCredentials {
  accessToken: string;
  source: 'channel_encrypted' | 'server_env';
}

interface ResolvedMetaCredentialsResult {
  ok: boolean;
  credentials?: MetaChannelCredentials;
  code?: string;
  userMessage?: string;
}

function getAllowedGlobalMetaTokenOrgIds(): Set<string> {
  const raw = String(process.env.META_SYSTEM_USER_ALLOWED_ORG_IDS || '').trim();
  if (!raw) return new Set();
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '*');
  return new Set(ids);
}

export function resolveMetaChannelCredentials(
  channel: CommChannelRecord
): ResolvedMetaCredentialsResult {
  if (channel.credentials_encrypted) {
    try {
      const decrypted = decryptChannelSecret(channel.credentials_encrypted);
      const parsed = JSON.parse(decrypted) as Record<string, unknown>;
      const accessToken = String(parsed.accessToken || parsed.access_token || '').trim();
      if (accessToken) {
        return {
          ok: true,
          credentials: {
            accessToken,
            source: 'channel_encrypted'
          }
        };
      }
    } catch {
      return {
        ok: false,
        code: 'META_CREDENTIALS_DECRYPT_FAILED',
        userMessage:
          'Não foi possível descriptografar o token de acesso do canal Meta. Reconfigure a credencial ou verifique COMM_ENCRYPTION_KEY.'
      };
    }
  }

  // Multi-tenant isolation: global server token is NEVER used across arbitrary tenants.
  // It is permitted ONLY when META_SYSTEM_USER_ALLOWED_ORG_IDS explicitly allowlists this organization.
  const envToken = String(process.env.META_SYSTEM_USER_ACCESS_TOKEN || '').trim();
  const allowedOrgs = getAllowedGlobalMetaTokenOrgIds();
  if (envToken && allowedOrgs.has(channel.organization_id)) {
    return {
      ok: true,
      credentials: {
        accessToken: envToken,
        source: 'server_env'
      }
    };
  }

  return {
    ok: false,
    code: 'META_NOT_CONFIGURED',
    userMessage:
      'Token de acesso da WhatsApp Cloud API não configurado para este canal. Informe o System User Access Token dedicado deste canal no painel administrativo.'
  };
}

export interface MetaGraphRequestResult {
  ok: boolean;
  httpStatus: number;
  data?: any;
  code?: string;
  userMessage?: string;
  metaErrorCode?: number;
  metaErrorSubcode?: number;
}

function redactMetaSecret(text: string, accessToken?: string): string {
  let clean = text;
  if (accessToken && accessToken.length >= 8) {
    clean = clean.split(accessToken).join('[REDACTED]');
  }
  return clean.replace(/EAA[A-Za-z0-9_-]{12,}/g, '[REDACTED]');
}

function classifyMetaGraphError(
  httpStatus: number,
  parsed: any,
  accessToken?: string
): {
  code: string;
  userMessage: string;
  metaErrorCode?: number;
  metaErrorSubcode?: number;
} {
  const errObj = parsed?.error && typeof parsed.error === 'object' ? parsed.error : null;
  const metaCode = typeof errObj?.code === 'number' ? errObj.code : undefined;
  const metaSubcode = typeof errObj?.error_subcode === 'number' ? errObj.error_subcode : undefined;
  const safeTitle =
    typeof errObj?.error_user_title === 'string' && errObj.error_user_title.trim()
      ? redactMetaSecret(errObj.error_user_title.trim().slice(0, 120), accessToken)
      : '';

  if (httpStatus === 401 || metaCode === 190) {
    return {
      code: 'META_AUTH_FAILED',
      userMessage:
        'Falha de autenticação na Graph API da Meta (token expirado, revogado ou inválido). Atualize o System User Access Token do canal.',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (httpStatus === 403 || metaCode === 10 || metaCode === 200) {
    return {
      code: 'META_PERMISSION_DENIED',
      userMessage:
        'O token configurado não possui permissões suficientes na Meta (verifique whatsapp_business_messaging e whatsapp_business_management).',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (metaCode === 368 || metaCode === 131031) {
    return {
      code: 'META_ACCOUNT_RESTRICTED',
      userMessage:
        'A conta ou número WhatsApp Business está temporariamente restrita ou bloqueada pela Meta. Verifique o WhatsApp Manager.',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (metaCode === 133010) {
    return {
      code: 'META_NUMBER_NOT_REGISTERED',
      userMessage:
        'Este número ainda não está registrado/ativo na WhatsApp Cloud API da Meta. Conclua o registro no WhatsApp Manager.',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (metaCode === 131047) {
    return {
      code: 'META_OUTSIDE_24H_WINDOW',
      userMessage:
        'A Meta bloqueou o envio livre porque passaram mais de 24 horas desde a última mensagem do cliente. Utilize um template aprovado.',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (metaCode === 132000 || metaCode === 132001 || metaCode === 132005 || metaCode === 132012) {
    return {
      code: 'META_TEMPLATE_ERROR',
      userMessage:
        'A Meta rejeitou o template informado (inexistente, idioma incompatível, não aprovado ou quantidade de parâmetros incorreta).',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (httpStatus === 429 || metaCode === 4 || metaCode === 17 || metaCode === 80007 || metaCode === 130429) {
    return {
      code: 'META_RATE_LIMITED',
      userMessage:
        'Limite de requisições da Meta WhatsApp Cloud API atingido temporariamente. Aguarde alguns instantes antes de tentar novamente.',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  if (httpStatus === 404 || metaCode === 100) {
    return {
      code: 'META_RESOURCE_INVALID',
      userMessage:
        safeTitle ||
        'Identificador inválido ou inacessível na Meta (verifique Phone Number ID, WABA ID e parâmetros enviados).',
      metaErrorCode: metaCode,
      metaErrorSubcode: metaSubcode
    };
  }

  return {
    code: 'META_HTTP_ERROR',
    userMessage:
      safeTitle || `A Meta Graph API retornou erro HTTP ${httpStatus}${metaCode ? ` (código ${metaCode})` : ''}.`,
    metaErrorCode: metaCode,
    metaErrorSubcode: metaSubcode
  };
}

async function metaGraphRequest(
  accessToken: string,
  relativePath: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<MetaGraphRequestResult> {
  const version = resolveMetaGraphApiVersion();
  const cleanPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  const url = `${META_GRAPH_API_HOST}/${version}${cleanPath}`;

  let validatedUrl: URL;
  try {
    validatedUrl = new URL(url);
  } catch {
    return {
      ok: false,
      httpStatus: 0,
      code: 'META_INVALID_ENDPOINT',
      userMessage: 'Endereço da Meta Graph API inválido bloqueado por segurança.'
    };
  }
  if (
    validatedUrl.protocol !== 'https:' ||
    validatedUrl.origin !== META_GRAPH_API_HOST ||
    validatedUrl.pathname.includes('..') ||
    cleanPath.includes('..') ||
    cleanPath.includes('@')
  ) {
    return {
      ok: false,
      httpStatus: 0,
      code: 'META_INVALID_ENDPOINT',
      userMessage: 'Destino fora da Meta Graph API oficial bloqueado por segurança.'
    };
  }

  const fetchFn = fetchOverrideForTests || fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetchFn(validatedUrl.toString(), {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      redirect: 'manual',
      signal: controller.signal
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        httpStatus: res.status,
        code: 'META_REDIRECT_BLOCKED',
        userMessage: 'Redirecionamento HTTP inesperado bloqueado por segurança na chamada à Meta Graph API.'
      };
    }

    const rawText = await res.text();
    let parsed: any = null;
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          httpStatus: res.status,
          code: 'META_INVALID_RESPONSE',
          userMessage: `A Meta Graph API retornou resposta não-JSON (HTTP ${res.status}).`
        };
      }
    }

    if (!res.ok) {
      const classified = classifyMetaGraphError(res.status, parsed, accessToken);
      return {
        ok: false,
        httpStatus: res.status,
        data: parsed,
        code: classified.code,
        userMessage: classified.userMessage,
        metaErrorCode: classified.metaErrorCode,
        metaErrorSubcode: classified.metaErrorSubcode
      };
    }

    return {
      ok: true,
      httpStatus: res.status,
      data: parsed ?? {}
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        httpStatus: 0,
        code: 'META_TIMEOUT',
        userMessage: 'Tempo limite esgotado ao comunicar com a Meta WhatsApp Cloud API.'
      };
    }
    return {
      ok: false,
      httpStatus: 0,
      code: 'META_UNREACHABLE',
      userMessage: 'Não foi possível conectar à Meta WhatsApp Cloud API.'
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies Meta's official `X-Hub-Signature-256` HMAC-SHA256 webhook signature
 * against the exact raw HTTP request bytes using constant-time comparison.
 */
export function verifyMetaWebhookSignature(params: {
  rawBody: Buffer | string | null | undefined;
  signatureHeader: string | null | undefined;
  appSecret: string | null | undefined;
}): boolean {
  const secret = String(params.appSecret || '').trim();
  const header = String(params.signatureHeader || '').trim();
  if (!secret || !header || !params.rawBody) return false;

  if (!header.toLowerCase().startsWith('sha256=')) {
    return false;
  }
  const receivedHex = header.slice(7).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(receivedHex)) {
    return false;
  }

  const rawBuffer = Buffer.isBuffer(params.rawBody)
    ? params.rawBody
    : Buffer.from(String(params.rawBody), 'utf8');

  const expectedHex = crypto.createHmac('sha256', secret).update(rawBuffer).digest('hex');

  const receivedBuf = Buffer.from(receivedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(receivedBuf, expectedBuf);
}

/**
 * Constant-time verification of Meta's webhook handshake (`GET /api/comm/webhooks/meta`)
 * using `hub.mode=subscribe` and `hub.verify_token`.
 */
export function verifyMetaWebhookChallenge(params: {
  mode: string | null | undefined;
  verifyToken: string | null | undefined;
  challenge: string | null | undefined;
  expectedVerifyToken: string | null | undefined;
}): { ok: boolean; statusCode: number; challenge?: string; code?: string; message?: string } {
  const expected = String(params.expectedVerifyToken || '').trim();
  if (!expected) {
    return {
      ok: false,
      statusCode: 503,
      code: 'META_VERIFY_TOKEN_NOT_CONFIGURED',
      message: 'META_WEBHOOK_VERIFY_TOKEN não configurado no servidor.'
    };
  }

  const mode = String(params.mode || '').trim();
  const token = String(params.verifyToken || '').trim();
  const challenge = String(params.challenge || '').trim();

  if (
    mode !== 'subscribe' ||
    !token ||
    !challenge ||
    challenge.length > 256 ||
    /[<>\r\n\x00-\x1f]/.test(challenge)
  ) {
    return {
      ok: false,
      statusCode: 403,
      code: 'META_WEBHOOK_CHALLENGE_REJECTED',
      message: 'Parâmetros de verificação do webhook Meta inválidos.'
    };
  }

  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const receivedHash = crypto.createHash('sha256').update(token, 'utf8').digest();
  if (!crypto.timingSafeEqual(expectedHash, receivedHash)) {
    return {
      ok: false,
      statusCode: 403,
      code: 'META_WEBHOOK_CHALLENGE_REJECTED',
      message: 'Verify token inválido.'
    };
  }

  return {
    ok: true,
    statusCode: 200,
    challenge
  };
}

/**
 * Scrubs any potentially sensitive fields before storing incoming Meta webhook payloads in comm_events.
 */
export function sanitizeMetaWebhookPayloadForStorage(raw: unknown): Record<string, unknown> {
  const sensitiveKeys = new Set([
    'access_token',
    'accesstoken',
    'app_secret',
    'appsecret',
    'authorization',
    'token',
    'secret',
    'verify_token'
  ]);

  const scrub = (value: unknown, depth: number): unknown => {
    if (depth > 8) return '[TRUNCATED]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      return value.length > 2000 ? `${value.slice(0, 2000)}...[TRUNCATED]` : value;
    }
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      return value.slice(0, 50).map((item) => scrub(item, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (sensitiveKeys.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrub(v, depth + 1);
      }
    }
    return out;
  };

  const sanitized = scrub(raw, 0);
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

export interface MetaParsedInboundMessage {
  kind: 'message';
  phoneNumberId: string;
  wabaId: string | null;
  externalMessageId: string;
  fromPhoneE164: string;
  profileName: string;
  messageType: string;
  body: string;
  occurredAt: string | null;
  eventKey: string;
  rawItem: Record<string, unknown>;
}

export interface MetaParsedStatusUpdate {
  kind: 'status';
  phoneNumberId: string;
  wabaId: string | null;
  externalMessageId: string;
  recipientPhoneE164: string;
  status: CommMessageStatus;
  rawStatus: string;
  occurredAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  eventKey: string;
  rawItem: Record<string, unknown>;
}

export type MetaParsedWebhookItem = MetaParsedInboundMessage | MetaParsedStatusUpdate;

function parseUnixSecondsToIso(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const ms = num > 1_000_000_000_000 ? num : num * 1000;
  const dt = new Date(ms);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function extractMetaInboundBody(msg: Record<string, any>): { messageType: string; body: string } {
  const type = String(msg.type || 'unknown').trim().toLowerCase();
  if (type === 'text' && typeof msg.text?.body === 'string') {
    return { messageType: 'text', body: msg.text.body.trim().slice(0, 4096) };
  }
  if (type === 'button' && typeof msg.button?.text === 'string') {
    return { messageType: 'button', body: msg.button.text.trim().slice(0, 4096) };
  }
  if (type === 'interactive' && msg.interactive && typeof msg.interactive === 'object') {
    const btnTitle = msg.interactive.button_reply?.title;
    const listTitle = msg.interactive.list_reply?.title;
    const chosen = typeof btnTitle === 'string' ? btnTitle : typeof listTitle === 'string' ? listTitle : '';
    if (chosen.trim()) {
      return { messageType: 'interactive', body: chosen.trim().slice(0, 4096) };
    }
  }
  const caption =
    (typeof msg.image?.caption === 'string' && msg.image.caption.trim()) ||
    (typeof msg.video?.caption === 'string' && msg.video.caption.trim()) ||
    (typeof msg.document?.caption === 'string' && msg.document.caption.trim()) ||
    '';
  if (type === 'image') return { messageType: 'image', body: caption || '[Imagem recebida]' };
  if (type === 'audio') return { messageType: 'audio', body: '[Áudio recebido]' };
  if (type === 'video') return { messageType: 'video', body: caption || '[Vídeo recebido]' };
  if (type === 'document') return { messageType: 'document', body: caption || '[Documento recebido]' };
  if (type === 'sticker') return { messageType: 'sticker', body: '[Figurinha recebida]' };
  if (type === 'location') return { messageType: 'location', body: '[Localização recebida]' };
  if (type === 'contacts') return { messageType: 'contacts', body: '[Contato recebido]' };
  if (type === 'reaction' && typeof msg.reaction?.emoji === 'string') {
    return { messageType: 'reaction', body: `[Reação: ${msg.reaction.emoji}]` };
  }
  return { messageType: type || 'unknown', body: `[Mensagem ${type || 'desconhecida'} recebida]` };
}

function mapMetaDeliveryStatus(rawStatus: string): CommMessageStatus | null {
  const norm = rawStatus.trim().toLowerCase();
  if (norm === 'sent') return 'sent';
  if (norm === 'delivered') return 'delivered';
  if (norm === 'read') return 'read';
  if (norm === 'failed') return 'failed';
  return null;
}

/**
 * Parses an official Meta WhatsApp Cloud API webhook payload (`object: 'whatsapp_business_account'`)
 * into normalized inbound message and outbound status events.
 */
export function parseMetaWebhookPayload(payload: Record<string, unknown>): {
  validObject: boolean;
  items: MetaParsedWebhookItem[];
} {
  if (payload.object !== 'whatsapp_business_account') {
    return { validObject: false, items: [] };
  }

  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const items: MetaParsedWebhookItem[] = [];

  for (const rawEntry of entries) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, any>;
    const wabaId = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : null;
    const changes = Array.isArray(entry.changes) ? entry.changes : [];

    for (const rawChange of changes) {
      if (!rawChange || typeof rawChange !== 'object') continue;
      const change = rawChange as Record<string, any>;
      if (change.field !== 'messages') continue;
      const value = change.value && typeof change.value === 'object' ? change.value : null;
      if (!value) continue;

      const phoneNumberId =
        typeof value.metadata?.phone_number_id === 'string'
          ? value.metadata.phone_number_id.trim()
          : '';
      if (!phoneNumberId) continue;

      const contactsByWaId = new Map<string, string>();
      if (Array.isArray(value.contacts)) {
        for (const c of value.contacts) {
          const waId = normalizePhoneE164(c?.wa_id);
          const profileName = typeof c?.profile?.name === 'string' ? c.profile.name.trim() : '';
          if (waId && profileName) {
            contactsByWaId.set(waId, profileName);
          }
        }
      }

      if (Array.isArray(value.messages)) {
        for (const msg of value.messages) {
          if (!msg || typeof msg !== 'object') continue;
          const externalMessageId = typeof msg.id === 'string' ? msg.id.trim() : '';
          const fromPhoneE164 = normalizePhoneE164(msg.from);
          if (!externalMessageId || !fromPhoneE164) continue;
          const { messageType, body } = extractMetaInboundBody(msg);
          const occurredAt = parseUnixSecondsToIso(msg.timestamp);
          items.push({
            kind: 'message',
            phoneNumberId,
            wabaId,
            externalMessageId,
            fromPhoneE164,
            profileName: contactsByWaId.get(fromPhoneE164) || '',
            messageType,
            body,
            occurredAt,
            eventKey: `meta:${phoneNumberId}:msg:${externalMessageId}`,
            rawItem: sanitizeMetaWebhookPayloadForStorage(msg)
          });
        }
      }

      if (Array.isArray(value.statuses)) {
        for (const st of value.statuses) {
          if (!st || typeof st !== 'object') continue;
          const externalMessageId = typeof st.id === 'string' ? st.id.trim() : '';
          const rawStatus = typeof st.status === 'string' ? st.status.trim().toLowerCase() : '';
          const mappedStatus = mapMetaDeliveryStatus(rawStatus);
          if (!externalMessageId || !mappedStatus) continue;

          const recipientPhoneE164 = normalizePhoneE164(st.recipient_id);
          const occurredAt = parseUnixSecondsToIso(st.timestamp);
          const firstError = Array.isArray(st.errors) && st.errors[0] && typeof st.errors[0] === 'object'
            ? st.errors[0]
            : null;
          const errorCode =
            firstError && firstError.code !== undefined ? `META_${String(firstError.code)}` : null;
          const errorMessage =
            firstError && typeof firstError.title === 'string'
              ? firstError.title.trim().slice(0, 300)
              : firstError && typeof firstError.message === 'string'
                ? firstError.message.trim().slice(0, 300)
                : null;

          const dedupeTs = typeof st.timestamp === 'string' || typeof st.timestamp === 'number'
            ? String(st.timestamp)
            : 'na';

          items.push({
            kind: 'status',
            phoneNumberId,
            wabaId,
            externalMessageId,
            recipientPhoneE164,
            status: mappedStatus,
            rawStatus,
            occurredAt,
            errorCode,
            errorMessage,
            eventKey: `meta:${phoneNumberId}:status:${externalMessageId}:${mappedStatus}:${dedupeTs}`,
            rawItem: sanitizeMetaWebhookPayloadForStorage(st)
          });
        }
      }
    }
  }

  return { validObject: true, items };
}

export interface MetaApprovedTemplateSummary {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  parameterFormat: 'POSITIONAL' | 'NAMED';
  bodyText: string;
  bodyParameterCount: number;
  bodyParameterNames: string[];
  requiresHeaderParameters: boolean;
  requiresButtonParameters: boolean;
}

function countTemplatePlaceholders(bodyText: string): number {
  const matches = bodyText.match(/\{\{\d+\}\}/g);
  if (!matches) return 0;
  const indices = new Set(matches.map((m) => Number(m.replace(/\D/g, ''))).filter((n) => n > 0));
  return indices.size;
}

function extractNamedTemplatePlaceholders(bodyText: string): string[] {
  const matches = bodyText.matchAll(/\{\{([a-z][a-z0-9_]*)\}\}/g);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const m of matches) {
    const name = m[1];
    if (name && !seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }
  return names;
}

function templateRequiresHeaderParameters(components: any[]): boolean {
  const header = components.find(
    (c: any) => c && typeof c === 'object' && String(c.type || '').toUpperCase() === 'HEADER'
  );
  if (!header) return false;
  const format = String(header.format || 'TEXT').toUpperCase();
  if (format === 'IMAGE' || format === 'VIDEO' || format === 'DOCUMENT' || format === 'LOCATION') {
    return true;
  }
  if (format === 'TEXT' && typeof header.text === 'string' && /\{\{[^}]+\}\}/.test(header.text)) {
    return true;
  }
  return false;
}

function templateRequiresButtonParameters(components: any[]): boolean {
  const buttonsComp = components.find(
    (c: any) => c && typeof c === 'object' && String(c.type || '').toUpperCase() === 'BUTTONS'
  );
  if (!buttonsComp || !Array.isArray(buttonsComp.buttons)) return false;
  return buttonsComp.buttons.some((btn: any) => {
    if (!btn || typeof btn !== 'object') return false;
    const btnType = String(btn.type || '').toUpperCase();
    if (btnType === 'COPY_CODE') return true;
    if (btnType === 'URL' && typeof btn.url === 'string' && /\{\{[^}]+\}\}/.test(btn.url)) {
      return true;
    }
    return false;
  });
}

const FORBIDDEN_TEMPLATE_PARAM_REGEX = /[\r\n\t]| {5,}/;

/**
 * Validates supplied body parameters against the real APPROVED Meta template definition
 * (supporting both POSITIONAL and NAMED formats) and builds Meta Cloud API `components`.
 */
export function validateAndBuildMetaTemplateComponents(
  template: MetaApprovedTemplateSummary,
  rawBodyParams: string[]
): {
  ok: boolean;
  components?: unknown[];
  normalizedValues?: string[];
  code?: string;
  message?: string;
} {
  if (template.requiresHeaderParameters || template.requiresButtonParameters) {
    return {
      ok: false,
      code: 'META_TEMPLATE_UNSUPPORTED_COMPONENTS',
      message:
        'Este template aprovado exige parâmetros dinâmicos de cabeçalho (HEADER) ou botão (BUTTONS), ainda não suportados no envio manual simplificado.'
    };
  }

  for (const param of rawBodyParams) {
    if (FORBIDDEN_TEMPLATE_PARAM_REGEX.test(param)) {
      return {
        ok: false,
        code: 'INVALID_TEMPLATE_PARAMETERS',
        message:
          'Parâmetros de template da Meta não podem conter quebras de linha, tabulações ou mais de 4 espaços consecutivos.'
      };
    }
  }

  if (template.parameterFormat === 'NAMED') {
    const requiredNames = template.bodyParameterNames;
    if (requiredNames.length === 0) {
      if (rawBodyParams.length > 0) {
        return {
          ok: false,
          code: 'META_TEMPLATE_PARAMETERS_MISMATCH',
          message: `O template "${template.name}" não aceita parâmetros no corpo, mas ${rawBodyParams.length} parâmetro(s) foram enviados.`
        };
      }
      return { ok: true, components: undefined, normalizedValues: [] };
    }

    if (rawBodyParams.length !== requiredNames.length) {
      return {
        ok: false,
        code: 'META_TEMPLATE_PARAMETERS_MISMATCH',
        message: `O template "${template.name}" exige exatamente ${requiredNames.length} parâmetro(s) nomeado(s) (${requiredNames.join(', ')}), mas ${rawBodyParams.length} foram informados.`
      };
    }

    const byName = new Map<string, string>();
    const allKeyValue = rawBodyParams.every((item) => /^[a-z][a-z0-9_]*=.+/.test(item));
    if (allKeyValue) {
      for (const item of rawBodyParams) {
        const eqIdx = item.indexOf('=');
        const key = item.slice(0, eqIdx).trim();
        const val = item.slice(eqIdx + 1).trim();
        if (!val) {
          return {
            ok: false,
            code: 'INVALID_TEMPLATE_PARAMETERS',
            message: `Valor vazio para o parâmetro nomeado "${key}".`
          };
        }
        byName.set(key, val);
      }
      const missing = requiredNames.filter((name) => !byName.has(name));
      if (missing.length > 0) {
        return {
          ok: false,
          code: 'META_TEMPLATE_PARAMETERS_MISMATCH',
          message: `Parâmetros nomeados ausentes para o template "${template.name}": ${missing.join(', ')}.`
        };
      }
    } else {
      requiredNames.forEach((name, idx) => {
        byName.set(name, rawBodyParams[idx]);
      });
    }

    const parameters = requiredNames.map((name) => ({
      type: 'text',
      parameter_name: name,
      text: byName.get(name)!
    }));

    return {
      ok: true,
      components: [{ type: 'body', parameters }],
      normalizedValues: requiredNames.map((name) => `${name}=${byName.get(name)!}`)
    };
  }

  // POSITIONAL template validation
  if (rawBodyParams.length !== template.bodyParameterCount) {
    return {
      ok: false,
      code: 'META_TEMPLATE_PARAMETERS_MISMATCH',
      message: `O template "${template.name}" (${template.language}) exige exatamente ${template.bodyParameterCount} parâmetro(s) no corpo, mas ${rawBodyParams.length} foram informados.`
    };
  }

  if (template.bodyParameterCount === 0) {
    return { ok: true, components: undefined, normalizedValues: [] };
  }

  return {
    ok: true,
    components: [
      {
        type: 'body',
        parameters: rawBodyParams.map((text) => ({ type: 'text', text }))
      }
    ],
    normalizedValues: rawBodyParams
  };
}

/**
 * Fetches APPROVED message templates from Meta Graph API for a configured WABA.
 */
export async function fetchMetaApprovedTemplates(
  channel: CommChannelRecord,
  options: { nameFilter?: string } = {}
): Promise<{
  ok: boolean;
  code: string;
  userMessage: string;
  templates: MetaApprovedTemplateSummary[];
}> {
  if (!isValidMetaNumericId(channel.meta_waba_id)) {
    return {
      ok: false,
      code: 'META_WABA_ID_REQUIRED',
      userMessage:
        'Configure o WABA ID numérico da conta WhatsApp Business no canal antes de consultar templates aprovados na Meta.',
      templates: []
    };
  }

  const credRes = resolveMetaChannelCredentials(channel);
  if (!credRes.ok || !credRes.credentials) {
    return {
      ok: false,
      code: credRes.code || 'META_NOT_CONFIGURED',
      userMessage: credRes.userMessage || 'Credencial da Meta não configurada.',
      templates: []
    };
  }

  const queryParams = new URLSearchParams({
    fields: 'id,name,status,language,category,parameter_format,components',
    status: 'APPROVED',
    limit: '50'
  });
  if (options.nameFilter && isValidMetaTemplateName(options.nameFilter)) {
    queryParams.set('name', options.nameFilter.trim());
  }

  const res = await metaGraphRequest(
    credRes.credentials.accessToken,
    `/${encodeURIComponent(channel.meta_waba_id!.trim())}/message_templates?${queryParams.toString()}`,
    { method: 'GET', timeoutMs: 12_000 }
  );

  if (!res.ok) {
    return {
      ok: false,
      code: res.code || 'META_HTTP_ERROR',
      userMessage: res.userMessage || 'Não foi possível consultar templates na Meta.',
      templates: []
    };
  }

  const rawList = Array.isArray(res.data?.data) ? res.data.data : [];
  const approved: MetaApprovedTemplateSummary[] = [];

  for (const tpl of rawList) {
    if (!tpl || typeof tpl !== 'object') continue;
    const status = String(tpl.status || '').toUpperCase();
    if (status !== 'APPROVED') continue;
    const components = Array.isArray(tpl.components) ? tpl.components : [];
    const bodyComp = components.find(
      (c: any) => c && typeof c === 'object' && String(c.type || '').toUpperCase() === 'BODY'
    );
    const bodyText = typeof bodyComp?.text === 'string' ? bodyComp.text.trim() : '';
    const rawFormat = String(tpl.parameter_format || '').trim().toUpperCase();
    const namedParams = extractNamedTemplatePlaceholders(bodyText);
    const positionalCount = countTemplatePlaceholders(bodyText);
    const parameterFormat: 'POSITIONAL' | 'NAMED' =
      rawFormat === 'NAMED' || (rawFormat !== 'POSITIONAL' && namedParams.length > 0 && positionalCount === 0)
        ? 'NAMED'
        : 'POSITIONAL';

    approved.push({
      id: String(tpl.id || `${tpl.name}:${tpl.language}`),
      name: String(tpl.name || ''),
      language: String(tpl.language || 'pt_BR'),
      category: String(tpl.category || 'UTILITY').toUpperCase(),
      status,
      parameterFormat,
      bodyText,
      bodyParameterCount: parameterFormat === 'NAMED' ? namedParams.length : positionalCount,
      bodyParameterNames: parameterFormat === 'NAMED' ? namedParams : [],
      requiresHeaderParameters: templateRequiresHeaderParameters(components),
      requiresButtonParameters: templateRequiresButtonParameters(components)
    });
  }

  return {
    ok: true,
    code: 'META_TEMPLATES_LOADED',
    userMessage:
      approved.length > 0
        ? `${approved.length} template(s) aprovado(s) encontrado(s) na Meta.`
        : 'Nenhum template com status APPROVED encontrado nesta conta WABA.',
    templates: approved
  };
}

const META_RESTRICTED_STATUSES = new Set(['BANNED', 'RESTRICTED', 'DISABLED', 'FLAGGED']);
const META_NOT_READY_STATUSES = new Set([
  'PENDING',
  'UNVERIFIED',
  'DISCONNECTED',
  'OFFLINE',
  'EXPIRED',
  'MIGRATED',
  'DELETED'
]);

/**
 * Validates channel credentials and Phone Number ID directly against the official Meta Graph API.
 * Strictly requires `id === phoneNumberId`, `status === 'CONNECTED'`, and verified code status
 * before marking a channel as `connected`. Never confuses an HTTP 200 with a number ready to send.
 */
async function validateMetaPhoneNumberConnection(
  channel: CommChannelRecord
): Promise<ProviderActionResult> {
  if (!isValidMetaNumericId(channel.meta_phone_number_id)) {
    return {
      ok: false,
      code: 'META_CONFIG_INCOMPLETE',
      userMessage:
        'Informe um Phone Number ID numérico válido da Meta neste canal antes de validar a conexão.',
      status: 'disconnected'
    };
  }

  const credRes = resolveMetaChannelCredentials(channel);
  if (!credRes.ok || !credRes.credentials) {
    return {
      ok: false,
      code: credRes.code || 'META_NOT_CONFIGURED',
      userMessage: credRes.userMessage || 'Token de acesso da Meta não configurado.',
      status: 'disconnected'
    };
  }

  const phoneNumberId = channel.meta_phone_number_id!.trim();
  const fields = 'id,display_phone_number,verified_name,quality_rating,code_verification_status,name_status,status';
  const phoneRes = await metaGraphRequest(
    credRes.credentials.accessToken,
    `/${encodeURIComponent(phoneNumberId)}?fields=${fields}`,
    { method: 'GET', timeoutMs: 10_000 }
  );

  if (!phoneRes.ok) {
    const nextStatus: CommChannelStatus =
      phoneRes.code === 'META_ACCOUNT_RESTRICTED'
        ? 'suspended'
        : phoneRes.code === 'META_NUMBER_NOT_REGISTERED'
          ? 'disconnected'
          : 'error';
    return {
      ok: false,
      code: phoneRes.code || 'META_HTTP_ERROR',
      userMessage: phoneRes.userMessage || 'Não foi possível validar o canal na Meta Graph API.',
      status: nextStatus,
      details: {
        graphApiVersion: resolveMetaGraphApiVersion(),
        ...(phoneRes.metaErrorCode ? { metaErrorCode: phoneRes.metaErrorCode } : {})
      }
    };
  }

  const data = phoneRes.data && typeof phoneRes.data === 'object' ? phoneRes.data : {};
  const returnedId = typeof data.id === 'string' ? data.id.trim() : '';
  if (!returnedId) {
    return {
      ok: false,
      code: 'META_INCOMPLETE_STATUS_RESPONSE',
      userMessage: 'A Meta Graph API retornou resposta incompleta (sem identificador do número).',
      status: 'error'
    };
  }
  if (returnedId !== phoneNumberId) {
    return {
      ok: false,
      code: 'META_PHONE_ID_MISMATCH',
      userMessage: 'O identificador retornado pela Meta não corresponde ao Phone Number ID configurado.',
      status: 'error'
    };
  }

  const displayPhone = typeof data.display_phone_number === 'string' ? data.display_phone_number : '';
  const connectedPhone = normalizePhoneE164(displayPhone) || null;
  const verifiedName = typeof data.verified_name === 'string' ? data.verified_name.trim() : null;
  const qualityRating = typeof data.quality_rating === 'string' ? data.quality_rating.trim() : null;
  const rawMetaStatus = typeof data.status === 'string' ? data.status.trim().toUpperCase() : null;
  const codeVerificationStatus =
    typeof data.code_verification_status === 'string'
      ? data.code_verification_status.trim().toUpperCase()
      : null;

  // Optional WABA verification when WABA ID is present
  let wabaVerified: boolean | null = null;
  let wabaNotice: string | undefined;
  let wabaRestricted = false;
  if (isValidMetaNumericId(channel.meta_waba_id)) {
    const expectedWabaId = channel.meta_waba_id!.trim();
    const wabaRes = await metaGraphRequest(
      credRes.credentials.accessToken,
      `/${encodeURIComponent(expectedWabaId)}?fields=id,name,account_review_status`,
      { method: 'GET', timeoutMs: 8000 }
    );
    if (wabaRes.ok) {
      const returnedWabaId = typeof wabaRes.data?.id === 'string' ? wabaRes.data.id.trim() : '';
      const reviewStatus =
        typeof wabaRes.data?.account_review_status === 'string'
          ? wabaRes.data.account_review_status.trim().toUpperCase()
          : null;
      if (returnedWabaId !== expectedWabaId) {
        wabaVerified = false;
        wabaNotice = 'A resposta da Meta para o WABA ID não confirmou o identificador configurado.';
      } else if (reviewStatus === 'REJECTED' || reviewStatus === 'DISABLED') {
        wabaVerified = false;
        wabaRestricted = true;
        wabaNotice = `A conta WhatsApp Business (WABA) está com status "${reviewStatus}" na Meta.`;
      } else {
        wabaVerified = true;
      }
    } else if (wabaRes.code === 'META_AUTH_FAILED') {
      return {
        ok: false,
        code: wabaRes.code,
        userMessage: wabaRes.userMessage || 'Falha de autenticação ao validar WABA ID na Meta.',
        status: 'error'
      };
    } else {
      wabaVerified = false;
      wabaNotice =
        'Número validado, porém não foi possível confirmar o WABA ID (verifique permissão whatsapp_business_management para listar templates).';
    }
  }

  const baseDetails = {
    graphApiVersion: resolveMetaGraphApiVersion(),
    phoneNumberId,
    connectedPhone,
    displayPhoneNumber: displayPhone || null,
    verifiedName,
    qualityRating,
    metaStatus: rawMetaStatus,
    codeVerificationStatus,
    wabaVerified,
    ...(wabaNotice ? { wabaNotice } : {}),
    webhookPath: '/api/comm/webhooks/meta'
  };

  if (wabaRestricted || (rawMetaStatus && META_RESTRICTED_STATUSES.has(rawMetaStatus))) {
    return {
      ok: false,
      code: wabaRestricted ? 'META_ACCOUNT_RESTRICTED' : 'META_NUMBER_RESTRICTED',
      userMessage: wabaRestricted
        ? wabaNotice || 'A conta WhatsApp Business está restrita na Meta. Verifique o WhatsApp Manager.'
        : `A Meta reportou restrição no número (${rawMetaStatus}). Verifique o WhatsApp Manager.`,
      status: 'suspended',
      details: baseDetails
    };
  }

  if (
    (rawMetaStatus && META_NOT_READY_STATUSES.has(rawMetaStatus)) ||
    codeVerificationStatus === 'NOT_VERIFIED' ||
    codeVerificationStatus === 'EXPIRED'
  ) {
    const stateLabel = rawMetaStatus || codeVerificationStatus || 'NOT_READY';
    return {
      ok: false,
      code: 'META_NUMBER_NOT_READY',
      userMessage: `O número foi localizado na Meta, mas ainda não está pronto para envio (status: ${stateLabel}). Conclua a verificação/registro no WhatsApp Manager.`,
      status: 'disconnected',
      details: baseDetails
    };
  }

  if (rawMetaStatus !== 'CONNECTED') {
    return {
      ok: false,
      code: 'META_INCOMPLETE_STATUS_RESPONSE',
      userMessage: rawMetaStatus
        ? `A Meta retornou estado de número não reconhecido (${rawMetaStatus}). O canal não foi marcado como conectado.`
        : 'A Meta não retornou o campo de status operacional do número. O canal não foi marcado como conectado.',
      status: 'error',
      details: baseDetails
    };
  }

  return {
    ok: true,
    code: 'META_CONNECTED',
    userMessage: `Conexão validada na WhatsApp Cloud API oficial (${resolveMetaGraphApiVersion()})${verifiedName ? ` — ${verifiedName}` : ''}.`,
    status: 'connected',
    details: baseDetails
  };
}

/**
 * Official Meta WhatsApp Cloud API adapter.
 * Exclusively uses `https://graph.facebook.com/{version}/...` — never falls back to Evolution/Baileys.
 * Confirmed official endpoints:
 * - GET  /{version}/{phone-number-id}?fields=id,display_phone_number,verified_name,quality_rating,...
 * - GET  /{version}/{waba-id}/message_templates?fields=id,name,status,language,category,components
 * - POST /{version}/{phone-number-id}/messages (type: "text" | "template")
 */
export const metaCloudOfficialAdapter: CommunicationProviderAdapter = {
  provider: 'meta_cloud',
  isOfficial: true,

  async getReadiness() {
    const missing: string[] = [];
    if (!String(process.env.META_APP_ID || '').trim()) missing.push('META_APP_ID');
    if (!String(process.env.META_APP_SECRET || '').trim()) missing.push('META_APP_SECRET');
    if (!String(process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()) {
      missing.push('META_WEBHOOK_VERIFY_TOKEN');
    }
    const configuredVersion = String(process.env.META_GRAPH_API_VERSION || '').trim();
    if (configuredVersion && !GRAPH_API_VERSION_REGEX.test(configuredVersion)) {
      missing.push('META_GRAPH_API_VERSION (formato esperado: v24.0)');
    }
    return {
      configured: missing.length === 0,
      missingRequirements: missing
    };
  },

  async initiateConnection(channel: CommChannelRecord): Promise<ProviderActionResult> {
    return validateMetaPhoneNumberConnection(channel);
  },

  async checkConnectionStatus(channel: CommChannelRecord): Promise<ProviderActionResult> {
    return validateMetaPhoneNumberConnection(channel);
  },

  async disconnect(channel: CommChannelRecord): Promise<ProviderActionResult> {
    return {
      ok: true,
      code: 'META_CHANNEL_DISCONNECTED',
      userMessage:
        'Canal WhatsApp Oficial desconectado na Central de Comunicação. O número permanece sob seu controle no WhatsApp Manager da Meta.',
      status: 'disconnected',
      details: { channelId: channel.id }
    };
  },

  async sendText(params: {
    channel: CommChannelRecord;
    toPhoneE164: string;
    body: string;
    idempotencyKey: string;
  }): Promise<ProviderActionResult> {
    if (!isValidMetaNumericId(params.channel.meta_phone_number_id)) {
      return {
        ok: false,
        code: 'META_CONFIG_INCOMPLETE',
        userMessage: 'Phone Number ID da Meta não configurado neste canal.'
      };
    }

    const credRes = resolveMetaChannelCredentials(params.channel);
    if (!credRes.ok || !credRes.credentials) {
      return {
        ok: false,
        code: credRes.code || 'META_NOT_CONFIGURED',
        userMessage: credRes.userMessage || 'Token de acesso da Meta não configurado.'
      };
    }

    const phoneNumberId = params.channel.meta_phone_number_id!.trim();
    const res = await metaGraphRequest(
      credRes.credentials.accessToken,
      `/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        timeoutMs: 15_000,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toPhoneE164,
          type: 'text',
          text: {
            preview_url: false,
            body: params.body
          }
        }
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        code: res.code || 'META_SEND_FAILED',
        userMessage: res.userMessage || 'Não foi possível enviar a mensagem via Meta Cloud API.',
        details: {
          ...(res.metaErrorCode ? { metaErrorCode: res.metaErrorCode } : {})
        }
      };
    }

    const externalMessageId =
      Array.isArray(res.data?.messages) && typeof res.data.messages[0]?.id === 'string'
        ? res.data.messages[0].id
        : null;

    if (!externalMessageId) {
      return {
        ok: false,
        code: 'META_INVALID_SEND_RESPONSE',
        userMessage: 'A Meta Cloud API respondeu sem identificador de mensagem (wamid).'
      };
    }

    return {
      ok: true,
      code: 'META_MESSAGE_SENT',
      userMessage: 'Mensagem de texto enviada pela WhatsApp Cloud API oficial da Meta.',
      details: {
        externalMessageId,
        graphApiVersion: resolveMetaGraphApiVersion(),
        idempotencyKey: params.idempotencyKey
      }
    };
  },

  async sendTemplate(params: {
    channel: CommChannelRecord;
    toPhoneE164: string;
    templateName: string;
    languageCode: string;
    components?: unknown[];
    idempotencyKey: string;
  }): Promise<ProviderActionResult> {
    if (!isValidMetaNumericId(params.channel.meta_phone_number_id)) {
      return {
        ok: false,
        code: 'META_CONFIG_INCOMPLETE',
        userMessage: 'Phone Number ID da Meta não configurado neste canal.'
      };
    }

    if (!isValidMetaTemplateName(params.templateName)) {
      return {
        ok: false,
        code: 'META_INVALID_TEMPLATE_NAME',
        userMessage: 'Nome de template inválido. Utilize apenas letras minúsculas, números e underscore.'
      };
    }

    if (!isValidMetaLanguageCode(params.languageCode)) {
      return {
        ok: false,
        code: 'META_INVALID_LANGUAGE_CODE',
        userMessage: 'Código de idioma do template inválido (ex.: pt_BR ou en_US).'
      };
    }

    const credRes = resolveMetaChannelCredentials(params.channel);
    if (!credRes.ok || !credRes.credentials) {
      return {
        ok: false,
        code: credRes.code || 'META_NOT_CONFIGURED',
        userMessage: credRes.userMessage || 'Token de acesso da Meta não configurado.'
      };
    }

    const phoneNumberId = params.channel.meta_phone_number_id!.trim();
    const templatePayload: Record<string, unknown> = {
      name: params.templateName.trim(),
      language: { code: params.languageCode.trim() }
    };
    if (Array.isArray(params.components) && params.components.length > 0) {
      templatePayload.components = params.components;
    }

    const res = await metaGraphRequest(
      credRes.credentials.accessToken,
      `/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        timeoutMs: 15_000,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: params.toPhoneE164,
          type: 'template',
          template: templatePayload
        }
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        code: res.code || 'META_TEMPLATE_SEND_FAILED',
        userMessage: res.userMessage || 'Não foi possível enviar o template via Meta Cloud API.',
        details: {
          ...(res.metaErrorCode ? { metaErrorCode: res.metaErrorCode } : {})
        }
      };
    }

    const externalMessageId =
      Array.isArray(res.data?.messages) && typeof res.data.messages[0]?.id === 'string'
        ? res.data.messages[0].id
        : null;

    if (!externalMessageId) {
      return {
        ok: false,
        code: 'META_INVALID_SEND_RESPONSE',
        userMessage: 'A Meta Cloud API respondeu sem identificador de mensagem (wamid).'
      };
    }

    return {
      ok: true,
      code: 'META_TEMPLATE_SENT',
      userMessage: `Template "${params.templateName}" enviado pela WhatsApp Cloud API oficial da Meta.`,
      details: {
        externalMessageId,
        templateName: params.templateName.trim(),
        languageCode: params.languageCode.trim(),
        graphApiVersion: resolveMetaGraphApiVersion(),
        idempotencyKey: params.idempotencyKey
      }
    };
  }
};

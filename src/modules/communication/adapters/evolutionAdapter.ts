import crypto from 'crypto';
import type {
  CommChannelRecord,
  CommChannelStatus,
  CommunicationProviderAdapter,
  EvolutionChannelDiagnostics,
  EvolutionDiagnosticCheckItem,
  ProviderActionResult
} from '../types.js';
import { decryptChannelSecret, isEncryptionKeyConfigured } from '../core/crypto.js';
import { formatUserFriendlyCommError, normalizePhoneE164 } from '../core/providerCatalog.js';

export interface EvolutionResolvedCredentials {
  apiUrl: string;
  apiKey: string;
  source: 'channel_encrypted' | 'platform_settings' | 'env';
}

export type EvolutionFetchLike = typeof fetch;

let customFetchImpl: EvolutionFetchLike | null = null;
let runtimePlatformEvolutionConfig: { apiUrl: string; apiKey: string } | null = null;

/** Test hook to inject deterministic mocked HTTP transport without touching real servers. */
export function setEvolutionAdapterFetchForTests(fetchImpl: EvolutionFetchLike | null): void {
  customFetchImpl = fetchImpl;
}

/**
 * Syncs global Evolution API credentials saved in Supabase platform_settings (Master Panel)
 * into the Communication Hub adapter so booking bots always stay aligned with the active VPS.
 */
export function setRuntimePlatformEvolutionConfig(
  config: { apiUrl?: string | null; apiKey?: string | null } | null
): void {
  const apiUrl = String(config?.apiUrl || '').trim().replace(/\/+$/, '');
  const apiKey = String(config?.apiKey || '').trim();
  if (apiUrl && apiKey) {
    runtimePlatformEvolutionConfig = { apiUrl, apiKey };
  } else {
    runtimePlatformEvolutionConfig = null;
  }
}

function getFetchImpl(): EvolutionFetchLike {
  return customFetchImpl || fetch;
}

const INSTANCE_NAME_REGEX = /^[a-zA-Z0-9_-]{3,64}$/;
const SAFE_QR_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const RAW_BASE64_REGEX = /^[A-Za-z0-9+/=]{64,}$/;

export interface EvolutionUrlValidationResult {
  ok: boolean;
  normalizedUrl?: string;
  code?: string;
  userMessage?: string;
}

export interface EvolutionCredentialsResult {
  ok: boolean;
  credentials?: EvolutionResolvedCredentials;
  code?: string;
  userMessage?: string;
}

interface EvolutionRequestResult {
  ok: boolean;
  status: number;
  data: any;
  code?: string;
  userMessage?: string;
}

/**
 * Generates an isolated Evolution API v2 instance name dedicated to the Communication Hub.
 * Intentionally uses prefix "comm_" so it NEVER collides with legacy "doiseme_*" instances.
 */
export function buildHubInstanceName(organizationId: string, channelId: string): string {
  const orgPart =
    String(organizationId || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'org';
  const chPart =
    String(channelId || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'chan';
  return `comm_${orgPart}_${chPart}`;
}

export function isLegacyInstanceName(instanceName: string | null | undefined): boolean {
  return String(instanceName || '').trim().toLowerCase().startsWith('doiseme_');
}

export function isValidEvolutionInstanceName(instanceName: string | null | undefined): boolean {
  const clean = String(instanceName || '').trim();
  return INSTANCE_NAME_REGEX.test(clean);
}

function isPrivateIpv4(a: number, b: number): boolean {
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true; // Cloud metadata / link-local 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT 100.64.0.0/10
  return false;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  // IPv4 private / link-local / CGNAT / cloud metadata ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    return isPrivateIpv4(octets[0], octets[1]);
  }

  // IPv6 private / ULA (fc00::/7), link-local (fe80::/10), and IPv4-mapped (::ffff:...)
  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd')) return true;
    if (/^fe[89ab]/i.test(host)) return true;
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice('::ffff:'.length);
      const dotted = mapped.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
      if (dotted) {
        return isPrivateIpv4(Number(dotted[1]), Number(dotted[2]));
      }
      // Hex form e.g. ::ffff:7f00:1 or ::ffff:a9fe:a9fe
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        if (Number.isFinite(hi)) {
          const a = (hi >> 8) & 0xff;
          const b = hi & 0xff;
          if (isPrivateIpv4(a, b)) return true;
        }
      }
    }
  }

  return false;
}

/**
 * Validates the Evolution API base URL against SSRF, embedded credentials, and unsafe schemes.
 */
export function validateEvolutionBaseUrl(
  rawUrl: string,
  options: { allowLoopbackInTests?: boolean } = {}
): EvolutionUrlValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'EVOLUTION_URL_INVALID',
      userMessage: 'URL da Evolution API não informada.'
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: 'EVOLUTION_URL_INVALID',
      userMessage: 'URL da Evolution API inválida.'
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      code: 'EVOLUTION_URL_INVALID',
      userMessage: 'A URL da Evolution API deve usar http:// ou https://.'
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      code: 'EVOLUTION_URL_INVALID',
      userMessage: 'A URL da Evolution API não pode conter credenciais embutidas.'
    };
  }

  const allowLoopback = Boolean(options.allowLoopbackInTests && process.env.NODE_ENV === 'test');
  if (!allowLoopback && isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      ok: false,
      code: 'EVOLUTION_URL_FORBIDDEN_HOST',
      userMessage: 'A URL da Evolution API aponta para um endereço local ou privado não permitido.'
    };
  }

  return {
    ok: true,
    normalizedUrl: trimmed.replace(/\/+$/, '')
  };
}

function isEphemeralPreviewHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return true;
  // AI Studio dev/preview Cloud Run URLs sit behind Google's "Cookie check" auth wall,
  // so external Evolution API webhooks POSTing to them are blocked and never reach Express.
  return /^ais-(?:dev|pre)-/i.test(host);
}

/**
 * Resolves public HTTPS webhook callback URL for Evolution API v2.
 * Returns null if only localhost / non-public / ephemeral AI Studio preview URL is available
 * (avoids pointing remote VPS webhooks to localhost or cookie-gated preview URLs).
 */
export function resolvePublicWebhookBaseUrl(): string | null {
  const candidates = [
    process.env.COMM_WEBHOOK_PUBLIC_URL,
    process.env.APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : '',
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : ''
  ];
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    const validated = validateEvolutionBaseUrl(trimmed);
    if (!validated.ok || !validated.normalizedUrl) continue;
    if (!validated.normalizedUrl.startsWith('https://')) continue;
    try {
      const parsed = new URL(validated.normalizedUrl);
      if (isEphemeralPreviewHost(parsed.hostname)) continue;
    } catch {
      continue;
    }
    const originOnly = validated.normalizedUrl
      .replace(/\/api(?:\/.*)?$/i, '')
      .replace(/\/+$/, '');
    return originOnly || validated.normalizedUrl;
  }
  return null;
}

/**
 * Resolves Evolution API v2 credentials for a channel:
 * 1. Channel-specific AES-256-GCM encrypted credentials (`apiUrl` + `apiKey`), if present.
 * 2. Master-panel database credentials (`platform_settings.evolution_api_url` + `evolution_api_key`), when synced.
 * 3. Server-side environment variables (`EVOLUTION_API_URL` + `EVOLUTION_API_KEY`).
 * Never leaks secrets in error messages.
 */
export function resolveChannelEvolutionCredentials(
  channel: CommChannelRecord
): EvolutionCredentialsResult {
  const fallbackUrl =
    runtimePlatformEvolutionConfig?.apiUrl || String(process.env.EVOLUTION_API_URL || '').trim();
  const fallbackKey =
    runtimePlatformEvolutionConfig?.apiKey || String(process.env.EVOLUTION_API_KEY || '').trim();

  if (channel.credentials_encrypted) {
    let parsed: Record<string, unknown>;
    try {
      const plaintext = decryptChannelSecret(channel.credentials_encrypted);
      const raw = JSON.parse(plaintext);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return {
          ok: false,
          code: 'COMM_CREDENTIALS_INVALID',
          userMessage: 'As credenciais salvas neste canal estão em formato inválido.'
        };
      }
      parsed = raw as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        code: 'COMM_CREDENTIALS_DECRYPT_FAILED',
        userMessage:
          'Não foi possível descriptografar as credenciais salvas neste canal. Verifique COMM_ENCRYPTION_KEY no servidor ou recadastre as credenciais.'
      };
    }

    const customUrl = String(parsed.apiUrl || parsed.api_url || '').trim();
    const customKey = String(parsed.apiKey || parsed.api_key || parsed.token || '').trim();
    if (customUrl || customKey) {
      const effectiveUrl = customUrl || fallbackUrl;
      const effectiveKey = customKey || fallbackKey;
      if (!effectiveUrl || !effectiveKey) {
        return {
          ok: false,
          code: 'EVOLUTION_NOT_CONFIGURED',
          userMessage:
            'Credenciais incompletas para este canal Evolution API (URL ou chave ausente).'
        };
      }
      const urlCheck = validateEvolutionBaseUrl(effectiveUrl);
      if (!urlCheck.ok) {
        return { ok: false, code: urlCheck.code, userMessage: urlCheck.userMessage };
      }
      return {
        ok: true,
        credentials: {
          apiUrl: urlCheck.normalizedUrl,
          apiKey: effectiveKey,
          source: 'channel_encrypted'
        }
      };
    }
  }

  if (runtimePlatformEvolutionConfig) {
    const urlCheck = validateEvolutionBaseUrl(runtimePlatformEvolutionConfig.apiUrl);
    if (!urlCheck.ok) {
      return { ok: false, code: urlCheck.code, userMessage: urlCheck.userMessage };
    }
    return {
      ok: true,
      credentials: {
        apiUrl: urlCheck.normalizedUrl,
        apiKey: runtimePlatformEvolutionConfig.apiKey,
        source: 'platform_settings'
      }
    };
  }

  const envUrl = String(process.env.EVOLUTION_API_URL || '').trim();
  const envKey = String(process.env.EVOLUTION_API_KEY || '').trim();
  if (!envUrl || !envKey) {
    return {
      ok: false,
      code: 'EVOLUTION_NOT_CONFIGURED',
      userMessage:
        'Evolution API não configurada no servidor. Defina EVOLUTION_API_URL e EVOLUTION_API_KEY no backend.'
    };
  }

  const urlCheck = validateEvolutionBaseUrl(envUrl);
  if (!urlCheck.ok) {
    return { ok: false, code: urlCheck.code, userMessage: urlCheck.userMessage };
  }

  return {
    ok: true,
    credentials: {
      apiUrl: urlCheck.normalizedUrl,
      apiKey: envKey,
      source: 'env'
    }
  };
}

function redactSecret(text: string, secret: string): string {
  if (!text) return '';
  let clean = text;
  if (secret && secret.length >= 4) {
    clean = clean.split(secret).join('[REDACTED]');
  }
  // Never echo base64 QR strings inside error logs or messages
  clean = clean.replace(/data:image\/[a-zA-Z]+;base64,[A-Za-z0-9+/=]+/g, '[QR_REDACTED]');
  return clean.slice(0, 260);
}

function extractEvolutionApiError(data: any, status: number, apiKey: string): string {
  const candidates = [
    Array.isArray(data?.response?.message) ? data.response.message.join('; ') : data?.response?.message,
    Array.isArray(data?.message) ? data.message.join('; ') : data?.message,
    data?.error
  ];
  for (const item of candidates) {
    if (typeof item === 'string' && item.trim()) {
      return redactSecret(item.trim(), apiKey);
    }
  }
  return `Evolution API respondeu HTTP ${status}.`;
}

async function evolutionRequest(
  credentials: EvolutionResolvedCredentials,
  endpointPath: string,
  options: { method: 'GET' | 'POST' | 'DELETE' | 'PUT'; body?: Record<string, unknown>; timeoutMs?: number }
): Promise<EvolutionRequestResult> {
  const timeoutMs = options.timeoutMs ?? 12000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const pathPart = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    const url = `${credentials.apiUrl}${pathPart}`;
    const res = await getFetchImpl()(url, {
      method: options.method,
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: credentials.apiKey
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {})
    });

    // Block HTTP redirects to prevent SSRF bypasses or apikey header leakage to unintended hosts
    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        status: res.status,
        code: 'EVOLUTION_REDIRECT_BLOCKED',
        userMessage:
          'A URL da Evolution API retornou um redirecionamento HTTP, que foi bloqueado por segurança. Configure a URL final direta da VPS.',
        data: null
      };
    }

    const rawText = await res.text();
    let data: any = null;
    if (rawText.trim()) {
      try {
        data = JSON.parse(rawText);
      } catch {
        return {
          ok: false,
          status: res.status,
          code: 'EVOLUTION_INVALID_RESPONSE',
          userMessage: 'Resposta inesperada (não JSON) recebida da Evolution API.',
          data: null
        };
      }
    }

    if (!res.ok) {
      const code =
        res.status === 401 || res.status === 403
          ? 'EVOLUTION_AUTH_FAILED'
          : res.status === 404
            ? 'EVOLUTION_INSTANCE_NOT_FOUND'
            : 'EVOLUTION_HTTP_ERROR';
      return {
        ok: false,
        status: res.status,
        code,
        userMessage:
          res.status === 401 || res.status === 403
            ? 'Credenciais da Evolution API recusadas pelo servidor (HTTP 401/403).'
            : extractEvolutionApiError(data, res.status, credentials.apiKey),
        data
      };
    }

    return { ok: true, status: res.status, data };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        code: 'EVOLUTION_TIMEOUT',
        userMessage:
          'Tempo limite esgotado ao aguardar resposta da Evolution API. Se o servidor estiver em plano gratuito (ex.: Render Free), ele pode estar acordando (cold start de 30–60s) ou inacessível — aguarde alguns segundos e tente novamente.',
        data: null
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'EVOLUTION_NETWORK_ERROR',
      userMessage: 'Falha de rede ao comunicar com o servidor da Evolution API.',
      data: null
    };
  } finally {
    clearTimeout(timer);
  }
}

export function extractValidQrDataUrl(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const candidates = [data?.qrcode?.base64, data?.base64, typeof data?.qrcode === 'string' ? data.qrcode : null];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (SAFE_QR_DATA_URL_REGEX.test(trimmed)) {
      return trimmed;
    }
    if (RAW_BASE64_REGEX.test(trimmed)) {
      return `data:image/png;base64,${trimmed}`;
    }
  }
  return null;
}

export function extractPairingCode(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const candidate = data?.pairingCode || data?.qrcode?.pairingCode || null;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 32) return null;
  return trimmed;
}

export function mapEvolutionRawState(rawState: unknown): CommChannelStatus {
  const s = String(rawState || '').trim().toLowerCase();
  if (s === 'open' || s === 'connected') return 'connected';
  if (s === 'connecting' || s === 'qr' || s === 'qrcode') return 'connecting';
  if (s === 'close' || s === 'closed' || s === 'disconnected' || s === 'refused') return 'disconnected';
  return 'disconnected';
}

function extractPhoneFromInstancePayload(data: any): string | null {
  const item = Array.isArray(data) ? data[0] : data;
  if (!item || typeof item !== 'object') return null;
  const candidates = [
    item?.ownerJid,
    item?.instance?.owner,
    item?.instance?.ownerJid,
    item?.number,
    item?.wuid
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const beforeAt = String(raw).split('@')[0];
    const normalized = normalizePhoneE164(beforeAt);
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Strips secrets, API keys, and QR code base64 images before storing webhook payloads in comm_events.
 */
export function sanitizeEvolutionPayloadForStorage(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {};
  }
  const redactValue = (val: unknown, depth = 0): unknown => {
    if (depth > 5) return '[TRUNCATED]';
    if (typeof val === 'string') {
      if (SAFE_QR_DATA_URL_REGEX.test(val.trim()) || val.startsWith('data:image/')) {
        return '[QR_REDACTED]';
      }
      return val.length > 500 ? `${val.slice(0, 500)}…` : val;
    }
    if (Array.isArray(val)) {
      return val.slice(0, 20).map((item) => redactValue(item, depth + 1));
    }
    if (val && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(val as Record<string, unknown>)) {
        const lower = key.toLowerCase();
        if (
          lower.includes('apikey') ||
          lower.includes('token') ||
          lower.includes('secret') ||
          lower.includes('password') ||
          lower === 'base64' ||
          lower === 'qrcode' ||
          lower === 'pairingcode' ||
          lower === 'authorization'
        ) {
          out[key] = '[REDACTED]';
        } else {
          out[key] = redactValue(entry, depth + 1);
        }
      }
      return out;
    }
    return val;
  };
  return redactValue(payload) as Record<string, unknown>;
}

export type ParsedEvolutionWebhookEvent =
  | {
      kind: 'connection_update';
      eventType: 'connection.update';
      instanceName: string | null;
      status: CommChannelStatus;
      rawState: string;
      statusReason: number | null;
      occurredAt: string | null;
      eventKey: string;
    }
  | {
      kind: 'message_upsert';
      eventType: 'messages.upsert';
      instanceName: string | null;
      externalMessageId: string;
      remoteJid: string;
      rawRemoteJid?: string;
      phoneE164: string;
      instanceOwnerPhoneE164?: string | null;
      ownerLid?: string | null;
      fromMe: boolean;
      isGroupOrBroadcast: boolean;
      pushName: string;
      messageType: string;
      body: string;
      occurredAt: string | null;
      eventKey: string;
    }
  | {
      kind: 'qrcode_updated';
      eventType: 'qrcode.updated';
      instanceName: string | null;
      occurredAt: string | null;
      eventKey: string;
    }
  | {
      kind: 'ignored';
      eventType: string;
      instanceName: string | null;
      occurredAt: string | null;
      eventKey: string;
    };

function unwrapEvolutionMessageContainer(rawObj: any, depth = 0): any {
  if (!rawObj || typeof rawObj !== 'object' || depth > 6) {
    return rawObj;
  }
  const nestedWrappers = [
    rawObj.ephemeralMessage?.message,
    rawObj.viewOnceMessage?.message,
    rawObj.viewOnceMessageV2?.message,
    rawObj.viewOnceMessageV2Extension?.message,
    rawObj.documentWithCaptionMessage?.message,
    rawObj.editedMessage?.message,
    rawObj.deviceSentMessage?.message
  ];
  for (const inner of nestedWrappers) {
    if (inner && typeof inner === 'object') {
      return unwrapEvolutionMessageContainer(inner, depth + 1);
    }
  }
  return rawObj;
}

function extractTextFromEvolutionMessage(rawMsgObj: any): { body: string; messageType: string } {
  const msgObj = unwrapEvolutionMessageContainer(rawMsgObj);
  if (!msgObj || typeof msgObj !== 'object') {
    return { body: '', messageType: 'unknown' };
  }
  if (typeof msgObj.conversation === 'string' && msgObj.conversation.trim()) {
    return { body: msgObj.conversation.trim(), messageType: 'text' };
  }
  if (typeof msgObj.extendedTextMessage?.text === 'string' && msgObj.extendedTextMessage.text.trim()) {
    return { body: msgObj.extendedTextMessage.text.trim(), messageType: 'text' };
  }
  if (msgObj.buttonsResponseMessage && typeof msgObj.buttonsResponseMessage === 'object') {
    const chosen =
      msgObj.buttonsResponseMessage.selectedDisplayText ||
      msgObj.buttonsResponseMessage.selectedButtonId ||
      '';
    if (typeof chosen === 'string' && chosen.trim()) {
      return { body: chosen.trim(), messageType: 'interactive' };
    }
  }
  if (msgObj.listResponseMessage && typeof msgObj.listResponseMessage === 'object') {
    const chosen =
      msgObj.listResponseMessage.title ||
      msgObj.listResponseMessage.singleSelectReply?.selectedRowId ||
      '';
    if (typeof chosen === 'string' && chosen.trim()) {
      return { body: chosen.trim(), messageType: 'interactive' };
    }
  }
  if (msgObj.templateButtonReplyMessage && typeof msgObj.templateButtonReplyMessage === 'object') {
    const chosen =
      msgObj.templateButtonReplyMessage.selectedDisplayText ||
      msgObj.templateButtonReplyMessage.selectedId ||
      '';
    if (typeof chosen === 'string' && chosen.trim()) {
      return { body: chosen.trim(), messageType: 'interactive' };
    }
  }
  if (typeof msgObj.interactiveResponseMessage?.body?.text === 'string' && msgObj.interactiveResponseMessage.body.text.trim()) {
    return { body: msgObj.interactiveResponseMessage.body.text.trim(), messageType: 'interactive' };
  }
  if (msgObj.imageMessage) {
    return {
      body: String(msgObj.imageMessage.caption || '[Imagem recebida]').trim(),
      messageType: 'image'
    };
  }
  if (msgObj.videoMessage) {
    return {
      body: String(msgObj.videoMessage.caption || '[Vídeo recebido]').trim(),
      messageType: 'video'
    };
  }
  if (msgObj.audioMessage) {
    return { body: '[Áudio recebido]', messageType: 'audio' };
  }
  if (msgObj.documentMessage) {
    return {
      body: String(msgObj.documentMessage.caption || msgObj.documentMessage.fileName || '[Documento recebido]').trim(),
      messageType: 'document'
    };
  }
  if (msgObj.stickerMessage) {
    return { body: '[Figurinha recebida]', messageType: 'sticker' };
  }
  return { body: '', messageType: 'unsupported' };
}

function normalizeWebhookEventName(rawEvent: unknown): string {
  return String(rawEvent || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '.');
}

function parseIsoOrUnixTimestamp(rawDateTime: unknown, rawUnixSec: unknown): string | null {
  if (typeof rawDateTime === 'string' && rawDateTime.trim()) {
    const parsed = Date.parse(rawDateTime.trim());
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const unix = Number(rawUnixSec);
  if (Number.isFinite(unix) && unix > 0) {
    const ms = unix > 1e12 ? unix : unix * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

/**
 * Parses and normalizes verified Evolution API v2 webhook payloads into deterministic domain events.
 */
export function parseEvolutionWebhookPayload(
  channelId: string,
  payload: Record<string, unknown>
): ParsedEvolutionWebhookEvent {
  const eventNorm = normalizeWebhookEventName(payload.event);
  const rawInstanceObj =
    payload.instance && typeof payload.instance === 'object' && !Array.isArray(payload.instance)
      ? (payload.instance as Record<string, unknown>)
      : null;
  const instanceName =
    typeof payload.instance === 'string' && payload.instance.trim()
      ? payload.instance.trim()
      : typeof rawInstanceObj?.instanceName === 'string' && rawInstanceObj.instanceName.trim()
        ? rawInstanceObj.instanceName.trim()
        : typeof payload.instanceName === 'string' && payload.instanceName.trim()
          ? payload.instanceName.trim()
          : null;
  const data = (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data
    : {}) as Record<string, any>;

  if (eventNorm === 'connection.update') {
    const rawState = String(data.state || data.status || '').trim().toLowerCase();
    const status = mapEvolutionRawState(rawState);
    const statusReason =
      data.statusReason !== undefined && Number.isFinite(Number(data.statusReason))
        ? Number(data.statusReason)
        : null;
    const occurredAt = parseIsoOrUnixTimestamp(payload.date_time, null);
    const dedupeSeed = occurredAt || `${rawState}:${statusReason ?? 'none'}`;
    const hash = crypto
      .createHash('sha256')
      .update(`${channelId}:conn:${rawState}:${dedupeSeed}`)
      .digest('hex')
      .slice(0, 24);

    return {
      kind: 'connection_update',
      eventType: 'connection.update',
      instanceName,
      status,
      rawState: rawState || 'unknown',
      statusReason,
      occurredAt,
      eventKey: `evo:${channelId}:conn:${hash}`
    };
  }

  if (eventNorm === 'messages.upsert') {
    let msgRecord: Record<string, any> = data;
    if (Array.isArray(payload.data)) {
      msgRecord = (payload.data[0] && typeof payload.data[0] === 'object' ? payload.data[0] : {}) as Record<
        string,
        any
      >;
    } else if (Array.isArray(data.messages)) {
      msgRecord = (data.messages[0] && typeof data.messages[0] === 'object'
        ? data.messages[0]
        : {}) as Record<string, any>;
    }

    const key = (msgRecord.key && typeof msgRecord.key === 'object' ? msgRecord.key : {}) as Record<
      string,
      any
    >;
    const rawRemoteJid = String(key.remoteJid || msgRecord.remoteJid || '').trim();
    const fromMe = key.fromMe === true || key.fromMe === 'true';
    const isGroupOrBroadcast =
      rawRemoteJid.endsWith('@g.us') ||
      rawRemoteJid === 'status@broadcast' ||
      rawRemoteJid.endsWith('@broadcast') ||
      rawRemoteJid.endsWith('@newsletter');

    const { body, messageType } = extractTextFromEvolutionMessage(msgRecord.message);
    const occurredAt = parseIsoOrUnixTimestamp(payload.date_time, msgRecord.messageTimestamp);

    // Resolve actual phone JID cleanly even when Evolution v2.2/v2.3 emits @lid alongside remoteJidAlt/senderPn
    const jidCandidates = [
      rawRemoteJid.endsWith('@s.whatsapp.net') || rawRemoteJid.endsWith('@c.us') ? rawRemoteJid : '',
      typeof key.remoteJidAlt === 'string' ? key.remoteJidAlt.trim() : '',
      typeof key.senderPn === 'string' ? key.senderPn.trim() : '',
      typeof msgRecord.senderPn === 'string' ? msgRecord.senderPn.trim() : '',
      typeof key.participantPn === 'string' ? key.participantPn.trim() : '',
      typeof msgRecord.participantPn === 'string' ? msgRecord.participantPn.trim() : '',
      typeof key.participant === 'string' && !key.participant.endsWith('@lid') ? key.participant.trim() : '',
      typeof key.participantAlt === 'string' ? key.participantAlt.trim() : '',
      rawRemoteJid
    ].filter(Boolean);

    let phoneE164 = '';
    let resolvedReplyJid = rawRemoteJid;
    if (!isGroupOrBroadcast) {
      for (const candidate of jidCandidates) {
        const cleanDigits = candidate.split('@')[0].split(':')[0];
        const normalized = normalizePhoneE164(cleanDigits);
        if (normalized) {
          phoneE164 = normalized;
          if (candidate.endsWith('@s.whatsapp.net') || candidate.endsWith('@c.us')) {
            resolvedReplyJid = candidate;
          }
          break;
        }
      }
    }

    const rawMsgId = typeof key.id === 'string' && key.id.trim() ? key.id.trim() : '';

    const fallbackId = crypto
      .createHash('sha256')
      .update(`${channelId}:${resolvedReplyJid || rawRemoteJid}:${fromMe}:${occurredAt || ''}:${body}`)
      .digest('hex')
      .slice(0, 24);
    const externalMessageId = rawMsgId || `gen_${fallbackId}`;

    const rawSenderJid = typeof payload.sender === 'string' ? payload.sender.trim() : '';
    const instanceOwnerPhoneE164 =
      rawSenderJid && !rawSenderJid.endsWith('@lid')
        ? normalizePhoneE164(rawSenderJid.split('@')[0].split(':')[0]) || null
        : null;

    const ownerLidCandidates = [
      rawSenderJid.endsWith('@lid') ? rawSenderJid : '',
      typeof key.senderLid === 'string' ? key.senderLid.trim() : '',
      typeof msgRecord.senderLid === 'string' ? msgRecord.senderLid.trim() : '',
      typeof payload.senderLid === 'string' ? payload.senderLid.trim() : '',
      typeof data.ownerLid === 'string' ? data.ownerLid.trim() : '',
      typeof rawInstanceObj?.ownerLid === 'string' ? rawInstanceObj.ownerLid.trim() : ''
    ].filter((c) => Boolean(c) && c.endsWith('@lid'));

    return {
      kind: 'message_upsert',
      eventType: 'messages.upsert',
      instanceName,
      externalMessageId,
      remoteJid: resolvedReplyJid || rawRemoteJid,
      rawRemoteJid,
      phoneE164,
      instanceOwnerPhoneE164,
      ownerLid: ownerLidCandidates[0] || null,
      fromMe,
      isGroupOrBroadcast,
      pushName: String(msgRecord.pushName || '').trim().slice(0, 120),
      messageType,
      body: body.slice(0, 4096),
      occurredAt,
      eventKey: `evo:${channelId}:msg:${externalMessageId}`
    };
  }

  if (eventNorm === 'qrcode.updated') {
    const occurredAt = parseIsoOrUnixTimestamp(payload.date_time, null);
    const hash = crypto
      .createHash('sha256')
      .update(`${channelId}:qr:${occurredAt || Date.now()}`)
      .digest('hex')
      .slice(0, 20);
    return {
      kind: 'qrcode_updated',
      eventType: 'qrcode.updated',
      instanceName,
      occurredAt,
      eventKey: `evo:${channelId}:qr:${hash}`
    };
  }

  const occurredAt = parseIsoOrUnixTimestamp(payload.date_time, null);
  const hash = crypto
    .createHash('sha256')
    .update(`${channelId}:other:${eventNorm}:${occurredAt || JSON.stringify(sanitizeEvolutionPayloadForStorage(data))}`)
    .digest('hex')
    .slice(0, 20);
  return {
    kind: 'ignored',
    eventType: eventNorm || 'unknown',
    instanceName,
    occurredAt,
    eventKey: `evo:${channelId}:other:${hash}`
  };
}

/**
 * Production Evolution API v2 adapter for the Communication Hub.
 * Confirmed endpoints (Evolution API v2, integration WHATSAPP-BAILEYS):
 * - POST /instance/create
 * - GET /instance/connect/{instanceName}
 * - GET /instance/connectionState/{instanceName}
 * - GET /instance/fetchInstances?instanceName={instanceName}
 * - POST /webhook/set/{instanceName}
 * - DELETE /instance/logout/{instanceName}
 * - DELETE /instance/delete/{instanceName}
 * - POST /message/sendText/{instanceName}
 */
export const evolutionV2Adapter: CommunicationProviderAdapter = {
  provider: 'evolution',
  isOfficial: false,

  async getReadiness() {
    const missing: string[] = [];
    const effectiveUrl =
      runtimePlatformEvolutionConfig?.apiUrl || String(process.env.EVOLUTION_API_URL || '').trim();
    const effectiveKey =
      runtimePlatformEvolutionConfig?.apiKey || String(process.env.EVOLUTION_API_KEY || '').trim();
    if (!effectiveUrl) {
      missing.push('EVOLUTION_API_URL');
    }
    if (!effectiveKey) {
      missing.push('EVOLUTION_API_KEY');
    }
    return {
      configured: missing.length === 0,
      missingRequirements: missing
    };
  },

  async initiateConnection(channel: CommChannelRecord): Promise<ProviderActionResult> {
    if (!channel.risk_ack_accepted_at) {
      const err = formatUserFriendlyCommError('EVOLUTION_RISK_ACK_REQUIRED');
      return { ok: false, code: err.code, userMessage: err.message, status: 'disconnected' };
    }

    const credResult = resolveChannelEvolutionCredentials(channel);
    if (!credResult.ok) {
      return {
        ok: false,
        code: credResult.code,
        userMessage: credResult.userMessage,
        status: 'error'
      };
    }

    const instanceName = channel.external_instance_id?.trim() || buildHubInstanceName(channel.organization_id, channel.id);
    if (!isValidEvolutionInstanceName(instanceName) || isLegacyInstanceName(instanceName)) {
      return {
        ok: false,
        code: 'INVALID_INSTANCE_NAME',
        userMessage: 'Nome de instância inválido ou reservado para o módulo legado.',
        status: 'error'
      };
    }

    const { credentials } = credResult;

    // 1. Check if instance is already connected before trying to recreate (allow cold start on free-tier hosts)
    const currentStateRes = await evolutionRequest(
      credentials,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 25000 }
    );

    if (currentStateRes.ok) {
      const mapped = mapEvolutionRawState(
        currentStateRes.data?.instance?.state ?? currentStateRes.data?.state
      );
      if (mapped === 'connected') {
        const listRes = await evolutionRequest(
          credentials,
          `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
          { method: 'GET', timeoutMs: 10000 }
        );
        const connectedPhone = listRes.ok ? extractPhoneFromInstancePayload(listRes.data) : null;
        return {
          ok: true,
          code: 'EVOLUTION_CONNECTED',
          userMessage: 'Instância Evolution API já está conectada.',
          status: 'connected',
          details: {
            instanceName,
            connectedPhone
          }
        };
      }
    } else if (
      currentStateRes.code === 'EVOLUTION_AUTH_FAILED' ||
      currentStateRes.code === 'EVOLUTION_TIMEOUT' ||
      currentStateRes.code === 'EVOLUTION_NETWORK_ERROR'
    ) {
      return {
        ok: false,
        code: currentStateRes.code,
        userMessage: currentStateRes.userMessage,
        status: 'error'
      };
    }

    // 2. Create instance (Evolution API v2 — WHATSAPP-BAILEYS) ONLY if not yet present
    // Prevents redundant /instance/create calls and noisy session errors when refreshing QR
    let qrBase64: string | null = null;
    let pairingCode: string | null = null;

    const instanceAlreadyExists = currentStateRes.ok;
    if (!instanceAlreadyExists) {
      const createPayload: Record<string, unknown> = {
        instanceName,
        integration: 'WHATSAPP-BAILEYS',
        qrcode: true
      };
      if (channel.phone_e164) {
        createPayload.number = channel.phone_e164;
      }

      const createRes = await evolutionRequest(credentials, '/instance/create', {
        method: 'POST',
        body: createPayload,
        timeoutMs: 20000
      });

      if (
        !createRes.ok &&
        (createRes.code === 'EVOLUTION_AUTH_FAILED' ||
          createRes.code === 'EVOLUTION_TIMEOUT' ||
          createRes.code === 'EVOLUTION_NETWORK_ERROR' ||
          createRes.code === 'EVOLUTION_REDIRECT_BLOCKED')
      ) {
        return {
          ok: false,
          code: createRes.code,
          userMessage: createRes.userMessage,
          status: 'error'
        };
      }

      qrBase64 = createRes.ok ? extractValidQrDataUrl(createRes.data) : null;
      pairingCode = createRes.ok ? extractPairingCode(createRes.data) : null;
    }

    // 3. Request /instance/connect/{instanceName} to obtain real QR Code / pairing code
    if (!qrBase64 && !pairingCode) {
      const query = channel.phone_e164 ? `?number=${encodeURIComponent(channel.phone_e164)}` : '';
      const connectRes = await evolutionRequest(
        credentials,
        `/instance/connect/${encodeURIComponent(instanceName)}${query}`,
        { method: 'GET', timeoutMs: 20000 }
      );

      if (!connectRes.ok) {
        return {
          ok: false,
          code: connectRes.code,
          userMessage: connectRes.userMessage,
          status: 'error'
        };
      }

      qrBase64 = extractValidQrDataUrl(connectRes.data);
      pairingCode = extractPairingCode(connectRes.data);

      // Handle case where connect reports already open
      const connectState = mapEvolutionRawState(
        connectRes.data?.instance?.state ?? connectRes.data?.state
      );
      if (connectState === 'connected') {
        return {
          ok: true,
          code: 'EVOLUTION_CONNECTED',
          userMessage: 'Instância Evolution API conectada.',
          status: 'connected',
          details: { instanceName }
        };
      }
    }

    if (!qrBase64 && !pairingCode) {
      return {
        ok: false,
        code: 'EVOLUTION_QR_UNAVAILABLE',
        userMessage:
          'A Evolution API respondeu sem retornar um QR Code ou código de pareamento válido. Tente novamente em instantes.',
        status: 'disconnected',
        details: { instanceName }
      };
    }

    return {
      ok: true,
      code: 'EVOLUTION_QR_READY',
      userMessage: 'QR Code real obtido da Evolution API. Escaneie no WhatsApp do número secundário para concluir a conexão.',
      status: 'connecting',
      details: {
        instanceName,
        qrTtlSeconds: 55,
        ...(qrBase64 ? { qrBase64 } : {}),
        ...(pairingCode ? { pairingCode } : {})
      }
    };
  },

  async reconnect(channel: CommChannelRecord): Promise<ProviderActionResult> {
    if (!channel.risk_ack_accepted_at) {
      const err = formatUserFriendlyCommError('EVOLUTION_RISK_ACK_REQUIRED');
      return { ok: false, code: err.code, userMessage: err.message, status: 'disconnected' };
    }

    const credResult = resolveChannelEvolutionCredentials(channel);
    if (!credResult.ok) {
      return {
        ok: false,
        code: credResult.code,
        userMessage: credResult.userMessage,
        status: 'error'
      };
    }

    const instanceName =
      channel.external_instance_id?.trim() || buildHubInstanceName(channel.organization_id, channel.id);
    if (!isValidEvolutionInstanceName(instanceName) || isLegacyInstanceName(instanceName)) {
      return {
        ok: false,
        code: 'INVALID_INSTANCE_NAME',
        userMessage: 'Nome de instância inválido ou reservado para o módulo legado.',
        status: 'error'
      };
    }

    const { credentials } = credResult;
    const stateRes = await evolutionRequest(
      credentials,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 25000 }
    );

    if (
      !stateRes.ok &&
      (stateRes.code === 'EVOLUTION_AUTH_FAILED' ||
        stateRes.code === 'EVOLUTION_TIMEOUT' ||
        stateRes.code === 'EVOLUTION_NETWORK_ERROR' ||
        stateRes.code === 'EVOLUTION_REDIRECT_BLOCKED' ||
        stateRes.code === 'EVOLUTION_INVALID_RESPONSE')
    ) {
      return {
        ok: false,
        code: stateRes.code,
        userMessage: stateRes.userMessage,
        status: 'error'
      };
    }

    if (!stateRes.ok) {
      // Instance does not exist on the Evolution server yet; delegate to clean creation + QR flow
      return this.initiateConnection({
        ...channel,
        external_instance_id: instanceName
      });
    }

    const currentMapped = mapEvolutionRawState(
      stateRes.data?.instance?.state ?? stateRes.data?.state
    );
    if (currentMapped === 'connected') {
      const listRes = await evolutionRequest(
        credentials,
        `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
        { method: 'GET', timeoutMs: 10000 }
      );
      const connectedPhone = listRes.ok ? extractPhoneFromInstancePayload(listRes.data) : null;
      return {
        ok: true,
        code: 'EVOLUTION_CONNECTED',
        userMessage: 'Instância Evolution API já está conectada e operacional.',
        status: 'connected',
        details: {
          instanceName,
          restarted: false,
          ...(connectedPhone ? { connectedPhone } : {})
        }
      };
    }

    // Attempt official Evolution API v2 instance restart to recover stuck/dropped sessions
    const restartRes = await evolutionRequest(
      credentials,
      `/instance/restart/${encodeURIComponent(instanceName)}`,
      { method: 'PUT', timeoutMs: 20000 }
    );

    if (
      !restartRes.ok &&
      (restartRes.code === 'EVOLUTION_AUTH_FAILED' ||
        restartRes.code === 'EVOLUTION_TIMEOUT' ||
        restartRes.code === 'EVOLUTION_NETWORK_ERROR' ||
        restartRes.code === 'EVOLUTION_REDIRECT_BLOCKED')
    ) {
      return {
        ok: false,
        code: restartRes.code,
        userMessage: restartRes.userMessage,
        status: 'error'
      };
    }

    // Check if restart restored an active session immediately
    const postRestartState = await evolutionRequest(
      credentials,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 15000 }
    );
    if (postRestartState.ok) {
      const postMapped = mapEvolutionRawState(
        postRestartState.data?.instance?.state ?? postRestartState.data?.state
      );
      if (postMapped === 'connected') {
        const listRes = await evolutionRequest(
          credentials,
          `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
          { method: 'GET', timeoutMs: 10000 }
        );
        const connectedPhone = listRes.ok ? extractPhoneFromInstancePayload(listRes.data) : null;
        return {
          ok: true,
          code: 'EVOLUTION_RECONNECTED',
          userMessage: 'Sessão da instância Evolution API reiniciada e reconectada com sucesso.',
          status: 'connected',
          details: {
            instanceName,
            restarted: restartRes.ok,
            ...(connectedPhone ? { connectedPhone } : {})
          }
        };
      }
    }

    // Request fresh QR Code / pairing code so the operator can re-pair cleanly
    const query = channel.phone_e164 ? `?number=${encodeURIComponent(channel.phone_e164)}` : '';
    const connectRes = await evolutionRequest(
      credentials,
      `/instance/connect/${encodeURIComponent(instanceName)}${query}`,
      { method: 'GET', timeoutMs: 20000 }
    );

    if (!connectRes.ok) {
      return {
        ok: false,
        code: connectRes.code,
        userMessage: connectRes.userMessage,
        status: 'error'
      };
    }

    const qrBase64 = extractValidQrDataUrl(connectRes.data);
    const pairingCode = extractPairingCode(connectRes.data);
    const connectMapped = mapEvolutionRawState(
      connectRes.data?.instance?.state ?? connectRes.data?.state
    );
    if (connectMapped === 'connected') {
      return {
        ok: true,
        code: 'EVOLUTION_RECONNECTED',
        userMessage: 'Instância Evolution API reconectada com sucesso.',
        status: 'connected',
        details: {
          instanceName,
          restarted: restartRes.ok
        }
      };
    }

    if (!qrBase64 && !pairingCode) {
      return {
        ok: false,
        code: 'EVOLUTION_QR_UNAVAILABLE',
        userMessage:
          'Instância reiniciada, mas a Evolution API não retornou novo QR Code no momento. Aguarde alguns segundos e tente novamente.',
        status: 'disconnected',
        details: {
          instanceName,
          restarted: restartRes.ok
        }
      };
    }

    return {
      ok: true,
      code: 'EVOLUTION_QR_READY',
      userMessage:
        'Reconexão iniciada e novo QR Code obtido da Evolution API. Escaneie no WhatsApp do número secundário.',
      status: 'connecting',
      details: {
        instanceName,
        restarted: restartRes.ok,
        qrTtlSeconds: 55,
        ...(qrBase64 ? { qrBase64 } : {}),
        ...(pairingCode ? { pairingCode } : {})
      }
    };
  },

  async diagnose(channel: CommChannelRecord): Promise<EvolutionChannelDiagnostics> {
    return diagnoseEvolutionChannel(channel);
  },

  async configureWebhook(params): Promise<ProviderActionResult> {
    const credResult = resolveChannelEvolutionCredentials(params.channel);
    if (!credResult.ok) {
      return {
        ok: false,
        code: credResult.code,
        userMessage: credResult.userMessage
      };
    }
    const instanceName = params.channel.external_instance_id?.trim();
    if (!instanceName || !isValidEvolutionInstanceName(instanceName)) {
      return {
        ok: false,
        code: 'INVALID_INSTANCE_NAME',
        userMessage: 'Instância Evolution não definida para configurar webhook.'
      };
    }

    // Evolution API v2.1/v2.2 standard wrapped format
    let res = await evolutionRequest(
      credResult.credentials,
      `/webhook/set/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: {
          webhook: {
            enabled: true,
            url: params.webhookUrl,
            webhookByEvents: false,
            webhookBase64: false,
            headers: {
              'x-comm-webhook-secret': params.webhookSecret
            },
            events: ['CONNECTION_UPDATE', 'MESSAGES_UPSERT', 'QRCODE_UPDATED']
          }
        },
        timeoutMs: 15000
      }
    );

    // Compatibility fallback for Evolution v2.0 builds that expect top-level snake_case body
    if (!res.ok && res.status === 400) {
      res = await evolutionRequest(
        credResult.credentials,
        `/webhook/set/${encodeURIComponent(instanceName)}`,
        {
          method: 'POST',
          body: {
            enabled: true,
            url: params.webhookUrl,
            webhook_by_events: false,
            webhook_base64: false,
            headers: {
              'x-comm-webhook-secret': params.webhookSecret
            },
            events: ['CONNECTION_UPDATE', 'MESSAGES_UPSERT', 'QRCODE_UPDATED']
          },
          timeoutMs: 15000
        }
      );
    }

    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        userMessage: res.userMessage
      };
    }

    return {
      ok: true,
      code: 'EVOLUTION_WEBHOOK_CONFIGURED',
      userMessage: 'Webhook da instância configurado na Evolution API v2.'
    };
  },

  async checkConnectionStatus(channel: CommChannelRecord): Promise<ProviderActionResult> {
    const credResult = resolveChannelEvolutionCredentials(channel);
    if (!credResult.ok) {
      return {
        ok: false,
        code: credResult.code,
        userMessage: credResult.userMessage,
        status: 'error'
      };
    }

    const instanceName = channel.external_instance_id?.trim();
    if (!instanceName) {
      return {
        ok: true,
        code: 'EVOLUTION_INSTANCE_NOT_INITIALIZED',
        userMessage: 'Nenhuma instância foi iniciada na Evolution API para este canal ainda.',
        status: 'disconnected'
      };
    }

    const res = await evolutionRequest(
      credResult.credentials,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 20000 }
    );

    if (!res.ok) {
      if (res.code === 'EVOLUTION_INSTANCE_NOT_FOUND') {
        return {
          ok: true,
          code: 'EVOLUTION_INSTANCE_NOT_FOUND',
          userMessage: 'Instância ainda não existe ou foi removida no servidor Evolution API.',
          status: 'disconnected'
        };
      }
      return {
        ok: false,
        code: res.code,
        userMessage: res.userMessage,
        status: 'error'
      };
    }

    const mapped = mapEvolutionRawState(res.data?.instance?.state ?? res.data?.state);
    let connectedPhone: string | null = null;
    if (mapped === 'connected') {
      const listRes = await evolutionRequest(
        credResult.credentials,
        `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
        { method: 'GET', timeoutMs: 10000 }
      );
      if (listRes.ok) {
        connectedPhone = extractPhoneFromInstancePayload(listRes.data);
      }
    }

    return {
      ok: true,
      code:
        mapped === 'connected'
          ? 'EVOLUTION_CONNECTED'
          : mapped === 'connecting'
            ? 'EVOLUTION_CONNECTING'
            : 'EVOLUTION_DISCONNECTED',
      userMessage:
        mapped === 'connected'
          ? 'Instância Evolution API conectada.'
          : mapped === 'connecting'
            ? 'Instância aguardando leitura do QR Code / pareamento.'
            : 'Instância Evolution API desconectada.',
      status: mapped,
      details: {
        instanceName,
        ...(connectedPhone ? { connectedPhone } : {})
      }
    };
  },

  async disconnect(channel: CommChannelRecord): Promise<ProviderActionResult> {
    const instanceName = channel.external_instance_id?.trim();
    const credResult = resolveChannelEvolutionCredentials(channel);

    if (!instanceName || !credResult.ok) {
      return {
        ok: true,
        code: 'LOCAL_STATE_DISCONNECTED',
        userMessage: 'Canal marcado como desconectado localmente (sem sessão remota ativa configurada).',
        status: 'disconnected'
      };
    }

    const res = await evolutionRequest(
      credResult.credentials,
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE', timeoutMs: 8000 }
    );

    if (!res.ok && res.code !== 'EVOLUTION_INSTANCE_NOT_FOUND') {
      return {
        ok: false,
        code: res.code,
        userMessage: res.userMessage,
        status: 'error'
      };
    }

    return {
      ok: true,
      code: 'EVOLUTION_DISCONNECTED',
      userMessage: 'Sessão encerrada na Evolution API e canal desconectado.',
      status: 'disconnected'
    };
  },

  async deleteInstance(channel: CommChannelRecord): Promise<ProviderActionResult> {
    const instanceName = channel.external_instance_id?.trim();
    if (!instanceName) {
      return {
        ok: true,
        code: 'NO_REMOTE_INSTANCE',
        userMessage: 'Nenhuma instância remota associada para remover.'
      };
    }

    // Never allow deleting a legacy doiseme_* instance via Communication Hub
    if (isLegacyInstanceName(instanceName)) {
      return {
        ok: false,
        code: 'LEGACY_INSTANCE_COLLISION_FORBIDDEN',
        userMessage: 'Operação bloqueada: esta instância pertence ao módulo legado.'
      };
    }

    const credResult = resolveChannelEvolutionCredentials(channel);
    if (!credResult.ok) {
      return {
        ok: true,
        code: 'LOCAL_DELETE_ONLY',
        userMessage: 'Canal removido localmente (servidor Evolution não configurado).'
      };
    }

    // Best-effort logout before delete
    await evolutionRequest(
      credResult.credentials,
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE', timeoutMs: 6000 }
    );

    const deleteRes = await evolutionRequest(
      credResult.credentials,
      `/instance/delete/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE', timeoutMs: 8000 }
    );

    if (!deleteRes.ok && deleteRes.code !== 'EVOLUTION_INSTANCE_NOT_FOUND') {
      return {
        ok: false,
        code: deleteRes.code,
        userMessage: deleteRes.userMessage
      };
    }

    return {
      ok: true,
      code: 'EVOLUTION_INSTANCE_DELETED',
      userMessage: 'Instância removida com segurança da Evolution API.'
    };
  },

  async sendText(params): Promise<ProviderActionResult> {
    const credResult = resolveChannelEvolutionCredentials(params.channel);
    if (!credResult.ok) {
      return {
        ok: false,
        code: credResult.code,
        userMessage: credResult.userMessage
      };
    }

    const instanceName = params.channel.external_instance_id?.trim();
    if (!instanceName || !isValidEvolutionInstanceName(instanceName)) {
      return {
        ok: false,
        code: 'EVOLUTION_INSTANCE_NOT_INITIALIZED',
        userMessage: 'Instância Evolution API não configurada para este canal.'
      };
    }

    const normalized = normalizePhoneE164(params.toPhoneE164);
    const rawRemoteJid = typeof params.remoteJid === 'string' ? params.remoteJid.trim() : '';
    const safeLidJid = /^\d{8,20}@lid$/.test(rawRemoteJid) ? rawRemoteJid : null;
    if (!normalized && !safeLidJid) {
      return {
        ok: false,
        code: 'INVALID_PHONE',
        userMessage: 'Número de destino inválido para envio.'
      };
    }

    const targetNumber =
      safeLidJid && (!normalized || safeLidJid.startsWith(`${normalized}@`))
        ? safeLidJid
        : normalized;

    const res = await evolutionRequest(
      credResult.credentials,
      `/message/sendText/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: {
          number: targetNumber,
          text: params.body
        },
        timeoutMs: 20000
      }
    );

    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        userMessage: res.userMessage
      };
    }

    const externalMessageId =
      res.data?.key?.id || res.data?.messageId || res.data?.id || null;

    return {
      ok: true,
      code: 'EVOLUTION_MESSAGE_SENT',
      userMessage: 'Mensagem individual enviada pela Evolution API.',
      details: {
        externalMessageId: externalMessageId ? String(externalMessageId) : null
      }
    };
  },

  async sendTemplate(): Promise<ProviderActionResult> {
    return {
      ok: false,
      code: 'TEMPLATES_NOT_SUPPORTED_ON_EVOLUTION',
      userMessage:
        'Templates oficiais da Meta não são suportados na conexão não oficial Evolution API.'
    };
  }
};

export interface EvolutionWebhookInspectionResult {
  checked: boolean;
  configured: boolean;
  needsSync: boolean;
  hasDoubleApiBug?: boolean;
  reason?: string;
}

function extractRemoteWebhookObject(rawData: any): Record<string, any> | null {
  const candidate = Array.isArray(rawData)
    ? rawData[0] || null
    : rawData?.webhook || rawData;
  if (!candidate || typeof candidate !== 'object') return null;
  if (!('enabled' in candidate) && !('url' in candidate)) return null;
  return candidate as Record<string, any>;
}

function evaluateRemoteEvolutionWebhook(
  whData: Record<string, any>,
  publicWebhookBase: string,
  channelId: string
): {
  healthy: boolean;
  hasDoubleApiBug: boolean;
  pointsToPreviewHost: boolean;
  originMismatch: boolean;
  missingMessagesEvent: boolean;
  reason: string;
} {
  const remoteEnabled = Boolean(whData.enabled);
  const remoteUrl = typeof whData.url === 'string' ? whData.url.trim() : '';
  const expectedPath = `/api/comm/webhooks/evolution/${encodeURIComponent(channelId)}`;
  const hasDoubleApiBug = remoteUrl.includes('/api/api/');

  let pointsToPreviewHost = false;
  let originMismatch = false;
  let pathMatches = false;

  if (remoteUrl && !hasDoubleApiBug) {
    try {
      const remoteParsed = new URL(remoteUrl);
      const expectedParsed = new URL(`${publicWebhookBase}${expectedPath}`);
      pointsToPreviewHost = isEphemeralPreviewHost(remoteParsed.hostname);
      originMismatch = remoteParsed.origin.toLowerCase() !== expectedParsed.origin.toLowerCase();
      const normalizedRemotePath = remoteParsed.pathname.replace(/\/+$/, '');
      const normalizedExpectedPath = expectedParsed.pathname.replace(/\/+$/, '');
      pathMatches =
        normalizedRemotePath === normalizedExpectedPath ||
        normalizedRemotePath.startsWith(`${normalizedExpectedPath}/`);
    } catch {
      pathMatches = false;
    }
  }

  const rawEvents = Array.isArray(whData.events) ? whData.events : null;
  const missingMessagesEvent = Boolean(
    rawEvents &&
      rawEvents.length > 0 &&
      !rawEvents.some(
        (evt) =>
          String(evt || '')
            .trim()
            .toLowerCase()
            .replace(/_/g, '.') === 'messages.upsert'
      )
  );

  if (
    remoteEnabled &&
    !hasDoubleApiBug &&
    !pointsToPreviewHost &&
    !originMismatch &&
    pathMatches &&
    !missingMessagesEvent
  ) {
    return {
      healthy: true,
      hasDoubleApiBug: false,
      pointsToPreviewHost: false,
      originMismatch: false,
      missingMessagesEvent: false,
      reason: 'EVOLUTION_WEBHOOK_CONFIGURED'
    };
  }

  const reason = hasDoubleApiBug
    ? 'DOUBLE_API_PREFIX'
    : pointsToPreviewHost
      ? 'EVOLUTION_WEBHOOK_PREVIEW_HOST'
      : originMismatch
        ? 'EVOLUTION_WEBHOOK_ORIGIN_MISMATCH'
        : missingMessagesEvent
          ? 'EVOLUTION_WEBHOOK_MISSING_MESSAGES_EVENT'
          : 'EVOLUTION_WEBHOOK_DESYNCED';

  return {
    healthy: false,
    hasDoubleApiBug,
    pointsToPreviewHost,
    originMismatch,
    missingMessagesEvent,
    reason
  };
}

/**
 * Inspects whether an Evolution channel's remote webhook is missing, disabled,
 * pointing to another domain/preview host, missing MESSAGES_UPSERT, or affected by `/api/api/`.
 */
export async function inspectEvolutionWebhook(
  channel: CommChannelRecord
): Promise<EvolutionWebhookInspectionResult> {
  const publicWebhookBase = resolvePublicWebhookBaseUrl();
  if (!publicWebhookBase) {
    return {
      checked: false,
      configured: false,
      needsSync: false,
      reason: 'COMM_WEBHOOK_PUBLIC_URL_MISSING'
    };
  }

  if (!channel.webhook_secret_hash) {
    return {
      checked: false,
      configured: false,
      needsSync: true,
      reason: 'COMM_WEBHOOK_SECRET_NOT_SYNCED'
    };
  }

  const credResult = resolveChannelEvolutionCredentials(channel);
  const instanceName = channel.external_instance_id?.trim() || '';
  if (
    !credResult.ok ||
    !instanceName ||
    isLegacyInstanceName(instanceName) ||
    !isValidEvolutionInstanceName(instanceName)
  ) {
    return {
      checked: false,
      configured: true,
      needsSync: false
    };
  }

  const whFind = await evolutionRequest(
    credResult.credentials,
    `/webhook/find/${encodeURIComponent(instanceName)}`,
    { method: 'GET', timeoutMs: 6000 }
  );

  if (!whFind.ok) {
    return {
      checked: false,
      configured: true,
      needsSync: false
    };
  }

  const whData = extractRemoteWebhookObject(whFind.data);
  if (!whData) {
    return {
      checked: false,
      configured: true,
      needsSync: false
    };
  }

  const evaluated = evaluateRemoteEvolutionWebhook(whData, publicWebhookBase, channel.id);
  if (evaluated.healthy) {
    return {
      checked: true,
      configured: true,
      needsSync: false
    };
  }

  return {
    checked: true,
    configured: false,
    needsSync: true,
    hasDoubleApiBug: evaluated.hasDoubleApiBug,
    reason: evaluated.reason
  };
}

/**
 * Runs non-destructive backend diagnostics for an Evolution API v2 channel.
 * Never returns server URLs, API Keys, encryption keys, or webhook secrets.
 */
export async function diagnoseEvolutionChannel(
  channel: CommChannelRecord
): Promise<EvolutionChannelDiagnostics> {
  const checkedAt = new Date().toISOString();
  const checks: EvolutionDiagnosticCheckItem[] = [];
  const instanceName = channel.external_instance_id?.trim() || null;

  // 1. Backend-only Evolution credentials check
  const credResult = resolveChannelEvolutionCredentials(channel);
  if (credResult.ok) {
    checks.push({
      key: 'backend_config',
      label: 'Configuração da Evolution API no backend',
      status: 'ok',
      code: 'EVOLUTION_CONFIG_OK',
      message: 'URL e API Key da Evolution API v2 estão configuradas e validadas no servidor.'
    });
  } else {
    checks.push({
      key: 'backend_config',
      label: 'Configuração da Evolution API no backend',
      status: 'error',
      code: credResult.code || 'EVOLUTION_NOT_CONFIGURED',
      message:
        credResult.userMessage ||
        'Configure EVOLUTION_API_URL e EVOLUTION_API_KEY nas variáveis de ambiente do backend.'
    });
  }

  // 2. Encryption key readiness
  if (isEncryptionKeyConfigured()) {
    checks.push({
      key: 'encryption_key',
      label: 'Chave de criptografia da Central',
      status: 'ok',
      code: 'COMM_ENCRYPTION_KEY_OK',
      message: 'COMM_ENCRYPTION_KEY configurada no servidor.'
    });
  } else {
    checks.push({
      key: 'encryption_key',
      label: 'Chave de criptografia da Central',
      status: 'warning',
      code: 'COMM_ENCRYPTION_KEY_MISSING',
      message:
        'COMM_ENCRYPTION_KEY não configurada (recomendada em staging e obrigatória em produção).'
    });
  }

  // 3. Risk acknowledgment gate
  if (channel.risk_ack_accepted_at) {
    checks.push({
      key: 'risk_ack',
      label: 'Aceite de risco (conexão não oficial)',
      status: 'ok',
      code: 'EVOLUTION_RISK_ACK_OK',
      message: 'Termo de risco aceito e registrado no backend.'
    });
  } else {
    checks.push({
      key: 'risk_ack',
      label: 'Aceite de risco (conexão não oficial)',
      status: 'warning',
      code: 'EVOLUTION_RISK_ACK_REQUIRED',
      message: 'Aceite de risco pendente. Confirme o termo antes de iniciar ou reconectar a instância.'
    });
  }

  // 4. Isolated instance identifier check
  if (!instanceName) {
    checks.push({
      key: 'instance_name',
      label: 'Identificador isolado da instância',
      status: 'warning',
      code: 'EVOLUTION_INSTANCE_NOT_INITIALIZED',
      message: 'Instância ainda não atribuída; será gerada automaticamente com prefixo comm_ ao conectar.'
    });
  } else if (isLegacyInstanceName(instanceName) || !isValidEvolutionInstanceName(instanceName)) {
    checks.push({
      key: 'instance_name',
      label: 'Identificador isolado da instância',
      status: 'error',
      code: 'INVALID_INSTANCE_NAME',
      message: 'Nome de instância inválido ou reservado ao módulo legado (doiseme_*).'
    });
  } else {
    checks.push({
      key: 'instance_name',
      label: 'Identificador isolado da instância',
      status: 'ok',
      code: 'EVOLUTION_INSTANCE_VALID',
      message: `Instância isolada válida (${instanceName}).`
    });
  }

  // 5. Remote Evolution API reachability & instance connection state
  let liveState: string | null = null;
  let instanceExistsRemotely = false;

  if (credResult.ok && instanceName && !isLegacyInstanceName(instanceName) && isValidEvolutionInstanceName(instanceName)) {
    const stateRes = await evolutionRequest(
      credResult.credentials,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 25000 }
    );

    if (stateRes.ok) {
      instanceExistsRemotely = true;
      const rawState = String(
        stateRes.data?.instance?.state ?? stateRes.data?.state ?? 'unknown'
      ).trim();
      liveState = rawState || 'unknown';
      const mapped = mapEvolutionRawState(rawState);

      if (mapped === 'connected') {
        checks.push({
          key: 'remote_connection',
          label: 'Conectividade e sessão na Evolution API v2',
          status: 'ok',
          code: 'EVOLUTION_CONNECTED',
          message: `Servidor acessível, autenticação válida e instância conectada (estado remoto: ${liveState}).`
        });
      } else if (mapped === 'connecting') {
        checks.push({
          key: 'remote_connection',
          label: 'Conectividade e sessão na Evolution API v2',
          status: 'warning',
          code: 'EVOLUTION_CONNECTING',
          message: `Servidor acessível e autenticação válida; instância aguardando leitura do QR Code (estado remoto: ${liveState}).`
        });
      } else {
        checks.push({
          key: 'remote_connection',
          label: 'Conectividade e sessão na Evolution API v2',
          status: 'warning',
          code: 'EVOLUTION_DISCONNECTED',
          message: `Servidor acessível, porém a sessão WhatsApp está desconectada (estado remoto: ${liveState}). Use "Reconectar" ou "Iniciar conexão".`
        });
      }
    } else if (stateRes.code === 'EVOLUTION_INSTANCE_NOT_FOUND') {
      checks.push({
        key: 'remote_connection',
        label: 'Conectividade e sessão na Evolution API v2',
        status: 'warning',
        code: 'EVOLUTION_INSTANCE_NOT_FOUND',
        message:
          'Servidor Evolution API acessível e autenticado, mas a instância ainda não existe remotamente. Clique em "Iniciar conexão" ou "Reconectar".'
      });
    } else {
      checks.push({
        key: 'remote_connection',
        label: 'Conectividade e sessão na Evolution API v2',
        status: 'error',
        code: stateRes.code || 'EVOLUTION_HTTP_ERROR',
        message: stateRes.userMessage || 'Falha ao consultar a Evolution API v2.'
      });
    }
  } else {
    checks.push({
      key: 'remote_connection',
      label: 'Conectividade e sessão na Evolution API v2',
      status: 'error',
      code: 'EVOLUTION_REMOTE_CHECK_SKIPPED',
      message: 'Não foi possível testar a Evolution API porque há pendência na configuração ou no identificador da instância.'
    });
  }

  // 6. Webhook readiness (HTTPS public URL + local secret hash + remote webhook verification when available)
  const publicWebhookBase = resolvePublicWebhookBaseUrl();
  const hasSecretHash = Boolean(channel.webhook_secret_hash);
  let webhookReady = Boolean(publicWebhookBase && hasSecretHash);

  if (!publicWebhookBase) {
    checks.push({
      key: 'webhook',
      label: 'Webhook HTTPS de eventos e mensagens',
      status: 'warning',
      code: 'COMM_WEBHOOK_PUBLIC_URL_MISSING',
      message:
        'Defina COMM_WEBHOOK_PUBLIC_URL ou APP_URL com HTTPS público no backend para receber mensagens e atualizações de conexão.'
    });
  } else if (!hasSecretHash) {
    checks.push({
      key: 'webhook',
      label: 'Webhook HTTPS de eventos e mensagens',
      status: 'warning',
      code: 'COMM_WEBHOOK_SECRET_NOT_SYNCED',
      message:
        'URL pública HTTPS pronta, mas o webhook deste canal ainda não foi sincronizado. Clique em "Iniciar conexão" ou "Reconectar".'
    });
  } else if (credResult.ok && instanceName && instanceExistsRemotely) {
    const whFind = await evolutionRequest(
      credResult.credentials,
      `/webhook/find/${encodeURIComponent(instanceName)}`,
      { method: 'GET', timeoutMs: 6000 }
    );
    const whData = whFind.ok ? extractRemoteWebhookObject(whFind.data) : null;
    const evaluated = whData
      ? evaluateRemoteEvolutionWebhook(whData, publicWebhookBase, channel.id)
      : null;

    if (whFind.ok && evaluated?.healthy) {
      webhookReady = true;
      checks.push({
        key: 'webhook',
        label: 'Webhook HTTPS de eventos e mensagens',
        status: 'ok',
        code: 'EVOLUTION_WEBHOOK_CONFIGURED',
        message: 'Webhook autenticado ativo e apontando para o endpoint deste canal na Evolution API.'
      });
    } else if (whFind.ok) {
      webhookReady = false;
      const diagMessage = evaluated?.hasDoubleApiBug
        ? 'Webhook remoto contém caminho duplicado (/api/api/). Ajuste COMM_WEBHOOK_PUBLIC_URL (sem /api no final) e clique em "Verificar estado" ou "Reconectar".'
        : evaluated?.pointsToPreviewHost
          ? 'Webhook remoto aponta para uma URL temporária de preview (bloqueada por autenticação). Clique em "Verificar estado" ou "Reconectar" no domínio de produção para restaurar o bot.'
          : evaluated?.originMismatch
            ? 'Webhook remoto aponta para outro domínio/deploy diferente do servidor atual. Clique em "Verificar estado" ou "Reconectar" para re-sincronizar automaticamente.'
            : evaluated?.missingMessagesEvent
              ? 'Webhook remoto ativo, mas sem o evento MESSAGES_UPSERT habilitado (o bot não recebe mensagens). Clique em "Verificar estado" ou "Reconectar" para corrigir.'
              : 'Webhook remoto desativado ou apontando para outro destino. Clique em "Verificar estado" ou "Reconectar" para re-sincronizar automaticamente.';
      checks.push({
        key: 'webhook',
        label: 'Webhook HTTPS de eventos e mensagens',
        status: 'warning',
        code: evaluated?.reason || 'EVOLUTION_WEBHOOK_DESYNCED',
        message: diagMessage
      });
    } else {
      checks.push({
        key: 'webhook',
        label: 'Webhook HTTPS de eventos e mensagens',
        status: 'ok',
        code: 'COMM_WEBHOOK_LOCAL_READY',
        message: 'URL HTTPS pública e segredo local do webhook configurados no backend.'
      });
    }
  } else {
    checks.push({
      key: 'webhook',
      label: 'Webhook HTTPS de eventos e mensagens',
      status: 'ok',
      code: 'COMM_WEBHOOK_LOCAL_READY',
      message: 'URL HTTPS pública e segredo local do webhook configurados no backend.'
    });
  }

  const hasError = checks.some((c) => c.status === 'error');
  const hasWarning = checks.some((c) => c.status === 'warning');
  const overallStatus: EvolutionChannelDiagnostics['overallStatus'] = hasError
    ? 'error'
    : hasWarning
      ? 'degraded'
      : 'healthy';

  const firstIssue =
    checks.find((c) => c.status === 'error') || checks.find((c) => c.status === 'warning') || null;

  return {
    channelId: channel.id,
    provider: 'evolution',
    checkedAt,
    overallStatus,
    instanceName,
    channelStatus: channel.status,
    liveState,
    webhookReady,
    checks,
    recommendedAction: firstIssue ? firstIssue.message : 'Canal pronto para envio e recebimento via Evolution API v2.'
  };
}

/**
 * Best-effort lookup to verify whether an incoming `@lid` self-chat JID belongs to the instance's own number.
 * Never throws; returns false on network/config failure so normal webhook ingestion never breaks.
 */
export async function verifyEvolutionLidMatchesOwnerPhone(params: {
  channel: CommChannelRecord;
  lidJid: string;
  ownerPhoneE164: string;
}): Promise<boolean> {
  const cleanLid = String(params.lidJid || '').trim();
  const cleanPhone = normalizePhoneE164(params.ownerPhoneE164);
  if (!cleanLid.endsWith('@lid') || !cleanPhone) return false;

  const credResult = resolveChannelEvolutionCredentials(params.channel);
  const instanceName = params.channel.external_instance_id?.trim() || '';
  if (!credResult.ok || !instanceName || isLegacyInstanceName(instanceName)) {
    return false;
  }

  try {
    const numCheck = await evolutionRequest(
      credResult.credentials,
      `/chat/whatsappNumbers/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: { numbers: [cleanPhone] },
        timeoutMs: 4000
      }
    );
    if (numCheck.ok && Array.isArray(numCheck.data)) {
      for (const item of numCheck.data) {
        const lidCandidate = String(item?.lid || item?.jidLid || '').trim();
        if (lidCandidate && lidCandidate === cleanLid) {
          return true;
        }
      }
    }

    const contactCheck = await evolutionRequest(
      credResult.credentials,
      `/chat/findContacts/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: { where: { id: cleanLid } },
        timeoutMs: 4000
      }
    );
    if (contactCheck.ok && Array.isArray(contactCheck.data)) {
      const first = contactCheck.data[0];
      const remoteCandidate = String(first?.remoteJidAlt || first?.jid || first?.id || '').trim();
      const digits = normalizePhoneE164(remoteCandidate.split('@')[0].split(':')[0]);
      if (digits && digits.slice(-8) === cleanPhone.slice(-8)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}



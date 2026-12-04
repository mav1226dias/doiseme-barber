import crypto from 'crypto';
import { commRepository } from '../storage/commRepository.js';
import { normalizePhoneE164 } from './providerCatalog.js';

export const BOT_INTERNAL_ACCESS_CONFIG_KEY = '_botInternalAccess';
export const MAX_INTERNAL_AUTHORIZED_NUMBERS = 50;

export type InternalBotRole = 'manager' | 'staff';

export interface InternalBotAuthorizedNumber {
  id: string;
  name: string;
  phoneE164: string;
  role: InternalBotRole;
  active: boolean;
  createdAt: string;
}

export interface BotInternalAccessConfig {
  enabled: boolean;
  allowSelfChatSlashCommands: boolean;
  authorizedNumbers: InternalBotAuthorizedNumber[];
  updatedAt: string;
}

export interface ResolvedInternalCallerAccess {
  mode: 'self_chat' | 'authorized_number';
  role: InternalBotRole;
  callerName: string;
  entryId?: string;
}

function sanitizeLabel(raw: unknown, fallback = 'Equipe'): string {
  const clean = String(raw || '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, 80);
  return clean || fallback;
}

export function normalizeBotInternalAccessConfig(raw: unknown): BotInternalAccessConfig {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const seenPhones = new Set<string>();
  const normalizedList: InternalBotAuthorizedNumber[] = [];
  const rawList = Array.isArray(obj.authorizedNumbers) ? obj.authorizedNumbers : [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawPhone = String(rec.phoneE164 ?? rec.phone ?? '').trim();
    const phoneE164 = normalizePhoneE164(rawPhone);
    if (!phoneE164 || phoneE164.length < 10) continue;
    if (seenPhones.has(phoneE164)) continue;
    seenPhones.add(phoneE164);

    const role: InternalBotRole = rec.role === 'staff' ? 'staff' : 'manager';
    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : '';
    const createdAt =
      typeof rec.createdAt === 'string' && Number.isFinite(Date.parse(rec.createdAt))
        ? rec.createdAt
        : new Date().toISOString();

    normalizedList.push({
      id: rawId || crypto.randomUUID(),
      name: sanitizeLabel(rec.name, 'Equipe'),
      phoneE164,
      role,
      active: rec.active !== undefined ? Boolean(rec.active) : true,
      createdAt
    });

    if (normalizedList.length >= MAX_INTERNAL_AUTHORIZED_NUMBERS) break;
  }

  return {
    enabled: Boolean(obj.enabled),
    allowSelfChatSlashCommands: Boolean(obj.allowSelfChatSlashCommands),
    authorizedNumbers: normalizedList,
    updatedAt:
      typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
        ? obj.updatedAt
        : new Date().toISOString()
  };
}

function extractBrNationalCore(digits: string): { ddd: string; tail8: string } | null {
  const clean = String(digits || '').replace(/\D/g, '');
  if (!clean) return null;
  let national = clean;
  if (clean.startsWith('55') && (clean.length === 12 || clean.length === 13)) {
    national = clean.slice(2);
  } else if (clean.length !== 10 && clean.length !== 11) {
    return null;
  }
  if (national.length < 10 || national.length > 11) return null;
  return {
    ddd: national.slice(0, 2),
    tail8: national.slice(-8)
  };
}

/**
 * Matches two phone numbers tolerating Brazil's 9th-digit variation (55+DDD+9+8 digits vs 55+DDD+8 digits).
 */
export function phonesMatchBrazilianFlexible(
  phoneA: string | null | undefined,
  phoneB: string | null | undefined
): boolean {
  const normA = normalizePhoneE164(String(phoneA || ''));
  const normB = normalizePhoneE164(String(phoneB || ''));
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const brA = extractBrNationalCore(normA);
  const brB = extractBrNationalCore(normB);
  if (brA && brB) {
    return brA.ddd === brB.ddd && brA.tail8 === brB.tail8;
  }
  return false;
}

export function validateAndNormalizeInternalAccessInput(raw: unknown): {
  ok: boolean;
  config?: BotInternalAccessConfig;
  message?: string;
} {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};

  const rawList = Array.isArray(obj.authorizedNumbers) ? obj.authorizedNumbers : [];
  if (rawList.length > MAX_INTERNAL_AUTHORIZED_NUMBERS) {
    return {
      ok: false,
      message: `Limite máximo de ${MAX_INTERNAL_AUTHORIZED_NUMBERS} números autorizados por organização.`
    };
  }

  const normalizedList: InternalBotAuthorizedNumber[] = [];

  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, message: `Item #${i + 1} da lista de números autorizados é inválido.` };
    }
    const rec = item as Record<string, unknown>;
    const rawPhone = String(rec.phoneE164 ?? rec.phone ?? '').trim();
    const phoneE164 = normalizePhoneE164(rawPhone);
    if (!phoneE164 || phoneE164.length < 10) {
      return {
        ok: false,
        message: `Número inválido na lista (${rawPhone || `item #${i + 1}`}). Informe DDD + número.`
      };
    }
    if (normalizedList.some((existing) => phonesMatchBrazilianFlexible(existing.phoneE164, phoneE164))) {
      return {
        ok: false,
        message: `O número ${phoneE164} está duplicado na lista de números autorizados.`
      };
    }

    const role: InternalBotRole = rec.role === 'staff' ? 'staff' : 'manager';
    const rawId = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : '';
    const createdAt =
      typeof rec.createdAt === 'string' && Number.isFinite(Date.parse(rec.createdAt))
        ? rec.createdAt
        : new Date().toISOString();

    normalizedList.push({
      id: rawId || crypto.randomUUID(),
      name: sanitizeLabel(rec.name, 'Equipe'),
      phoneE164,
      role,
      active: rec.active !== undefined ? Boolean(rec.active) : true,
      createdAt
    });
  }

  return {
    ok: true,
    config: {
      enabled: Boolean(obj.enabled),
      allowSelfChatSlashCommands: Boolean(obj.allowSelfChatSlashCommands),
      authorizedNumbers: normalizedList,
      updatedAt: new Date().toISOString()
    }
  };
}

export async function getBotInternalAccessConfig(
  organizationId: string
): Promise<BotInternalAccessConfig> {
  const stored = await commRepository.getShopConfigKey<unknown>(
    organizationId,
    BOT_INTERNAL_ACCESS_CONFIG_KEY
  );
  return normalizeBotInternalAccessConfig(stored);
}

export async function saveBotInternalAccessConfig(
  organizationId: string,
  config: BotInternalAccessConfig
): Promise<BotInternalAccessConfig> {
  const normalized = normalizeBotInternalAccessConfig({
    ...config,
    updatedAt: new Date().toISOString()
  });
  await commRepository.setShopConfigKey(
    organizationId,
    BOT_INTERNAL_ACCESS_CONFIG_KEY,
    normalized
  );
  return normalized;
}

export function resolveInternalCallerAccess(params: {
  config: BotInternalAccessConfig;
  channelPhoneE164: string | null | undefined;
  callerPhoneE164: string | null | undefined;
  isSelfChat: boolean;
}): ResolvedInternalCallerAccess | null {
  const { config, isSelfChat } = params;
  if (!config || !config.enabled) return null;

  const callerPhone = normalizePhoneE164(String(params.callerPhoneE164 || ''));
  const channelPhone = normalizePhoneE164(String(params.channelPhoneE164 || ''));
  if (!callerPhone) return null;

  if (isSelfChat) {
    if (!config.allowSelfChatSlashCommands) return null;
    if (!channelPhone || !phonesMatchBrazilianFlexible(callerPhone, channelPhone)) return null;
    return {
      mode: 'self_chat',
      role: 'manager',
      callerName: 'Canal da Empresa'
    };
  }

  const matched = (config.authorizedNumbers || []).find(
    (entry) => entry.active && phonesMatchBrazilianFlexible(entry.phoneE164, callerPhone)
  );
  if (!matched) return null;

  return {
    mode: 'authorized_number',
    role: matched.role,
    callerName: matched.name || 'Equipe',
    entryId: matched.id
  };
}

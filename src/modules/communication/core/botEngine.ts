import crypto from 'crypto';
import { getSegment } from '../../../lib/segments.js';
import { getDigitalMenuFromConfig, type DigitalMenuOrder } from '../../../lib/digitalMenu.js';
import { isBackendSupabaseConfigured, supabaseAdmin } from '../../../db/supabaseAdmin.js';
import {
  resolveChannelEvolutionCredentials,
  resolvePublicWebhookBaseUrl
} from '../adapters/evolutionAdapter.js';
import { resolveMetaChannelCredentials } from '../adapters/metaCloudAdapter.js';
import { getProviderAdapter } from '../adapters/registry.js';
import { commRepository } from '../storage/commRepository.js';
import type {
  CommAuditLog,
  CommChannelRecord,
  CommContact,
  CommConversation,
  CommMessage,
  CommSettings,
  CommSuppression
} from '../types.js';
import { formatUserFriendlyCommError } from './providerCatalog.js';
import {
  computeAvailableSlotsForIntervals,
  handleInteractiveBookingTurn,
  readActiveBookingSession,
  selectScarcityTimeSlots,
  setBotBookingProviderForTests,
  withUpdatedBookingSession,
  type BotBookingProvider
} from './botBookingFlow.js';
import { buildCustomerOrderStatusLookupMessage } from './botOrderNotifications.js';
import {
  getBotInternalAccessConfig,
  phonesMatchBrazilianFlexible,
  resolveInternalCallerAccess,
  type ResolvedInternalCallerAccess
} from './botInternalAccess.js';
import {
  handleInternalBotTurn,
  parseInternalCommand,
  readActiveInternalBookingSession,
  withUpdatedInternalBookingSession
} from './botInternalCommands.js';

export {
  computeAvailableSlotsForIntervals,
  selectScarcityTimeSlots,
  setBotBookingProviderForTests,
  type BotBookingProvider
};

const RECENT_BOT_OUTBOUND_TTL_MS = 90_000;
const recentBotOutboundCache = new Map<string, number>();

function buildBotOutboundFingerprint(channelId: string, body: string): string {
  const normalized = String(body || '').trim();
  return crypto.createHash('sha256').update(`${channelId}:${normalized}`).digest('hex');
}

export function markBotOutboundSent(channelId: string, body: string, nowMs = Date.now()): void {
  const normalized = String(body || '').trim();
  if (!channelId || !normalized) return;
  const key = buildBotOutboundFingerprint(channelId, normalized);
  recentBotOutboundCache.set(key, nowMs + RECENT_BOT_OUTBOUND_TTL_MS);
  if (recentBotOutboundCache.size > 500) {
    for (const [k, exp] of recentBotOutboundCache.entries()) {
      if (exp <= nowMs) recentBotOutboundCache.delete(k);
    }
  }
}

export function wasRecentlySentByBot(channelId: string, body: string, nowMs = Date.now()): boolean {
  const normalized = String(body || '').trim();
  if (!channelId || !normalized) return false;
  const key = buildBotOutboundFingerprint(channelId, normalized);
  const exp = recentBotOutboundCache.get(key);
  if (!exp) return false;
  if (exp <= nowMs) {
    recentBotOutboundCache.delete(key);
    return false;
  }
  return true;
}

const HH_MM_PARSE_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const META_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

const DEFAULT_BOT_OPENING_HOURS: Record<string, BotDaySchedule> = {
  monday: { isClosed: true, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  tuesday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  wednesday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  thursday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  friday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  saturday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
  sunday: { isClosed: true, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' }
};

export interface BotDaySchedule {
  isClosed?: boolean;
  open?: string;
  close?: string;
  hasLunchBreak?: boolean;
  lunchOpen?: string;
  lunchClose?: string;
}

export interface BotOrganizationContext {
  organizationId: string;
  businessName: string;
  slug: string | null;
  segment: string | null;
  address: string | null;
  phone: string | null;
  mapsUrl: string | null;
  bookingUrl: string | null;
  storeUrl: string | null;
  digitalMenuUrl: string | null;
  digitalMenu?: {
    enabled: boolean;
    isOpen: boolean;
    menuName: string;
    estimatedDeliveryTime: string;
    deliveryFee: number;
    freeDeliveryAbove: number | null;
    minOrderValue: number;
    acceptsDelivery: boolean;
    acceptsPickup: boolean;
    items: Array<{ name: string; price: number }>;
  } | null;
  isBlocked?: boolean;
  services: Array<{
    id?: string;
    name: string;
    durationMinutes: number;
    price: number;
  }>;
  professionals: Array<{
    id?: string;
    name: string;
  }>;
  openingHours: Record<string, BotDaySchedule>;
}

export type BotContextLoader = (organizationId: string) => Promise<BotOrganizationContext>;

export type BotOrderLookupProvider = (params: {
  organizationId: string;
  phoneE164: string;
  orderNumber?: string | null;
}) => Promise<DigitalMenuOrder[]>;

let testContextLoaderOverride: BotContextLoader | null = null;
let testOrderLookupProviderOverride: BotOrderLookupProvider | null = null;

/** Test hook to inject deterministic organization context without live Supabase queries. */
export function setBotOrganizationContextLoaderForTests(loader: BotContextLoader | null): void {
  testContextLoaderOverride = loader;
}

/** Test hook to inject deterministic customer order lookup without live Supabase queries. */
export function setBotOrderLookupProviderForTests(provider: BotOrderLookupProvider | null): void {
  testOrderLookupProviderOverride = provider;
}

export function resolveSafeTimezone(timezone: string | null | undefined): string {
  const candidate = String(timezone || '').trim() || 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'America/Sao_Paulo';
  }
}

interface LocalClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayKey: string;
}

const WEEKDAY_MAP: Record<string, string> = {
  sun: 'sunday',
  mon: 'monday',
  tue: 'tuesday',
  wed: 'wednesday',
  thu: 'thursday',
  fri: 'friday',
  sat: 'saturday'
};

function getLocalClockParts(timezone: string, now: Date): LocalClockParts {
  const safeTz = resolveSafeTimezone(timezone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  const parts = formatter.formatToParts(now);
  const map = new Map<string, string>();
  for (const p of parts) {
    if (p.type !== 'literal') {
      map.set(p.type, p.value);
    }
  }

  const rawWeekday = String(map.get('weekday') || 'mon').toLowerCase().slice(0, 3);
  const rawHour = Number(map.get('hour') || 0);
  return {
    year: Number(map.get('year') || now.getUTCFullYear()),
    month: Number(map.get('month') || now.getUTCMonth() + 1),
    day: Number(map.get('day') || now.getUTCDate()),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.get('minute') || 0),
    second: Number(map.get('second') || 0),
    weekdayKey: WEEKDAY_MAP[rawWeekday] || 'monday'
  };
}

function parseHhMmToMinutes(raw: string | null | undefined): number | null {
  const match = String(raw || '').trim().match(HH_MM_PARSE_REGEX);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Checks whether `now` falls inside configured quiet hours in the organization's IANA timezone.
 * Correctly handles overnight spans such as 22:00 -> 08:00 as well as daytime spans.
 */
export function isWithinQuietHours(
  timezone: string | null | undefined,
  startHHMM: string | null | undefined,
  endHHMM: string | null | undefined,
  now: Date = new Date()
): boolean {
  const startMin = parseHhMmToMinutes(startHHMM);
  const endMin = parseHhMmToMinutes(endHHMM);
  if (startMin === null || endMin === null || startMin === endMin) {
    return false;
  }

  const local = getLocalClockParts(resolveSafeTimezone(timezone), now);
  const nowMin = local.hour * 60 + local.minute;

  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

/**
 * Computes the UTC ISO timestamp corresponding to 00:00:00 of the current calendar day
 * in the organization's configured timezone.
 */
export function getStartOfLocalDayIso(
  timezone: string | null | undefined,
  now: Date = new Date()
): string {
  const safeTz = resolveSafeTimezone(timezone);
  const local = getLocalClockParts(safeTz, now);
  const nowSecMs = Math.floor(now.getTime() / 1000) * 1000;
  const localAsUtcMs = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second
  );
  const offsetMs = localAsUtcMs - nowSecMs;
  const startLocalAsUtcMs = Date.UTC(local.year, local.month - 1, local.day, 0, 0, 0);
  return new Date(startLocalAsUtcMs - offsetMs).toISOString();
}

export interface BotPolicyEvaluationResult {
  allowed: boolean;
  reasonCode: string | null;
  reasonMessage: string | null;
}

export function evaluateBotAutomationPolicy(params: {
  conversation: CommConversation;
  contact: CommContact;
  suppression: CommSuppression | null;
  settings: CommSettings;
  now?: Date;
  automatedMessagesToday?: number;
  bypassQuietHoursAndDailyCap?: boolean;
}): BotPolicyEvaluationResult {
  const { conversation, contact, suppression, settings } = params;
  const now = params.now || new Date();
  const nowMs = now.getTime();

  if (suppression || contact.suppressed || contact.opt_in_status === 'opted_out') {
    const err = formatUserFriendlyCommError('CONTACT_OPTED_OUT');
    return {
      allowed: false,
      reasonCode: err.code,
      reasonMessage: err.message
    };
  }

  if (conversation.control_state === 'CLOSED') {
    return {
      allowed: false,
      reasonCode: 'CONVERSATION_CLOSED',
      reasonMessage: 'Automação bloqueada: a conversa está encerrada.'
    };
  }

  if (conversation.control_state === 'HUMAN_ACTIVE') {
    const pauseUntilMs = conversation.human_paused_until
      ? Date.parse(conversation.human_paused_until)
      : NaN;

    const pauseExpiredAndAutoResume =
      settings.auto_resume_bot_after_pause &&
      Number.isFinite(pauseUntilMs) &&
      pauseUntilMs <= nowMs;

    if (!pauseExpiredAndAutoResume) {
      const err = formatUserFriendlyCommError('HUMAN_TAKEOVER_ACTIVE');
      return {
        allowed: false,
        reasonCode: err.code,
        reasonMessage: err.message
      };
    }
  }

  if (!params.bypassQuietHoursAndDailyCap) {
    if (
      settings.quiet_hours_enabled &&
      isWithinQuietHours(
        settings.timezone,
        settings.quiet_hours_start,
        settings.quiet_hours_end,
        now
      )
    ) {
      return {
        allowed: false,
        reasonCode: 'QUIET_HOURS_ACTIVE',
        reasonMessage: `Automação pausada durante o horário silencioso (${settings.quiet_hours_start}–${settings.quiet_hours_end}).`
      };
    }

    const cap = Math.max(1, Number(settings.max_automated_messages_per_contact_per_day || 3));
    const countToday = Math.max(0, Number(params.automatedMessagesToday || 0));
    if (countToday >= cap) {
      return {
        allowed: false,
        reasonCode: 'DAILY_AUTOMATION_LIMIT_REACHED',
        reasonMessage: `Limite diário de mensagens automáticas (${cap}/dia) atingido para este contato.`
      };
    }
  }

  return {
    allowed: true,
    reasonCode: null,
    reasonMessage: null
  };
}

function isWithinMeta24h(lastInboundAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const parsedMs = Date.parse(lastInboundAt);
  if (!Number.isFinite(parsedMs)) return false;
  const elapsedMs = nowMs - parsedMs;
  return elapsedMs >= -60_000 && elapsedMs < META_24H_WINDOW_MS;
}

function maxTimestampIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b || null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs >= aMs ? b : a;
}

function buildDefaultContext(organizationId: string): BotOrganizationContext {
  return {
    organizationId,
    businessName: 'nosso estabelecimento',
    slug: null,
    segment: null,
    address: null,
    phone: null,
    mapsUrl: null,
    bookingUrl: null,
    storeUrl: null,
    digitalMenuUrl: null,
    digitalMenu: null,
    services: [],
    professionals: [],
    openingHours: {}
  };
}

function parseJsonObjectSafe(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, any>) : {};
}

function parseJsonValueSafe<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function parseDigitalMenuOrderRowSafe(row: any): DigitalMenuOrder {
  const deliveryAddress = parseJsonValueSafe<DigitalMenuOrder['deliveryAddress']>(
    row?.delivery_address,
    null
  );
  const statusHistory = parseJsonValueSafe<DigitalMenuOrder['statusHistory']>(
    row?.status_history,
    {}
  );
  const items = parseJsonValueSafe<DigitalMenuOrder['items']>(row?.items, []);
  return {
    id: String(row?.id || ''),
    orderNumber: String(row?.order_number || ''),
    trackingToken: String(row?.tracking_token || ''),
    customerName: String(row?.customer_name || ''),
    customerPhone: String(row?.customer_phone || ''),
    fulfillmentType: row?.fulfillment_type === 'pickup' ? 'pickup' : 'delivery',
    deliveryAddress: deliveryAddress && typeof deliveryAddress === 'object' ? deliveryAddress : null,
    paymentMethod: (row?.payment_method || 'pix') as DigitalMenuOrder['paymentMethod'],
    changeFor:
      row?.change_for !== null && row?.change_for !== undefined && Number.isFinite(Number(row.change_for))
        ? Number(row.change_for)
        : null,
    notes: String(row?.notes || ''),
    source: row?.source === 'manual' ? 'manual' : 'cardapio',
    status: (row?.status || 'pending') as DigitalMenuOrder['status'],
    statusHistory: statusHistory && typeof statusHistory === 'object' ? statusHistory : {},
    estimatedDeliveryTime: String(row?.estimated_delivery_time || ''),
    estimatedDeliveryStart: row?.estimated_delivery_start ? String(row.estimated_delivery_start) : null,
    estimatedDeliveryEnd: row?.estimated_delivery_end ? String(row.estimated_delivery_end) : null,
    items: Array.isArray(items) ? items : [],
    itemsCount: Math.max(0, Math.floor(Number(row?.items_count) || 0)),
    subtotal: Number(Number(row?.subtotal || 0).toFixed(2)),
    deliveryFee: Number(Number(row?.delivery_fee || 0).toFixed(2)),
    totalAmount: Number(Number(row?.total_amount || 0).toFixed(2)),
    createdAt: String(row?.created_at || new Date().toISOString()),
    updatedAt: String(row?.updated_at || row?.created_at || new Date().toISOString())
  };
}

function digitsOnlyPhone(raw: string | null | undefined): string {
  return String(raw || '').replace(/\D/g, '');
}

function phoneMatchesCustomer(orderPhone: string | null | undefined, customerPhoneE164: string): boolean {
  const orderDigits = digitsOnlyPhone(orderPhone);
  const custDigits = digitsOnlyPhone(customerPhoneE164);
  if (orderDigits.length < 8 || custDigits.length < 8) return false;
  if (orderDigits === custDigits) return true;
  const stripBr = (d: string) => (d.startsWith('55') && d.length >= 12 ? d.slice(2) : d);
  const ordNat = stripBr(orderDigits);
  const custNat = stripBr(custDigits);
  if (ordNat === custNat) return true;
  if (ordNat.slice(-8) === custNat.slice(-8) && ordNat.slice(0, 2) === custNat.slice(0, 2)) {
    return true;
  }
  return false;
}

async function lookupCustomerDigitalMenuOrders(params: {
  organizationId: string;
  phoneE164: string;
  orderNumber?: string | null;
}): Promise<DigitalMenuOrder[]> {
  let rawOrders: DigitalMenuOrder[] = [];

  if (testOrderLookupProviderOverride) {
    rawOrders = await testOrderLookupProviderOverride(params);
  } else if (isBackendSupabaseConfigured()) {
    try {
      const [tableRes, settingsRes] = await Promise.all([
        supabaseAdmin
          .from('digital_menu_orders')
          .select('*')
          .eq('barbershop_id', params.organizationId)
          .order('created_at', { ascending: false })
          .limit(50),
        supabaseAdmin
          .from('shop_settings')
          .select('config')
          .eq('barbershop_id', params.organizationId)
          .maybeSingle()
      ]);

      const byId = new Map<string, DigitalMenuOrder>();
      if (!tableRes.error && Array.isArray(tableRes.data)) {
        for (const row of tableRes.data) {
          const parsed = parseDigitalMenuOrderRowSafe(row);
          if (parsed.id) byId.set(parsed.id, parsed);
        }
      }
      if (!settingsRes.error && settingsRes.data) {
        const cfg = parseJsonObjectSafe((settingsRes.data as any).config);
        const menuData = getDigitalMenuFromConfig(cfg);
        for (const ord of menuData.orders || []) {
          if (ord?.id && !byId.has(ord.id)) {
            byId.set(ord.id, ord);
          }
        }
      }
      rawOrders = Array.from(byId.values());
    } catch (err: any) {
      console.warn('[COMM_BOT_ORDER_LOOKUP_WARN]', err?.message || err);
      rawOrders = [];
    }
  }

  // Strict tenant + verified customer phone isolation
  const filtered = rawOrders
    .filter((o) => o && phoneMatchesCustomer(o.customerPhone, params.phoneE164))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  if (params.orderNumber) {
    const cleanTarget = params.orderNumber.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const exact = filtered.filter(
      (o) => o.orderNumber.toUpperCase() === cleanTarget || o.id === cleanTarget
    );
    if (exact.length > 0) return exact;
  }

  return filtered;
}

export async function loadBotOrganizationContext(
  organizationId: string
): Promise<BotOrganizationContext> {
  if (testContextLoaderOverride) {
    return testContextLoaderOverride(organizationId);
  }

  const baseCtx = buildDefaultContext(organizationId);
  if (!isBackendSupabaseConfigured()) {
    return baseCtx;
  }

  try {
    const [shopRes, servicesRes, barbersRes, settingsRes] = await Promise.all([
      supabaseAdmin.from('barbershops').select('*').eq('id', organizationId).maybeSingle(),
      supabaseAdmin
        .from('services')
        .select('id, name, duration_minutes, price, active')
        .eq('barbershop_id', organizationId)
        .eq('active', true)
        .order('price', { ascending: true })
        .limit(25),
      supabaseAdmin
        .from('barbers')
        .select('id, name, active')
        .eq('barbershop_id', organizationId)
        .eq('active', true)
        .order('name', { ascending: true })
        .limit(25),
      supabaseAdmin
        .from('shop_settings')
        .select('config')
        .eq('barbershop_id', organizationId)
        .maybeSingle()
    ]);

    const shop = (!shopRes.error && shopRes.data ? shopRes.data : null) as Record<string, any> | null;
    const slug = shop?.slug ? String(shop.slug).trim().toLowerCase() : null;
    const rawConfig = !settingsRes.error && settingsRes.data
      ? parseJsonObjectSafe((settingsRes.data as any).config)
      : {};

    const publicBase = resolvePublicWebhookBaseUrl();
    const cleanBase = publicBase ? publicBase.replace(/\/+$/, '') : '';
    const encodedSlug = slug ? encodeURIComponent(slug) : null;
    const bookingUrl = encodedSlug && cleanBase ? `${cleanBase}/b/${encodedSlug}` : null;
    const storeEnabled = Boolean(rawConfig?._virtualStore?.layout?.enabled);
    const menuData = getDigitalMenuFromConfig(rawConfig, shop as any);
    const menuEnabled = Boolean(menuData.layout.enabled);
    const storeUrl = encodedSlug && cleanBase && storeEnabled ? `${cleanBase}/b/${encodedSlug}/loja` : null;
    const digitalMenuUrl = encodedSlug && cleanBase && menuEnabled ? `${cleanBase}/b/${encodedSlug}/cardapio` : null;
    const digitalMenu = menuEnabled
      ? {
          enabled: true,
          isOpen: Boolean(menuData.layout.isOpen),
          menuName:
            menuData.layout.menuName || (shop?.name ? String(shop.name).trim() : baseCtx.businessName),
          estimatedDeliveryTime: menuData.layout.estimatedDeliveryTime || '35–50 min',
          deliveryFee: Number(menuData.layout.deliveryFee || 0),
          freeDeliveryAbove: menuData.layout.freeDeliveryAbove ?? null,
          minOrderValue: Number(menuData.layout.minOrderValue || 0),
          acceptsDelivery: Boolean(menuData.layout.acceptsDelivery),
          acceptsPickup: Boolean(menuData.layout.acceptsPickup),
          items: (menuData.items || [])
            .filter((it) => it && it.active && it.available)
            .slice(0, 8)
            .map((it) => ({
              name: it.name,
              price: Number(
                it.promoPrice !== null && it.promoPrice < it.price ? it.promoPrice : it.price
              )
            }))
        }
      : null;

    const openingHours: Record<string, BotDaySchedule> = {};
    for (const dayKey of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
      const defaults = DEFAULT_BOT_OPENING_HOURS[dayKey];
      const entry = rawConfig[dayKey];
      if (entry && typeof entry === 'object') {
        openingHours[dayKey] = {
          isClosed: entry.isClosed !== undefined ? Boolean(entry.isClosed) : defaults.isClosed,
          open: typeof entry.open === 'string' && entry.open ? entry.open : defaults.open,
          close: typeof entry.close === 'string' && entry.close ? entry.close : defaults.close,
          hasLunchBreak:
            entry.hasLunchBreak !== undefined ? Boolean(entry.hasLunchBreak) : defaults.hasLunchBreak,
          lunchOpen:
            typeof entry.lunchOpen === 'string' && entry.lunchOpen ? entry.lunchOpen : defaults.lunchOpen,
          lunchClose:
            typeof entry.lunchClose === 'string' && entry.lunchClose ? entry.lunchClose : defaults.lunchClose
        };
      } else {
        openingHours[dayKey] = { ...defaults };
      }
    }

    const services = Array.isArray(servicesRes.data)
      ? servicesRes.data
          .filter((s: any) => s && s.name)
          .map((s: any) => ({
            id: s.id ? String(s.id) : undefined,
            name: String(s.name).trim(),
            durationMinutes: Math.max(15, Number(s.duration_minutes || 30)),
            price: Number(s.price || 0)
          }))
      : [];

    const professionals = Array.isArray(barbersRes.data)
      ? barbersRes.data
          .filter((b: any) => b && b.name)
          .map((b: any) => ({
            id: b.id ? String(b.id) : undefined,
            name: String(b.name).trim()
          }))
      : [];

    return {
      organizationId,
      businessName: shop?.name ? String(shop.name).trim() : baseCtx.businessName,
      slug,
      segment: shop?.segment ? String(shop.segment).trim() : null,
      address: shop?.address ? String(shop.address).trim() : null,
      phone: shop?.whatsapp
        ? String(shop.whatsapp).trim()
        : shop?.phone
          ? String(shop.phone).trim()
          : null,
      mapsUrl: shop?.maps_url ? String(shop.maps_url).trim() : null,
      bookingUrl,
      storeUrl,
      digitalMenuUrl,
      digitalMenu,
      isBlocked: Boolean(shop?.is_blocked),
      services,
      professionals,
      openingHours
    };
  } catch (err) {
    console.warn('[COMM_BOT_CONTEXT_LOAD_WARN]', (err as any)?.message || err);
    return baseCtx;
  }
}

export type BotIntent =
  | 'opt_out'
  | 'human_handoff'
  | 'schedule'
  | 'services_prices'
  | 'hours_location'
  | 'team'
  | 'order_status'
  | 'store_menu'
  | 'greeting_menu';

export function normalizeBotInputText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const OPT_OUT_EXACT_PHRASES = new Set([
  'sair',
  'parar',
  'pare',
  'stop',
  'descadastrar',
  'cancelar mensagens',
  'nao quero mensagens',
  'nao quero mais mensagens',
  'nao quero receber mensagens',
  'remover numero',
  'remover meu numero',
  'opt out',
  'optout'
]);

const HUMAN_EXACT_OR_CONTAINS = [
  'atendente',
  'humano',
  'falar com atendente',
  'falar com humano',
  'falar com alguem',
  'falar com pessoa',
  'falar com responsavel',
  'atendimento humano',
  'chamar atendente',
  'suporte humano'
];

export function classifyBotIntent(rawBody: string): BotIntent {
  const norm = normalizeBotInputText(rawBody);
  if (!norm) return 'greeting_menu';

  if (OPT_OUT_EXACT_PHRASES.has(norm)) {
    return 'opt_out';
  }

  if (
    norm === '4' ||
    norm === '0' ||
    norm === 'opcao 4' ||
    HUMAN_EXACT_OR_CONTAINS.some((kw) => norm === kw || norm.includes(kw))
  ) {
    return 'human_handoff';
  }

  if (
    norm === '1' ||
    norm === 'opcao 1' ||
    /\b(agendar|agendamento|agenda|marcar|horario|horarios|vaga|vagas|reservar|reserva)\b/.test(norm) &&
      !/\b(funcionamento|abre|abrir|fecha|aberto)\b/.test(norm)
  ) {
    return 'schedule';
  }

  if (
    norm === '2' ||
    norm === 'opcao 2' ||
    /\b(servico|servicos|procedimento|procedimentos|preco|precos|valor|valores|tabela|catalogo|quanto custa)\b/.test(
      norm
    )
  ) {
    return 'services_prices';
  }

  if (
    norm === '3' ||
    norm === 'opcao 3' ||
    /\b(funcionamento|abre|abrir|fecha|fechado|aberto|endereco|onde fica|localizacao|como chegar|mapa|telefone|contato)\b/.test(
      norm
    )
  ) {
    return 'hours_location';
  }

  if (
    /\b(equipe|profissional|profissionais|especialista|especialistas|barbeiro|barbeiros|esteticista|veterinario|quem atende)\b/.test(
      norm
    )
  ) {
    return 'team';
  }

  if (
    /\b(meu pedido|status do pedido|status pedido|acompanhar pedido|onde esta meu pedido|cade meu pedido|rastreio|rastrear|previsao de entrega|saiu para entrega)\b/.test(
      norm
    ) ||
    /\bcd\s*\d{3,6}\b/.test(norm)
  ) {
    return 'order_status';
  }

  if (
    norm === '5' ||
    norm === 'opcao 5' ||
    /\b(loja|vitrine|produto|produtos|comprar|cardapio|menu digital|pedido|pedidos|delivery|entrega)\b/.test(
      norm
    )
  ) {
    return 'store_menu';
  }

  return 'greeting_menu';
}

function formatBrl(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `R$ ${safe.toFixed(2).replace('.', ',')}`;
}

const DAY_LABELS_PT: Array<{ key: string; label: string }> = [
  { key: 'monday', label: 'Segunda' },
  { key: 'tuesday', label: 'Terça' },
  { key: 'wednesday', label: 'Quarta' },
  { key: 'thursday', label: 'Quinta' },
  { key: 'friday', label: 'Sexta' },
  { key: 'saturday', label: 'Sábado' },
  { key: 'sunday', label: 'Domingo' }
];

function formatDaySchedulePt(entry: BotDaySchedule | undefined): string {
  if (!entry) return 'Horário não informado';
  if (entry.isClosed) return 'Fechado';
  const open = entry.open || '09:00';
  const close = entry.close || '18:00';
  if (entry.hasLunchBreak && entry.lunchOpen && entry.lunchClose) {
    return `${open}–${entry.lunchOpen} e ${entry.lunchClose}–${close}`;
  }
  return `${open}–${close}`;
}

export function buildBotReplyText(params: {
  intent: BotIntent;
  contact: CommContact;
  context: BotOrganizationContext;
  timezone: string;
  now?: Date;
}): string {
  const { intent, contact, context, timezone } = params;
  const now = params.now || new Date();
  const segmentPreset = getSegment(context.segment);
  const servicePlural = segmentPreset.terms.servicePlural;
  const servicePluralLower = servicePlural.toLowerCase();
  const professionalPluralLower = segmentPreset.terms.professionalPlural.toLowerCase();

  const rawName = String(contact.name || '').trim();
  const firstName = rawName ? rawName.split(/\s+/)[0] : '';
  const greetingPrefix = firstName ? `Olá, ${firstName}!` : 'Olá!';

  if (intent === 'opt_out') {
    return (
      `Entendido. Seu número foi removido da lista de mensagens automáticas de *${context.businessName}*.\n` +
      `Se precisar falar conosco novamente no futuro, basta enviar uma nova mensagem.`
    );
  }

  if (intent === 'human_handoff') {
    return (
      `Combinado, ${firstName || 'tudo certo'}! Transferi sua conversa para nossa equipe humana de *${context.businessName}*.\n` +
      `Um responsável vai responder você por aqui assim que possível.`
    );
  }

  if (intent === 'schedule') {
    const lines: string[] = [
      `📅 *Agendamento em ${context.businessName}*`,
      ''
    ];
    if (context.bookingUrl) {
      lines.push(`Você pode escolher dia, horário e ${segmentPreset.terms.professional.toLowerCase()} diretamente pelo nosso link:`);
      lines.push(`👉 ${context.bookingUrl}`);
      lines.push('');
    } else {
      lines.push(
        `Informe qual ${segmentPreset.terms.service.toLowerCase()} e o melhor dia/horário para você que nossa equipe confirma a disponibilidade.`
      );
      lines.push('');
    }
    if (context.services.length > 0) {
      lines.push(`Principais ${servicePluralLower}:`);
      for (const s of context.services.slice(0, 4)) {
        lines.push(`• ${s.name} (${s.durationMinutes} min) — ${formatBrl(s.price)}`);
      }
      lines.push('');
    }
    lines.push('Se preferir falar com nossa equipe, responda *4* (atendente).');
    return lines.join('\n').trim();
  }

  if (intent === 'services_prices') {
    const lines: string[] = [
      `✨ *${servicePlural} de ${context.businessName}*`,
      ''
    ];
    if (context.services.length > 0) {
      for (const s of context.services.slice(0, 8)) {
        lines.push(`• *${s.name}* — ${formatBrl(s.price)} (${s.durationMinutes} min)`);
      }
      lines.push('');
    } else {
      lines.push(
        `Temos opções personalizadas de ${servicePluralLower}. Responda *4* para receber os valores atualizados com nossa equipe.`
      );
      lines.push('');
    }
    if (context.bookingUrl) {
      lines.push(`Agende online: ${context.bookingUrl}`);
    }
    lines.push('Responda *1* para agendar ou *4* para falar com um atendente.');
    return lines.join('\n').trim();
  }

  if (intent === 'hours_location') {
    const lines: string[] = [
      `🕒 *Horário e Localização — ${context.businessName}*`,
      ''
    ];
    const todayKey = getLocalClockParts(resolveSafeTimezone(timezone), now).weekdayKey;
    const configuredDays = DAY_LABELS_PT.filter((d) => Boolean(context.openingHours[d.key]));

    if (configuredDays.length > 0) {
      const todayEntry = context.openingHours[todayKey];
      if (todayEntry) {
        lines.push(`*Hoje:* ${formatDaySchedulePt(todayEntry)}`);
      }
      for (const day of configuredDays) {
        lines.push(`• ${day.label}: ${formatDaySchedulePt(context.openingHours[day.key])}`);
      }
      lines.push('');
    }

    if (context.address) {
      lines.push(`📍 *Endereço:* ${context.address}`);
    }
    if (context.mapsUrl) {
      lines.push(`🗺️ *Mapa:* ${context.mapsUrl}`);
    }
    if (context.phone) {
      lines.push(`📞 *Contato:* ${context.phone}`);
    }
    if (context.bookingUrl) {
      lines.push(`📅 *Agendamento online:* ${context.bookingUrl}`);
    }
    if (lines.length <= 2) {
      lines.push('Responda *4* para confirmar horários e endereço diretamente com nossa equipe.');
    }
    return lines.join('\n').trim();
  }

  if (intent === 'team') {
    const lines: string[] = [
      `👥 *Equipe de ${context.businessName}*`,
      ''
    ];
    if (context.professionals.length > 0) {
      lines.push(`Nossos ${professionalPluralLower} disponíveis:`);
      for (const prof of context.professionals.slice(0, 10)) {
        lines.push(`• ${prof.name}`);
      }
      lines.push('');
    } else {
      lines.push(`Nossa equipe de ${professionalPluralLower} está pronta para atender você.`);
      lines.push('');
    }
    if (context.bookingUrl) {
      lines.push(`Escolha seu horário: ${context.bookingUrl}`);
    }
    lines.push('Responda *1* para agendar ou *4* para falar com um atendente.');
    return lines.join('\n').trim();
  }

  if (intent === 'order_status') {
    const lines: string[] = [
      `📦 *Acompanhar Pedido — ${context.businessName}*`,
      '',
      'Não encontrei nenhum pedido recente vinculado a este número de WhatsApp.'
    ];
    if (context.digitalMenuUrl) {
      lines.push('', `📋 Faça ou acompanhe seu pedido no cardápio: ${context.digitalMenuUrl}`);
    }
    lines.push('', 'Se fez o pedido com outro número ou precisa de ajuda, responda *4* para falar com um atendente.');
    return lines.join('\n').trim();
  }

  if (intent === 'store_menu') {
    const dm = context.digitalMenu;
    if (dm?.enabled) {
      const lines: string[] = [
        `🍽️ *${dm.menuName || context.businessName}*`,
        '',
        dm.isOpen
          ? '🟢 *Aberto agora* para pedidos!'
          : '🔴 *Fechado no momento* — você ainda pode conferir nosso cardápio.'
      ];
      if (dm.estimatedDeliveryTime) {
        lines.push(`⏱️ *Previsão de entrega:* ${dm.estimatedDeliveryTime}`);
      }
      const deliveryLabel = dm.deliveryFee > 0 ? formatBrl(dm.deliveryFee) : 'Grátis';
      const freeNote =
        dm.freeDeliveryAbove && dm.freeDeliveryAbove > 0
          ? ` (grátis acima de ${formatBrl(dm.freeDeliveryAbove)})`
          : '';
      if (dm.acceptsDelivery && dm.acceptsPickup) {
        lines.push(`🛵 *Delivery:* ${deliveryLabel}${freeNote} · 🛍️ *Retirada no local* disponível`);
      } else if (dm.acceptsDelivery) {
        lines.push(`🛵 *Taxa de entrega:* ${deliveryLabel}${freeNote}`);
      } else if (dm.acceptsPickup) {
        lines.push('🛍️ *Modalidade:* Retirada no local');
      }
      if (dm.minOrderValue > 0) {
        lines.push(`💵 *Pedido mínimo:* ${formatBrl(dm.minOrderValue)}`);
      }
      if (dm.items.length > 0) {
        lines.push('', '*Destaques do cardápio:*');
        for (const item of dm.items.slice(0, 5)) {
          lines.push(`• ${item.name} — ${formatBrl(item.price)}`);
        }
      }
      if (context.digitalMenuUrl) {
        lines.push('', `👉 *Faça seu pedido online:* ${context.digitalMenuUrl}`);
      }
      if (context.storeUrl) {
        lines.push(`🛒 *Loja virtual:* ${context.storeUrl}`);
      }
      lines.push(
        '',
        '📦 Para acompanhar um pedido em andamento, envie *meu pedido* (ou o código, ex: *CD-1001*).',
        'Para falar com nossa equipe, responda *4*.'
      );
      return lines.join('\n').trim();
    }

    const lines: string[] = [`🛍️ *Atendimento Digital — ${context.businessName}*`, ''];
    if (context.storeUrl) {
      lines.push(`🛒 *Loja Virtual:* ${context.storeUrl}`);
    }
    if (context.digitalMenuUrl) {
      lines.push(`📋 *Cardápio Digital:* ${context.digitalMenuUrl}`);
    }
    if (!context.storeUrl && !context.digitalMenuUrl) {
      if (context.bookingUrl) {
        lines.push(`Confira nossos ${servicePluralLower} e horários em: ${context.bookingUrl}`);
      } else {
        lines.push('Responda *2* para ver valores ou *4* para falar com nossa equipe.');
      }
    }
    lines.push('');
    lines.push('Se precisar de ajuda, responda *4* para falar com um atendente.');
    return lines.join('\n').trim();
  }

  // Default welcome / interactive menu
  const menuLines: string[] = [
    `${greetingPrefix} Seja bem-vindo(a) a *${context.businessName}* 👋`,
    '',
    'Como posso ajudar você agora? Responda com o número da opção:',
    `1️⃣ Agendar horário`,
    `2️⃣ Ver ${servicePluralLower} e valores`,
    `3️⃣ Horário de funcionamento e endereço`,
    `4️⃣ Falar com um atendente`
  ];
  if (context.digitalMenuUrl || context.digitalMenu?.enabled || context.storeUrl) {
    menuLines.push(`5️⃣ Cardápio digital / acompanhar pedido`);
  }
  if (context.storeUrl) {
    menuLines.push(`🛍️ Loja virtual: ${context.storeUrl}`);
  }
  if (context.digitalMenuUrl) {
    menuLines.push(`📋 Cardápio digital: ${context.digitalMenuUrl}`);
  }
  if (context.bookingUrl) {
    menuLines.push('');
    menuLines.push(`Link rápido de agendamento: ${context.bookingUrl}`);
  }
  menuLines.push('');
  menuLines.push('_Para não receber mensagens automáticas, responda SAIR._');
  return menuLines.join('\n').trim();
}

async function writeBotAudit(params: {
  organizationId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status?: 'success' | 'denied' | 'failed';
  details?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  const record: CommAuditLog = {
    id: crypto.randomUUID(),
    organization_id: params.organizationId,
    actor_user_id: null,
    actor_role: 'automation',
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId,
    status: params.status || 'success',
    details_json: params.details || {},
    ip: params.ip || null,
    created_at: new Date().toISOString()
  };
  await commRepository.insertAuditLog(record);
}

function isChannelReadyForBotReply(
  channel: CommChannelRecord,
  conversation: CommConversation,
  settings: CommSettings
): { ready: boolean; reason?: string } {
  if (channel.provider === 'evolution') {
    if (channel.status !== 'connected' && channel.status !== 'connecting') {
      return { ready: false, reason: 'CHANNEL_NOT_CONNECTED' };
    }
    const creds = resolveChannelEvolutionCredentials(channel);
    if (!creds.ok) {
      return { ready: false, reason: creds.code || 'EVOLUTION_NOT_CONFIGURED' };
    }
    return { ready: true };
  }

  if (channel.provider === 'meta_cloud') {
    if (!settings.official_module_enabled) {
      return { ready: false, reason: 'OFFICIAL_MODULE_NOT_ENABLED' };
    }
    if (channel.status !== 'connected') {
      return { ready: false, reason: 'CHANNEL_NOT_CONNECTED' };
    }
    if (!isWithinMeta24h(conversation.last_inbound_at)) {
      return { ready: false, reason: 'META_OUTSIDE_24H_WINDOW' };
    }
    const creds = resolveMetaChannelCredentials(channel);
    if (!creds.ok) {
      return { ready: false, reason: creds.code || 'META_NOT_CONFIGURED' };
    }
    return { ready: true };
  }

  return { ready: false, reason: 'UNSUPPORTED_PROVIDER' };
}

export interface BotReplyOutcome {
  replied: boolean;
  intent?: BotIntent;
  skippedReason?: string | null;
  outboundMessage?: CommMessage | null;
}

/**
 * Processes an authenticated, newly persisted inbound WhatsApp message and dispatches an
 * automated multi-niche reply when allowed by policies (opt-out, takeover, quiet hours,
 * daily cap, 24h Meta window, and atomic pre-send idempotency).
 * Never throws so webhook ingestion stays resilient even if an external provider fails.
 */
export async function processInboundBotReply(params: {
  channel: CommChannelRecord;
  contact: CommContact;
  conversation: CommConversation;
  inboundMessage: CommMessage;
  settings?: CommSettings | null;
  ip?: string | null;
  now?: Date;
  internalAccessOverride?: ResolvedInternalCallerAccess | null;
}): Promise<BotReplyOutcome> {
  const { channel, inboundMessage } = params;
  const now = params.now || new Date();
  const isSelfChatInternalTurn = Boolean(
    params.internalAccessOverride && params.internalAccessOverride.mode === 'self_chat'
  );

  try {
    if (
      (!isSelfChatInternalTurn && inboundMessage.direction !== 'inbound') ||
      !String(inboundMessage.body || '').trim()
    ) {
      return { replied: false, skippedReason: 'NOT_ELIGIBLE_INBOUND_MESSAGE' };
    }

    // Never self-reply to the channel's own phone number unless explicitly routed as a self-chat slash/wizard turn
    if (
      !isSelfChatInternalTurn &&
      channel.phone_e164 &&
      phonesMatchBrazilianFlexible(channel.phone_e164, params.contact.phone_e164)
    ) {
      await writeBotAudit({
        organizationId: channel.organization_id,
        action: 'comm.bot.reply_skipped',
        resourceType: 'comm_conversation',
        resourceId: params.conversation.id,
        status: 'denied',
        details: {
          channel_id: channel.id,
          provider: channel.provider,
          reason_code: 'SELF_LOOP_PREVENTED'
        },
        ip: params.ip
      });
      return { replied: false, skippedReason: 'SELF_LOOP_PREVENTED' };
    }

    const settings: CommSettings =
      params.settings ||
      (await commRepository.getSettings(channel.organization_id)) || {
        organization_id: channel.organization_id,
        timezone: 'America/Sao_Paulo',
        quiet_hours_enabled: false,
        quiet_hours_start: '22:00',
        quiet_hours_end: '08:00',
        max_automated_messages_per_contact_per_day: 3,
        human_takeover_default_pause_minutes: 60,
        allow_staff_takeover: true,
        auto_resume_bot_after_pause: false,
        official_module_enabled: false,
        official_module_status: 'disabled',
        official_module_updated_by: null,
        official_module_updated_at: null,
        created_at: now.toISOString(),
        updated_at: now.toISOString()
      };

    let contact = params.contact;
    let conversation = params.conversation;

    const readiness = isChannelReadyForBotReply(channel, conversation, settings);
    if (!readiness.ready) {
      const reasonCode = readiness.reason || 'PROVIDER_NOT_READY';
      await writeBotAudit({
        organizationId: channel.organization_id,
        action: 'comm.bot.reply_skipped',
        resourceType: 'comm_conversation',
        resourceId: conversation.id,
        status: 'denied',
        details: {
          channel_id: channel.id,
          provider: channel.provider,
          channel_status: channel.status,
          reason_code: reasonCode
        },
        ip: params.ip
      });
      return { replied: false, skippedReason: reasonCode };
    }

    const internalAccess =
      params.internalAccessOverride ||
      resolveInternalCallerAccess({
        config: await getBotInternalAccessConfig(channel.organization_id),
        channelPhoneE164: channel.phone_e164,
        callerPhoneE164: contact.phone_e164,
        isSelfChat: false
      });

    const activeInternalBookingSession = internalAccess
      ? readActiveInternalBookingSession(contact, conversation.id, now)
      : null;
    const parsedInternalCommand = internalAccess
      ? parseInternalCommand(inboundMessage.body, internalAccess.mode)
      : null;
    const shouldHandleAsInternal = Boolean(
      internalAccess && (parsedInternalCommand !== null || activeInternalBookingSession !== null)
    );

    if (shouldHandleAsInternal && internalAccess) {
      const context = await loadBotOrganizationContext(channel.organization_id);
      const internalTurn = await handleInternalBotTurn({
        rawBody: inboundMessage.body,
        access: internalAccess,
        activeSession: activeInternalBookingSession,
        context,
        timezone: settings.timezone,
        now
      });

      if (internalTurn.handled && internalTurn.replyBody) {
        if (activeInternalBookingSession !== null || internalTurn.nextSession !== null) {
          contact = await commRepository.upsertContact({
            ...contact,
            metadata_json: withUpdatedInternalBookingSession(
              contact,
              conversation.id,
              internalTurn.nextSession
            ),
            updated_at: now.toISOString()
          });
        }

        if (internalTurn.auditAction) {
          await writeBotAudit({
            organizationId: channel.organization_id,
            action: internalTurn.auditAction,
            resourceType: 'comm_conversation',
            resourceId: conversation.id,
            status: internalTurn.auditStatus || 'success',
            details: {
              channel_id: channel.id,
              caller_name: internalAccess.callerName,
              caller_role: internalAccess.role,
              caller_mode: internalAccess.mode,
              ...(internalTurn.auditDetails || {})
            },
            ip: params.ip
          });
        }

        const internalReplyBody = internalTurn.replyBody.slice(0, 4096);
        const inboundDedupeAnchor =
          inboundMessage.external_message_id || inboundMessage.idempotency_key || inboundMessage.id;
        const replyIdempotencyKey = `bot:${channel.id}:internal:${inboundDedupeAnchor}`.slice(0, 160);
        const reservedAt = new Date().toISOString();

        const { created: reservationCreated, message: reservedMessage } =
          await commRepository.insertMessageIdempotent({
            id: crypto.randomUUID(),
            organization_id: channel.organization_id,
            conversation_id: conversation.id,
            channel_id: channel.id,
            contact_id: contact.id,
            provider: channel.provider,
            external_message_id: null,
            direction: 'outbound',
            message_type: 'text',
            body: internalReplyBody,
            template_name: null,
            template_category: null,
            status: 'queued',
            error_code: null,
            error_message: null,
            actor_type: 'automation',
            actor_user_id: null,
            idempotency_key: replyIdempotencyKey,
            metadata_json: {
              bot_reply: true,
              bot_internal: true,
              internal_mode: internalAccess.mode,
              internal_role: internalAccess.role,
              inbound_message_id: inboundMessage.id,
              dispatch_state: 'in_flight'
            },
            created_at: reservedAt,
            updated_at: reservedAt
          });

        if (!reservationCreated) {
          return {
            replied: false,
            intent: 'schedule',
            skippedReason: 'IDEMPOTENT_DUPLICATE',
            outboundMessage: reservedMessage
          };
        }

        const adapter = getProviderAdapter(channel.provider);
        const rawRemoteJid =
          inboundMessage.metadata_json &&
          typeof inboundMessage.metadata_json === 'object' &&
          typeof (inboundMessage.metadata_json as Record<string, unknown>).remote_jid === 'string'
            ? String((inboundMessage.metadata_json as Record<string, unknown>).remote_jid)
            : null;
        const targetPhoneForSend =
          isSelfChatInternalTurn &&
          channel.phone_e164 &&
          !phonesMatchBrazilianFlexible(channel.phone_e164, contact.phone_e164)
            ? channel.phone_e164
            : contact.phone_e164;
        markBotOutboundSent(channel.id, internalReplyBody);
        let sendRes;
        try {
          sendRes = await adapter.sendText({
            channel,
            toPhoneE164: targetPhoneForSend,
            remoteJid: rawRemoteJid,
            body: internalReplyBody,
            idempotencyKey: replyIdempotencyKey
          });
        } catch (adapterErr: any) {
          sendRes = {
            ok: false,
            code:
              channel.provider === 'meta_cloud'
                ? 'META_UNEXPECTED_SEND_ERROR'
                : 'EVOLUTION_UNEXPECTED_SEND_ERROR',
            userMessage: String(adapterErr?.message || 'Falha ao enviar resposta interna.')
          };
        }

        const finishedAt = new Date().toISOString();
        const externalMessageId =
          typeof sendRes.details?.externalMessageId === 'string'
            ? sendRes.details.externalMessageId
            : null;

        const updatedMessage =
          (await commRepository.updateMessage(channel.organization_id, reservedMessage.id, {
            external_message_id: externalMessageId,
            status: sendRes.ok ? 'sent' : 'failed',
            error_code: sendRes.ok ? null : sendRes.code,
            error_message: sendRes.ok ? null : sendRes.userMessage,
            metadata_json: {
              bot_reply: true,
              bot_internal: true,
              internal_mode: internalAccess.mode,
              internal_role: internalAccess.role,
              inbound_message_id: inboundMessage.id,
              dispatch_state: sendRes.ok
                ? 'sent'
                : sendRes.code === 'EVOLUTION_TIMEOUT' || sendRes.code === 'META_TIMEOUT'
                  ? 'timeout_uncertain'
                  : 'failed'
            },
            updated_at: finishedAt
          })) || reservedMessage;

        if (sendRes.ok) {
          const latestConv =
            (await commRepository.getConversationById(channel.organization_id, conversation.id)) ||
            conversation;
          await commRepository.upsertConversation({
            ...latestConv,
            last_outbound_at: maxTimestampIso(latestConv.last_outbound_at, finishedAt),
            last_message_at: maxTimestampIso(latestConv.last_message_at, finishedAt),
            updated_at: finishedAt
          });
        }

        return {
          replied: Boolean(sendRes.ok),
          intent: 'schedule',
          skippedReason: sendRes.ok ? null : sendRes.code,
          outboundMessage: updatedMessage
        };
      }
    }

    const rawIntent = classifyBotIntent(inboundMessage.body);
    const activeBookingSession = readActiveBookingSession(contact, conversation.id, now);
    const normalizedForHandoff = normalizeBotInputText(inboundMessage.body);
    const explicitHumanPhrase = HUMAN_EXACT_OR_CONTAINS.some(
      (kw) => normalizedForHandoff === kw || normalizedForHandoff.includes(kw)
    );

    const intent: BotIntent =
      rawIntent === 'opt_out'
        ? 'opt_out'
        : activeBookingSession
          ? explicitHumanPhrase
            ? 'human_handoff'
            : 'schedule'
          : rawIntent;

    const existingSuppression = await commRepository.getSuppression(
      channel.organization_id,
      contact.phone_e164
    );
    const alreadyOptedOutBeforeThisMsg =
      Boolean(existingSuppression) ||
      Boolean(contact.suppressed) ||
      contact.opt_in_status === 'opted_out';

    if (alreadyOptedOutBeforeThisMsg) {
      return {
        replied: false,
        intent,
        skippedReason: 'CONTACT_OPTED_OUT'
      };
    }

    // Handle explicit customer opt-out keyword immediately (record suppression + one confirmation reply)
    if (intent === 'opt_out') {
      const optOutTimestamp = now.toISOString();
      await commRepository.upsertSuppression({
        id: crypto.randomUUID(),
        organization_id: channel.organization_id,
        phone_e164: contact.phone_e164,
        reason: 'Solicitou descadastro via WhatsApp (SAIR/PARAR)',
        source: 'whatsapp_bot',
        created_by_user_id: null,
        created_at: optOutTimestamp
      });
      const clearedBookingMeta = activeBookingSession
        ? withUpdatedBookingSession(contact, conversation.id, null)
        : contact.metadata_json;
      contact = await commRepository.upsertContact({
        ...contact,
        opt_in_status: 'opted_out',
        opted_out_at: optOutTimestamp,
        opt_out_reason: 'Solicitou descadastro via WhatsApp',
        suppressed: true,
        suppressed_at: optOutTimestamp,
        metadata_json: clearedBookingMeta,
        updated_at: optOutTimestamp
      });
      await writeBotAudit({
        organizationId: channel.organization_id,
        action: 'comm.bot.opt_out_recorded',
        resourceType: 'comm_contact',
        resourceId: contact.id,
        status: 'success',
        details: {
          channel_id: channel.id,
          conversation_id: conversation.id,
          inbound_message_id: inboundMessage.id
        },
        ip: params.ip
      });

      if (conversation.control_state === 'CLOSED') {
        return { replied: false, intent, skippedReason: 'CONVERSATION_CLOSED' };
      }
    } else {
      // Standard automated reply path: check takeover, auto-resume, quiet hours & daily cap.
      // Interactive booking turns receive enough room (min 25/day) so customers aren't cut off mid-selection.
      const startOfDayIso = getStartOfLocalDayIso(settings.timezone, now);
      const automatedMessagesToday = await commRepository.countAutomatedOutboundMessagesSince(
        channel.organization_id,
        contact.id,
        startOfDayIso
      );

      const isInteractiveBookingTurn = Boolean(activeBookingSession) || intent === 'schedule';
      const effectiveSettings: CommSettings = isInteractiveBookingTurn
        ? {
            ...settings,
            max_automated_messages_per_contact_per_day: Math.max(
              25,
              Number(settings.max_automated_messages_per_contact_per_day || 3)
            )
          }
        : settings;

      const eligibility = evaluateBotAutomationPolicy({
        conversation,
        contact,
        suppression: existingSuppression,
        settings: effectiveSettings,
        now,
        automatedMessagesToday
      });

      if (!eligibility.allowed) {
        await writeBotAudit({
          organizationId: channel.organization_id,
          action: 'comm.bot.reply_skipped',
          resourceType: 'comm_conversation',
          resourceId: conversation.id,
          status: 'denied',
          details: {
            channel_id: channel.id,
            provider: channel.provider,
            reason_code: eligibility.reasonCode,
            intent
          },
          ip: params.ip
        });
        return {
          replied: false,
          intent,
          skippedReason: eligibility.reasonCode
        };
      }

      // If HUMAN_ACTIVE pause had expired and auto_resume_bot_after_pause is on, persist resume to BOT_ACTIVE
      if (conversation.control_state === 'HUMAN_ACTIVE') {
        const resumedAt = now.toISOString();
        conversation = await commRepository.upsertConversation({
          ...conversation,
          control_state: 'BOT_ACTIVE',
          assigned_user_id: null,
          human_paused_until: null,
          takeover_reason: null,
          updated_at: resumedAt
        });
        await writeBotAudit({
          organizationId: channel.organization_id,
          action: 'comm.bot.auto_resumed',
          resourceType: 'comm_conversation',
          resourceId: conversation.id,
          status: 'success',
          details: {
            channel_id: channel.id
          },
          ip: params.ip
        });
      }
    }

    const context = await loadBotOrganizationContext(channel.organization_id);

    // If customer asked for human handoff, clear any pending booking wizard and pause bot
    if (intent === 'human_handoff') {
      const handoffAt = now.toISOString();
      if (activeBookingSession) {
        contact = await commRepository.upsertContact({
          ...contact,
          metadata_json: withUpdatedBookingSession(contact, conversation.id, null),
          updated_at: handoffAt
        });
      }
      const pauseMinutes = Math.max(5, Number(settings.human_takeover_default_pause_minutes || 60));
      const pauseUntil = settings.auto_resume_bot_after_pause
        ? new Date(now.getTime() + pauseMinutes * 60_000).toISOString()
        : null;

      conversation = await commRepository.upsertConversation({
        ...conversation,
        control_state: 'HUMAN_ACTIVE',
        assigned_user_id: null,
        human_paused_until: pauseUntil,
        takeover_reason: 'Solicitado pelo contato via WhatsApp',
        updated_at: handoffAt
      });

      await writeBotAudit({
        organizationId: channel.organization_id,
        action: 'comm.bot.human_handoff',
        resourceType: 'comm_conversation',
        resourceId: conversation.id,
        status: 'success',
        details: {
          channel_id: channel.id,
          contact_id: contact.id,
          human_paused_until: pauseUntil
        },
        ip: params.ip
      });
    }

    let replyBody: string | null = null;
    if (intent !== 'opt_out' && intent !== 'human_handoff' && (activeBookingSession || intent === 'schedule')) {
      const bookingTurn = await handleInteractiveBookingTurn({
        rawBody: inboundMessage.body,
        startNew: !activeBookingSession && intent === 'schedule',
        activeSession: activeBookingSession,
        contact,
        context,
        timezone: settings.timezone,
        now
      });

      if (bookingTurn.handled && bookingTurn.replyBody) {
        const nextMeta = withUpdatedBookingSession(contact, conversation.id, bookingTurn.nextSession);
        contact = await commRepository.upsertContact({
          ...contact,
          name: bookingTurn.updatedContactName || contact.name,
          client_id: bookingTurn.updatedClientId || contact.client_id,
          metadata_json: nextMeta,
          updated_at: now.toISOString()
        });

        if (bookingTurn.createdAppointment) {
          await writeBotAudit({
            organizationId: channel.organization_id,
            action: 'comm.bot.appointment_created',
            resourceType: 'appointment',
            resourceId: bookingTurn.createdAppointment.appointmentId || null,
            status: 'success',
            details: {
              channel_id: channel.id,
              conversation_id: conversation.id,
              barber_id: bookingTurn.createdAppointment.barberId,
              service_id: bookingTurn.createdAppointment.serviceId,
              date: bookingTurn.createdAppointment.dateStr,
              start_time: bookingTurn.createdAppointment.startTime,
              end_time: bookingTurn.createdAppointment.endTime
            },
            ip: params.ip
          });
        }

        replyBody = bookingTurn.replyBody.slice(0, 4096);
      }
    }

    if (!replyBody && intent === 'order_status') {
      const codeMatch = String(inboundMessage.body || '').match(/\bcd[-\s]*(\d{3,6})\b/i);
      const requestedOrderNumber = codeMatch ? `CD-${codeMatch[1]}` : null;
      const customerOrders = await lookupCustomerDigitalMenuOrders({
        organizationId: channel.organization_id,
        phoneE164: contact.phone_e164,
        orderNumber: requestedOrderNumber
      });
      if (customerOrders.length > 0) {
        const activeOrder =
          customerOrders.find(
            (o) => o.status !== 'delivered' && o.status !== 'cancelled'
          ) || customerOrders[0];
        replyBody = buildCustomerOrderStatusLookupMessage({
          order: activeOrder,
          businessName: context.digitalMenu?.menuName || context.businessName,
          shopAddress: context.address,
          digitalMenuUrl: context.digitalMenuUrl
        });
      }
    }

    if (!replyBody) {
      replyBody = buildBotReplyText({
        intent,
        contact,
        context,
        timezone: settings.timezone,
        now
      }).slice(0, 4096);
    }

    const inboundDedupeAnchor =
      inboundMessage.external_message_id || inboundMessage.idempotency_key || inboundMessage.id;
    const replyIdempotencyKey = `bot:${channel.id}:reply:${inboundDedupeAnchor}`.slice(0, 160);
    const reservedAt = new Date().toISOString();

    const { created: reservationCreated, message: reservedMessage } =
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: channel.organization_id,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: 'text',
        body: replyBody,
        template_name: null,
        template_category: null,
        status: 'queued',
        error_code: null,
        error_message: null,
        actor_type: 'automation',
        actor_user_id: null,
        idempotency_key: replyIdempotencyKey,
        metadata_json: {
          bot_reply: true,
          bot_intent: intent,
          inbound_message_id: inboundMessage.id,
          dispatch_state: 'in_flight'
        },
        created_at: reservedAt,
        updated_at: reservedAt
      });

    if (!reservationCreated) {
      return {
        replied: false,
        intent,
        skippedReason: 'IDEMPOTENT_DUPLICATE',
        outboundMessage: reservedMessage
      };
    }

    const adapter = getProviderAdapter(channel.provider);
    const rawRemoteJid =
      inboundMessage.metadata_json &&
      typeof inboundMessage.metadata_json === 'object' &&
      typeof (inboundMessage.metadata_json as Record<string, unknown>).remote_jid === 'string'
        ? String((inboundMessage.metadata_json as Record<string, unknown>).remote_jid)
        : null;
    let sendRes;
    markBotOutboundSent(channel.id, replyBody);
    try {
      sendRes = await adapter.sendText({
        channel,
        toPhoneE164: contact.phone_e164,
        remoteJid: rawRemoteJid,
        body: replyBody,
        idempotencyKey: replyIdempotencyKey
      });
    } catch (adapterErr: any) {
      sendRes = {
        ok: false,
        code:
          channel.provider === 'meta_cloud'
            ? 'META_UNEXPECTED_SEND_ERROR'
            : 'EVOLUTION_UNEXPECTED_SEND_ERROR',
        userMessage: String(adapterErr?.message || 'Falha ao enviar resposta automática.')
      };
    }

    const finishedAt = new Date().toISOString();
    const externalMessageId =
      typeof sendRes.details?.externalMessageId === 'string'
        ? sendRes.details.externalMessageId
        : null;

    const updatedMessage =
      (await commRepository.updateMessage(channel.organization_id, reservedMessage.id, {
        external_message_id: externalMessageId,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        metadata_json: {
          bot_reply: true,
          bot_intent: intent,
          inbound_message_id: inboundMessage.id,
          dispatch_state: sendRes.ok
            ? 'sent'
            : sendRes.code === 'EVOLUTION_TIMEOUT' || sendRes.code === 'META_TIMEOUT'
              ? 'timeout_uncertain'
              : 'failed'
        },
        updated_at: finishedAt
      })) || reservedMessage;

    if (sendRes.ok) {
      const latestConv =
        (await commRepository.getConversationById(channel.organization_id, conversation.id)) ||
        conversation;
      await commRepository.upsertConversation({
        ...latestConv,
        last_outbound_at: maxTimestampIso(latestConv.last_outbound_at, finishedAt),
        last_message_at: maxTimestampIso(latestConv.last_message_at, finishedAt),
        updated_at: finishedAt
      });
    }

    await writeBotAudit({
      organizationId: channel.organization_id,
      action: sendRes.ok ? 'comm.bot.replied' : 'comm.bot.reply_failed',
      resourceType: 'comm_message',
      resourceId: updatedMessage.id,
      status: sendRes.ok ? 'success' : 'failed',
      details: {
        channel_id: channel.id,
        conversation_id: conversation.id,
        provider: channel.provider,
        intent,
        result_code: sendRes.code
      },
      ip: params.ip
    });

    return {
      replied: Boolean(sendRes.ok),
      intent,
      skippedReason: sendRes.ok ? null : sendRes.code,
      outboundMessage: updatedMessage
    };
  } catch (err: any) {
    console.error('[COMM_BOT_REPLY_ERR]', err?.message || err);
    try {
      await writeBotAudit({
        organizationId: channel.organization_id,
        action: 'comm.bot.internal_error',
        resourceType: 'comm_conversation',
        resourceId: params.conversation.id,
        status: 'failed',
        details: {
          channel_id: channel.id,
          provider: channel.provider,
          error_name: String(err?.name || 'Error').slice(0, 60),
          error_code: String(err?.code || 'UNEXPECTED').slice(0, 60),
          error_message: String(err?.message || 'Erro inesperado no motor do bot').slice(0, 220)
        },
        ip: params.ip
      });
    } catch {
      // Never mask original fallback
    }
    return {
      replied: false,
      skippedReason: 'BOT_INTERNAL_ERROR'
    };
  }
}

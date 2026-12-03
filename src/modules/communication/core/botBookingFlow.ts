import crypto from 'crypto';
import { getSegment } from '../../../lib/segments.js';
import { isBackendSupabaseConfigured, supabaseAdmin } from '../../../db/supabaseAdmin.js';
import type { CommContact } from '../types.js';

const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BOOKING_SESSION_TTL_MS = 45 * 60 * 1000;

export interface BookingDaySchedule {
  isClosed?: boolean;
  open?: string;
  close?: string;
  hasLunchBreak?: boolean;
  lunchOpen?: string;
  lunchClose?: string;
}

export interface BookingServiceItem {
  id?: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface BookingProfessionalItem {
  id?: string;
  name: string;
}

export interface BookingOrgData {
  organizationId: string;
  businessName: string;
  segment: string | null;
  address: string | null;
  bookingUrl: string | null;
  isBlocked?: boolean;
  services: BookingServiceItem[];
  professionals: BookingProfessionalItem[];
  openingHours: Record<string, BookingDaySchedule>;
}

export type BotBookingStep =
  | 'select_professional'
  | 'select_service'
  | 'select_date'
  | 'select_time'
  | 'enter_name';

export interface BotBookingDateOption {
  dateStr: string;
  label: string;
  slotsCount: number;
}

export interface BotBookingSession {
  version: 1;
  step: BotBookingStep;
  updatedAt: string;
  expiresAt: string;
  professionalOptions?: Array<{ id: string; name: string }>;
  selectedProfessionalId?: string;
  selectedProfessionalName?: string;
  serviceOptions?: Array<{
    id: string;
    name: string;
    durationMinutes: number;
    price: number;
  }>;
  selectedServiceId?: string | null;
  selectedServiceName?: string;
  selectedServiceDurationMinutes?: number;
  selectedServicePrice?: number;
  dateOptions?: BotBookingDateOption[];
  selectedDateStr?: string;
  timeOptions?: string[];
  selectedTime?: string;
}

export interface BotBookingProvider {
  getOccupiedIntervals(params: {
    organizationId: string;
    barberId: string;
    dateStr: string;
  }): Promise<Array<[number, number]>>;
  createAppointment(params: {
    organizationId: string;
    barberId: string;
    barberName: string;
    serviceId: string | null;
    serviceName: string;
    serviceDurationMinutes: number;
    clientName: string;
    clientPhoneE164: string;
    dateStr: string;
    startTime: string;
    endTime: string;
  }): Promise<{
    ok: boolean;
    appointmentId?: string;
    clientId?: string;
    errorCode?: 'CONFLICT' | 'SHOP_BLOCKED' | 'NOT_FOUND' | 'DB_ERROR';
    errorMessage?: string;
  }>;
}

let testBookingProviderOverride: BotBookingProvider | null = null;

/** Test hook to inject deterministic booking/availability storage without live Supabase. */
export function setBotBookingProviderForTests(provider: BotBookingProvider | null): void {
  testBookingProviderOverride = provider;
}

export function parseHhMmToMinutesSafe(raw: string | null | undefined, fallback = -1): number {
  const clean = String(raw || '').trim().slice(0, 5);
  const match = clean.match(HH_MM_REGEX);
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function minutesToHhMm(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  const h = Math.floor(safe / 60) % 24;
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function buildOccupiedIntervalsFromRows(
  rows: Array<{ start_time?: string | null; end_time?: string | null }>
): Array<[number, number]> {
  const intervals: Array<[number, number]> = [];
  for (const row of rows || []) {
    const startMin = parseHhMmToMinutesSafe(row?.start_time, -1);
    if (startMin < 0) continue;
    const rawEnd = parseHhMmToMinutesSafe(row?.end_time, -1);
    const endMin = rawEnd > startMin ? rawEnd : startMin + 30;
    intervals.push([startMin, endMin]);
  }
  return intervals;
}

function resolveTimezoneSafe(timezone: string | null | undefined): string {
  const candidate = String(timezone || '').trim() || 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'America/Sao_Paulo';
  }
}

function getLocalDateAndMinutes(
  timezone: string,
  now: Date
): { dateStr: string; totalMinutes: number } {
  const safeTz = resolveTimezoneSafe(timezone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  const parts = formatter.formatToParts(now);
  const map = new Map<string, string>();
  for (const p of parts) {
    if (p.type !== 'literal') map.set(p.type, p.value);
  }
  const year = map.get('year') || String(now.getUTCFullYear());
  const month = map.get('month') || String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = map.get('day') || String(now.getUTCDate()).padStart(2, '0');
  const rawHour = Number(map.get('hour') || 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.get('minute') || 0);
  return {
    dateStr: `${year}-${month}-${day}`,
    totalMinutes: hour * 60 + minute
  };
}

const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
] as const;

const WEEKDAY_PT_LABELS: Record<string, string> = {
  sunday: 'Dom',
  monday: 'Seg',
  tuesday: 'Ter',
  wednesday: 'Qua',
  thursday: 'Qui',
  friday: 'Sex',
  saturday: 'Sáb'
};

const WEEKDAY_PT_FULL: Record<string, string> = {
  sunday: 'Domingo',
  monday: 'Segunda-feira',
  tuesday: 'Terça-feira',
  wednesday: 'Quarta-feira',
  thursday: 'Quinta-feira',
  friday: 'Sexta-feira',
  saturday: 'Sábado'
};

export function getWeekdayKeyForIsoDate(dateStr: string): string {
  const target = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(target.getTime())) return 'monday';
  return WEEKDAY_KEYS[target.getUTCDay()] || 'monday';
}

export function addDaysToIsoDate(dateStr: string, daysToAdd: number): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + daysToAdd));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatBrDate(dateStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatDateOptionLabel(dateStr: string, todayStr: string): string {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const shortDate = match ? `${match[3]}/${match[2]}` : dateStr;
  const wdKey = getWeekdayKeyForIsoDate(dateStr);
  const wdShort = WEEKDAY_PT_LABELS[wdKey] || '';
  if (dateStr === todayStr) {
    return `Hoje (${shortDate} - ${wdShort})`;
  }
  if (dateStr === addDaysToIsoDate(todayStr, 1)) {
    return `Amanhã (${shortDate} - ${wdShort})`;
  }
  const wdFull = WEEKDAY_PT_FULL[wdKey] || wdShort;
  return `${shortDate} (${wdFull})`;
}

function formatBrl(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `R$ ${safe.toFixed(2).replace('.', ',')}`;
}

/**
 * Computes open slots using exact server rules (open/close hours, lunch break,
 * past-time cutoff on today's date, and overlap collision with occupied intervals).
 */
export function computeAvailableSlotsForIntervals(params: {
  dateStr: string;
  openingHours: Record<string, BookingDaySchedule>;
  occupiedIntervals: Array<[number, number]>;
  serviceDurationMinutes: number;
  timezone: string;
  now?: Date;
}): string[] {
  const now = params.now || new Date();
  const localNow = getLocalDateAndMinutes(params.timezone, now);
  if (params.dateStr < localNow.dateStr) {
    return [];
  }

  const weekdayKey = getWeekdayKeyForIsoDate(params.dateStr);
  const dayConfig = params.openingHours[weekdayKey];
  if (!dayConfig || dayConfig.isClosed) {
    return [];
  }

  const duration = Math.min(720, Math.max(15, Math.floor(params.serviceDurationMinutes || 30)));
  const openMinutes = parseHhMmToMinutesSafe(dayConfig.open, 9 * 60);
  const closeMinutes = parseHhMmToMinutesSafe(dayConfig.close, 18 * 60);
  if (closeMinutes <= openMinutes) {
    return [];
  }

  const hasLunch = Boolean(dayConfig.hasLunchBreak);
  const lunchStart = hasLunch ? parseHhMmToMinutesSafe(dayConfig.lunchOpen, 12 * 60) : -1;
  const lunchEnd = hasLunch ? parseHhMmToMinutesSafe(dayConfig.lunchClose, 13 * 60) : -1;

  const isToday = params.dateStr === localNow.dateStr;
  const slots: string[] = [];

  for (let slotStart = openMinutes; slotStart + duration <= closeMinutes; slotStart += 30) {
    const slotEnd = slotStart + duration;
    if (isToday && slotStart <= localNow.totalMinutes) {
      continue;
    }
    if (hasLunch && lunchEnd > lunchStart && slotStart < lunchEnd && slotEnd > lunchStart) {
      continue;
    }
    const hasConflict = params.occupiedIntervals.some(
      ([apptStart, apptEnd]) => slotStart < apptEnd && slotEnd > apptStart
    );
    if (hasConflict) {
      continue;
    }
    slots.push(minutesToHhMm(slotStart));
  }

  return slots;
}

/**
 * Curates a limited set (default 3) of well-spaced random time slots across
 * Morning (<12:00), Early Afternoon (12:00–15:29), and Late Afternoon/Evening (>=15:30)
 * to create healthy scarcity instead of overwhelming the client with dozens of slots.
 */
export function selectScarcityTimeSlots(
  availableSlots: string[],
  targetCount = 3,
  randomFn: () => number = Math.random
): string[] {
  const uniqueSorted = Array.from(
    new Set(
      (availableSlots || [])
        .map((s) => String(s || '').trim())
        .filter((s) => HH_MM_REGEX.test(s))
    )
  ).sort();

  const safeTarget = Math.max(1, Math.floor(targetCount));
  if (uniqueSorted.length <= safeTarget) {
    return uniqueSorted;
  }

  const pickRandom = (pool: string[]): string | null => {
    if (pool.length === 0) return null;
    const r = randomFn();
    const clamped = Number.isFinite(r) ? Math.min(0.9999999, Math.max(0, r)) : 0;
    const idx = Math.floor(clamped * pool.length);
    return pool[idx] ?? pool[0];
  };

  const morning: string[] = [];
  const earlyAfternoon: string[] = [];
  const lateAfternoon: string[] = [];

  for (const slot of uniqueSorted) {
    const mins = parseHhMmToMinutesSafe(slot, -1);
    if (mins < 0) continue;
    if (mins < 12 * 60) {
      morning.push(slot);
    } else if (mins < 15 * 60 + 30) {
      earlyAfternoon.push(slot);
    } else {
      lateAfternoon.push(slot);
    }
  }

  const selected = new Set<string>();
  for (const bucket of [morning, earlyAfternoon, lateAfternoon]) {
    if (selected.size >= safeTarget) break;
    const picked = pickRandom(bucket);
    if (picked) selected.add(picked);
  }

  if (selected.size < safeTarget) {
    const remainingNeeded = safeTarget - selected.size;
    const candidates = uniqueSorted.filter((s) => !selected.has(s));
    for (let i = 0; i < remainingNeeded && candidates.length > 0; i++) {
      const bandStart = Math.floor((i * candidates.length) / remainingNeeded);
      const bandEnd = Math.max(
        bandStart + 1,
        Math.floor(((i + 1) * candidates.length) / remainingNeeded)
      );
      const bandPool = candidates.slice(bandStart, bandEnd).filter((s) => !selected.has(s));
      const picked = pickRandom(
        bandPool.length > 0 ? bandPool : candidates.filter((s) => !selected.has(s))
      );
      if (picked) selected.add(picked);
    }
  }

  return Array.from(selected).sort();
}

const defaultSupabaseBookingProvider: BotBookingProvider = {
  async getOccupiedIntervals({ organizationId, barberId, dateStr }) {
    if (!isBackendSupabaseConfigured() || barberId === 'prof-default-1') {
      return [];
    }
    const { data, error } = await supabaseAdmin
      .from('appointments')
      .select('start_time, end_time, status')
      .eq('barbershop_id', organizationId)
      .eq('barber_id', barberId)
      .eq('date', dateStr)
      .in('status', ['scheduled', 'blocked']);

    if (error) {
      if (error.code === '22P02') return [];
      throw error;
    }
    return buildOccupiedIntervalsFromRows((data || []) as any[]);
  },

  async createAppointment(params) {
    if (!isBackendSupabaseConfigured()) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        errorMessage: 'Banco de dados do servidor não configurado para salvar agendamento.'
      };
    }

    const { data: shopRow, error: shopErr } = await supabaseAdmin
      .from('barbershops')
      .select('id, is_blocked')
      .eq('id', params.organizationId)
      .maybeSingle();

    if (shopErr) {
      return { ok: false, errorCode: 'DB_ERROR', errorMessage: 'Falha ao verificar estabelecimento.' };
    }
    if (!shopRow) {
      return { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Estabelecimento não encontrado.' };
    }
    if ((shopRow as any).is_blocked) {
      return {
        ok: false,
        errorCode: 'SHOP_BLOCKED',
        errorMessage: 'Estabelecimento temporariamente bloqueado para novos agendamentos.'
      };
    }

    let resolvedBarberId: string | null = params.barberId;
    if (params.barberId === 'prof-default-1') {
      resolvedBarberId = null;
    } else {
      const { data: validBarber } = await supabaseAdmin
        .from('barbers')
        .select('id')
        .eq('id', params.barberId)
        .eq('barbershop_id', params.organizationId)
        .eq('active', true)
        .maybeSingle();
      if (!validBarber) {
        return { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Profissional não encontrado ou inativo.' };
      }
    }

    let resolvedServiceId: string | null = params.serviceId;
    if (resolvedServiceId && !resolvedServiceId.startsWith('sug-')) {
      const { data: validSvc } = await supabaseAdmin
        .from('services')
        .select('id')
        .eq('id', resolvedServiceId)
        .eq('barbershop_id', params.organizationId)
        .eq('active', true)
        .maybeSingle();
      if (!validSvc) {
        return { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Serviço não encontrado ou inativo.' };
      }
    } else {
      resolvedServiceId = null;
    }

    // Check overlap right before inserting
    const startMin = parseHhMmToMinutesSafe(params.startTime, -1);
    const endMin = parseHhMmToMinutesSafe(params.endTime, -1);
    if (resolvedBarberId && startMin >= 0 && endMin > startMin) {
      const { data: dayAppts, error: conflictErr } = await supabaseAdmin
        .from('appointments')
        .select('start_time, end_time, status')
        .eq('barbershop_id', params.organizationId)
        .eq('barber_id', resolvedBarberId)
        .eq('date', params.dateStr)
        .in('status', ['scheduled', 'blocked']);

      if (!conflictErr && dayAppts) {
        const occupied = buildOccupiedIntervalsFromRows(dayAppts as any[]);
        const hasOverlap = occupied.some(([aStart, aEnd]) => startMin < aEnd && endMin > aStart);
        if (hasOverlap) {
          return {
            ok: false,
            errorCode: 'CONFLICT',
            errorMessage: 'Este horário acabou de ser ocupado.'
          };
        }
      }
    }

    // Lookup existing client safely via parameterized equality checks
    const cleanPhone = String(params.clientPhoneE164 || '').replace(/\D/g, '');
    const localBrPhone = cleanPhone.replace(/^55(\d{10,11})$/, '$1');
    let clientId: string | null = null;

    if (cleanPhone) {
      const { data: byFull } = await supabaseAdmin
        .from('clients')
        .select('id')
        .eq('barbershop_id', params.organizationId)
        .eq('phone', cleanPhone)
        .limit(1)
        .maybeSingle();
      if (byFull?.id) clientId = String(byFull.id);
    }
    if (!clientId && localBrPhone && localBrPhone !== cleanPhone) {
      const { data: byLocal } = await supabaseAdmin
        .from('clients')
        .select('id')
        .eq('barbershop_id', params.organizationId)
        .eq('phone', localBrPhone)
        .limit(1)
        .maybeSingle();
      if (byLocal?.id) clientId = String(byLocal.id);
    }

    const sanitizedName =
      String(params.clientName || '')
        .replace(/[\x00-\x1F\x7F]/g, '')
        .trim()
        .slice(0, 120) || 'Cliente WhatsApp';

    if (!clientId) {
      const newClientId = crypto.randomUUID();
      const { data: newClient, error: clientErr } = await supabaseAdmin
        .from('clients')
        .insert({
          id: newClientId,
          name: sanitizedName,
          phone: cleanPhone || params.clientPhoneE164,
          barbershop_id: params.organizationId
        })
        .select('id')
        .single();
      if (clientErr) {
        return {
          ok: false,
          errorCode: 'DB_ERROR',
          errorMessage: 'Não foi possível registrar o cadastro do cliente.'
        };
      }
      clientId = String(newClient?.id || newClientId);
    }

    const appointmentId = crypto.randomUUID();
    const baseInsert: Record<string, unknown> = {
      id: appointmentId,
      barbershop_id: params.organizationId,
      barber_id: resolvedBarberId,
      service_id: resolvedServiceId,
      client_id: clientId,
      date: params.dateStr,
      start_time: params.startTime,
      end_time: params.endTime,
      status: 'scheduled'
    };

    const notesText = 'Agendamento automático via WhatsApp Bot';
    let insertResult = await supabaseAdmin
      .from('appointments')
      .insert([{ ...baseInsert, notes: notesText }])
      .select('id');

    if (
      insertResult.error &&
      /notes|column|schema cache/i.test(insertResult.error.message || '')
    ) {
      insertResult = await supabaseAdmin.from('appointments').insert([baseInsert]).select('id');
    }

    if (insertResult.error) {
      return {
        ok: false,
        errorCode: 'DB_ERROR',
        errorMessage: 'Erro ao salvar agendamento no sistema.'
      };
    }

    return {
      ok: true,
      appointmentId,
      clientId
    };
  }
};

function getBookingProvider(): BotBookingProvider {
  return testBookingProviderOverride || defaultSupabaseBookingProvider;
}

export function readActiveBookingSession(
  contact: CommContact,
  conversationId: string,
  now: Date = new Date()
): BotBookingSession | null {
  const meta =
    contact.metadata_json && typeof contact.metadata_json === 'object'
      ? (contact.metadata_json as Record<string, unknown>)
      : null;
  if (!meta) return null;
  const sessionsMap =
    meta.booking_sessions && typeof meta.booking_sessions === 'object'
      ? (meta.booking_sessions as Record<string, unknown>)
      : null;
  if (!sessionsMap) return null;
  const raw = sessionsMap[conversationId];
  if (!raw || typeof raw !== 'object') return null;

  const session = raw as BotBookingSession;
  if (session.version !== 1 || !session.step) return null;
  const expiresMs = session.expiresAt ? Date.parse(session.expiresAt) : NaN;
  if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) {
    return null;
  }
  return session;
}

export function withUpdatedBookingSession(
  contact: CommContact,
  conversationId: string,
  nextSession: BotBookingSession | null
): Record<string, unknown> {
  const baseMeta =
    contact.metadata_json && typeof contact.metadata_json === 'object'
      ? { ...(contact.metadata_json as Record<string, unknown>) }
      : {};
  const existingSessions =
    baseMeta.booking_sessions && typeof baseMeta.booking_sessions === 'object'
      ? { ...(baseMeta.booking_sessions as Record<string, unknown>) }
      : {};

  if (nextSession) {
    existingSessions[conversationId] = nextSession;
  } else {
    delete existingSessions[conversationId];
  }

  baseMeta.booking_sessions = existingSessions;
  return baseMeta;
}

function stripNumericDecorators(raw: string): string {
  return String(raw || '')
    .replace(/[\uFE0F\u20E3]/g, '')
    .trim();
}

function parseNumericChoice(raw: string, maxOptions: number): number | null {
  const clean = stripNumericDecorators(raw);
  const match = clean.match(/^(?:op(?:cao|ção)?|num(?:ero|érico)?)?\s*(\d{1,2})\s*[.)\-]?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num < 1 || num > maxOptions) return null;
  return num;
}

function normalizeMatchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isBackCommand(raw: string): boolean {
  const stripped = stripNumericDecorators(raw);
  if (stripped === '0') return true;
  const norm = normalizeMatchText(stripped);
  return norm === 'voltar' || norm === 'anterior';
}

function isCancelCommand(raw: string): boolean {
  const norm = normalizeMatchText(raw);
  return (
    norm === 'cancelar' ||
    norm === 'cancelar agendamento' ||
    norm === 'menu' ||
    norm === 'inicio' ||
    norm === 'sair do agendamento'
  );
}

function matchByNameOrNumber<T extends { name: string }>(
  raw: string,
  options: T[]
): T | null {
  const num = parseNumericChoice(raw, options.length);
  if (num !== null) {
    return options[num - 1] || null;
  }
  const normInput = normalizeMatchText(raw);
  if (!normInput || normInput.length < 2) return null;

  const exact = options.find((opt) => normalizeMatchText(opt.name) === normInput);
  if (exact) return exact;

  const partial = options.filter((opt) => normalizeMatchText(opt.name).includes(normInput));
  if (partial.length === 1) return partial[0];

  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseTypedDateToIso(raw: string, todayStr: string): string | null {
  const norm = normalizeMatchText(raw);
  if (norm === 'hoje') return todayStr;
  if (norm === 'amanha') return addDaysToIsoDate(todayStr, 1);

  const trimmed = String(raw || '').trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    return isValidCalendarDate(y, m, d) ? trimmed : null;
  }

  const brFull = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (brFull) {
    const d = Number(brFull[1]);
    const m = Number(brFull[2]);
    let y = Number(brFull[3]);
    if (y < 100) y += 2000;
    if (!isValidCalendarDate(y, m, d)) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const brShort = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (brShort) {
    const d = Number(brShort[1]);
    const m = Number(brShort[2]);
    const todayYear = Number(todayStr.slice(0, 4));
    const todayMonth = Number(todayStr.slice(5, 7));
    const targetYear = m < todayMonth - 2 ? todayYear + 1 : todayYear;
    if (!isValidCalendarDate(targetYear, m, d)) return null;
    return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  return null;
}

function parseTypedTime(raw: string): string | null {
  const clean = String(raw || '').trim().toLowerCase();
  const match = clean.match(/^(\d{1,2})(?:[:h](\d{2})?|h)$/i);
  if (!match) return null;
  const h = Number(match[1]);
  const m = match[2] !== undefined ? Number(match[2]) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isUsableContactName(name: string | null | undefined): boolean {
  const clean = String(name || '').trim();
  return clean.length >= 2 && /[a-zA-ZÀ-ÿ]/.test(clean);
}

async function getAvailableSlotsForDay(params: {
  organizationId: string;
  barberId: string;
  serviceDurationMinutes: number;
  dateStr: string;
  openingHours: Record<string, BookingDaySchedule>;
  timezone: string;
  now: Date;
}): Promise<string[]> {
  const occupied = await getBookingProvider().getOccupiedIntervals({
    organizationId: params.organizationId,
    barberId: params.barberId,
    dateStr: params.dateStr
  });
  return computeAvailableSlotsForIntervals({
    dateStr: params.dateStr,
    openingHours: params.openingHours,
    occupiedIntervals: occupied,
    serviceDurationMinutes: params.serviceDurationMinutes,
    timezone: params.timezone,
    now: params.now
  });
}

async function findAvailableDates(params: {
  organizationId: string;
  barberId: string;
  serviceDurationMinutes: number;
  openingHours: Record<string, BookingDaySchedule>;
  timezone: string;
  now: Date;
  maxOptions?: number;
  horizonDays?: number;
}): Promise<BotBookingDateOption[]> {
  const localNow = getLocalDateAndMinutes(params.timezone, params.now);
  const maxOptions = params.maxOptions || 7;
  const horizonDays = params.horizonDays || 21;
  const results: BotBookingDateOption[] = [];

  for (let offset = 0; offset < horizonDays && results.length < maxOptions; offset++) {
    const candidateDate = addDaysToIsoDate(localNow.dateStr, offset);
    const weekdayKey = getWeekdayKeyForIsoDate(candidateDate);
    const dayCfg = params.openingHours[weekdayKey];
    if (!dayCfg || dayCfg.isClosed) continue;

    const slots = await getAvailableSlotsForDay({
      organizationId: params.organizationId,
      barberId: params.barberId,
      serviceDurationMinutes: params.serviceDurationMinutes,
      dateStr: candidateDate,
      openingHours: params.openingHours,
      timezone: params.timezone,
      now: params.now
    });

    if (slots.length > 0) {
      results.push({
        dateStr: candidateDate,
        label: formatDateOptionLabel(candidateDate, localNow.dateStr),
        slotsCount: slots.length
      });
    }
  }

  return results;
}

function formatProfessionalsPrompt(params: {
  businessName: string;
  professionalTermLower: string;
  options: Array<{ id: string; name: string }>;
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) {
    lines.push(params.prefixNotice, '');
  }
  lines.push(`📅 *Agendamento em ${params.businessName}*`, '');
  lines.push(`Escolha o(a) *${params.professionalTermLower}* respondendo com o número:`);
  params.options.forEach((p, idx) => {
    lines.push(`*${idx + 1}.* ${p.name}`);
  });
  lines.push('', '_Responda *0* para cancelar._');
  return lines.join('\n').trim();
}

function formatServicesPrompt(params: {
  professionalName: string;
  serviceTermLower: string;
  options: Array<{ id: string; name: string; durationMinutes: number; price: number }>;
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) {
    lines.push(params.prefixNotice, '');
  }
  lines.push(`✅ Profissional: *${params.professionalName}*`, '');
  lines.push(`Agora escolha o *${params.serviceTermLower}* respondendo com o número:`);
  params.options.forEach((s, idx) => {
    lines.push(`*${idx + 1}.* ${s.name} — ${formatBrl(s.price)} (${s.durationMinutes} min)`);
  });
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function formatDatesPrompt(params: {
  professionalName: string;
  serviceName: string;
  serviceDurationMinutes: number;
  servicePrice: number;
  dateOptions: BotBookingDateOption[];
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) {
    lines.push(params.prefixNotice, '');
  }
  lines.push(
    `✅ Profissional: *${params.professionalName}*`,
    `✅ Serviço: *${params.serviceName}* (${params.serviceDurationMinutes} min — ${formatBrl(params.servicePrice)})`,
    ''
  );
  if (params.dateOptions.length > 0) {
    lines.push('Escolha a *data* respondendo com o número (ou digite *DD/MM*):');
    params.dateOptions.forEach((d, idx) => {
      const availabilityHint =
        d.slotsCount <= 2
          ? `últimas ${d.slotsCount} vaga${d.slotsCount > 1 ? 's' : ''}`
          : 'poucas vagas disponíveis';
      lines.push(`*${idx + 1}.* ${d.label} (${availabilityHint})`);
    });
  } else {
    lines.push(
      'Não encontrei horários livres nos próximos dias para essa combinação.',
      'Digite outra data (*DD/MM*) ou responda *0* para escolher outro profissional/serviço.'
    );
  }
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function formatTimesPrompt(params: {
  professionalName: string;
  serviceName: string;
  dateStr: string;
  timeOptions: string[];
  prefixNotice?: string;
}): string {
  const wdKey = getWeekdayKeyForIsoDate(params.dateStr);
  const wdFull = WEEKDAY_PT_FULL[wdKey] || '';
  const lines: string[] = [];
  if (params.prefixNotice) {
    lines.push(params.prefixNotice, '');
  }
  lines.push(
    `✅ Profissional: *${params.professionalName}*`,
    `✅ Serviço: *${params.serviceName}*`,
    `✅ Data: *${formatBrDate(params.dateStr)} (${wdFull})*`,
    ''
  );
  lines.push('Separei estas *últimas opções disponíveis* no dia — responda com o número:');
  params.timeOptions.forEach((slot, idx) => {
    lines.push(`*${idx + 1}.* ${slot}`);
  });
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function buildExpiresAt(now: Date): string {
  return new Date(now.getTime() + BOOKING_SESSION_TTL_MS).toISOString();
}

export interface InteractiveBookingTurnResult {
  handled: boolean;
  replyBody?: string;
  nextSession: BotBookingSession | null;
  actionOutcome?:
    | 'started'
    | 'progressed'
    | 'went_back'
    | 'cancelled'
    | 'created'
    | 'unavailable';
  createdAppointment?: {
    appointmentId: string;
    barberId: string;
    barberName: string;
    serviceId: string | null;
    serviceName: string;
    dateStr: string;
    startTime: string;
    endTime: string;
  };
  updatedContactName?: string;
  updatedClientId?: string;
}

async function finalizeAppointmentAndReply(params: {
  session: BotBookingSession;
  selectedTime: string;
  clientName: string;
  contact: CommContact;
  context: BookingOrgData;
  timezone: string;
  now: Date;
}): Promise<InteractiveBookingTurnResult> {
  const { session, selectedTime, context, timezone, now } = params;
  const barberId = session.selectedProfessionalId || 'prof-default-1';
  const barberName = session.selectedProfessionalName || 'Equipe';
  const serviceId = session.selectedServiceId ?? null;
  const serviceName = session.selectedServiceName || 'Atendimento';
  const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
  const price = Number(session.selectedServicePrice || 0);
  const dateStr = session.selectedDateStr || '';

  const startMin = parseHhMmToMinutesSafe(selectedTime, -1);
  const localNow = getLocalDateAndMinutes(timezone, now);
  if (
    startMin < 0 ||
    !dateStr ||
    dateStr < localNow.dateStr ||
    (dateStr === localNow.dateStr && startMin <= localNow.totalMinutes)
  ) {
    const refreshedSlots = await getAvailableSlotsForDay({
      organizationId: context.organizationId,
      barberId,
      serviceDurationMinutes: duration,
      dateStr: dateStr || localNow.dateStr,
      openingHours: context.openingHours,
      timezone,
      now
    });
    if (refreshedSlots.length > 0) {
      const nextTimeOptions = selectScarcityTimeSlots(refreshedSlots, 3);
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          step: 'select_time',
          timeOptions: nextTimeOptions,
          selectedTime: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatTimesPrompt({
          professionalName: barberName,
          serviceName,
          dateStr,
          timeOptions: nextTimeOptions,
          prefixNotice: 'Esse horário já passou ou não está mais disponível. Selecione outra opção:'
        })
      };
    }

    const refreshedDates = await findAvailableDates({
      organizationId: context.organizationId,
      barberId,
      serviceDurationMinutes: duration,
      openingHours: context.openingHours,
      timezone,
      now
    });
    return {
      handled: true,
      actionOutcome: 'progressed',
      nextSession: {
        ...session,
        step: 'select_date',
        dateOptions: refreshedDates,
        selectedDateStr: undefined,
        timeOptions: undefined,
        selectedTime: undefined,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatDatesPrompt({
        professionalName: barberName,
        serviceName,
        serviceDurationMinutes: duration,
        servicePrice: price,
        dateOptions: refreshedDates,
        prefixNotice: 'Não há mais horários disponíveis para essa data hoje. Escolha outra data:'
      })
    };
  }

  const endTime = minutesToHhMm(startMin + duration);
  const createRes = await getBookingProvider().createAppointment({
    organizationId: context.organizationId,
    barberId,
    barberName,
    serviceId,
    serviceName,
    serviceDurationMinutes: duration,
    clientName: params.clientName,
    clientPhoneE164: params.contact.phone_e164,
    dateStr,
    startTime: selectedTime,
    endTime
  });

  if (!createRes.ok) {
    if (createRes.errorCode === 'CONFLICT') {
      const refreshedSlots = await getAvailableSlotsForDay({
        organizationId: context.organizationId,
        barberId,
        serviceDurationMinutes: duration,
        dateStr,
        openingHours: context.openingHours,
        timezone,
        now
      });
      if (refreshedSlots.length > 0) {
        const nextTimeOptions = selectScarcityTimeSlots(refreshedSlots, 3);
        return {
          handled: true,
          actionOutcome: 'progressed',
          nextSession: {
            ...session,
            step: 'select_time',
            timeOptions: nextTimeOptions,
            selectedTime: undefined,
            updatedAt: now.toISOString(),
            expiresAt: buildExpiresAt(now)
          },
          replyBody: formatTimesPrompt({
            professionalName: barberName,
            serviceName,
            dateStr,
            timeOptions: nextTimeOptions,
            prefixNotice:
              'Esse horário acabou de ser ocupado. Por favor, escolha outro horário disponível:'
          })
        };
      }
      const refreshedDates = await findAvailableDates({
        organizationId: context.organizationId,
        barberId,
        serviceDurationMinutes: duration,
        openingHours: context.openingHours,
        timezone,
        now
      });
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          step: 'select_date',
          dateOptions: refreshedDates,
          selectedDateStr: undefined,
          timeOptions: undefined,
          selectedTime: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatDatesPrompt({
          professionalName: barberName,
          serviceName,
          serviceDurationMinutes: duration,
          servicePrice: price,
          dateOptions: refreshedDates,
          prefixNotice: 'Todos os horários desse dia foram ocupados. Escolha outra data:'
        })
      };
    }

    if (createRes.errorCode === 'SHOP_BLOCKED') {
      return {
        handled: true,
        actionOutcome: 'unavailable',
        nextSession: null,
        replyBody:
          `No momento *${context.businessName}* não está aceitando novos agendamentos automáticos.\n` +
          `Se precisar de ajuda, responda *atendente*.`
      };
    }

    return {
      handled: true,
      actionOutcome: 'unavailable',
      nextSession: null,
      replyBody:
        `Não consegui concluir o agendamento automaticamente agora (${createRes.errorMessage || 'tente novamente'}).\n` +
        `Você pode tentar novamente enviando *1* ou falar com nossa equipe respondendo *atendente*.`
    };
  }

  const wdFull = WEEKDAY_PT_FULL[getWeekdayKeyForIsoDate(dateStr)] || '';
  const confirmLines = [
    `✅ *Agendamento Confirmado!*`,
    '',
    `🏢 *Local:* ${context.businessName}`,
    `👤 *Profissional:* ${barberName}`,
    `✨ *Serviço:* ${serviceName} (${duration} min — ${formatBrl(price)})`,
    `📅 *Data:* ${formatBrDate(dateStr)}${wdFull ? ` (${wdFull})` : ''}`,
    `⏰ *Horário:* ${selectedTime} às ${endTime}`
  ];
  if (context.address) {
    confirmLines.push(`📍 *Endereço:* ${context.address}`);
  }
  confirmLines.push('', 'Se precisar remarcar ou tirar dúvidas, responda *atendente*.');

  return {
    handled: true,
    actionOutcome: 'created',
    nextSession: null,
    replyBody: confirmLines.join('\n'),
    createdAppointment: {
      appointmentId: createRes.appointmentId || '',
      barberId,
      barberName,
      serviceId,
      serviceName,
      dateStr,
      startTime: selectedTime,
      endTime
    },
    updatedContactName: params.clientName,
    updatedClientId: createRes.clientId
  };
}

/**
 * Handles starting or advancing the 4-step interactive WhatsApp booking wizard:
 * 1. Professionals (numbered) -> 2. Services (numbered) -> 3. Dates (numbered or DD/MM) ->
 * 4. Available times on that day (numbered or HH:mm) -> Automatic appointment creation.
 */
export async function handleInteractiveBookingTurn(params: {
  rawBody: string;
  startNew: boolean;
  activeSession: BotBookingSession | null;
  contact: CommContact;
  context: BookingOrgData;
  timezone: string;
  now?: Date;
}): Promise<InteractiveBookingTurnResult> {
  const now = params.now || new Date();
  const timezone = resolveTimezoneSafe(params.timezone);
  const { context, contact } = params;
  const segmentPreset = getSegment(context.segment);
  const profTermLower = segmentPreset.terms.professional.toLowerCase();
  const serviceTermLower = segmentPreset.terms.service.toLowerCase();
  const rawBody = String(params.rawBody || '').trim();

  // Helper to build normalized professional list
  const buildProfessionalOptions = (): Array<{ id: string; name: string }> => {
    if (context.professionals.length > 0) {
      return context.professionals.slice(0, 20).map((p, idx) => ({
        id: p.id || `prof-${idx + 1}`,
        name: p.name
      }));
    }
    return [{ id: 'prof-default-1', name: 'Equipe disponível' }];
  };

  // Helper to build normalized service list
  const buildServiceOptions = (): Array<{
    id: string;
    name: string;
    durationMinutes: number;
    price: number;
  }> => {
    return context.services.slice(0, 20).map((s, idx) => ({
      id: s.id || `sug-svc-${idx + 1}`,
      name: s.name,
      durationMinutes: Math.max(15, Number(s.durationMinutes || 30)),
      price: Number(s.price || 0)
    }));
  };

  // Starting a fresh booking flow
  if (!params.activeSession && params.startNew) {
    if (context.isBlocked) {
      return {
        handled: true,
        actionOutcome: 'unavailable',
        nextSession: null,
        replyBody:
          `No momento *${context.businessName}* não está aceitando agendamentos.\n` +
          `Responda *atendente* para falar com nossa equipe.`
      };
    }

    if (context.services.length === 0) {
      return {
        handled: true,
        actionOutcome: 'unavailable',
        nextSession: null,
        replyBody:
          `Ainda não há ${segmentPreset.terms.servicePlural.toLowerCase()} cadastrados para agendamento automático em *${context.businessName}*.\n` +
          (context.bookingUrl ? `Acesse: ${context.bookingUrl}\n` : '') +
          `Ou responda *4* para falar com nossa equipe.`
      };
    }

    const profOptions = buildProfessionalOptions();
    const nextSession: BotBookingSession = {
      version: 1,
      step: 'select_professional',
      professionalOptions: profOptions,
      updatedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now)
    };

    return {
      handled: true,
      actionOutcome: 'started',
      nextSession,
      replyBody: formatProfessionalsPrompt({
        businessName: context.businessName,
        professionalTermLower: profTermLower,
        options: profOptions
      })
    };
  }

  const session = params.activeSession;
  if (!session) {
    return { handled: false, nextSession: null };
  }

  // Cancel booking explicitly and show quick main menu hint
  if (isCancelCommand(rawBody)) {
    return {
      handled: true,
      actionOutcome: 'cancelled',
      nextSession: null,
      replyBody:
        `Agendamento cancelado.\n\n` +
        `Se quiser começar novamente, responda:\n` +
        `*1.* Agendar horário\n` +
        `*2.* Ver ${segmentPreset.terms.servicePlural.toLowerCase()} e valores\n` +
        `*3.* Horário de funcionamento e endereço\n` +
        `*4.* Falar com um atendente`
    };
  }

  // Back command ('0' or 'voltar')
  if (isBackCommand(rawBody)) {
    if (session.step === 'select_professional') {
      return {
        handled: true,
        actionOutcome: 'cancelled',
        nextSession: null,
        replyBody:
          `Tudo bem, voltando ao menu principal de *${context.businessName}*:\n\n` +
          `*1.* Agendar horário\n` +
          `*2.* Ver ${segmentPreset.terms.servicePlural.toLowerCase()} e valores\n` +
          `*3.* Horário de funcionamento e endereço\n` +
          `*4.* Falar com um atendente`
      };
    }

    if (session.step === 'select_service') {
      const profOptions =
        session.professionalOptions && session.professionalOptions.length > 0
          ? session.professionalOptions
          : buildProfessionalOptions();
      return {
        handled: true,
        actionOutcome: 'went_back',
        nextSession: {
          version: 1,
          step: 'select_professional',
          professionalOptions: profOptions,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatProfessionalsPrompt({
          businessName: context.businessName,
          professionalTermLower: profTermLower,
          options: profOptions
        })
      };
    }

    if (session.step === 'select_date') {
      const svcOptions =
        session.serviceOptions && session.serviceOptions.length > 0
          ? session.serviceOptions
          : buildServiceOptions();
      return {
        handled: true,
        actionOutcome: 'went_back',
        nextSession: {
          ...session,
          step: 'select_service',
          serviceOptions: svcOptions,
          selectedServiceId: undefined,
          selectedServiceName: undefined,
          selectedServiceDurationMinutes: undefined,
          selectedServicePrice: undefined,
          dateOptions: undefined,
          selectedDateStr: undefined,
          timeOptions: undefined,
          selectedTime: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatServicesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceTermLower: serviceTermLower,
          options: svcOptions
        })
      };
    }

    if (session.step === 'select_time' || session.step === 'enter_name') {
      const barberId = session.selectedProfessionalId || 'prof-default-1';
      const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
      const dateOptions = await findAvailableDates({
        organizationId: context.organizationId,
        barberId,
        serviceDurationMinutes: duration,
        openingHours: context.openingHours,
        timezone,
        now
      });
      return {
        handled: true,
        actionOutcome: 'went_back',
        nextSession: {
          ...session,
          step: 'select_date',
          dateOptions,
          selectedDateStr: undefined,
          timeOptions: undefined,
          selectedTime: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          serviceDurationMinutes: duration,
          servicePrice: Number(session.selectedServicePrice || 0),
          dateOptions
        })
      };
    }
  }

  // Step 1: Select Professional -> show numbered Services
  if (session.step === 'select_professional') {
    const profOptions =
      session.professionalOptions && session.professionalOptions.length > 0
        ? session.professionalOptions
        : buildProfessionalOptions();

    const chosenProf = matchByNameOrNumber(rawBody, profOptions);
    if (!chosenProf) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          professionalOptions: profOptions,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatProfessionalsPrompt({
          businessName: context.businessName,
          professionalTermLower: profTermLower,
          options: profOptions,
          prefixNotice: `Opção não reconhecida. Digite apenas o número do(a) ${profTermLower} desejado(a):`
        })
      };
    }

    const svcOptions = buildServiceOptions();
    if (svcOptions.length === 0) {
      return {
        handled: true,
        actionOutcome: 'unavailable',
        nextSession: null,
        replyBody:
          `Não há ${segmentPreset.terms.servicePlural.toLowerCase()} ativos no momento.\n` +
          `Responda *atendente* para falar com nossa equipe.`
      };
    }

    return {
      handled: true,
      actionOutcome: 'progressed',
      nextSession: {
        ...session,
        step: 'select_service',
        professionalOptions: profOptions,
        selectedProfessionalId: chosenProf.id,
        selectedProfessionalName: chosenProf.name,
        serviceOptions: svcOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatServicesPrompt({
        professionalName: chosenProf.name,
        serviceTermLower: serviceTermLower,
        options: svcOptions
      })
    };
  }

  // Step 2: Select Service -> show available Dates
  if (session.step === 'select_service') {
    const svcOptions =
      session.serviceOptions && session.serviceOptions.length > 0
        ? session.serviceOptions
        : buildServiceOptions();

    const chosenSvc = matchByNameOrNumber(rawBody, svcOptions);
    if (!chosenSvc) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          serviceOptions: svcOptions,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatServicesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceTermLower: serviceTermLower,
          options: svcOptions,
          prefixNotice: `Opção inválida. Digite apenas o número do ${serviceTermLower} desejado:`
        })
      };
    }

    const barberId = session.selectedProfessionalId || 'prof-default-1';
    const dateOptions = await findAvailableDates({
      organizationId: context.organizationId,
      barberId,
      serviceDurationMinutes: chosenSvc.durationMinutes,
      openingHours: context.openingHours,
      timezone,
      now
    });

    return {
      handled: true,
      actionOutcome: 'progressed',
      nextSession: {
        ...session,
        step: 'select_date',
        serviceOptions: svcOptions,
        selectedServiceId: chosenSvc.id,
        selectedServiceName: chosenSvc.name,
        selectedServiceDurationMinutes: chosenSvc.durationMinutes,
        selectedServicePrice: chosenSvc.price,
        dateOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatDatesPrompt({
        professionalName: session.selectedProfessionalName || 'Equipe',
        serviceName: chosenSvc.name,
        serviceDurationMinutes: chosenSvc.durationMinutes,
        servicePrice: chosenSvc.price,
        dateOptions
      })
    };
  }

  // Step 3: Select Date -> show available Time Slots on that day
  if (session.step === 'select_date') {
    const dateOptions = session.dateOptions || [];
    const localNow = getLocalDateAndMinutes(timezone, now);
    const numChoice = parseNumericChoice(rawBody, dateOptions.length);

    let chosenDateStr: string | null = null;
    if (numChoice !== null && dateOptions[numChoice - 1]) {
      chosenDateStr = dateOptions[numChoice - 1].dateStr;
    } else {
      chosenDateStr = parseTypedDateToIso(rawBody, localNow.dateStr);
    }

    if (!chosenDateStr) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          serviceDurationMinutes: Number(session.selectedServiceDurationMinutes || 30),
          servicePrice: Number(session.selectedServicePrice || 0),
          dateOptions,
          prefixNotice: 'Data não reconhecida. Responda com o número da data ou digite DD/MM:'
        })
      };
    }

    if (chosenDateStr < localNow.dateStr) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          serviceDurationMinutes: Number(session.selectedServiceDurationMinutes || 30),
          servicePrice: Number(session.selectedServicePrice || 0),
          dateOptions,
          prefixNotice: 'Essa data já passou. Por favor, escolha uma data futura:'
        })
      };
    }

    const barberId = session.selectedProfessionalId || 'prof-default-1';
    const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
    const slots = await getAvailableSlotsForDay({
      organizationId: context.organizationId,
      barberId,
      serviceDurationMinutes: duration,
      dateStr: chosenDateStr,
      openingHours: context.openingHours,
      timezone,
      now
    });

    if (slots.length === 0) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          serviceDurationMinutes: duration,
          servicePrice: Number(session.selectedServicePrice || 0),
          dateOptions,
          prefixNotice: `Não há horários livres em ${formatBrDate(chosenDateStr)}. Escolha outra data:`
        })
      };
    }

    const timeOptions = selectScarcityTimeSlots(slots, 3);
    return {
      handled: true,
      actionOutcome: 'progressed',
      nextSession: {
        ...session,
        step: 'select_time',
        selectedDateStr: chosenDateStr,
        timeOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatTimesPrompt({
        professionalName: session.selectedProfessionalName || 'Equipe',
        serviceName: session.selectedServiceName || 'Atendimento',
        dateStr: chosenDateStr,
        timeOptions
      })
    };
  }

  // Step 4: Select Time Slot -> confirm & create appointment in system
  if (session.step === 'select_time') {
    const timeOptions = session.timeOptions || [];
    const numChoice = parseNumericChoice(rawBody, timeOptions.length);
    let chosenTime: string | null = null;

    if (numChoice !== null && timeOptions[numChoice - 1]) {
      chosenTime = timeOptions[numChoice - 1];
    } else {
      const typedTime = parseTypedTime(rawBody);
      if (typedTime && timeOptions.includes(typedTime)) {
        chosenTime = typedTime;
      }
    }

    if (!chosenTime) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatTimesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          dateStr: session.selectedDateStr || '',
          timeOptions,
          prefixNotice:
            'Horário não reconhecido ou indisponível. Digite o número correspondente ao horário desejado:'
        })
      };
    }

    if (!isUsableContactName(contact.name)) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          step: 'enter_name',
          selectedTime: chosenTime,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody:
          `⏰ Horário escolhido: *${chosenTime}* em *${formatBrDate(session.selectedDateStr || '')}*\n\n` +
          `Para finalizar seu agendamento, por favor digite seu *nome completo*:`
      };
    }

    return finalizeAppointmentAndReply({
      session,
      selectedTime: chosenTime,
      clientName: contact.name.trim(),
      contact,
      context,
      timezone,
      now
    });
  }

  // Optional Step 4b (only if contact had no pushName): collect client name & finalize
  if (session.step === 'enter_name') {
    const cleanName = rawBody.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 100);
    if (!isUsableContactName(cleanName)) {
      return {
        handled: true,
        actionOutcome: 'progressed',
        nextSession: {
          ...session,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: 'Por favor, digite um nome válido (ex.: *Maria Silva*) para confirmar seu agendamento:'
      };
    }

    const result = await finalizeAppointmentAndReply({
      session,
      selectedTime: session.selectedTime || '',
      clientName: cleanName,
      contact,
      context,
      timezone,
      now
    });
    return {
      ...result,
      updatedContactName: result.updatedContactName || cleanName
    };
  }

  return { handled: false, nextSession: null };
}

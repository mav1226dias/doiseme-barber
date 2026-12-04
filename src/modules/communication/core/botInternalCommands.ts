import { isBackendSupabaseConfigured, supabaseAdmin } from '../../../db/supabaseAdmin.js';
import { cloudNicheDb } from '../../../db/cloudNicheDb.js';
import { getSegment } from '../../../lib/segments.js';
import { getDigitalMenuFromConfig } from '../../../lib/digitalMenu.js';
import { getVirtualStoreFromConfig } from '../../../lib/virtualStore.js';
import type { CommContact } from '../types.js';
import { normalizePhoneE164 } from './providerCatalog.js';
import type { ResolvedInternalCallerAccess } from './botInternalAccess.js';
import {
  addDaysToIsoDate,
  findAvailableDates,
  formatBrDate,
  formatBrl,
  getAvailableSlotsForDay,
  getBookingProvider,
  getLocalDateAndMinutes,
  getWeekdayKeyForIsoDate,
  isUsableContactName,
  isValidCalendarDate,
  minutesToHhMm,
  parseHhMmToMinutesSafe,
  parseTypedDateToIso,
  parseTypedTime,
  WEEKDAY_PT_FULL_MAP,
  type BookingOrgData,
  type BotBookingDateOption
} from './botBookingFlow.js';

const INTERNAL_SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_PERIOD_SPAN_DAYS = 366;

export type InternalBookingStep =
  | 'select_professional'
  | 'select_service'
  | 'select_date'
  | 'select_time'
  | 'enter_client_name'
  | 'enter_client_phone'
  | 'confirm';

export interface InternalBookingSession {
  version: 1;
  step: InternalBookingStep;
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
  clientName?: string;
  clientPhoneE164?: string;
}

export interface InternalAgendaEntry {
  id: string;
  dateStr: string;
  startTime: string;
  endTime: string;
  status: string;
  professionalName: string;
  serviceName: string;
  servicePrice: number;
  clientName: string;
  clientPhone: string;
}

export interface InternalPeriodSummary {
  startDateStr: string;
  endDateStr: string;
  totalAppointments: number;
  completedOrConfirmedCount: number;
  scheduledCount: number;
  cancelledCount: number;
  serviceRevenue: number;
  totalCommissions: number;
  totalExpenses: number;
  totalDraws: number;
  netProfit: number;
  deliveryOrdersCount: number;
  deliveryRevenue: number;
  storeOrdersCount: number;
  storeRevenue: number;
  appointmentsByBarber: Array<{ name: string; count: number; revenue: number }>;
}

export interface InternalBotDataProvider {
  getDayAgenda(params: {
    organizationId: string;
    dateStr: string;
    timezone?: string;
  }): Promise<InternalAgendaEntry[]>;
  getPeriodSummary(params: {
    organizationId: string;
    startDateStr: string;
    endDateStr: string;
    timezone: string;
  }): Promise<InternalPeriodSummary>;
}

let testInternalDataProviderOverride: InternalBotDataProvider | null = null;

export function setInternalBotDataProviderForTests(
  provider: InternalBotDataProvider | null
): void {
  testInternalDataProviderOverride = provider;
}

function formatBrPhoneDisplay(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return 'Não informado';
  const local = digits.startsWith('55') && (digits.length === 12 || digits.length === 13)
    ? digits.slice(2)
    : digits;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return digits;
}

function translateAppointmentStatus(status: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'completed':
      return 'Concluído';
    case 'confirmed':
      return 'Confirmado';
    case 'scheduled':
      return 'Agendado';
    case 'cancelled':
      return 'Cancelado';
    case 'blocked':
      return 'Bloqueado';
    default:
      return status || 'Agendado';
  }
}

function parseJsonObjectSafe(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  return {};
}

function isMissingDateColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || (msg.includes('date') && msg.includes('does not exist'));
}

export function extractAppointmentLocalDateAndTime(
  row: { date?: string | null; start_time?: string | null; end_time?: string | null },
  fallbackDateStr: string,
  timezone = 'America/Sao_Paulo'
): { dateStr: string; startTime: string; endTime: string } {
  const rawDate = row?.date ? String(row.date).trim().slice(0, 10) : '';
  const rawStart = String(row?.start_time || '').trim();
  const rawEnd = String(row?.end_time || '').trim();

  const parseClock = (val: string): { date?: string; time: string } => {
    if (!val) return { time: '' };
    if (/^\d{2}:\d{2}(?::\d{2})?$/.test(val)) {
      return { time: val.slice(0, 5) };
    }
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) {
      const local = getLocalDateAndMinutes(timezone, new Date(ms));
      return { date: local.dateStr, time: minutesToHhMm(local.totalMinutes) };
    }
    return { time: val.slice(0, 5) };
  };

  const parsedStart = parseClock(rawStart);
  const parsedEnd = parseClock(rawEnd);

  return {
    dateStr: rawDate || parsedStart.date || fallbackDateStr,
    startTime: parsedStart.time,
    endTime: parsedEnd.time
  };
}

const defaultSupabaseInternalDataProvider: InternalBotDataProvider = {
  async getDayAgenda({ organizationId, dateStr, timezone = 'America/Sao_Paulo' }) {
    if (!isBackendSupabaseConfigured()) return [];

    let apptRes = await supabaseAdmin
      .from('appointments')
      .select('*')
      .eq('barbershop_id', organizationId)
      .eq('date', dateStr)
      .order('start_time', { ascending: true });

    if (apptRes.error && isMissingDateColumnError(apptRes.error)) {
      const prevDay = addDaysToIsoDate(dateStr, -1);
      const nextDay = addDaysToIsoDate(dateStr, 2);
      apptRes = await supabaseAdmin
        .from('appointments')
        .select('*')
        .eq('barbershop_id', organizationId)
        .gte('start_time', `${prevDay}T00:00:00Z`)
        .lt('start_time', `${nextDay}T00:00:00Z`)
        .order('start_time', { ascending: true });
    }

    const [svcRes, barberRes] = await Promise.all([
      supabaseAdmin
        .from('services')
        .select('id, name, price, duration_minutes')
        .eq('barbershop_id', organizationId),
      supabaseAdmin
        .from('barbers')
        .select('id, name')
        .eq('barbershop_id', organizationId)
    ]);

    if (apptRes.error) throw apptRes.error;
    const rawRows = Array.isArray(apptRes.data) ? apptRes.data : [];
    const rows = rawRows.filter((r: any) => {
      const resolved = extractAppointmentLocalDateAndTime(r, dateStr, timezone);
      return resolved.dateStr === dateStr;
    });

    const clientIds = Array.from(
      new Set(rows.map((r: any) => (r?.client_id ? String(r.client_id) : '')).filter(Boolean))
    );
    const clientMap = new Map<string, { name: string; phone: string }>();
    if (clientIds.length > 0) {
      const { data: clientsData } = await supabaseAdmin
        .from('clients')
        .select('id, name, phone')
        .eq('barbershop_id', organizationId)
        .in('id', clientIds);
      for (const c of clientsData || []) {
        if (c?.id) {
          clientMap.set(String(c.id), {
            name: String((c as any).name || '').trim() || 'Cliente',
            phone: String((c as any).phone || '').trim()
          });
        }
      }
    }

    const svcMap = new Map<string, { name: string; price: number; durationMinutes: number }>();
    for (const s of svcRes.data || []) {
      if (s?.id) {
        svcMap.set(String(s.id), {
          name: String((s as any).name || '').trim() || 'Atendimento',
          price: Number((s as any).price || 0),
          durationMinutes: Math.max(15, Number((s as any).duration_minutes || 30))
        });
      }
    }

    const barberMap = new Map<string, string>();
    for (const b of barberRes.data || []) {
      if (b?.id) barberMap.set(String(b.id), String((b as any).name || '').trim() || 'Equipe');
    }

    return rows
      .map((r: any) => {
        const svc = r?.service_id ? svcMap.get(String(r.service_id)) : null;
        const client = r?.client_id ? clientMap.get(String(r.client_id)) : null;
        const barberName = r?.barber_id ? barberMap.get(String(r.barber_id)) || 'Equipe' : 'Equipe';
        const resolved = extractAppointmentLocalDateAndTime(r, dateStr, timezone);
        let endTime = resolved.endTime;
        if (!endTime && resolved.startTime && svc?.durationMinutes) {
          const startMin = parseHhMmToMinutesSafe(resolved.startTime, -1);
          if (startMin >= 0) endTime = minutesToHhMm(startMin + svc.durationMinutes);
        }
        return {
          id: String(r.id),
          dateStr: resolved.dateStr,
          startTime: resolved.startTime,
          endTime,
          status: String(r.status || 'scheduled'),
          professionalName: barberName,
          serviceName: svc?.name || 'Atendimento',
          servicePrice: svc?.price || 0,
          clientName: client?.name || String(r?.customer_name || '').trim() || 'Cliente',
          clientPhone: client?.phone || String(r?.customer_phone || '').trim() || ''
        };
      })
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  },

  async getPeriodSummary({ organizationId, startDateStr, endDateStr, timezone }) {
    if (!isBackendSupabaseConfigured()) {
      return {
        startDateStr,
        endDateStr,
        totalAppointments: 0,
        completedOrConfirmedCount: 0,
        scheduledCount: 0,
        cancelledCount: 0,
        serviceRevenue: 0,
        totalCommissions: 0,
        totalExpenses: 0,
        totalDraws: 0,
        netProfit: 0,
        deliveryOrdersCount: 0,
        deliveryRevenue: 0,
        storeOrdersCount: 0,
        storeRevenue: 0,
        appointmentsByBarber: []
      };
    }

    let apptRes = await supabaseAdmin
      .from('appointments')
      .select('*')
      .eq('barbershop_id', organizationId)
      .gte('date', startDateStr)
      .lte('date', endDateStr);

    if (apptRes.error && isMissingDateColumnError(apptRes.error)) {
      const prevDay = addDaysToIsoDate(startDateStr, -1);
      const nextDay = addDaysToIsoDate(endDateStr, 2);
      apptRes = await supabaseAdmin
        .from('appointments')
        .select('*')
        .eq('barbershop_id', organizationId)
        .gte('start_time', `${prevDay}T00:00:00Z`)
        .lt('start_time', `${nextDay}T00:00:00Z`);
    }

    const [svcRes, barberRes, expRes, settingsRes] = await Promise.all([
      supabaseAdmin
        .from('services')
        .select('id, name, price')
        .eq('barbershop_id', organizationId),
      supabaseAdmin
        .from('barbers')
        .select('*')
        .eq('barbershop_id', organizationId),
      supabaseAdmin
        .from('finances')
        .select('amount, category, type, date')
        .eq('barbershop_id', organizationId)
        .eq('type', 'expense')
        .gte('date', startDateStr)
        .lte('date', endDateStr),
      supabaseAdmin
        .from('shop_settings')
        .select('config')
        .eq('barbershop_id', organizationId)
        .maybeSingle()
    ]);

    if (apptRes.error) throw apptRes.error;

    const allAppointments = (Array.isArray(apptRes.data) ? apptRes.data : []).filter((r: any) => {
      const resolved = extractAppointmentLocalDateAndTime(r, startDateStr, timezone);
      return resolved.dateStr >= startDateStr && resolved.dateStr <= endDateStr;
    });
    const allServices = Array.isArray(svcRes.data) ? svcRes.data : [];
    const allBarbers = Array.isArray(barberRes.data) ? barberRes.data : [];
    const allExpenses = Array.isArray(expRes.data) ? expRes.data : [];

    const barberIds = allBarbers.map((b: any) => String(b.id));
    const barbersMetaMap = await cloudNicheDb.getBarbersMetadataMap(barberIds).catch(() => ({} as Record<string, any>));
    const enrichedBarbers = allBarbers.map((b: any) => ({
      id: String(b.id),
      name: String(b.name || 'Profissional'),
      commission_percentage: barbersMetaMap[b.id]?.commission_percentage ?? b.commission_percentage ?? 50
    }));

    const svcMap = new Map<string, number>();
    for (const s of allServices) {
      if (s?.id) svcMap.set(String(s.id), Number((s as any).price || 0));
    }

    let completedOrConfirmedCount = 0;
    let scheduledCount = 0;
    let cancelledCount = 0;
    let serviceRevenue = 0;
    let totalCommissions = 0;

    for (const app of allAppointments) {
      const st = String((app as any).status || '').toLowerCase();
      if (st === 'cancelled') {
        cancelledCount += 1;
        continue;
      }
      if (st === 'scheduled' || st === 'pending') {
        scheduledCount += 1;
        continue;
      }
      if (st === 'completed' || st === 'confirmed') {
        completedOrConfirmedCount += 1;
        const price = app.service_id ? svcMap.get(String(app.service_id)) || 0 : 0;
        serviceRevenue += price;
        const barber = enrichedBarbers.find((b) => b.id === String(app.barber_id));
        const rate = barber ? Number(barber.commission_percentage || 50) : 50;
        totalCommissions += (price * rate) / 100;
      }
    }

    let totalExpenses = 0;
    let totalDraws = 0;
    for (const exp of allExpenses) {
      const amt = Number((exp as any).amount || 0);
      totalExpenses += amt;
      if (String((exp as any).category || '').toLowerCase() === 'draw') {
        totalDraws += amt;
      }
    }

    const appointmentsByBarber = enrichedBarbers
      .map((barber) => {
        const barberApps = allAppointments.filter(
          (app: any) =>
            String(app.barber_id) === barber.id &&
            (app.status === 'completed' || app.status === 'confirmed')
        );
        const rev = barberApps.reduce(
          (acc: number, app: any) => acc + (app.service_id ? svcMap.get(String(app.service_id)) || 0 : 0),
          0
        );
        return {
          name: barber.name,
          count: barberApps.length,
          revenue: rev
        };
      })
      .filter((b) => b.count > 0 || b.revenue > 0)
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count);

    let deliveryOrdersCount = 0;
    let deliveryRevenue = 0;
    let storeOrdersCount = 0;
    let storeRevenue = 0;

    try {
      const rawConfig = settingsRes.data ? parseJsonObjectSafe((settingsRes.data as any).config) : {};
      const menuData = getDigitalMenuFromConfig(rawConfig, null);
      const storeData = getVirtualStoreFromConfig(rawConfig, null);

      for (const ord of menuData.orders || []) {
        if (!ord || ord.status === 'cancelled') continue;
        const createdMs = Date.parse(ord.createdAt);
        if (!Number.isFinite(createdMs)) continue;
        const localDate = getLocalDateAndMinutes(timezone, new Date(createdMs)).dateStr;
        if (localDate >= startDateStr && localDate <= endDateStr) {
          deliveryOrdersCount += 1;
          deliveryRevenue += Number(ord.totalAmount || 0);
        }
      }

      for (const ord of storeData.orders || []) {
        if (!ord || ord.status === 'cancelled') continue;
        const createdMs = Date.parse(ord.createdAt);
        if (!Number.isFinite(createdMs)) continue;
        const localDate = getLocalDateAndMinutes(timezone, new Date(createdMs)).dateStr;
        if (localDate >= startDateStr && localDate <= endDateStr) {
          storeOrdersCount += 1;
          storeRevenue += Number(ord.totalAmount || 0);
        }
      }
    } catch {
      // Never fail period summary if optional storefront config is malformed
    }

    const netProfit = serviceRevenue - totalCommissions - (totalExpenses - totalDraws);

    return {
      startDateStr,
      endDateStr,
      totalAppointments: allAppointments.length,
      completedOrConfirmedCount,
      scheduledCount,
      cancelledCount,
      serviceRevenue,
      totalCommissions,
      totalExpenses,
      totalDraws,
      netProfit,
      deliveryOrdersCount,
      deliveryRevenue,
      storeOrdersCount,
      storeRevenue,
      appointmentsByBarber
    };
  }
};

function getInternalDataProvider(): InternalBotDataProvider {
  return testInternalDataProviderOverride || defaultSupabaseInternalDataProvider;
}

export function readActiveInternalBookingSession(
  contact: CommContact,
  conversationId: string,
  now: Date = new Date()
): InternalBookingSession | null {
  const meta =
    contact.metadata_json && typeof contact.metadata_json === 'object'
      ? (contact.metadata_json as Record<string, unknown>)
      : null;
  if (!meta) return null;
  const sessionsMap =
    meta.internal_booking_sessions && typeof meta.internal_booking_sessions === 'object'
      ? (meta.internal_booking_sessions as Record<string, unknown>)
      : null;
  if (!sessionsMap) return null;
  const raw = sessionsMap[conversationId];
  if (!raw || typeof raw !== 'object') return null;

  const session = raw as InternalBookingSession;
  if (session.version !== 1 || !session.step) return null;
  const expiresMs = session.expiresAt ? Date.parse(session.expiresAt) : NaN;
  if (!Number.isFinite(expiresMs) || expiresMs <= now.getTime()) return null;
  return session;
}

export function withUpdatedInternalBookingSession(
  contact: CommContact,
  conversationId: string,
  nextSession: InternalBookingSession | null
): Record<string, unknown> {
  const baseMeta =
    contact.metadata_json && typeof contact.metadata_json === 'object'
      ? { ...(contact.metadata_json as Record<string, unknown>) }
      : {};
  const existing =
    baseMeta.internal_booking_sessions && typeof baseMeta.internal_booking_sessions === 'object'
      ? { ...(baseMeta.internal_booking_sessions as Record<string, unknown>) }
      : {};

  if (nextSession) {
    existing[conversationId] = nextSession;
  } else {
    delete existing[conversationId];
  }
  baseMeta.internal_booking_sessions = existing;
  return baseMeta;
}

function normalizeTextBasic(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFullFourDigitYearDates(raw: string): string {
  return String(raw || '').replace(/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}\b/g, ' ');
}

function hasShortDateWithoutYear(raw: string): boolean {
  const withoutFull = stripFullFourDigitYearDates(raw);
  return /\b\d{1,2}[\/\-]\d{1,2}\b/.test(withoutFull);
}

function hasTwoDigitYearDate(raw: string): boolean {
  const withoutFull = stripFullFourDigitYearDates(raw);
  return /\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2}\b/.test(withoutFull);
}

/**
 * Strict date parser for internal commands (DD/MM/AAAA required for typed dates).
 */
export function parseInternalSingleDate(
  rawArg: string,
  todayStr: string
):
  | { ok: true; dateStr: string; label: string; message?: string }
  | { ok: false; dateStr?: string; label?: string; message: string } {
  const trimmed = String(rawArg || '').trim();
  const norm = normalizeTextBasic(trimmed);

  if (!norm || norm === 'hoje' || norm === 'dia') {
    return { ok: true, dateStr: todayStr, label: `Hoje (${formatBrDate(todayStr)})` };
  }
  if (norm === 'amanha') {
    const d = addDaysToIsoDate(todayStr, 1);
    return { ok: true, dateStr: d, label: `Amanhã (${formatBrDate(d)})` };
  }
  if (norm === 'ontem') {
    const d = addDaysToIsoDate(todayStr, -1);
    return { ok: true, dateStr: d, label: `Ontem (${formatBrDate(d)})` };
  }

  if (hasShortDateWithoutYear(trimmed) || hasTwoDigitYearDate(trimmed)) {
    return {
      ok: false,
      message:
        '⚠️ Informe a data completa com *4 dígitos no ano* no formato *DD/MM/AAAA* (ex.: `/agenda 15/12/2026`) para evitar erro de ano.'
    };
  }

  const parsed = parseTypedDateToIso(trimmed, todayStr);
  if (!parsed) {
    return {
      ok: false,
      message:
        '⚠️ Data não reconhecida. Use *hoje*, *amanha* ou o formato *DD/MM/AAAA* (ex.: `/agenda 15/12/2026`).'
    };
  }

  return { ok: true, dateStr: parsed, label: formatBrDate(parsed) };
}

function daysBetweenIsoDates(startStr: string, endStr: string): number {
  const s = Date.parse(`${startStr}T12:00:00Z`);
  const e = Date.parse(`${endStr}T12:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 9999;
  return Math.round((e - s) / 86_400_000);
}

function getCurrentMonthRange(todayStr: string): { startDateStr: string; endDateStr: string } {
  const y = Number(todayStr.slice(0, 4));
  const m = Number(todayStr.slice(5, 7));
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    startDateStr: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`,
    endDateStr: `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  };
}

function getCurrentWeekRange(todayStr: string): { startDateStr: string; endDateStr: string } {
  const dt = new Date(`${todayStr}T12:00:00Z`);
  const day = dt.getUTCDay(); // 0=Sun, 1=Mon ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const startDateStr = addDaysToIsoDate(todayStr, diffToMonday);
  const endDateStr = addDaysToIsoDate(startDateStr, 6);
  return { startDateStr, endDateStr };
}

/**
 * Strict period parser for `/resultado`:
 * - hoje / dia
 * - ontem
 * - semana
 * - mes (or empty -> current month)
 * - DD/MM/AAAA
 * - DD/MM/AAAA a DD/MM/AAAA (or ate / -)
 */
export function parseInternalPeriodInput(
  rawArg: string,
  todayStr: string
):
  | { ok: true; startDateStr: string; endDateStr: string; periodTitle: string; message?: string }
  | { ok: false; startDateStr?: string; endDateStr?: string; periodTitle?: string; message: string } {
  const trimmed = String(rawArg || '').trim();
  const norm = normalizeTextBasic(trimmed);

  if (!norm || norm === 'mes' || norm === 'do mes') {
    const { startDateStr, endDateStr } = getCurrentMonthRange(todayStr);
    return {
      ok: true,
      startDateStr,
      endDateStr,
      periodTitle: `Mês Atual (${formatBrDate(startDateStr)} a ${formatBrDate(endDateStr)})`
    };
  }
  if (norm === 'hoje' || norm === 'dia' || norm === 'do dia') {
    return {
      ok: true,
      startDateStr: todayStr,
      endDateStr: todayStr,
      periodTitle: `Hoje (${formatBrDate(todayStr)})`
    };
  }
  if (norm === 'ontem') {
    const y = addDaysToIsoDate(todayStr, -1);
    return {
      ok: true,
      startDateStr: y,
      endDateStr: y,
      periodTitle: `Ontem (${formatBrDate(y)})`
    };
  }
  if (norm === 'semana' || norm === 'da semana') {
    const { startDateStr, endDateStr } = getCurrentWeekRange(todayStr);
    return {
      ok: true,
      startDateStr,
      endDateStr,
      periodTitle: `Semana Atual (${formatBrDate(startDateStr)} a ${formatBrDate(endDateStr)})`
    };
  }

  if (hasShortDateWithoutYear(trimmed) || hasTwoDigitYearDate(trimmed)) {
    return {
      ok: false,
      message:
        '⚠️ Informe a data completa com *4 dígitos no ano* (*DD/MM/AAAA*) para evitar puxar resultados do ano errado.\n' +
        'Exemplos:\n' +
        '• `/resultado 03/12/2026`\n' +
        '• `/resultado 01/12/2026 a 31/12/2026`'
    };
  }

  // Extract two full DD/MM/AAAA dates (e.g. "01/12/2026 a 15/12/2026" or "01/12/2026 - 15/12/2026")
  const fullDates = Array.from(trimmed.matchAll(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/g)).map(
    (m) => m[1]
  );

  if (fullDates.length >= 2) {
    const startIso = parseTypedDateToIso(fullDates[0], todayStr);
    const endIso = parseTypedDateToIso(fullDates[1], todayStr);
    if (!startIso || !endIso) {
      return {
        ok: false,
        message:
          '⚠️ Uma das datas informadas é inválida. Verifique e use *DD/MM/AAAA* (ex.: `/resultado 01/12/2026 a 31/12/2026`).'
      };
    }
    if (startIso > endIso) {
      return {
        ok: false,
        message:
          `⚠️ A data inicial (*${formatBrDate(startIso)}*) não pode ser maior que a data final (*${formatBrDate(endIso)}*).`
      };
    }
    if (daysBetweenIsoDates(startIso, endIso) > MAX_PERIOD_SPAN_DAYS) {
      return {
        ok: false,
        message: `⚠️ O período máximo por consulta é de ${MAX_PERIOD_SPAN_DAYS} dias.`
      };
    }
    return {
      ok: true,
      startDateStr: startIso,
      endDateStr: endIso,
      periodTitle: `Período ${formatBrDate(startIso)} a ${formatBrDate(endIso)}`
    };
  }

  if (fullDates.length === 1) {
    const singleIso = parseTypedDateToIso(fullDates[0], todayStr);
    if (!singleIso) {
      return {
        ok: false,
        message:
          '⚠️ Data inválida. Use o formato *DD/MM/AAAA* (ex.: `/resultado 03/12/2026`).'
      };
    }
    return {
      ok: true,
      startDateStr: singleIso,
      endDateStr: singleIso,
      periodTitle: `Dia ${formatBrDate(singleIso)}`
    };
  }

  return {
    ok: false,
    message:
      '⚠️ Não entendi o período. Use:\n' +
      '• `/resultado hoje`\n' +
      '• `/resultado semana`\n' +
      '• `/resultado mes`\n' +
      '• `/resultado 03/12/2026`\n' +
      '• `/resultado 01/12/2026 a 31/12/2026`'
  };
}

export type ParsedInternalCommand =
  | { kind: 'help' }
  | { kind: 'results'; rawArg: string }
  | { kind: 'agenda'; rawArg: string }
  | { kind: 'book' }
  | { kind: 'cancel' }
  | { kind: 'unknown_slash'; rawCommand: string };

/**
 * Parses internal company commands.
 * - In `self_chat`, ONLY messages starting with `/` are treated as internal commands (unless continuing an active internal booking session).
 * - In `authorized_number`, `/` commands always match, AND explicit prefixes (`resultado...`, `agenda...`, `agendar cliente`, `ajuda`) also match.
 */
export function parseInternalCommand(
  rawBody: string,
  mode: 'self_chat' | 'authorized_number'
): ParsedInternalCommand | null {
  const trimmed = String(rawBody || '').trim();
  if (!trimmed) return null;

  const startsWithSlash = trimmed.startsWith('/');
  if (mode === 'self_chat' && !startsWithSlash) {
    return null;
  }

  const withoutSlash = startsWithSlash ? trimmed.slice(1).trim() : trimmed;
  const norm = normalizeTextBasic(withoutSlash);

  if (startsWithSlash && !norm) {
    return { kind: 'help' };
  }

  // Help / menu
  if (
    norm === 'ajuda' ||
    norm === 'comandos' ||
    norm === 'help' ||
    (startsWithSlash && norm === 'menu')
  ) {
    return { kind: 'help' };
  }

  if (startsWithSlash && (norm === 'cancelar' || norm === 'sair')) {
    return { kind: 'cancel' };
  }

  // Results command
  const resMatch = withoutSlash.match(
    /^(?:resultados?|faturamento|resumo|vendas|caixa)\b\s*(.*)$/i
  );
  if (resMatch) {
    let arg = String(resMatch[1] || '').trim();
    arg = arg.replace(/^(?:do|de|da|dos|das|para|no|na|em)\s+/i, '').trim();
    return { kind: 'results', rawArg: arg };
  }

  // Agenda command
  const agendaMatch = withoutSlash.match(
    /^(?:agenda|agendamentos?|horarios?|horários?)\b\s*(.*)$/i
  );
  if (agendaMatch) {
    let arg = String(agendaMatch[1] || '').trim();
    arg = arg.replace(/^(?:para|de|do|da|dos|das|no|na|em)\s+/i, '').trim();
    return { kind: 'agenda', rawArg: arg };
  }

  // Booking command
  if (
    norm === 'agendar' ||
    norm === 'novo agendamento' ||
    norm === 'agendar cliente' ||
    norm === 'agendar horario' ||
    norm === 'marcar cliente' ||
    (startsWithSlash && /^agendar\b/.test(norm))
  ) {
    return { kind: 'book' };
  }

  if (startsWithSlash) {
    return { kind: 'unknown_slash', rawCommand: trimmed.split(/\s+/)[0] };
  }

  return null;
}

function buildInternalHelpMessage(
  businessName: string,
  access: ResolvedInternalCallerAccess
): string {
  const lines: string[] = [
    `🛠️ *Modo Empresa — ${businessName}*`,
    `👤 Acesso: *${access.callerName}* (${access.role === 'manager' ? 'Gestor/Dono' : 'Equipe'})`,
    '',
    '*Comandos disponíveis:*'
  ];

  if (access.role === 'manager') {
    lines.push(
      '📊 *Resultados financeiros e atendimentos:*',
      '• `/resultado hoje`',
      '• `/resultado semana`',
      '• `/resultado mes`',
      '• `/resultado DD/MM/AAAA` _(ex.: /resultado 03/12/2026)_',
      '• `/resultado DD/MM/AAAA a DD/MM/AAAA` _(ex.: /resultado 01/12/2026 a 31/12/2026)_',
      ''
    );
  }

  lines.push(
    '📅 *Consultar agenda com clientes e telefones:*',
    '• `/agenda hoje`',
    '• `/agenda amanha`',
    '• `/agenda DD/MM/AAAA` _(ex.: /agenda 15/12/2026)_',
    '',
    '➕ *Criar agendamento para um cliente:*',
    '• `/agendar` _(escolhe profissional, serviço, data DD/MM/AAAA, horário, nome e telefone do cliente)_',
    '',
    '_Dica: use sempre datas completas no padrão DD/MM/AAAA para evitar erro de ano._'
  );

  return lines.join('\n').trim();
}

function formatDayAgendaReply(params: {
  businessName: string;
  dateStr: string;
  dateLabel: string;
  entries: InternalAgendaEntry[];
}): string {
  const wdFull = WEEKDAY_PT_FULL_MAP[getWeekdayKeyForIsoDate(params.dateStr)] || '';
  const headerDate = `${formatBrDate(params.dateStr)}${wdFull ? ` (${wdFull})` : ''}`;

  const activeEntries = params.entries.filter((e) => e.status !== 'cancelled');
  const cancelledCount = params.entries.length - activeEntries.length;

  const lines: string[] = [
    `📅 *Agenda — ${params.businessName}*`,
    `🗓️ *Data:* ${headerDate}`,
    `📌 *Atendimentos ativos:* ${activeEntries.length}${cancelledCount > 0 ? ` (${cancelledCount} cancelado(s))` : ''}`,
    ''
  ];

  if (activeEntries.length === 0) {
    lines.push('Nenhum agendamento encontrado para esta data.');
  } else {
    for (const item of activeEntries.slice(0, 40)) {
      const timeRange = item.endTime ? `${item.startTime}–${item.endTime}` : item.startTime;
      const statusBadge = translateAppointmentStatus(item.status);
      const phoneLabel = formatBrPhoneDisplay(item.clientPhone);
      lines.push(
        `⏰ *${timeRange}* · ${item.serviceName} (${statusBadge})`,
        `   👤 ${item.clientName} · 📱 ${phoneLabel}`,
        `   💈 ${item.professionalName}`
      );
    }
    if (activeEntries.length > 40) {
      lines.push('', `...e mais ${activeEntries.length - 40} agendamento(s) no painel.`);
    }
  }

  lines.push('', '_Para outra data use `/agenda DD/MM/AAAA` (ex.: /agenda 15/12/2026)._');
  return lines.join('\n').trim().slice(0, 4096);
}

function formatPeriodSummaryReply(params: {
  businessName: string;
  periodTitle: string;
  summary: InternalPeriodSummary;
}): string {
  const { summary } = params;
  const lines: string[] = [
    `📊 *Resultados — ${params.businessName}*`,
    `🗓️ *Período:* ${params.periodTitle}`,
    '',
    `💵 *Faturamento (serviços):* ${formatBrl(summary.serviceRevenue)}`,
    `🤝 *Comissões:* ${formatBrl(summary.totalCommissions)}`,
    `💸 *Despesas:* ${formatBrl(summary.totalExpenses - summary.totalDraws)}${summary.totalDraws > 0 ? ` (Retiradas: ${formatBrl(summary.totalDraws)})` : ''}`,
    `✅ *Saldo líquido estimado:* ${formatBrl(summary.netProfit)}`,
    '',
    `📅 *Agendamentos no período:* ${summary.totalAppointments}`,
    `• Concluídos/Confirmados: ${summary.completedOrConfirmedCount}`,
    `• Agendados (pendentes): ${summary.scheduledCount}`,
    `• Cancelados: ${summary.cancelledCount}`
  ];

  if (summary.deliveryOrdersCount > 0) {
    lines.push(
      '',
      `🛵 *Cardápio / Delivery:* ${summary.deliveryOrdersCount} pedido(s) · ${formatBrl(summary.deliveryRevenue)}`
    );
  }
  if (summary.storeOrdersCount > 0) {
    lines.push(
      `🛍️ *Loja Virtual:* ${summary.storeOrdersCount} pedido(s) · ${formatBrl(summary.storeRevenue)}`
    );
  }

  if (summary.appointmentsByBarber.length > 0) {
    lines.push('', '*Por profissional:*');
    for (const b of summary.appointmentsByBarber.slice(0, 8)) {
      lines.push(`• ${b.name}: ${b.count} atend. · ${formatBrl(b.revenue)}`);
    }
  }

  lines.push('', '_Para outro período: `/resultado DD/MM/AAAA a DD/MM/AAAA`_');
  return lines.join('\n').trim().slice(0, 4096);
}

function buildExpiresAt(now: Date): string {
  return new Date(now.getTime() + INTERNAL_SESSION_TTL_MS).toISOString();
}

function stripNumericDecorators(raw: string): string {
  return String(raw || '').replace(/[\uFE0F\u20E3]/g, '').trim();
}

function parseNumericChoice(raw: string, maxOptions: number): number | null {
  const clean = stripNumericDecorators(raw);
  const match = clean.match(/^(?:op(?:cao|ção)?|num(?:ero|érico)?)?\s*(\d{1,2})\s*[.)\-]?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num < 1 || num > maxOptions) return null;
  return num;
}

function matchByNameOrNumber<T extends { name: string }>(raw: string, options: T[]): T | null {
  const num = parseNumericChoice(raw, options.length);
  if (num !== null) return options[num - 1] || null;
  const normInput = normalizeTextBasic(raw);
  if (!normInput || normInput.length < 2) return null;
  const exact = options.find((opt) => normalizeTextBasic(opt.name) === normInput);
  if (exact) return exact;
  const partial = options.filter((opt) => normalizeTextBasic(opt.name).includes(normInput));
  return partial.length === 1 ? partial[0] : null;
}

function formatInternalBookingProfessionalsPrompt(params: {
  businessName: string;
  profTermLower: string;
  options: Array<{ id: string; name: string }>;
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) lines.push(params.prefixNotice, '');
  lines.push(`➕ *Novo Agendamento (Modo Empresa) — ${params.businessName}*`, '');
  lines.push(`1/6 · Escolha o(a) *${params.profTermLower}* pelo número:`);
  params.options.forEach((p, idx) => lines.push(`*${idx + 1}.* ${p.name}`));
  lines.push('', '_Responda *0* ou *cancelar* para sair._');
  return lines.join('\n').trim();
}

function formatInternalBookingServicesPrompt(params: {
  professionalName: string;
  serviceTermLower: string;
  options: Array<{ id: string; name: string; durationMinutes: number; price: number }>;
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) lines.push(params.prefixNotice, '');
  lines.push(`✅ Profissional: *${params.professionalName}*`, '');
  lines.push(`2/6 · Escolha o *${params.serviceTermLower}* pelo número:`);
  params.options.forEach((s, idx) =>
    lines.push(`*${idx + 1}.* ${s.name} — ${formatBrl(s.price)} (${s.durationMinutes} min)`)
  );
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function formatInternalBookingDatesPrompt(params: {
  professionalName: string;
  serviceName: string;
  durationMinutes: number;
  price: number;
  dateOptions: BotBookingDateOption[];
  prefixNotice?: string;
}): string {
  const lines: string[] = [];
  if (params.prefixNotice) lines.push(params.prefixNotice, '');
  lines.push(
    `✅ Profissional: *${params.professionalName}*`,
    `✅ Serviço: *${params.serviceName}* (${params.durationMinutes} min — ${formatBrl(params.price)})`,
    ''
  );
  if (params.dateOptions.length > 0) {
    lines.push('3/6 · Escolha a *data* pelo número (ou digite *DD/MM/AAAA*, ex.: *15/12/2026*):');
    params.dateOptions.forEach((d, idx) =>
      lines.push(`*${idx + 1}.* ${d.label} (${d.slotsCount} horário(s) livre(s))`)
    );
  } else {
    lines.push(
      'Não há horários livres nos próximos dias.',
      'Digite outra data no formato *DD/MM/AAAA* (ex.: *15/12/2026*) ou *0* para voltar.'
    );
  }
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function formatInternalBookingTimesPrompt(params: {
  professionalName: string;
  serviceName: string;
  dateStr: string;
  timeOptions: string[];
  prefixNotice?: string;
}): string {
  const wdFull = WEEKDAY_PT_FULL_MAP[getWeekdayKeyForIsoDate(params.dateStr)] || '';
  const lines: string[] = [];
  if (params.prefixNotice) lines.push(params.prefixNotice, '');
  lines.push(
    `✅ Profissional: *${params.professionalName}*`,
    `✅ Serviço: *${params.serviceName}*`,
    `✅ Data: *${formatBrDate(params.dateStr)}${wdFull ? ` (${wdFull})` : ''}*`,
    ''
  );
  lines.push('4/6 · Todos os horários livres no dia (responda o número ou *HH:MM*):');
  params.timeOptions.slice(0, 30).forEach((slot, idx) => lines.push(`*${idx + 1}.* ${slot}`));
  if (params.timeOptions.length > 30) {
    lines.push(`_...mais horários disponíveis após ${params.timeOptions[29]}; pode digitar HH:MM._`);
  }
  lines.push('', '_Responda *0* para voltar ou *cancelar*._');
  return lines.join('\n').trim();
}

function formatInternalBookingConfirmPrompt(params: {
  businessName: string;
  session: InternalBookingSession;
  endTime: string;
  prefixNotice?: string;
}): string {
  const s = params.session;
  const wdFull = s.selectedDateStr ? WEEKDAY_PT_FULL_MAP[getWeekdayKeyForIsoDate(s.selectedDateStr)] || '' : '';
  const lines: string[] = [];
  if (params.prefixNotice) lines.push(params.prefixNotice, '');
  lines.push(
    `📋 *Confirme os dados do agendamento — ${params.businessName}*`,
    '',
    `👤 *Cliente:* ${s.clientName}`,
    `📱 *Telefone:* ${formatBrPhoneDisplay(s.clientPhoneE164)}`,
    `💈 *Profissional:* ${s.selectedProfessionalName}`,
    `✨ *Serviço:* ${s.selectedServiceName} (${s.selectedServiceDurationMinutes || 30} min — ${formatBrl(Number(s.selectedServicePrice || 0))})`,
    `📅 *Data:* ${formatBrDate(s.selectedDateStr || '')}${wdFull ? ` (${wdFull})` : ''}`,
    `⏰ *Horário:* ${s.selectedTime} às ${params.endTime}`,
    '',
    '*1.* Confirmar e criar agendamento',
    '*0.* Voltar e corrigir telefone',
    '*cancelar* · Cancelar operação'
  );
  return lines.join('\n').trim();
}

export interface InternalCommandTurnResult {
  handled: boolean;
  replyBody?: string;
  nextSession: InternalBookingSession | null;
  auditAction?: string;
  auditStatus?: 'success' | 'denied';
  auditDetails?: Record<string, unknown>;
}

async function advanceInternalBookingSession(params: {
  rawBody: string;
  startNew: boolean;
  activeSession: InternalBookingSession | null;
  context: BookingOrgData;
  timezone: string;
  now: Date;
}): Promise<InternalCommandTurnResult> {
  const { context, timezone, now } = params;
  const rawBody = String(params.rawBody || '').trim();
  const segmentPreset = getSegment(context.segment);
  const profTermLower = segmentPreset.terms.professional.toLowerCase();
  const serviceTermLower = segmentPreset.terms.service.toLowerCase();

  const buildProfessionalOptions = (): Array<{ id: string; name: string }> => {
    if (context.professionals.length > 0) {
      return context.professionals.slice(0, 20).map((p, idx) => ({
        id: p.id || `prof-${idx + 1}`,
        name: p.name
      }));
    }
    return [{ id: 'prof-default-1', name: 'Equipe disponível' }];
  };

  const buildServiceOptions = () =>
    context.services.slice(0, 20).map((s, idx) => ({
      id: s.id || `sug-svc-${idx + 1}`,
      name: s.name,
      durationMinutes: Math.max(15, Number(s.durationMinutes || 30)),
      price: Number(s.price || 0)
    }));

  if (!params.activeSession && params.startNew) {
    if (context.services.length === 0) {
      return {
        handled: true,
        nextSession: null,
        replyBody: `Ainda não há ${segmentPreset.terms.servicePlural.toLowerCase()} ativos cadastrados para agendar.`
      };
    }
    const profOptions = buildProfessionalOptions();
    return {
      handled: true,
      nextSession: {
        version: 1,
        step: 'select_professional',
        professionalOptions: profOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatInternalBookingProfessionalsPrompt({
        businessName: context.businessName,
        profTermLower,
        options: profOptions
      })
    };
  }

  const session = params.activeSession;
  if (!session) return { handled: false, nextSession: null };

  const norm = normalizeTextBasic(rawBody.replace(/^\//, ''));
  if (norm === 'cancelar' || norm === 'sair') {
    return {
      handled: true,
      nextSession: null,
      replyBody: 'Agendamento interno cancelado. Envie `/ajuda` para ver os comandos disponíveis.'
    };
  }

  const isBack = stripNumericDecorators(rawBody) === '0' || norm === 'voltar' || norm === 'anterior';
  if (isBack) {
    if (session.step === 'select_professional') {
      return {
        handled: true,
        nextSession: null,
        replyBody: 'Agendamento interno cancelado. Envie `/ajuda` para ver os comandos.'
      };
    }
    if (session.step === 'select_service') {
      const profOptions = session.professionalOptions || buildProfessionalOptions();
      return {
        handled: true,
        nextSession: {
          version: 1,
          step: 'select_professional',
          professionalOptions: profOptions,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatInternalBookingProfessionalsPrompt({
          businessName: context.businessName,
          profTermLower,
          options: profOptions
        })
      };
    }
    if (session.step === 'select_date') {
      const svcOptions = session.serviceOptions || buildServiceOptions();
      return {
        handled: true,
        nextSession: {
          ...session,
          step: 'select_service',
          serviceOptions: svcOptions,
          dateOptions: undefined,
          selectedDateStr: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatInternalBookingServicesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceTermLower,
          options: svcOptions
        })
      };
    }
    if (session.step === 'select_time') {
      const dateOptions = await findAvailableDates({
        organizationId: context.organizationId,
        barberId: session.selectedProfessionalId || 'prof-default-1',
        serviceDurationMinutes: Math.max(15, Number(session.selectedServiceDurationMinutes || 30)),
        openingHours: context.openingHours,
        timezone,
        now
      });
      return {
        handled: true,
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
        replyBody: formatInternalBookingDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          durationMinutes: Number(session.selectedServiceDurationMinutes || 30),
          price: Number(session.selectedServicePrice || 0),
          dateOptions
        })
      };
    }
    if (session.step === 'enter_client_name') {
      const slots = session.timeOptions || [];
      return {
        handled: true,
        nextSession: {
          ...session,
          step: 'select_time',
          selectedTime: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: formatInternalBookingTimesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          dateStr: session.selectedDateStr || '',
          timeOptions: slots
        })
      };
    }
    if (session.step === 'enter_client_phone') {
      return {
        handled: true,
        nextSession: {
          ...session,
          step: 'enter_client_name',
          clientName: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: '5/6 · Digite novamente o *nome completo do cliente*:'
      };
    }
    if (session.step === 'confirm') {
      return {
        handled: true,
        nextSession: {
          ...session,
          step: 'enter_client_phone',
          clientPhoneE164: undefined,
          updatedAt: now.toISOString(),
          expiresAt: buildExpiresAt(now)
        },
        replyBody: '6/6 · Digite novamente o *WhatsApp/telefone com DDD do cliente* (ex.: 11999998888):'
      };
    }
  }

  if (session.step === 'select_professional') {
    const profOptions = session.professionalOptions || buildProfessionalOptions();
    const chosen = matchByNameOrNumber(rawBody, profOptions);
    if (!chosen) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingProfessionalsPrompt({
          businessName: context.businessName,
          profTermLower,
          options: profOptions,
          prefixNotice: `⚠️ Escolha um número válido da lista:`
        })
      };
    }
    const svcOptions = buildServiceOptions();
    return {
      handled: true,
      nextSession: {
        ...session,
        step: 'select_service',
        professionalOptions: profOptions,
        selectedProfessionalId: chosen.id,
        selectedProfessionalName: chosen.name,
        serviceOptions: svcOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatInternalBookingServicesPrompt({
        professionalName: chosen.name,
        serviceTermLower,
        options: svcOptions
      })
    };
  }

  if (session.step === 'select_service') {
    const svcOptions = session.serviceOptions || buildServiceOptions();
    const chosen = matchByNameOrNumber(rawBody, svcOptions);
    if (!chosen) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingServicesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceTermLower,
          options: svcOptions,
          prefixNotice: '⚠️ Opção inválida. Responda com o número do serviço:'
        })
      };
    }
    const dateOptions = await findAvailableDates({
      organizationId: context.organizationId,
      barberId: session.selectedProfessionalId || 'prof-default-1',
      serviceDurationMinutes: chosen.durationMinutes,
      openingHours: context.openingHours,
      timezone,
      now
    });
    return {
      handled: true,
      nextSession: {
        ...session,
        step: 'select_date',
        serviceOptions: svcOptions,
        selectedServiceId: chosen.id,
        selectedServiceName: chosen.name,
        selectedServiceDurationMinutes: chosen.durationMinutes,
        selectedServicePrice: chosen.price,
        dateOptions,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatInternalBookingDatesPrompt({
        professionalName: session.selectedProfessionalName || 'Equipe',
        serviceName: chosen.name,
        durationMinutes: chosen.durationMinutes,
        price: chosen.price,
        dateOptions
      })
    };
  }

  if (session.step === 'select_date') {
    const dateOptions = session.dateOptions || [];
    const localNow = getLocalDateAndMinutes(timezone, now);
    const numChoice = parseNumericChoice(rawBody, dateOptions.length);

    let chosenDateStr: string | null = null;
    if (numChoice !== null && dateOptions[numChoice - 1]) {
      chosenDateStr = dateOptions[numChoice - 1].dateStr;
    } else {
      if (hasShortDateWithoutYear(rawBody) || hasTwoDigitYearDate(rawBody)) {
        return {
          handled: true,
          nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
          replyBody: formatInternalBookingDatesPrompt({
            professionalName: session.selectedProfessionalName || 'Equipe',
            serviceName: session.selectedServiceName || 'Atendimento',
            durationMinutes: Number(session.selectedServiceDurationMinutes || 30),
            price: Number(session.selectedServicePrice || 0),
            dateOptions,
            prefixNotice:
              '⚠️ Para evitar erro de ano, digite a data completa no formato *DD/MM/AAAA* (ex.: *15/12/2026*) ou escolha um número:'
          })
        };
      }
      chosenDateStr = parseTypedDateToIso(rawBody, localNow.dateStr);
    }

    if (!chosenDateStr || chosenDateStr < localNow.dateStr) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          durationMinutes: Number(session.selectedServiceDurationMinutes || 30),
          price: Number(session.selectedServicePrice || 0),
          dateOptions,
          prefixNotice: !chosenDateStr
            ? '⚠️ Data inválida. Escolha o número ou digite *DD/MM/AAAA* (ex.: *15/12/2026*):'
            : '⚠️ Essa data já passou. Escolha uma data futura (*DD/MM/AAAA*):'
        })
      };
    }

    const slots = await getAvailableSlotsForDay({
      organizationId: context.organizationId,
      barberId: session.selectedProfessionalId || 'prof-default-1',
      serviceDurationMinutes: Math.max(15, Number(session.selectedServiceDurationMinutes || 30)),
      dateStr: chosenDateStr,
      openingHours: context.openingHours,
      timezone,
      now
    });

    if (slots.length === 0) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingDatesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          durationMinutes: Number(session.selectedServiceDurationMinutes || 30),
          price: Number(session.selectedServicePrice || 0),
          dateOptions,
          prefixNotice: `⚠️ Não há horários livres em ${formatBrDate(chosenDateStr)}. Escolha outra data (*DD/MM/AAAA*):`
        })
      };
    }

    return {
      handled: true,
      nextSession: {
        ...session,
        step: 'select_time',
        selectedDateStr: chosenDateStr,
        timeOptions: slots,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody: formatInternalBookingTimesPrompt({
        professionalName: session.selectedProfessionalName || 'Equipe',
        serviceName: session.selectedServiceName || 'Atendimento',
        dateStr: chosenDateStr,
        timeOptions: slots
      })
    };
  }

  if (session.step === 'select_time') {
    const timeOptions = session.timeOptions || [];
    const numChoice = parseNumericChoice(rawBody, Math.min(30, timeOptions.length));
    let chosenTime: string | null = null;
    if (numChoice !== null && timeOptions[numChoice - 1]) {
      chosenTime = timeOptions[numChoice - 1];
    } else {
      const typed = parseTypedTime(rawBody);
      if (typed && timeOptions.includes(typed)) chosenTime = typed;
    }

    if (!chosenTime) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingTimesPrompt({
          professionalName: session.selectedProfessionalName || 'Equipe',
          serviceName: session.selectedServiceName || 'Atendimento',
          dateStr: session.selectedDateStr || '',
          timeOptions,
          prefixNotice: '⚠️ Horário inválido ou indisponível. Digite o número ou *HH:MM* da lista:'
        })
      };
    }

    return {
      handled: true,
      nextSession: {
        ...session,
        step: 'enter_client_name',
        selectedTime: chosenTime,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody:
        `⏰ Horário escolhido: *${chosenTime}* em *${formatBrDate(session.selectedDateStr || '')}*\n\n` +
        `5/6 · Digite o *nome completo do cliente* para este agendamento:`
    };
  }

  if (session.step === 'enter_client_name') {
    const cleanName = rawBody.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 120);
    if (!isUsableContactName(cleanName)) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: '⚠️ Informe um nome válido para o cliente (ex.: *João Pedro Silva*):'
      };
    }

    return {
      handled: true,
      nextSession: {
        ...session,
        step: 'enter_client_phone',
        clientName: cleanName,
        updatedAt: now.toISOString(),
        expiresAt: buildExpiresAt(now)
      },
      replyBody:
        `👤 Cliente: *${cleanName}*\n\n` +
        `6/6 · Agora digite o *WhatsApp/telefone com DDD do cliente* (ex.: *11999998888*):`
    };
  }

  if (session.step === 'enter_client_phone') {
    const phoneE164 = normalizePhoneE164(rawBody);
    if (!phoneE164 || phoneE164.length < 10) {
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody:
          '⚠️ Telefone inválido. Digite apenas DDD + número do cliente (ex.: *11999998888*):'
      };
    }

    const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
    const startMin = parseHhMmToMinutesSafe(session.selectedTime || '', 0);
    const endTime = minutesToHhMm(startMin + duration);
    const nextSession: InternalBookingSession = {
      ...session,
      step: 'confirm',
      clientPhoneE164: phoneE164,
      updatedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now)
    };

    return {
      handled: true,
      nextSession,
      replyBody: formatInternalBookingConfirmPrompt({
        businessName: context.businessName,
        session: nextSession,
        endTime
      })
    };
  }

  if (session.step === 'confirm') {
    const choice = stripNumericDecorators(rawBody);
    const normConfirm = normalizeTextBasic(choice);
    if (choice !== '1' && normConfirm !== 'sim' && normConfirm !== 'confirmar') {
      const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
      const startMin = parseHhMmToMinutesSafe(session.selectedTime || '', 0);
      const endTime = minutesToHhMm(startMin + duration);
      return {
        handled: true,
        nextSession: { ...session, updatedAt: now.toISOString(), expiresAt: buildExpiresAt(now) },
        replyBody: formatInternalBookingConfirmPrompt({
          businessName: context.businessName,
          session,
          endTime,
          prefixNotice: '⚠️ Responda *1* (ou *confirmar*) para salvar, *0* para voltar ou *cancelar*:'
        })
      };
    }

    const duration = Math.max(15, Number(session.selectedServiceDurationMinutes || 30));
    const startMin = parseHhMmToMinutesSafe(session.selectedTime || '', -1);
    if (startMin < 0 || !session.selectedDateStr || !session.clientName || !session.clientPhoneE164) {
      return {
        handled: true,
        nextSession: null,
        replyBody: '⚠️ Sessão de agendamento incompleta. Envie `/agendar` para começar novamente.'
      };
    }
    const endTime = minutesToHhMm(startMin + duration);
    const createRes = await getBookingProvider().createAppointment({
      organizationId: context.organizationId,
      barberId: session.selectedProfessionalId || 'prof-default-1',
      barberName: session.selectedProfessionalName || 'Equipe',
      serviceId: session.selectedServiceId ?? null,
      serviceName: session.selectedServiceName || 'Atendimento',
      serviceDurationMinutes: duration,
      clientName: session.clientName,
      clientPhoneE164: session.clientPhoneE164,
      dateStr: session.selectedDateStr,
      startTime: session.selectedTime || '',
      endTime
    });

    if (!createRes.ok) {
      return {
        handled: true,
        nextSession: null,
        replyBody: `❌ Não foi possível salvar o agendamento: ${createRes.errorMessage || 'tente novamente com /agendar'}.`
      };
    }

    const wdFull = WEEKDAY_PT_FULL_MAP[getWeekdayKeyForIsoDate(session.selectedDateStr)] || '';
    return {
      handled: true,
      nextSession: null,
      auditAction: 'comm.bot.internal_appointment_created',
      auditStatus: 'success',
      auditDetails: {
        appointment_id: createRes.appointmentId || null,
        date: session.selectedDateStr,
        start_time: session.selectedTime,
        end_time: endTime
      },
      replyBody: [
        `✅ *Agendamento criado pelo Modo Empresa!*`,
        '',
        `👤 *Cliente:* ${session.clientName}`,
        `📱 *Telefone:* ${formatBrPhoneDisplay(session.clientPhoneE164)}`,
        `💈 *Profissional:* ${session.selectedProfessionalName}`,
        `✨ *Serviço:* ${session.selectedServiceName} (${duration} min — ${formatBrl(Number(session.selectedServicePrice || 0))})`,
        `📅 *Data:* ${formatBrDate(session.selectedDateStr)}${wdFull ? ` (${wdFull})` : ''}`,
        `⏰ *Horário:* ${session.selectedTime} às ${endTime}`
      ].join('\n')
    };
  }

  return { handled: false, nextSession: null };
}

export async function handleInternalBotTurn(params: {
  rawBody: string;
  access: ResolvedInternalCallerAccess;
  activeSession: InternalBookingSession | null;
  context: BookingOrgData;
  timezone: string;
  now?: Date;
}): Promise<InternalCommandTurnResult> {
  const now = params.now || new Date();
  const { rawBody, access, activeSession, context, timezone } = params;
  const localNow = getLocalDateAndMinutes(timezone, now);

  const parsedCmd = parseInternalCommand(rawBody, access.mode);

  // Explicit slash command ALWAYS takes precedence (canceling any prior wizard if switching commands)
  if (parsedCmd && (rawBody.trim().startsWith('/') || !activeSession)) {
    switch (parsedCmd.kind) {
      case 'cancel': {
        return {
          handled: true,
          nextSession: null,
          replyBody: 'Operação cancelada. Envie `/ajuda` para ver os comandos do Modo Empresa.'
        };
      }

      case 'help': {
        return {
          handled: true,
          nextSession: null,
          auditAction: 'comm.bot.internal_help',
          auditStatus: 'success',
          replyBody: buildInternalHelpMessage(context.businessName, access)
        };
      }

      case 'results': {
        if (access.role !== 'manager') {
          return {
            handled: true,
            nextSession: null,
            auditAction: 'comm.bot.internal_results_denied',
            auditStatus: 'denied',
            auditDetails: { role: access.role, mode: access.mode },
            replyBody:
              '🔒 O comando */resultado* é restrito aos números cadastrados como *Gestor/Dono* no painel.\n' +
              'Você pode usar `/agenda hoje` ou `/agendar`.'
          };
        }

        const period = parseInternalPeriodInput(parsedCmd.rawArg, localNow.dateStr);
        if (!period.ok) {
          return {
            handled: true,
            nextSession: null,
            replyBody: period.message
          };
        }

        const summary = await getInternalDataProvider().getPeriodSummary({
          organizationId: context.organizationId,
          startDateStr: period.startDateStr,
          endDateStr: period.endDateStr,
          timezone
        });

        return {
          handled: true,
          nextSession: null,
          auditAction: 'comm.bot.internal_results_queried',
          auditStatus: 'success',
          auditDetails: {
            mode: access.mode,
            start_date: period.startDateStr,
            end_date: period.endDateStr
          },
          replyBody: formatPeriodSummaryReply({
            businessName: context.businessName,
            periodTitle: period.periodTitle,
            summary
          })
        };
      }

      case 'agenda': {
        const target = parseInternalSingleDate(parsedCmd.rawArg, localNow.dateStr);
        if (!target.ok) {
          return {
            handled: true,
            nextSession: null,
            replyBody: target.message
          };
        }

        const entries = await getInternalDataProvider().getDayAgenda({
          organizationId: context.organizationId,
          dateStr: target.dateStr,
          timezone
        });

        return {
          handled: true,
          nextSession: null,
          auditAction: 'comm.bot.internal_agenda_queried',
          auditStatus: 'success',
          auditDetails: {
            mode: access.mode,
            date: target.dateStr,
            entries_count: entries.length
          },
          replyBody: formatDayAgendaReply({
            businessName: context.businessName,
            dateStr: target.dateStr,
            dateLabel: target.label,
            entries
          })
        };
      }

      case 'book': {
        return advanceInternalBookingSession({
          rawBody,
          startNew: true,
          activeSession: null,
          context,
          timezone,
          now
        });
      }

      case 'unknown_slash': {
        return {
          handled: true,
          nextSession: activeSession,
          replyBody:
            `⚠️ Comando *${parsedCmd.rawCommand}* não reconhecido.\n\n` +
            buildInternalHelpMessage(context.businessName, access)
        };
      }
    }
  }

  // Continue active internal booking wizard if present
  if (activeSession) {
    return advanceInternalBookingSession({
      rawBody,
      startNew: false,
      activeSession,
      context,
      timezone,
      now
    });
  }

  return { handled: false, nextSession: null };
}

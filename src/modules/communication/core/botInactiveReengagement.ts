import crypto from 'crypto';
import { getSegment } from '../../../lib/segments.js';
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
  CommConversation,
  CommEvent,
  CommProvider,
  CommSettings
} from '../types.js';
import { isWithinQuietHours } from './botEngine.js';
import { masterProspectingService } from './masterProspectingService.js';
import { normalizePhoneE164 } from './providerCatalog.js';

export const INACTIVE_DISPATCH_INTERVAL_MS = 60_000;
export const INACTIVE_REENGAGEMENT_SOURCE = 'inactive_campaign';
export const INACTIVE_REENGAGEMENT_EVENT_TYPE = 'inactive_client.reengagement';
export const DEFAULT_INACTIVE_COOLDOWN_DAYS = 30;
const META_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface InactivePreprogrammedTemplate {
  id: string;
  label: string;
  title: string;
  introTemplate: string;
}

export const INACTIVE_PREPROGRAMMED_TEMPLATES: InactivePreprogrammedTemplate[] = [
  {
    id: 'saudade',
    label: 'Saudades de você',
    title: 'Estamos sentindo sua falta',
    introTemplate:
      'Olá, {{firstName}}! 😊 Tudo bem? Aqui é da *{{businessName}}*. Já faz {{daysText}} desde o seu último atendimento{{barberNote}} e *estamos sentindo sua falta* por aqui!'
  },
  {
    id: 'agenda_aberta',
    label: 'Agenda aberta',
    title: 'Agenda aberta para novo horário',
    introTemplate:
      'Oi, {{firstName}}! ✨ Passando para avisar que nossa *agenda está aberta* em *{{businessName}}*! Vamos agendar um horário para renovar seu {{serviceLower}} esta semana?'
  },
  {
    id: 'tempo_para_voce',
    label: 'Momento de cuidado',
    title: 'Reserve um tempo para você',
    introTemplate:
      '{{firstName}}, faz um tempinho que você não aparece por aqui! 💫 {{barberInvite}} com alguns horários especiais em *{{businessName}}* esperando por você.'
  },
  {
    id: 'retorno_programado',
    label: 'Retorno programado',
    title: 'Hora de manter em dia',
    introTemplate:
      'Oi, {{firstName}}! 👋 Notamos que já passaram {{daysText}} do seu último {{serviceLower}} na *{{businessName}}*. Não deixe para depois — já liberamos novas opções de horário!'
  },
  {
    id: 'convite_especial',
    label: 'Convite flexível',
    title: 'Horários disponíveis na semana',
    introTemplate:
      'Olá, {{firstName}}! 🌟 Em *{{businessName}}* preparamos a semana com horários pensados para você voltar a cuidar do seu {{serviceLower}} com toda tranquilidade.'
  }
];

export interface InactiveWhatsAppConfig {
  enabled: boolean;
  templateMode: 'rotate' | 'custom';
  selectedTemplateIds: string[];
  customIntroMessage: string;
  cooldownDays: number;
  updatedAt: string | null;
}

export function normalizeInactiveWhatsAppConfig(
  raw: unknown
): InactiveWhatsAppConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const validIds = new Set(INACTIVE_PREPROGRAMMED_TEMPLATES.map((t) => t.id));
  const rawSelected = Array.isArray(obj.selectedTemplateIds)
    ? obj.selectedTemplateIds.map((id) => String(id || '').trim()).filter((id) => validIds.has(id))
    : [];

  const cooldownRaw = Number(obj.cooldownDays);
  const cooldownDays =
    Number.isFinite(cooldownRaw) && cooldownRaw >= 1 && cooldownRaw <= 180
      ? Math.floor(cooldownRaw)
      : DEFAULT_INACTIVE_COOLDOWN_DAYS;

  return {
    enabled: Boolean(obj.enabled),
    templateMode: obj.templateMode === 'custom' ? 'custom' : 'rotate',
    selectedTemplateIds:
      rawSelected.length > 0 ? rawSelected : INACTIVE_PREPROGRAMMED_TEMPLATES.map((t) => t.id),
    customIntroMessage:
      typeof obj.customIntroMessage === 'string'
        ? obj.customIntroMessage.slice(0, 1200)
        : '',
    cooldownDays,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null
  };
}

export interface InactiveClientCandidate {
  id: string;
  name: string;
  phone: string;
  lastDate: string;
  lastBarberName?: string | null;
}

export interface BuildInactiveMessageParams {
  clientName: string;
  businessName: string;
  segment?: string | null;
  lastBarberName?: string | null;
  lastDate?: string | null;
  bookingUrl?: string | null;
  templateId?: string | null;
  customIntroMessage?: string | null;
  now?: Date;
}

function computeDaysSinceLastDate(lastDate: string | null | undefined, now: Date): number | null {
  const clean = String(lastDate || '').trim();
  if (!clean) return null;
  const parsed = Date.parse(clean.length === 10 ? `${clean}T12:00:00Z` : clean);
  if (!Number.isFinite(parsed)) return null;
  const diffDays = Math.floor((now.getTime() - parsed) / (24 * 60 * 60 * 1000));
  return diffDays >= 0 ? diffDays : 0;
}

function interpolateTemplateVars(
  template: string,
  vars: Record<string, string>
): string {
  let out = String(template || '');
  out = out.replace(/\(cliente\)/gi, vars.firstName);
  for (const [k, v] of Object.entries(vars)) {
    out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'gi'), v);
  }
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Builds a reactivation message using one of the varied pre-programmed templates
 * (or custom intro) AND ALWAYS appends interactive numbered booking options
 * ("não mande mensagem unica, sempre envie as opções para agendamento junto a mensagem").
 */
export function buildInactiveClientBookingMessage(
  params: BuildInactiveMessageParams
): { body: string; templateId: string; templateLabel: string } {
  const now = params.now || new Date();
  const segmentPreset = getSegment(params.segment);
  const serviceLower = segmentPreset.terms.service.toLowerCase();
  const servicePluralLower = segmentPreset.terms.servicePlural.toLowerCase();
  const businessName = String(params.businessName || 'nosso estabelecimento').trim();

  const rawName = String(params.clientName || '').trim();
  const firstName = rawName ? rawName.split(/\s+/)[0] : 'Cliente';
  const cleanBarber = String(params.lastBarberName || '').trim();
  const hasRealBarber =
    Boolean(cleanBarber) &&
    cleanBarber.toLowerCase() !== 'profissional' &&
    cleanBarber.toLowerCase() !== 'equipe';

  const daysAgo = computeDaysSinceLastDate(params.lastDate, now);
  const daysText =
    daysAgo !== null && daysAgo >= 2 ? `${daysAgo} dias` : 'algum tempo';

  const barberNote = hasRealBarber ? ` com *${cleanBarber}*` : '';
  const barberInvite = hasRealBarber
    ? `*${cleanBarber}* e nossa equipe estão`
    : 'Nossa equipe está';

  const chosenTemplate =
    INACTIVE_PREPROGRAMMED_TEMPLATES.find((t) => t.id === params.templateId) ||
    INACTIVE_PREPROGRAMMED_TEMPLATES[0];

  const customIntro = String(params.customIntroMessage || '').trim();
  const rawIntro = customIntro || chosenTemplate.introTemplate;

  const intro = interpolateTemplateVars(rawIntro, {
    firstName,
    clientName: rawName || 'Cliente',
    businessName,
    serviceLower,
    servicePluralLower,
    barberName: hasRealBarber ? cleanBarber : 'nossa equipe',
    barberNote,
    barberInvite,
    daysText
  });

  // Always bundle interactive numbered booking options with every inactive client message
  const hasBookingOptionsAlready =
    /1️⃣|1\.\s*agendar/i.test(intro) && /responda com o n[uú]mero/i.test(intro);

  const lines: string[] = [intro];
  if (!hasBookingOptionsAlready) {
    lines.push(
      '',
      'Como prefere continuar? Responda com o número da opção:',
      '1️⃣ Agendar horário agora (automático por aqui)',
      `2️⃣ Ver ${servicePluralLower} e valores`,
      '3️⃣ Horário de funcionamento e endereço',
      '4️⃣ Falar com um atendente'
    );
  }
  if (params.bookingUrl) {
    lines.push('', `🔗 Ou agende online direto: ${params.bookingUrl}`);
  }
  lines.push('', '_Para não receber mensagens automáticas, responda SAIR._');

  return {
    body: lines.join('\n').trim().slice(0, 4096),
    templateId: customIntro ? 'custom' : chosenTemplate.id,
    templateLabel: customIntro ? 'Personalizada' : chosenTemplate.label
  };
}

function isWithinMeta24h(lastInboundAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const parsedMs = Date.parse(lastInboundAt);
  if (!Number.isFinite(parsedMs)) return false;
  const elapsedMs = nowMs - parsedMs;
  return elapsedMs >= -60_000 && elapsedMs < META_24H_WINDOW_MS;
}

function maxIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b || null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs >= aMs ? b : a;
}

function selectInactiveDispatchChannel(
  channels: CommChannelRecord[],
  settings: CommSettings
): CommChannelRecord | null {
  const connected = channels.filter((c) => c.status === 'connected');
  if (connected.length === 0) return null;

  const evo = connected.find((c) => c.provider === 'evolution' && resolveChannelEvolutionCredentials(c).ok);
  if (evo) return evo;

  if (settings.official_module_enabled) {
    const meta = connected.find(
      (c) => c.provider === 'meta_cloud' && resolveMetaChannelCredentials(c).ok
    );
    if (meta) return meta;
  }

  return null;
}

async function getDefaultSettings(organizationId: string): Promise<CommSettings> {
  const found = await commRepository.getSettings(organizationId);
  if (found) return found;
  const nowStr = new Date().toISOString();
  return {
    organization_id: organizationId,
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
    created_at: nowStr,
    updated_at: nowStr
  };
}

async function writeInactiveAudit(params: {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status?: 'success' | 'denied' | 'failed';
  details?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  const log: CommAuditLog = {
    id: crypto.randomUUID(),
    organization_id: params.organizationId,
    actor_user_id: params.actorUserId ?? null,
    actor_role: params.actorRole || 'automation',
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId,
    status: params.status || 'success',
    details_json: params.details || {},
    ip: params.ip || null,
    created_at: new Date().toISOString()
  };
  await commRepository.insertAuditLog(log);
}

function isInactiveEvent(ev: CommEvent): boolean {
  return (
    ev.source === INACTIVE_REENGAGEMENT_SOURCE &&
    ev.event_type === INACTIVE_REENGAGEMENT_EVENT_TYPE
  );
}

function getLastInactiveSentMs(events: CommEvent[]): number | null {
  let maxMs: number | null = null;
  for (const ev of events) {
    if (!isInactiveEvent(ev) || ev.status !== 'processed') continue;
    const rawTs = ev.processed_at || ev.updated_at || ev.created_at;
    const parsed = rawTs ? Date.parse(rawTs) : NaN;
    if (Number.isFinite(parsed) && (maxMs === null || parsed > maxMs)) {
      maxMs = parsed;
    }
  }
  return maxMs;
}

export interface EnqueueInactiveBatchResult {
  ok: boolean;
  reason?: string;
  queuedCount: number;
  skippedCount: number;
  skippedReasons: Record<string, number>;
  dispatchedFirst: boolean;
  firstDispatchError?: string | null;
  pendingCount: number;
  nextEligibleAt: string | null;
  intervalMs: number;
}

export async function enqueueInactiveClientsReengagement(params: {
  organizationId: string;
  businessName: string;
  shopSlug?: string | null;
  segment?: string | null;
  clients: InactiveClientCandidate[];
  config?: InactiveWhatsAppConfig;
  actorUserId?: string | null;
  actorRole?: string | null;
  bypassCooldown?: boolean;
  dispatchFirstImmediately?: boolean;
  ignoreQuietHours?: boolean;
  ip?: string | null;
  now?: Date;
}): Promise<EnqueueInactiveBatchResult> {
  if (await masterProspectingService.isOrganizationDedicatedToProspecting(params.organizationId)) {
    return {
      ok: false,
      reason: 'DEDICATED_TO_B2B_PROSPECTING',
      queuedCount: 0,
      skippedCount: params.clients.length,
      skippedReasons: { DEDICATED_TO_B2B_PROSPECTING: params.clients.length },
      dispatchedFirst: false,
      pendingCount: 0,
      nextEligibleAt: null,
      intervalMs: INACTIVE_DISPATCH_INTERVAL_MS
    };
  }

  const now = params.now || new Date();
  const nowMs = now.getTime();
  const settings = await getDefaultSettings(params.organizationId);
  const channels = await commRepository.listChannels(params.organizationId);
  const channel = selectInactiveDispatchChannel(channels, settings);

  if (!channel) {
    return {
      ok: false,
      reason: 'NO_CONNECTED_CHANNEL',
      queuedCount: 0,
      skippedCount: params.clients.length,
      skippedReasons: { NO_CONNECTED_CHANNEL: params.clients.length },
      dispatchedFirst: false,
      pendingCount: 0,
      nextEligibleAt: null,
      intervalMs: INACTIVE_DISPATCH_INTERVAL_MS
    };
  }

  const cfg = params.config || normalizeInactiveWhatsAppConfig(null);
  const cooldownMs = Math.max(1, cfg.cooldownDays) * 24 * 60 * 60 * 1000;
  const existingEvents = await commRepository.listEvents(params.organizationId, 300);
  const inactiveEvents = existingEvents.filter(isInactiveEvent);

  const pendingPhones = new Set<string>();
  const recentSentByPhone = new Map<string, number>();

  for (const ev of inactiveEvents) {
    const pJson = (ev.payload_json || {}) as Record<string, any>;
    const phone = normalizePhoneE164(String(pJson.phoneE164 || ''));
    if (!phone) continue;
    if (ev.status === 'pending' || ev.status === 'processing') {
      pendingPhones.add(phone);
    } else if (ev.status === 'processed') {
      const sentMs = Date.parse(ev.processed_at || ev.updated_at || ev.created_at);
      if (Number.isFinite(sentMs)) {
        const prev = recentSentByPhone.get(phone) || 0;
        if (sentMs > prev) recentSentByPhone.set(phone, sentMs);
      }
    }
  }

  // Last pending or sent schedule anchor so new items always maintain >= 60s spacing
  let nextSlotMs = nowMs;
  const lastSentMs = getLastInactiveSentMs(inactiveEvents);
  if (lastSentMs !== null && lastSentMs + INACTIVE_DISPATCH_INTERVAL_MS > nextSlotMs) {
    nextSlotMs = lastSentMs + INACTIVE_DISPATCH_INTERVAL_MS;
  }
  for (const ev of inactiveEvents) {
    if (ev.status === 'pending' || ev.status === 'processing') {
      const schedMs = Date.parse(ev.next_retry_at || ev.created_at);
      if (Number.isFinite(schedMs) && schedMs + INACTIVE_DISPATCH_INTERVAL_MS > nextSlotMs) {
        nextSlotMs = schedMs + INACTIVE_DISPATCH_INTERVAL_MS;
      }
    }
  }

  const publicBase = resolvePublicWebhookBaseUrl();
  const cleanSlug = params.shopSlug ? String(params.shopSlug).trim().toLowerCase() : null;
  const bookingUrl =
    publicBase && cleanSlug ? `${publicBase.replace(/\/+$/, '')}/b/${encodeURIComponent(cleanSlug)}` : null;

  const activeTemplateIds =
    cfg.selectedTemplateIds.length > 0
      ? cfg.selectedTemplateIds
      : INACTIVE_PREPROGRAMMED_TEMPLATES.map((t) => t.id);

  // Rotate starting template offset based on how many were previously sent
  const processedHistoryCount = inactiveEvents.filter((e) => e.status === 'processed').length;
  const batchId = `batch_${nowMs}_${crypto.randomUUID().slice(0, 8)}`;

  const seenInBatch = new Set<string>();
  const skippedReasons: Record<string, number> = {};
  const addSkip = (reason: string) => {
    skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
  };

  let queuedCount = 0;
  let skippedCount = 0;

  for (const client of params.clients) {
    const phoneE164 = normalizePhoneE164(client.phone);
    if (!phoneE164) {
      skippedCount += 1;
      addSkip('INVALID_PHONE');
      continue;
    }
    if (seenInBatch.has(phoneE164)) {
      skippedCount += 1;
      addSkip('DUPLICATE_IN_BATCH');
      continue;
    }
    seenInBatch.add(phoneE164);

    if (channel.phone_e164 && channel.phone_e164 === phoneE164) {
      skippedCount += 1;
      addSkip('SELF_LOOP_PREVENTED');
      continue;
    }
    if (pendingPhones.has(phoneE164)) {
      skippedCount += 1;
      addSkip('ALREADY_QUEUED');
      continue;
    }

    if (!params.bypassCooldown) {
      const prevSentMs = recentSentByPhone.get(phoneE164);
      if (prevSentMs && nowMs - prevSentMs < cooldownMs) {
        skippedCount += 1;
        addSkip('RECENTLY_CONTACTED_COOLDOWN');
        continue;
      }
    }

    const [suppression, existingContact] = await Promise.all([
      commRepository.getSuppression(params.organizationId, phoneE164),
      commRepository.getContactByPhone(params.organizationId, phoneE164)
    ]);
    if (
      suppression ||
      existingContact?.suppressed ||
      existingContact?.opt_in_status === 'opted_out'
    ) {
      skippedCount += 1;
      addSkip('CONTACT_OPTED_OUT');
      continue;
    }

    const templateId =
      activeTemplateIds[(processedHistoryCount + queuedCount) % activeTemplateIds.length];

    const built = buildInactiveClientBookingMessage({
      clientName: client.name || 'Cliente',
      businessName: params.businessName,
      segment: params.segment,
      lastBarberName: client.lastBarberName,
      lastDate: client.lastDate,
      bookingUrl,
      templateId,
      customIntroMessage: cfg.templateMode === 'custom' ? cfg.customIntroMessage : null,
      now
    });

    const scheduledForIso = new Date(nextSlotMs).toISOString();
    nextSlotMs += INACTIVE_DISPATCH_INTERVAL_MS;

    const eventRecord: CommEvent = {
      id: crypto.randomUUID(),
      organization_id: params.organizationId,
      event_key: `inactive_reeng:${params.organizationId}:${batchId}:${phoneE164}`,
      direction: 'outbound',
      source: INACTIVE_REENGAGEMENT_SOURCE,
      provider: channel.provider,
      event_type: INACTIVE_REENGAGEMENT_EVENT_TYPE,
      payload_json: {
        batchId,
        clientId: client.id || null,
        clientName: client.name || 'Cliente',
        phoneE164,
        lastDate: client.lastDate || null,
        lastBarberName: client.lastBarberName || null,
        templateId: built.templateId,
        templateLabel: built.templateLabel,
        messageBody: built.body,
        businessName: params.businessName,
        bookingUrl
      },
      status: 'pending',
      attempts: 0,
      max_attempts: 2,
      next_retry_at: scheduledForIso,
      last_error: null,
      processed_at: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString()
    };

    const { created } = await commRepository.recordEventIdempotent(eventRecord);
    if (created) {
      queuedCount += 1;
      pendingPhones.add(phoneE164);
    } else {
      skippedCount += 1;
      addSkip('IDEMPOTENT_DUPLICATE');
    }
  }

  let dispatchedFirst = false;
  let firstDispatchError: string | null = null;
  if (queuedCount > 0 && params.dispatchFirstImmediately !== false) {
    const firstRes = await processNextDueInactiveDispatch({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      ignoreQuietHours: params.ignoreQuietHours,
      ip: params.ip,
      now
    });
    dispatchedFirst = firstRes.dispatched;
    if (!firstRes.dispatched && firstRes.skippedReason && firstRes.skippedReason !== 'SPACING_COOLDOWN_1MIN') {
      firstDispatchError = firstRes.errorMessage || firstRes.skippedReason;
    }
  }

  const state = await getInactiveReengagementQueueState(params.organizationId, now);

  await writeInactiveAudit({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole || 'admin',
    action: 'comm.inactive_reengagement.batch_enqueued',
    resourceType: 'comm_event',
    resourceId: null,
    status: 'success',
    details: {
      batchId,
      queuedCount,
      skippedCount,
      dispatchedFirst,
      pendingCount: state.pendingCount
    },
    ip: params.ip
  });

  return {
    ok: true,
    queuedCount,
    skippedCount,
    skippedReasons,
    dispatchedFirst,
    firstDispatchError,
    pendingCount: state.pendingCount,
    nextEligibleAt: state.nextEligibleAt,
    intervalMs: INACTIVE_DISPATCH_INTERVAL_MS
  };
}

export interface ProcessInactiveDispatchResult {
  dispatched: boolean;
  skippedReason: string | null;
  errorMessage?: string | null;
  eventId?: string;
  clientName?: string;
  phoneE164?: string;
  templateLabel?: string;
  provider?: CommProvider;
  waitMs: number;
  nextEligibleAt: string | null;
  pendingCount: number;
}

/**
 * Dispatches at most ONE pending inactive-client WhatsApp message for an organization,
 * strictly enforcing a minimum 60-second (1 minute) interval after the last sent item.
 */
export async function processNextDueInactiveDispatch(params: {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  ignoreQuietHours?: boolean;
  respectScheduledTime?: boolean;
  ip?: string | null;
  now?: Date;
}): Promise<ProcessInactiveDispatchResult> {
  const now = params.now || new Date();
  const nowMs = now.getTime();
  const events = (await commRepository.listEvents(params.organizationId, 300)).filter(isInactiveEvent);

  const pendingList = events
    .filter((ev) => ev.status === 'pending')
    .sort((a, b) => {
      const aSched = Date.parse(a.next_retry_at || a.created_at) || 0;
      const bSched = Date.parse(b.next_retry_at || b.created_at) || 0;
      return aSched - bSched;
    });

  if (await masterProspectingService.isOrganizationDedicatedToProspecting(params.organizationId)) {
    return {
      dispatched: false,
      skippedReason: 'DEDICATED_TO_B2B_PROSPECTING',
      errorMessage:
        'Perfil selecionado exclusivamente para Prospecção IA; reengajamento de barbearia bloqueado.',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: pendingList.length
    };
  }

  const lastSentMs = getLastInactiveSentMs(events);

  if (pendingList.length === 0) {
    return {
      dispatched: false,
      skippedReason: 'QUEUE_EMPTY',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: 0
    };
  }

  // Strict 1-minute spacing check between consecutive inactive client messages
  if (lastSentMs !== null) {
    const elapsedMs = nowMs - lastSentMs;
    if (elapsedMs < INACTIVE_DISPATCH_INTERVAL_MS) {
      const waitMs = INACTIVE_DISPATCH_INTERVAL_MS - elapsedMs;
      return {
        dispatched: false,
        skippedReason: 'SPACING_COOLDOWN_1MIN',
        waitMs,
        nextEligibleAt: new Date(lastSentMs + INACTIVE_DISPATCH_INTERVAL_MS).toISOString(),
        pendingCount: pendingList.length
      };
    }
  }

  const nextEv = pendingList[0];
  const scheduledMs = Date.parse(nextEv.next_retry_at || nextEv.created_at) || nowMs;
  if (params.respectScheduledTime !== false && scheduledMs - nowMs > 2_000) {
    return {
      dispatched: false,
      skippedReason: 'SCHEDULED_FOR_FUTURE',
      waitMs: scheduledMs - nowMs,
      nextEligibleAt: new Date(scheduledMs).toISOString(),
      pendingCount: pendingList.length
    };
  }

  const settings = await getDefaultSettings(params.organizationId);
  if (
    !params.ignoreQuietHours &&
    settings.quiet_hours_enabled &&
    isWithinQuietHours(
      settings.timezone,
      settings.quiet_hours_start,
      settings.quiet_hours_end,
      now
    )
  ) {
    return {
      dispatched: false,
      skippedReason: 'QUIET_HOURS_ACTIVE',
      errorMessage: `Horário silencioso ativo (${settings.quiet_hours_start}–${settings.quiet_hours_end}).`,
      waitMs: 60_000,
      nextEligibleAt: new Date(nowMs + 60_000).toISOString(),
      pendingCount: pendingList.length
    };
  }

  const channels = await commRepository.listChannels(params.organizationId);
  const channel = selectInactiveDispatchChannel(channels, settings);
  if (!channel) {
    return {
      dispatched: false,
      skippedReason: 'NO_CONNECTED_CHANNEL',
      errorMessage: 'Nenhum canal de WhatsApp conectado na Central de Comunicação.',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: pendingList.length
    };
  }

  const payload = (nextEv.payload_json || {}) as Record<string, any>;
  const phoneE164 = normalizePhoneE164(String(payload.phoneE164 || ''));
  const clientName = String(payload.clientName || 'Cliente').trim() || 'Cliente';
  const body = String(payload.messageBody || '').trim();

  if (!phoneE164 || !body) {
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'cancelled',
      last_error: 'Dados inválidos na fila de reengajamento.',
      updated_at: now.toISOString()
    });
    return {
      dispatched: false,
      skippedReason: 'INVALID_QUEUE_PAYLOAD',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: Math.max(0, pendingList.length - 1)
    };
  }

  if (channel.phone_e164 && channel.phone_e164 === phoneE164) {
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'cancelled',
      last_error: 'SELF_LOOP_PREVENTED',
      updated_at: now.toISOString()
    });
    return {
      dispatched: false,
      skippedReason: 'SELF_LOOP_PREVENTED',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: Math.max(0, pendingList.length - 1)
    };
  }

  const [suppression, existingContact] = await Promise.all([
    commRepository.getSuppression(params.organizationId, phoneE164),
    commRepository.getContactByPhone(params.organizationId, phoneE164)
  ]);

  if (
    suppression ||
    existingContact?.suppressed ||
    existingContact?.opt_in_status === 'opted_out'
  ) {
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'cancelled',
      last_error: 'CONTACT_OPTED_OUT',
      updated_at: now.toISOString()
    });
    await writeInactiveAudit({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || 'automation',
      action: 'comm.inactive_reengagement.skipped',
      resourceType: 'comm_event',
      resourceId: nextEv.id,
      status: 'denied',
      details: {
        clientName,
        phoneE164,
        reason_code: 'CONTACT_OPTED_OUT'
      },
      ip: params.ip
    });
    return {
      dispatched: false,
      skippedReason: 'CONTACT_OPTED_OUT',
      waitMs: 0,
      nextEligibleAt: pendingList.length > 1 ? new Date(nowMs).toISOString() : null,
      pendingCount: Math.max(0, pendingList.length - 1)
    };
  }

  const contactNowIso = now.toISOString();
  const contact = await commRepository.upsertContact({
    id: existingContact?.id || crypto.randomUUID(),
    organization_id: params.organizationId,
    phone_e164: phoneE164,
    name: existingContact?.name || clientName,
    email: existingContact?.email || null,
    client_id: existingContact?.client_id || (payload.clientId ? String(payload.clientId) : null),
    source_product: existingContact?.source_product || 'appointments',
    opt_in_status: existingContact?.opt_in_status || 'unknown',
    consent_source: existingContact?.consent_source || null,
    consent_at: existingContact?.consent_at || null,
    opted_out_at: existingContact?.opted_out_at || null,
    opt_out_reason: existingContact?.opt_out_reason || null,
    suppressed: false,
    suppressed_at: null,
    metadata_json: existingContact?.metadata_json || {},
    created_at: existingContact?.created_at || contactNowIso,
    updated_at: contactNowIso
  });

  let conversation: CommConversation | null = await commRepository.findConversationByChannelAndContact(
    params.organizationId,
    channel.id,
    contact.id
  );
  if (!conversation || conversation.control_state === 'CLOSED') {
    conversation = await commRepository.upsertConversation({
      id: crypto.randomUUID(),
      organization_id: params.organizationId,
      channel_id: channel.id,
      contact_id: contact.id,
      control_state: 'BOT_ACTIVE',
      assigned_user_id: null,
      human_paused_until: null,
      takeover_reason: null,
      source_product: 'appointments',
      last_inbound_at: null,
      last_outbound_at: null,
      last_message_at: null,
      unread_count: 0,
      created_at: contactNowIso,
      updated_at: contactNowIso
    });
  }

  if (channel.provider === 'meta_cloud' && !isWithinMeta24h(conversation.last_inbound_at, nowMs)) {
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'failed',
      attempts: (nextEv.attempts || 0) + 1,
      last_error: 'META_OUTSIDE_24H_WINDOW',
      updated_at: now.toISOString()
    });
    return {
      dispatched: false,
      skippedReason: 'META_OUTSIDE_24H_WINDOW',
      errorMessage:
        'A API oficial da Meta exige conversa aberta nas últimas 24h ou template aprovado. Para envio proativo livre, conecte o canal Evolution.',
      waitMs: 0,
      nextEligibleAt: null,
      pendingCount: Math.max(0, pendingList.length - 1)
    };
  }

  await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
    status: 'processing',
    attempts: (nextEv.attempts || 0) + 1,
    updated_at: now.toISOString()
  });

  const idempotencyKey = `inactive_reeng:${nextEv.id}`.slice(0, 160);
  const { created: reserved, message: reservedMsg } = await commRepository.insertMessageIdempotent({
    id: crypto.randomUUID(),
    organization_id: params.organizationId,
    conversation_id: conversation.id,
    channel_id: channel.id,
    contact_id: contact.id,
    provider: channel.provider,
    external_message_id: null,
    direction: 'outbound',
    message_type: 'text',
    body,
    template_name: null,
    template_category: null,
    status: 'queued',
    error_code: null,
    error_message: null,
    actor_type: 'automation',
    actor_user_id: params.actorUserId ?? null,
    idempotency_key: idempotencyKey,
    metadata_json: {
      inactive_reengagement: true,
      event_id: nextEv.id,
      template_id: payload.templateId || null,
      batch_id: payload.batchId || null,
      dispatch_state: 'in_flight'
    },
    created_at: contactNowIso,
    updated_at: contactNowIso
  });

  if (!reserved) {
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'processed',
      processed_at: contactNowIso,
      updated_at: contactNowIso
    });
    return {
      dispatched: false,
      skippedReason: 'IDEMPOTENT_DUPLICATE',
      waitMs: INACTIVE_DISPATCH_INTERVAL_MS,
      nextEligibleAt:
        pendingList.length > 1
          ? new Date(nowMs + INACTIVE_DISPATCH_INTERVAL_MS).toISOString()
          : null,
      pendingCount: Math.max(0, pendingList.length - 1)
    };
  }

  const adapter = getProviderAdapter(channel.provider);
  let sendRes;
  try {
    sendRes = await adapter.sendText({
      channel,
      toPhoneE164: phoneE164,
      body,
      idempotencyKey
    });
  } catch (err: any) {
    sendRes = {
      ok: false,
      code:
        channel.provider === 'meta_cloud'
          ? 'META_UNEXPECTED_SEND_ERROR'
          : 'EVOLUTION_UNEXPECTED_SEND_ERROR',
      userMessage: String(err?.message || 'Erro ao enviar mensagem para cliente inativo.')
    };
  }

  const finishedDate = params.now || new Date();
  const finishedAt = finishedDate.toISOString();
  const finishedMs = finishedDate.getTime();
  const externalMessageId =
    typeof sendRes.details?.externalMessageId === 'string'
      ? sendRes.details.externalMessageId
      : null;

  const updatedMsg =
    (await commRepository.updateMessage(params.organizationId, reservedMsg.id, {
      external_message_id: externalMessageId,
      status: sendRes.ok ? 'sent' : 'failed',
      error_code: sendRes.ok ? null : sendRes.code,
      error_message: sendRes.ok ? null : sendRes.userMessage,
      metadata_json: {
        inactive_reengagement: true,
        event_id: nextEv.id,
        template_id: payload.templateId || null,
        batch_id: payload.batchId || null,
        dispatch_state: sendRes.ok ? 'sent' : 'failed'
      },
      updated_at: finishedAt
    })) || reservedMsg;

  if (sendRes.ok) {
    // Update subsequent pending event timestamps so they keep >= 60s spacing from actual send time
    await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
      status: 'processed',
      processed_at: finishedAt,
      last_error: null,
      updated_at: finishedAt
    });

    const latestConv =
      (await commRepository.getConversationById(params.organizationId, conversation.id)) ||
      conversation;
    await commRepository.upsertConversation({
      ...latestConv,
      control_state: latestConv.control_state === 'CLOSED' ? 'BOT_ACTIVE' : latestConv.control_state,
      last_outbound_at: maxIso(latestConv.last_outbound_at, finishedAt),
      last_message_at: maxIso(latestConv.last_message_at, finishedAt),
      updated_at: finishedAt
    });

    await writeInactiveAudit({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || 'automation',
      action: 'comm.inactive_reengagement.sent',
      resourceType: 'comm_message',
      resourceId: updatedMsg.id,
      status: 'success',
      details: {
        eventId: nextEv.id,
        clientName,
        phoneE164,
        templateId: payload.templateId || null,
        provider: channel.provider
      },
      ip: params.ip
    });

    const remainingPending = Math.max(0, pendingList.length - 1);
    return {
      dispatched: true,
      skippedReason: null,
      eventId: nextEv.id,
      clientName,
      phoneE164,
      templateLabel: String(payload.templateLabel || ''),
      provider: channel.provider,
      waitMs: remainingPending > 0 ? INACTIVE_DISPATCH_INTERVAL_MS : 0,
      nextEligibleAt:
        remainingPending > 0
          ? new Date(finishedMs + INACTIVE_DISPATCH_INTERVAL_MS).toISOString()
          : null,
      pendingCount: remainingPending
    };
  }

  await commRepository.updateEventStatus(params.organizationId, nextEv.id, {
    status: 'failed',
    last_error: `${sendRes.code}: ${sendRes.userMessage}`.slice(0, 450),
    updated_at: finishedAt
  });

  await writeInactiveAudit({
    organizationId: params.organizationId,
    actorUserId: params.actorUserId,
    actorRole: params.actorRole || 'automation',
    action: 'comm.inactive_reengagement.failed',
    resourceType: 'comm_message',
    resourceId: updatedMsg.id,
    status: 'failed',
    details: {
      eventId: nextEv.id,
      clientName,
      phoneE164,
      result_code: sendRes.code
    },
    ip: params.ip
  });

  const remainingPending = Math.max(0, pendingList.length - 1);
  return {
    dispatched: false,
    skippedReason: sendRes.code || 'SEND_FAILED',
    errorMessage: sendRes.userMessage,
    eventId: nextEv.id,
    clientName,
    phoneE164,
    provider: channel.provider,
    waitMs: remainingPending > 0 ? 5_000 : 0,
    nextEligibleAt: remainingPending > 0 ? new Date(finishedMs + 5_000).toISOString() : null,
    pendingCount: remainingPending
  };
}

export interface InactiveQueueItemView {
  id: string;
  clientName: string;
  phoneE164: string;
  templateId: string | null;
  templateLabel: string | null;
  status: CommEvent['status'];
  scheduledFor: string | null;
  processedAt: string | null;
  lastError: string | null;
}

export interface InactiveQueueStateSummary {
  channelReady: boolean;
  channelProvider: CommProvider | null;
  intervalMs: number;
  pendingCount: number;
  processedCount: number;
  failedCount: number;
  lastSentAt: string | null;
  nextEligibleAt: string | null;
  waitMs: number;
  pendingItems: InactiveQueueItemView[];
  recentItems: InactiveQueueItemView[];
}

export async function getInactiveReengagementQueueState(
  organizationId: string,
  now: Date = new Date()
): Promise<InactiveQueueStateSummary> {
  const nowMs = now.getTime();
  const [settings, channels, allEvents] = await Promise.all([
    getDefaultSettings(organizationId),
    commRepository.listChannels(organizationId),
    commRepository.listEvents(organizationId, 300)
  ]);

  const channel = selectInactiveDispatchChannel(channels, settings);
  const events = allEvents.filter(isInactiveEvent);

  const toView = (ev: CommEvent): InactiveQueueItemView => {
    const p = (ev.payload_json || {}) as Record<string, any>;
    return {
      id: ev.id,
      clientName: String(p.clientName || 'Cliente'),
      phoneE164: String(p.phoneE164 || ''),
      templateId: p.templateId ? String(p.templateId) : null,
      templateLabel: p.templateLabel ? String(p.templateLabel) : null,
      status: ev.status,
      scheduledFor: ev.next_retry_at || ev.created_at,
      processedAt: ev.processed_at || null,
      lastError: ev.last_error || null
    };
  };

  const pendingEvents = events
    .filter((ev) => ev.status === 'pending' || ev.status === 'processing')
    .sort((a, b) => {
      const aMs = Date.parse(a.next_retry_at || a.created_at) || 0;
      const bMs = Date.parse(b.next_retry_at || b.created_at) || 0;
      return aMs - bMs;
    });

  const processedEvents = events.filter((ev) => ev.status === 'processed');
  const failedEvents = events.filter((ev) => ev.status === 'failed');

  const lastSentMs = getLastInactiveSentMs(events);
  const lastSentAt = lastSentMs !== null ? new Date(lastSentMs).toISOString() : null;

  let nextEligibleAt: string | null = null;
  let waitMs = 0;
  if (pendingEvents.length > 0) {
    const firstSchedMs = Date.parse(pendingEvents[0].next_retry_at || pendingEvents[0].created_at) || nowMs;
    const minSpacingMs = lastSentMs !== null ? lastSentMs + INACTIVE_DISPATCH_INTERVAL_MS : nowMs;
    const targetMs = Math.max(nowMs, firstSchedMs, minSpacingMs);
    nextEligibleAt = new Date(targetMs).toISOString();
    waitMs = Math.max(0, targetMs - nowMs);
  }

  const recentEvents = events
    .filter((ev) => ev.status === 'processed' || ev.status === 'failed')
    .sort((a, b) => {
      const aMs = Date.parse(a.processed_at || a.updated_at || a.created_at) || 0;
      const bMs = Date.parse(b.processed_at || b.updated_at || b.created_at) || 0;
      return bMs - aMs;
    })
    .slice(0, 15);

  return {
    channelReady: Boolean(channel),
    channelProvider: channel?.provider || null,
    intervalMs: INACTIVE_DISPATCH_INTERVAL_MS,
    pendingCount: pendingEvents.length,
    processedCount: processedEvents.length,
    failedCount: failedEvents.length,
    lastSentAt,
    nextEligibleAt,
    waitMs,
    pendingItems: pendingEvents.slice(0, 50).map(toView),
    recentItems: recentEvents.map(toView)
  };
}

export async function cancelPendingInactiveReengagement(params: {
  organizationId: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  ip?: string | null;
}): Promise<{ cancelledCount: number }> {
  const events = (await commRepository.listEvents(params.organizationId, 300)).filter(
    (ev) => isInactiveEvent(ev) && ev.status === 'pending'
  );
  const nowIso = new Date().toISOString();
  for (const ev of events) {
    await commRepository.updateEventStatus(params.organizationId, ev.id, {
      status: 'cancelled',
      last_error: 'Cancelado pelo administrador.',
      updated_at: nowIso
    });
  }
  if (events.length > 0) {
    await writeInactiveAudit({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole || 'admin',
      action: 'comm.inactive_reengagement.queue_cancelled',
      resourceType: 'comm_event',
      resourceId: null,
      status: 'success',
      details: { cancelledCount: events.length },
      ip: params.ip
    });
  }
  return { cancelledCount: events.length };
}

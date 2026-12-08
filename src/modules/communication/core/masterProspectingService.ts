import crypto from 'crypto';
import { isExplicitLocalDevMode, isStrictStagingOrProductionRuntime } from '../../../config/envConfig.js';
import { cloudNicheDb } from '../../../db/cloudNicheDb.js';
import { isBackendSupabaseConfigured } from '../../../db/supabaseAdmin.js';
import { getProviderAdapter } from '../adapters/registry.js';
import { resolvePublicWebhookBaseUrl } from '../adapters/evolutionAdapter.js';
import {
  fetchMetaApprovedTemplates,
  isValidMetaLanguageCode,
  isValidMetaNumericId,
  isValidMetaTemplateName,
  resolveMetaChannelCredentials,
  type MetaApprovedTemplateSummary
} from '../adapters/metaCloudAdapter.js';
import { commRepository } from '../storage/commRepository.js';
import { commSqliteDevStore } from '../storage/commSqliteDevStore.js';
import type { CommChannelRecord, CommContact, CommConversation, CommMessage } from '../types.js';
import { markBotOutboundSent } from './botEngine.js';
import { phonesMatchBrazilianFlexible } from './botInternalAccess.js';
import { normalizePhoneE164 } from './providerCatalog.js';
import { CommDomainError } from '../types.js';
import {
  generateProspectSalesTurn,
  hasServerGeminiApiKey,
  isProspectOptOutText,
  mapGeminiSdkError,
  type ProspectAiTurnDecision
} from './masterProspectingAi.js';
import {
  BEAUTY_BUSINESS_LABELS,
  DEFAULT_LUNA_APPROACH_VARIATIONS,
  DEFAULT_RANDOM_INTERVAL_MAX_SECONDS,
  DEFAULT_RANDOM_INTERVAL_MIN_SECONDS,
  DOISEME_COMMERCIAL_PLANS,
  MAX_DISCOUNT_PERCENT,
  TARGET_CONVERSION_RATE_PCT,
  formatBrlCurrency,
  normalizeBusinessType,
  renderApproachMessageForLead,
  validateCommercialOffer,
  type ApproachSelectionMode,
  type BeautyBusinessType,
  type BillingCycle,
  type CommercialPlanId,
  type DecisionMakerStatus,
  type FirstApproachVariation
} from './masterProspectingCatalog.js';

const PLATFORM_ORG_KV_KEY = '__master_platform__';
const CONFIG_KEY = 'master_b2b_prospecting_config';
const LEADS_KEY = 'master_b2b_prospecting_leads';
const STATS_KEY = 'master_b2b_prospecting_daily';
const SCHEDULER_KEY = 'master_b2b_prospecting_scheduler';
const MAX_LEADS_STORED = 500;
const MAX_DISPATCH_LOGS = 80;
const STALE_IN_FLIGHT_MS = 120_000;

export type ProspectLeadStatus =
  | 'queued'
  | 'contacted'
  | 'talking'
  | 'sale_accepted'
  | 'hot_handoff'
  | 'converted'
  | 'opted_out'
  | 'closed';

export type ProspectingPreferredProvider = 'auto' | 'meta_cloud' | 'evolution';
export type MetaTemplateCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';

export interface MasterProspectingConfig {
  enabled: boolean;
  organizationId: string;
  preferredProvider: ProspectingPreferredProvider;
  metaTemplateName: string;
  metaTemplateLanguage: string;
  metaTemplateCategory: MetaTemplateCategory;
  metaTemplateBodyParams: string[];
  metaTemplatePreviewText: string;
  metaOwnerAlertTemplateName: string;
  ownerAlertWhatsapp: string;
  offerUrl: string;
  trialDays: number;
  dailyOutreachLimit: number;
  minDelayMinutes: number;
  randomIntervalMinSeconds: number;
  randomIntervalMaxSeconds: number;
  randomIntervalMinMinutes: number;
  randomIntervalMaxMinutes: number;
  businessHoursStart: string;
  businessHoursEnd: string;
  timezone: string;
  /** Deprecated legacy field retained for backward schema compatibility; never caps AI conversation turns. */
  maxAiTurnsPerLead: number;
  engageAllInboundOnChannel: boolean;
  approachSelectionMode: ApproachSelectionMode;
  firstApproachVariations: FirstApproachVariation[];
  firstApproachTemplate: string;
  useCustomSingleTemplate: boolean;
  maxDiscountPercent: number;
  targetConversionRatePct: number;
  salesPlaybookPrompt: string;
  ingestTokenHash: string | null;
  ingestTokenLast4: string | null;
  updatedAt: string;
}

export interface MasterProspectingPublicConfig
  extends Omit<MasterProspectingConfig, 'ingestTokenHash'> {
  hasIngestToken: boolean;
  geminiServerConfigured: boolean;
}

export interface MasterProspectingLead {
  id: string;
  businessName: string;
  businessType: BeautyBusinessType;
  city: string;
  neighborhood: string;
  phoneE164: string;
  source: 'manus' | 'manual' | 'csv' | 'inbound';
  notes: string;
  status: ProspectLeadStatus;
  aiTurnsCount: number;
  approachIndex: number | null;
  approachKey: string | null;
  firstMessageSent: string | null;
  decisionMakerStatus: DecisionMakerStatus;
  contactRole: string | null;
  identifiedNeed: string | null;
  chosenPlanId: CommercialPlanId | null;
  billingCycle: BillingCycle | null;
  regularPrice: number | null;
  discountPercent: number | null;
  finalPrice: number | null;
  agreedNextStep: string | null;
  ownerAlertSentAt: string | null;
  lastContactedAt: string | null;
  lastInboundAt: string | null;
  responseReceivedAt: string | null;
  decisionMakerReachedAt: string | null;
  qualifiedAt: string | null;
  saleAcceptedAt: string | null;
  paymentFormalizedAt: string | null;
  suppressedBeforeOutreach?: boolean;
  aiBlocked?: boolean;
  aiBlockReason?: string | null;
  summary: string | null;
  discoveredContactName: string | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DispatchLogEntry {
  id: string;
  leadId: string | null;
  businessName: string | null;
  approachIndex: number | null;
  plannedAt: string;
  actualSentAt: string | null;
  intervalMs: number | null;
  nextAllowedAt: string | null;
  result: 'sent' | 'blocked' | 'failed';
  reasonCode: string;
  detail: string;
}

export interface OutreachSchedulerState {
  inFlight: boolean;
  inFlightLockId: string | null;
  inFlightStartedAt: string | null;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  nextAllowedAt: string | null;
  plannedAt: string | null;
  lastIntervalMs: number | null;
  rotationCursor: number;
  dispatchLogs: DispatchLogEntry[];
}

export interface ProspectingAnalytics {
  targetConversionRatePct: number;
  funnel: {
    leadsReceived: number;
    eligibleLeads: number;
    conversationsStarted: number;
    responsesReceived: number;
    decisionMakersReached: number;
    qualifiedLeads: number;
    salesAccepted: number;
    paymentsFormalized: number;
  };
  rates: {
    responseRatePct: number;
    decisionMakerRatePct: number;
    acceptanceRatePct: number;
    formalizedConversionRatePct: number;
    goalReached: boolean;
    minimumSampleForGoalMet: boolean;
  };
  bySource: Array<{
    key: string;
    label: string;
    total: number;
    started: number;
    responses: number;
    salesAccepted: number;
    converted: number;
  }>;
  byBusinessType: Array<{
    key: BeautyBusinessType;
    label: string;
    total: number;
    started: number;
    responses: number;
    salesAccepted: number;
    converted: number;
  }>;
  byApproach: Array<{
    approachIndex: number;
    label: string;
    sent: number;
    responses: number;
    responseRatePct: number;
    decisionMakersReached: number;
    salesAccepted: number;
    converted: number;
  }>;
  byPlan: Array<{
    planId: CommercialPlanId;
    planName: string;
    count: number;
    avgDiscountPct: number;
    totalFinalValue: number;
  }>;
  byDiscountBand: Array<{
    band: string;
    count: number;
    acceptedCount: number;
    convertedCount: number;
  }>;
}

interface DailyOutreachTracker {
  dateStr: string;
  sentCount: number;
  lastSentAt: string | null;
}

const DEFAULT_FIRST_APPROACH_TEMPLATE = DEFAULT_LUNA_APPROACH_VARIATIONS[0].template;

const DEFAULT_SALES_PLAYBOOK = [
  'Você é a Luna, assistente virtual do Marcus (Doiseme), conversando por WhatsApp com donas de salões de beleza, clínicas de estética, lash designers, maquiadoras e manicures.',
  '1) Regras de Ouro: mensagens curtas (máx 3 frases / ~300 caracteres), máx 1 emoji por mensagem, termine com UMA pergunta fácil de responder. Nunca fale preço antes de ela perguntar ou antes de mostrar valor.',
  '2) Diante de objeção, siga sempre: VALIDAR ("faz sentido") -> PERGUNTAR -> REBATER por último. Nunca ataque sistema concorrente (posicione como complemento que cobre o atendimento automático no WhatsApp 24h).',
  '3) Diferenciais e Fatos: Bot de WhatsApp 24h que agenda sozinho e pausa quando humano assume; Serviços "Sob Avaliação" (mechas/luzes/progressiva com tempo máximo reservado na agenda e valor sob consulta); comandos no WhatsApp (/agenda, /resultado, /agendar); pacotes com contagem automática; financeiro com comissões automáticas e remarketing de inativos. O Marcus cadastra serviços e equipe para a cliente começar sem trabalho.',
  '4) Planos e Descontos: Agenda Individual (R$ 79,90/mês · 1 profissional), Plano Pro (R$ 119,90/mês · até 4 profissionais), Plano Completo (R$ 139,90/mês · ilimitado), todos com 7 dias de teste grátis. 1ª objeção de preço: mostre a conta (R$ 139,90 ≈ R$ 4,60/dia, recuperar 2 clientes paga o plano) sem dar desconto. 2ª insistência: até 10% (anual/indicação). 3ª vez: até 20%. Teto absoluto: 30% (fechamento imediato no anual via PIX). Quando aceitar testar/fechar ou pedir humano, avise o Marcus e pause.'
].join('\n');

let leadsWriteChain: Promise<unknown> = Promise.resolve();
let testIntervalOverride: ((minMs: number, maxMs: number) => number | null) | null = null;
let testClockOverride: (() => number) | null = null;

/** Test hook to control random 1-5 min outreach interval deterministically in automated tests. */
export function setRandomOutreachIntervalForTests(
  fn: ((minMs: number, maxMs: number) => number | null) | null
): void {
  testIntervalOverride = fn;
}

/** Test hook to inspect cadence/business-hours scheduling deterministically across simulated restarts. */
export function setProspectingClockForTests(fn: (() => number) | null): void {
  testClockOverride = fn;
}

function nowMs(): number {
  return testClockOverride ? testClockOverride() : Date.now();
}

function nowDate(): Date {
  return new Date(nowMs());
}

function enqueueLeadsMutation<T>(fn: () => Promise<T>): Promise<T> {
  const next = leadsWriteChain.then(fn, fn);
  leadsWriteChain = next.catch(() => {});
  return next;
}

function shouldUseLocalKv(): boolean {
  if (isExplicitLocalDevMode(process.env)) return true;
  if (!isBackendSupabaseConfigured() && !isStrictStagingOrProductionRuntime(process.env)) {
    return true;
  }
  return false;
}

async function readPlatformJson<T>(key: string): Promise<T | null> {
  if (shouldUseLocalKv()) {
    return commSqliteDevStore.getOrgKvConfig<T>(PLATFORM_ORG_KV_KEY, key);
  }
  const raw = await cloudNicheDb.getPlatformSetting(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writePlatformJson(key: string, value: unknown): Promise<void> {
  if (shouldUseLocalKv()) {
    commSqliteDevStore.setOrgKvConfig(PLATFORM_ORG_KV_KEY, key, value);
    return;
  }
  await cloudNicheDb.setPlatformSetting(key, JSON.stringify(value));
}

function normalizeBrE164(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return normalizePhoneE164(`55${digits}`);
  }
  return normalizePhoneE164(digits);
}

function getLocalClockInTz(timezone: string, now = nowDate()): { dateStr: string; hhmm: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    return {
      dateStr: `${get('year')}-${get('month')}-${get('day')}`,
      hhmm: `${get('hour')}:${get('minute')}`
    };
  } catch {
    const iso = now.toISOString();
    return { dateStr: iso.slice(0, 10), hhmm: iso.slice(11, 16) };
  }
}

function isWithinBusinessHours(
  startHhMm: string,
  endHhMm: string,
  timezone: string,
  now = nowDate()
): boolean {
  const { hhmm } = getLocalClockInTz(timezone, now);
  if (!/^\d{2}:\d{2}$/.test(startHhMm) || !/^\d{2}:\d{2}$/.test(endHhMm)) return true;
  if (startHhMm <= endHhMm) {
    return hhmm >= startHhMm && hhmm <= endHhMm;
  }
  return hhmm >= startHhMm || hhmm <= endHhMm;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Math.floor(Number(val));
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeHhMm(val: unknown, fallback: string): string {
  const s = String(val || '').trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : fallback;
}

function getDefaultOfferUrl(): string {
  const base = resolvePublicWebhookBaseUrl();
  if (base) return `${base.replace(/\/+$/, '')}/admin/register`;
  return 'https://doisemepro.vercel.app/admin/register';
}

function normalizeApproachVariations(raw: unknown): FirstApproachVariation[] {
  const inputArr = Array.isArray(raw) ? raw : [];
  return DEFAULT_LUNA_APPROACH_VARIATIONS.map((def) => {
    const match = inputArr.find(
      (item: any) =>
        item &&
        (Number(item.index) === def.index ||
          (typeof item.key === 'string' && item.key === def.key))
    ) as Partial<FirstApproachVariation> | undefined;

    const template =
      match && typeof match.template === 'string' && match.template.trim().length >= 10
        ? match.template.trim().slice(0, 1200)
        : def.template;

    const label =
      match && typeof match.label === 'string' && match.label.trim().length >= 3
        ? match.label.trim().slice(0, 80)
        : def.label;

    const enabled =
      match && typeof match.enabled === 'boolean' ? match.enabled : def.enabled;

    return {
      index: def.index,
      key: def.key,
      label,
      template,
      enabled
    };
  });
}

function formatIntervalSeconds(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${mins}m${String(rem).padStart(2, '0')}s` : `${mins}m`;
}

function normalizeConfig(raw: Partial<MasterProspectingConfig> | null): MasterProspectingConfig {
  const r = raw || {};
  const minIntervalSeconds = clampInt(
    r.randomIntervalMinSeconds ?? DEFAULT_RANDOM_INTERVAL_MIN_SECONDS,
    10,
    900,
    DEFAULT_RANDOM_INTERVAL_MIN_SECONDS
  );
  const maxIntervalSecondsRaw = clampInt(
    r.randomIntervalMaxSeconds ?? DEFAULT_RANDOM_INTERVAL_MAX_SECONDS,
    10,
    1800,
    DEFAULT_RANDOM_INTERVAL_MAX_SECONDS
  );
  const maxIntervalSeconds = Math.max(minIntervalSeconds, maxIntervalSecondsRaw);
  const minIntervalMinutes = Math.max(1, Math.round(minIntervalSeconds / 60));
  const maxIntervalMinutes = Math.max(minIntervalMinutes, Math.round(maxIntervalSeconds / 60));
  const variations = normalizeApproachVariations(r.firstApproachVariations);
  const firstTemplate =
    String(r.firstApproachTemplate || '').trim().slice(0, 1200) ||
    variations[0]?.template ||
    DEFAULT_FIRST_APPROACH_TEMPLATE;

  const preferredProvider: ProspectingPreferredProvider =
    r.preferredProvider === 'meta_cloud' || r.preferredProvider === 'evolution'
      ? r.preferredProvider
      : 'auto';
  const rawMetaTplName = String(r.metaTemplateName || '').trim().toLowerCase().slice(0, 512);
  const rawMetaTplLang = String(r.metaTemplateLanguage || 'pt_BR').trim().slice(0, 16);
  const metaTemplateLanguage = isValidMetaLanguageCode(rawMetaTplLang) ? rawMetaTplLang : 'pt_BR';
  const rawMetaCategory = String(r.metaTemplateCategory || 'MARKETING').trim().toUpperCase();
  const metaTemplateCategory: MetaTemplateCategory =
    rawMetaCategory === 'UTILITY' || rawMetaCategory === 'AUTHENTICATION'
      ? rawMetaCategory
      : 'MARKETING';
  const metaTemplateBodyParams = Array.isArray(r.metaTemplateBodyParams)
    ? r.metaTemplateBodyParams
        .map((item) => String(item ?? '').trim().slice(0, 200))
        .filter((item) => item.length > 0)
        .slice(0, 20)
    : [];
  const metaTemplatePreviewText = String(r.metaTemplatePreviewText || '').trim().slice(0, 1600);
  const metaOwnerAlertTemplateName = String(r.metaOwnerAlertTemplateName || '')
    .trim()
    .toLowerCase()
    .slice(0, 512);

  return {
    enabled: Boolean(r.enabled),
    organizationId: String(r.organizationId || '').trim().slice(0, 80),
    preferredProvider,
    metaTemplateName: rawMetaTplName,
    metaTemplateLanguage,
    metaTemplateCategory,
    metaTemplateBodyParams,
    metaTemplatePreviewText,
    metaOwnerAlertTemplateName,
    ownerAlertWhatsapp: normalizeBrE164(r.ownerAlertWhatsapp),
    offerUrl: String(r.offerUrl || '').trim().slice(0, 300) || getDefaultOfferUrl(),
    trialDays: clampInt(r.trialDays, 1, 60, 7),
    dailyOutreachLimit: clampInt(r.dailyOutreachLimit, 1, 10000, 1000),
    minDelayMinutes: clampInt(r.minDelayMinutes, 1, 60, 3),
    randomIntervalMinSeconds: minIntervalSeconds,
    randomIntervalMaxSeconds: maxIntervalSeconds,
    randomIntervalMinMinutes: minIntervalMinutes,
    randomIntervalMaxMinutes: maxIntervalMinutes,
    businessHoursStart: normalizeHhMm(r.businessHoursStart, '09:00'),
    businessHoursEnd: normalizeHhMm(r.businessHoursEnd, '19:00'),
    timezone: String(r.timezone || 'America/Sao_Paulo').trim().slice(0, 60) || 'America/Sao_Paulo',
    maxAiTurnsPerLead: clampInt(r.maxAiTurnsPerLead, 0, 999, 0),
    engageAllInboundOnChannel:
      r.engageAllInboundOnChannel === undefined ? true : Boolean(r.engageAllInboundOnChannel),
    approachSelectionMode: r.approachSelectionMode === 'random' ? 'random' : 'rotative',
    firstApproachVariations: variations,
    firstApproachTemplate: firstTemplate,
    useCustomSingleTemplate: Boolean(r.useCustomSingleTemplate),
    maxDiscountPercent: MAX_DISCOUNT_PERCENT,
    targetConversionRatePct: TARGET_CONVERSION_RATE_PCT,
    salesPlaybookPrompt:
      String(r.salesPlaybookPrompt || '').trim().slice(0, 4000) || DEFAULT_SALES_PLAYBOOK,
    ingestTokenHash:
      typeof r.ingestTokenHash === 'string' && /^[a-f0-9]{64}$/i.test(r.ingestTokenHash)
        ? r.ingestTokenHash
        : null,
    ingestTokenLast4:
      typeof r.ingestTokenLast4 === 'string' && r.ingestTokenLast4.trim()
        ? r.ingestTokenLast4.trim().slice(-4)
        : null,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : nowDate().toISOString()
  };
}

function toPublicConfig(cfg: MasterProspectingConfig): MasterProspectingPublicConfig {
  const { ingestTokenHash, ...rest } = cfg;
  return {
    ...rest,
    hasIngestToken: Boolean(ingestTokenHash),
    geminiServerConfigured: hasServerGeminiApiKey()
  };
}

function normalizeLeadRecord(raw: any): MasterProspectingLead {
  const businessType = normalizeBusinessType(raw?.businessType, raw?.businessName, raw?.notes);
  return {
    id: String(raw?.id || crypto.randomUUID()),
    businessName: String(raw?.businessName || 'Negócio de Beleza'),
    businessType,
    city: String(raw?.city || ''),
    neighborhood: String(raw?.neighborhood || ''),
    phoneE164: String(raw?.phoneE164 || ''),
    source:
      raw?.source === 'manus' || raw?.source === 'csv' || raw?.source === 'inbound'
        ? raw.source
        : 'manual',
    notes: String(raw?.notes || ''),
    status: raw?.status || 'queued',
    aiTurnsCount: Math.max(0, Number(raw?.aiTurnsCount || 0)),
    approachIndex:
      typeof raw?.approachIndex === 'number' && raw.approachIndex >= 1 && raw.approachIndex <= 5
        ? raw.approachIndex
        : null,
    approachKey: typeof raw?.approachKey === 'string' ? raw.approachKey : null,
    firstMessageSent: typeof raw?.firstMessageSent === 'string' ? raw.firstMessageSent : null,
    decisionMakerStatus:
      raw?.decisionMakerStatus === 'gatekeeper' || raw?.decisionMakerStatus === 'decision_maker'
        ? raw.decisionMakerStatus
        : 'unknown',
    contactRole: typeof raw?.contactRole === 'string' ? raw.contactRole : null,
    identifiedNeed: typeof raw?.identifiedNeed === 'string' ? raw.identifiedNeed : null,
    chosenPlanId:
      raw?.chosenPlanId === 'essencial' ||
      raw?.chosenPlanId === 'profissional' ||
      raw?.chosenPlanId === 'premium'
        ? raw.chosenPlanId
        : null,
    billingCycle:
      raw?.billingCycle === 'annual' || raw?.billingCycle === 'monthly' ? raw.billingCycle : null,
    regularPrice: typeof raw?.regularPrice === 'number' ? raw.regularPrice : null,
    discountPercent: typeof raw?.discountPercent === 'number' ? raw.discountPercent : null,
    finalPrice: typeof raw?.finalPrice === 'number' ? raw.finalPrice : null,
    agreedNextStep: typeof raw?.agreedNextStep === 'string' ? raw.agreedNextStep : null,
    ownerAlertSentAt: typeof raw?.ownerAlertSentAt === 'string' ? raw.ownerAlertSentAt : null,
    lastContactedAt: typeof raw?.lastContactedAt === 'string' ? raw.lastContactedAt : null,
    lastInboundAt: typeof raw?.lastInboundAt === 'string' ? raw.lastInboundAt : null,
    responseReceivedAt:
      typeof raw?.responseReceivedAt === 'string'
        ? raw.responseReceivedAt
        : typeof raw?.lastInboundAt === 'string'
          ? raw.lastInboundAt
          : null,
    decisionMakerReachedAt:
      typeof raw?.decisionMakerReachedAt === 'string' ? raw.decisionMakerReachedAt : null,
    qualifiedAt: typeof raw?.qualifiedAt === 'string' ? raw.qualifiedAt : null,
    saleAcceptedAt: typeof raw?.saleAcceptedAt === 'string' ? raw.saleAcceptedAt : null,
    paymentFormalizedAt:
      typeof raw?.paymentFormalizedAt === 'string' ? raw.paymentFormalizedAt : null,
    suppressedBeforeOutreach: Boolean(raw?.suppressedBeforeOutreach),
    summary: typeof raw?.summary === 'string' ? raw.summary : null,
    discoveredContactName:
      typeof raw?.discoveredContactName === 'string' ? raw.discoveredContactName : null,
    conversationId: typeof raw?.conversationId === 'string' ? raw.conversationId : null,
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : nowDate().toISOString(),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : nowDate().toISOString()
  };
}

function formatBrPhoneDisplay(e164: string): string {
  const digits = String(e164 || '').replace(/\D/g, '');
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

function isMetaChannelReady(channel: CommChannelRecord): boolean {
  return (
    channel.provider === 'meta_cloud' &&
    channel.status === 'connected' &&
    isValidMetaNumericId(channel.meta_phone_number_id) &&
    resolveMetaChannelCredentials(channel).ok
  );
}

function isEvolutionChannelReady(channel: CommChannelRecord): boolean {
  return (
    channel.provider === 'evolution' &&
    channel.status === 'connected' &&
    Boolean(channel.risk_ack_accepted_at)
  );
}

function pickProspectingChannelFromList(
  channels: CommChannelRecord[],
  preferredProvider: ProspectingPreferredProvider
): CommChannelRecord | null {
  const readyMeta = channels.find(isMetaChannelReady) || null;
  const connectedMeta =
    channels.find((c) => c.provider === 'meta_cloud' && c.status === 'connected') || null;
  const anyMeta = channels.find((c) => c.provider === 'meta_cloud') || null;

  const readyEvo = channels.find(isEvolutionChannelReady) || null;
  const connectedEvo =
    channels.find((c) => c.provider === 'evolution' && c.status === 'connected') || null;
  const anyEvo = channels.find((c) => c.provider === 'evolution') || null;

  if (preferredProvider === 'meta_cloud') {
    return readyMeta || connectedMeta || anyMeta;
  }
  if (preferredProvider === 'evolution') {
    return readyEvo || connectedEvo || anyEvo;
  }
  return readyMeta || readyEvo || connectedMeta || connectedEvo || anyMeta || anyEvo;
}

async function resolveActiveProspectingChannel(
  organizationId: string,
  preferredProvider: ProspectingPreferredProvider
): Promise<CommChannelRecord | null> {
  if (!organizationId) return null;
  const channels = await commRepository.listChannels(organizationId);
  return pickProspectingChannelFromList(channels, preferredProvider);
}

function sanitizeMetaTemplateParamValue(val: string): string {
  return String(val || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {5,}/g, '    ')
    .trim()
    .slice(0, 1024);
}

function renderMetaParamForLead(rawParam: string, lead: MasterProspectingLead): string {
  const businessLabel = String(lead.businessName || '').trim() || 'seu espaço';
  const cityLabel = String(lead.city || '').trim() || 'sua região';
  const neighborhoodLabel = String(lead.neighborhood || '').trim() || cityLabel;
  const nicheLabel = BEAUTY_BUSINESS_LABELS[lead.businessType] || 'espaço de beleza';

  const replaced = String(rawParam || '')
    .replace(/\{estabelecimento\}/gi, businessLabel)
    .replace(/\{barbearia\}/gi, businessLabel)
    .replace(/\{negocio\}/gi, businessLabel)
    .replace(/\{cidade\}/gi, cityLabel)
    .replace(/\{bairro\}/gi, neighborhoodLabel)
    .replace(/\{nicho\}/gi, nicheLabel);

  return sanitizeMetaTemplateParamValue(replaced) || businessLabel;
}

function buildMetaTemplateComponents(renderedParams: string[]): unknown[] | undefined {
  if (!renderedParams || renderedParams.length === 0) return undefined;
  const allNamed = renderedParams.every((item) => /^[a-z][a-z0-9_]*=.+/.test(item));
  if (allNamed) {
    return [
      {
        type: 'body',
        parameters: renderedParams.map((item) => {
          const eqIdx = item.indexOf('=');
          return {
            type: 'text',
            parameter_name: item.slice(0, eqIdx).trim(),
            text: sanitizeMetaTemplateParamValue(item.slice(eqIdx + 1)) || 'seu espaço'
          };
        })
      }
    ];
  }
  return [
    {
      type: 'body',
      parameters: renderedParams.map((text) => ({
        type: 'text',
        text: sanitizeMetaTemplateParamValue(text) || 'seu espaço'
      }))
    }
  ];
}

function renderMetaPreviewBody(
  cfg: MasterProspectingConfig,
  lead: MasterProspectingLead,
  renderedParams: string[]
): string {
  const rawPreview = String(cfg.metaTemplatePreviewText || '').trim();
  if (!rawPreview) {
    const cleanParams = renderedParams.map((p) => {
      const eqIdx = p.indexOf('=');
      return /^[a-z][a-z0-9_]*=.+/.test(p) ? p.slice(eqIdx + 1).trim() : p;
    });
    return `[Template Oficial Meta: ${cfg.metaTemplateName}]${
      cleanParams.length > 0 ? ` — ${cleanParams.join(' · ')}` : ''
    }`;
  }

  let text = rawPreview;
  renderedParams.forEach((rawVal, idx) => {
    const isNamed = /^[a-z][a-z0-9_]*=.+/.test(rawVal);
    if (isNamed) {
      const eqIdx = rawVal.indexOf('=');
      const paramName = rawVal.slice(0, eqIdx).trim();
      const paramValue = rawVal.slice(eqIdx + 1).trim();
      text = text.replace(new RegExp(`\\{\\{\\s*${paramName}\\s*\\}\\}`, 'gi'), paramValue);
      text = text.replace(new RegExp(`\\{\\{\\s*${idx + 1}\\s*\\}\\}`, 'g'), paramValue);
    } else {
      text = text.replace(new RegExp(`\\{\\{\\s*${idx + 1}\\s*\\}\\}`, 'g'), rawVal);
    }
  });
  return renderApproachMessageForLead(text, lead);
}

async function readLeadsUnsafe(): Promise<MasterProspectingLead[]> {
  const raw = await readPlatformJson<any[]>(LEADS_KEY);
  return Array.isArray(raw) ? raw.map(normalizeLeadRecord) : [];
}

async function writeLeadsUnsafe(leads: MasterProspectingLead[]): Promise<void> {
  await writePlatformJson(LEADS_KEY, leads.slice(0, MAX_LEADS_STORED));
}

async function readDailyTracker(timezone: string): Promise<DailyOutreachTracker> {
  const { dateStr } = getLocalClockInTz(timezone);
  const raw = await readPlatformJson<DailyOutreachTracker>(STATS_KEY);
  if (raw && raw.dateStr === dateStr) {
    return {
      dateStr,
      sentCount: Math.max(0, Number(raw.sentCount || 0)),
      lastSentAt: typeof raw.lastSentAt === 'string' ? raw.lastSentAt : null
    };
  }
  return { dateStr, sentCount: 0, lastSentAt: null };
}

async function incrementDailyTracker(timezone: string, sentAtIso: string): Promise<DailyOutreachTracker> {
  const current = await readDailyTracker(timezone);
  const next: DailyOutreachTracker = {
    dateStr: current.dateStr,
    sentCount: current.sentCount + 1,
    lastSentAt: sentAtIso
  };
  await writePlatformJson(STATS_KEY, next);
  return next;
}

function defaultSchedulerState(): OutreachSchedulerState {
  return {
    inFlight: false,
    inFlightLockId: null,
    inFlightStartedAt: null,
    lastStartedAt: null,
    lastCompletedAt: null,
    nextAllowedAt: null,
    plannedAt: null,
    lastIntervalMs: null,
    rotationCursor: 0,
    dispatchLogs: []
  };
}

async function readSchedulerUnsafe(): Promise<OutreachSchedulerState> {
  const raw = await readPlatformJson<Partial<OutreachSchedulerState>>(SCHEDULER_KEY);
  if (!raw || typeof raw !== 'object') return defaultSchedulerState();
  const staleInFlight =
    Boolean(raw.inFlight) &&
    typeof raw.inFlightStartedAt === 'string' &&
    nowMs() - Date.parse(raw.inFlightStartedAt) > STALE_IN_FLIGHT_MS;

  return {
    inFlight: staleInFlight ? false : Boolean(raw.inFlight),
    inFlightLockId: staleInFlight ? null : typeof raw.inFlightLockId === 'string' ? raw.inFlightLockId : null,
    inFlightStartedAt: staleInFlight ? null : typeof raw.inFlightStartedAt === 'string' ? raw.inFlightStartedAt : null,
    lastStartedAt: typeof raw.lastStartedAt === 'string' ? raw.lastStartedAt : null,
    lastCompletedAt: typeof raw.lastCompletedAt === 'string' ? raw.lastCompletedAt : null,
    nextAllowedAt: typeof raw.nextAllowedAt === 'string' ? raw.nextAllowedAt : null,
    plannedAt: typeof raw.plannedAt === 'string' ? raw.plannedAt : null,
    lastIntervalMs: typeof raw.lastIntervalMs === 'number' ? raw.lastIntervalMs : null,
    rotationCursor: Math.max(0, Math.floor(Number(raw.rotationCursor || 0))),
    dispatchLogs: Array.isArray(raw.dispatchLogs) ? raw.dispatchLogs.slice(0, MAX_DISPATCH_LOGS) : []
  };
}

async function writeSchedulerUnsafe(state: OutreachSchedulerState): Promise<void> {
  await writePlatformJson(SCHEDULER_KEY, {
    ...state,
    dispatchLogs: state.dispatchLogs.slice(0, MAX_DISPATCH_LOGS)
  });
}

function pickRandomIntervalMs(minSeconds: number, maxSeconds: number): number {
  const minMs = Math.max(10_000, Math.round(minSeconds * 1000));
  const maxMs = Math.max(minMs, Math.round(maxSeconds * 1000));
  if (testIntervalOverride) {
    const custom = testIntervalOverride(minMs, maxMs);
    if (typeof custom === 'number' && Number.isFinite(custom)) {
      return Math.max(minMs, Math.min(maxMs, Math.round(custom)));
    }
  }
  if (minMs === maxMs) return minMs;
  return crypto.randomInt(minMs, maxMs + 1);
}

function pickApproachForLead(
  cfg: MasterProspectingConfig,
  scheduler: OutreachSchedulerState
): {
  variation: FirstApproachVariation | null;
  template: string;
  nextRotationCursor: number;
} {
  if (cfg.useCustomSingleTemplate && cfg.firstApproachTemplate.trim()) {
    return {
      variation: null,
      template: cfg.firstApproachTemplate,
      nextRotationCursor: scheduler.rotationCursor
    };
  }

  const enabledVariations = cfg.firstApproachVariations.filter((v) => v.enabled);
  const pool =
    enabledVariations.length > 0 ? enabledVariations : DEFAULT_LUNA_APPROACH_VARIATIONS;

  if (cfg.approachSelectionMode === 'random') {
    const idx = pool.length === 1 ? 0 : crypto.randomInt(0, pool.length);
    return {
      variation: pool[idx],
      template: pool[idx].template,
      nextRotationCursor: scheduler.rotationCursor + 1
    };
  }

  const idx = scheduler.rotationCursor % pool.length;
  return {
    variation: pool[idx],
    template: pool[idx].template,
    nextRotationCursor: scheduler.rotationCursor + 1
  };
}

export function buildOwnerCommercialSummaryMessage(params: {
  lead: MasterProspectingLead;
  latestMessage: string;
  summary: string;
  saleAccepted?: boolean;
}): string {
  const { lead } = params;
  const cleanWaDigits = lead.phoneE164.replace(/\D/g, '');
  const location = [lead.neighborhood, lead.city].filter(Boolean).join(' · ') || 'Não informada';
  const contactName = lead.discoveredContactName || 'Não identificado';
  const contactRole = lead.contactRole || (lead.decisionMakerStatus === 'decision_maker' ? 'Responsável / Proprietário' : 'Não informada');
  const contactLine = `${contactName} (${contactRole}) · ${formatBrPhoneDisplay(lead.phoneE164)}`;

  const planSpec = lead.chosenPlanId ? DOISEME_COMMERCIAL_PLANS[lead.chosenPlanId] : null;
  const periodLabel = lead.billingCycle === 'annual' ? 'ano' : 'mês';
  const planLine = planSpec
    ? `${planSpec.name} (${lead.billingCycle === 'annual' ? 'Anual' : 'Mensal'})`
    : 'A definir no atendimento humano';

  const priceLine =
    typeof lead.regularPrice === 'number' && typeof lead.finalPrice === 'number'
      ? `Normal: ${formatBrlCurrency(lead.regularPrice)}/${periodLabel} · Desconto: ${lead.discountPercent ?? 0}% · Final: ${formatBrlCurrency(lead.finalPrice)}/${periodLabel}`
      : 'Sem valor fechado ainda (conferir condição no contato)';

  const acceptedLine = params.saleAccepted
    ? 'Venda aceita pelo responsável (aguardando formalização de pagamento e auxílio no cadastro)'
    : 'Atendimento humano solicitado / lead qualificado para continuação';

  const headerTitle = params.saleAccepted
    ? '🔥 *LEAD QUENTE — VENDA ACEITA (LUNA DOISEME)*'
    : '🔥 *LEAD QUENTE — HANDOFF COMERCIAL (LUNA DOISEME)*';

  return [
    headerTitle,
    '',
    `✨ *Estabelecimento:* ${lead.businessName} (${BEAUTY_BUSINESS_LABELS[lead.businessType]})`,
    `📍 *Cidade/Bairro:* ${location}`,
    `👤 *Contato e Função:* ${contactLine}`,
    `🎯 *Necessidade identificada:* ${lead.identifiedNeed || 'Não detalhada'}`,
    `📦 *Plano escolhido:* ${planLine}`,
    `💰 *Valores e condição:* ${priceLine}`,
    `✅ *Status / Aceite:* ${acceptedLine}`,
    `➡️ *Próximo passo combinado:* ${lead.agreedNextStep || 'Assumir no WhatsApp e formalizar cadastro/pagamento'}`,
    `🧠 *Resumo comercial:* ${params.summary}`,
    `💬 *Última msg recebida:* "${String(params.latestMessage || '').trim().slice(0, 320)}"`,
    `🔗 *Chamar no WhatsApp:* https://wa.me/${cleanWaDigits}`,
    '',
    '_A automação da Luna foi pausada nesta conversa para o responsável humano assumir._'
  ].join('\n');
}

async function sendOwnerHotLeadAlert(params: {
  channel: CommChannelRecord;
  config: MasterProspectingConfig;
  lead: MasterProspectingLead;
  latestMessage: string;
  summary: string;
  saleAccepted?: boolean;
}): Promise<{ sent: boolean; error?: string; alertBody: string }> {
  const alertBody = buildOwnerCommercialSummaryMessage({
    lead: params.lead,
    latestMessage: params.latestMessage,
    summary: params.summary,
    saleAccepted: params.saleAccepted
  });

  const ownerPhone = normalizeBrE164(params.config.ownerAlertWhatsapp);
  if (!ownerPhone) {
    return { sent: false, error: 'OWNER_ALERT_WHATSAPP_NOT_CONFIGURED', alertBody };
  }

  const adapter = getProviderAdapter(params.channel.provider);
  markBotOutboundSent(params.channel.id, alertBody);
  try {
    const res = await adapter.sendText({
      channel: params.channel,
      toPhoneE164: ownerPhone,
      body: alertBody,
      idempotencyKey: `b2b:alert:${params.lead.id}:${nowMs()}`
    });
    if (res.ok) {
      return { sent: true, alertBody };
    }
    // On Official Meta Cloud API, if the owner hasn't messaged the bot in the last 24h,
    // optionally fall back to an approved alert template so Marcus still gets notified.
    if (
      params.channel.provider === 'meta_cloud' &&
      res.code === 'META_OUTSIDE_24H_WINDOW' &&
      params.config.metaOwnerAlertTemplateName &&
      isValidMetaTemplateName(params.config.metaOwnerAlertTemplateName) &&
      adapter.sendTemplate
    ) {
      const tplRes = await adapter.sendTemplate({
        channel: params.channel,
        toPhoneE164: ownerPhone,
        templateName: params.config.metaOwnerAlertTemplateName,
        languageCode: params.config.metaTemplateLanguage || 'pt_BR',
        idempotencyKey: `b2b:alert:tpl:${params.lead.id}:${nowMs()}`
      });
      return {
        sent: Boolean(tplRes.ok),
        error: tplRes.ok ? undefined : tplRes.userMessage,
        alertBody
      };
    }
    return { sent: false, error: res.userMessage, alertBody };
  } catch (err: any) {
    return {
      sent: false,
      error: String(err?.message || 'Erro ao enviar alerta no WhatsApp.'),
      alertBody
    };
  }
}

async function unlockLeadChannelRestrictions(
  organizationId: string,
  phoneE164: string,
  conversationId: string | null,
  timestampIso: string
): Promise<void> {
  if (!organizationId || !phoneE164) return;
  await commRepository.removeSuppression(organizationId, phoneE164);

  const contacts = await commRepository.listContacts(organizationId, 500);
  const matchedContacts = contacts.filter((c) => phonesMatchBrazilianFlexible(c.phone_e164, phoneE164));

  for (const contact of matchedContacts) {
    if (contact.phone_e164 !== phoneE164) {
      await commRepository.removeSuppression(organizationId, contact.phone_e164);
    }
    if (contact.suppressed || contact.opt_in_status === 'opted_out' || contact.opted_out_at) {
      await commRepository.upsertContact({
        ...contact,
        suppressed: false,
        suppressed_at: null,
        opt_in_status: 'unknown',
        opted_out_at: null,
        opt_out_reason: null,
        updated_at: timestampIso
      });
    }
  }

  const matchedContactIds = new Set(matchedContacts.map((c) => c.id));
  const conversations = await commRepository.listConversations(organizationId, 500);
  for (const conv of conversations) {
    const isMatch =
      (conversationId && conv.id === conversationId) || matchedContactIds.has(conv.contact_id);
    if (isMatch && (conv.control_state !== 'BOT_ACTIVE' || conv.human_paused_until)) {
      await commRepository.upsertConversation({
        ...conv,
        control_state: 'BOT_ACTIVE',
        assigned_user_id: null,
        human_paused_until: null,
        takeover_reason: null,
        updated_at: timestampIso
      });
    }
  }
}

export function computeProspectingAnalytics(
  leads: MasterProspectingLead[]
): ProspectingAnalytics {
  const round1 = (num: number) => Math.round(num * 10) / 10;
  const pct = (num: number, den: number) => (den > 0 ? round1((num / den) * 100) : 0);

  const leadsReceived = leads.length;
  const eligibleLeads = leads.filter((l) => !l.suppressedBeforeOutreach).length;
  const conversationsStarted = leads.filter(
    (l) => Boolean(l.lastContactedAt) || l.source === 'inbound'
  ).length;
  const responsesReceived = leads.filter(
    (l) => Boolean(l.responseReceivedAt) || Boolean(l.lastInboundAt)
  ).length;
  const decisionMakersReached = leads.filter(
    (l) =>
      l.decisionMakerStatus === 'decision_maker' ||
      Boolean(l.decisionMakerReachedAt) ||
      l.status === 'sale_accepted' ||
      l.status === 'hot_handoff' ||
      l.status === 'converted'
  ).length;
  const qualifiedLeads = leads.filter(
    (l) =>
      Boolean(l.qualifiedAt) ||
      Boolean(l.identifiedNeed) ||
      l.status === 'sale_accepted' ||
      l.status === 'hot_handoff' ||
      l.status === 'converted'
  ).length;
  const salesAccepted = leads.filter(
    (l) =>
      l.status === 'sale_accepted' ||
      Boolean(l.saleAcceptedAt) ||
      l.status === 'converted'
  ).length;
  const paymentsFormalized = leads.filter(
    (l) => l.status === 'converted' || Boolean(l.paymentFormalizedAt)
  ).length;

  const responseRatePct = pct(responsesReceived, conversationsStarted);
  const decisionMakerRatePct = pct(decisionMakersReached, conversationsStarted);
  const acceptanceRatePct = pct(salesAccepted, conversationsStarted);
  const formalizedConversionRatePct = pct(paymentsFormalized, conversationsStarted);
  const minimumSampleForGoalMet = conversationsStarted >= 20;

  const isStarted = (l: MasterProspectingLead) => Boolean(l.lastContactedAt) || l.source === 'inbound';
  const hasResponse = (l: MasterProspectingLead) =>
    Boolean(l.responseReceivedAt) || Boolean(l.lastInboundAt);
  const isAccepted = (l: MasterProspectingLead) =>
    l.status === 'sale_accepted' || Boolean(l.saleAcceptedAt) || l.status === 'converted';
  const isConverted = (l: MasterProspectingLead) =>
    l.status === 'converted' || Boolean(l.paymentFormalizedAt);

  const sourceLabels: Array<{ key: MasterProspectingLead['source']; label: string }> = [
    { key: 'manus', label: 'Manus' },
    { key: 'manual', label: 'Manual' },
    { key: 'csv', label: 'Importação em lote' },
    { key: 'inbound', label: 'Receptivo WhatsApp' }
  ];
  const bySource = sourceLabels.map((s) => {
    const subset = leads.filter((l) => l.source === s.key);
    return {
      key: s.key,
      label: s.label,
      total: subset.length,
      started: subset.filter(isStarted).length,
      responses: subset.filter(hasResponse).length,
      salesAccepted: subset.filter(isAccepted).length,
      converted: subset.filter(isConverted).length
    };
  });

  const businessTypes: BeautyBusinessType[] = [
    'salon',
    'aesthetics',
    'lash',
    'nails',
    'beauty_general'
  ];
  const byBusinessType = businessTypes.map((bt) => {
    const subset = leads.filter((l) => l.businessType === bt);
    return {
      key: bt,
      label: BEAUTY_BUSINESS_LABELS[bt],
      total: subset.length,
      started: subset.filter(isStarted).length,
      responses: subset.filter(hasResponse).length,
      salesAccepted: subset.filter(isAccepted).length,
      converted: subset.filter(isConverted).length
    };
  });

  const byApproach = DEFAULT_LUNA_APPROACH_VARIATIONS.map((v) => {
    const subset = leads.filter((l) => l.approachIndex === v.index);
    const sent = subset.length;
    const responses = subset.filter(hasResponse).length;
    return {
      approachIndex: v.index,
      label: v.label,
      sent,
      responses,
      responseRatePct: pct(responses, sent),
      decisionMakersReached: subset.filter(
        (l) =>
          l.decisionMakerStatus === 'decision_maker' ||
          Boolean(l.decisionMakerReachedAt) ||
          isAccepted(l)
      ).length,
      salesAccepted: subset.filter(isAccepted).length,
      converted: subset.filter(isConverted).length
    };
  });

  const planIds: CommercialPlanId[] = ['essencial', 'profissional', 'premium'];
  const byPlan = planIds.map((planId) => {
    const subset = leads.filter((l) => l.chosenPlanId === planId);
    const count = subset.length;
    const discountSum = subset.reduce((acc, l) => acc + Number(l.discountPercent || 0), 0);
    const totalFinalValue = round1(
      subset.reduce((acc, l) => acc + Number(l.finalPrice || 0), 0)
    );
    return {
      planId,
      planName: DOISEME_COMMERCIAL_PLANS[planId].name,
      count,
      avgDiscountPct: count > 0 ? round1(discountSum / count) : 0,
      totalFinalValue
    };
  });

  const bands: Array<{ band: string; match: (d: number) => boolean }> = [
    { band: '0% (integral)', match: (d) => d === 0 },
    { band: '1% a 10%', match: (d) => d > 0 && d <= 10 },
    { band: '11% a 20%', match: (d) => d > 10 && d <= 20 },
    { band: '21% a 30%', match: (d) => d > 20 && d <= 30 }
  ];
  const leadsWithOffer = leads.filter((l) => l.chosenPlanId !== null || typeof l.discountPercent === 'number');
  const byDiscountBand = bands.map((b) => {
    const subset = leadsWithOffer.filter((l) => b.match(Number(l.discountPercent || 0)));
    return {
      band: b.band,
      count: subset.length,
      acceptedCount: subset.filter(isAccepted).length,
      convertedCount: subset.filter(isConverted).length
    };
  });

  return {
    targetConversionRatePct: TARGET_CONVERSION_RATE_PCT,
    funnel: {
      leadsReceived,
      eligibleLeads,
      conversationsStarted,
      responsesReceived,
      decisionMakersReached,
      qualifiedLeads,
      salesAccepted,
      paymentsFormalized
    },
    rates: {
      responseRatePct,
      decisionMakerRatePct,
      acceptanceRatePct,
      formalizedConversionRatePct,
      goalReached:
        minimumSampleForGoalMet && formalizedConversionRatePct >= TARGET_CONVERSION_RATE_PCT,
      minimumSampleForGoalMet
    },
    bySource,
    byBusinessType,
    byApproach,
    byPlan,
    byDiscountBand
  };
}

export const masterProspectingService = {
  async getConfig(): Promise<MasterProspectingConfig> {
    const raw = await readPlatformJson<Partial<MasterProspectingConfig>>(CONFIG_KEY);
    return normalizeConfig(raw);
  },

  async getPublicState(): Promise<{
    config: MasterProspectingPublicConfig;
    channelStatus: {
      configuredOrg: boolean;
      connected: boolean;
      provider: 'meta_cloud' | 'evolution' | null;
      isOfficial: boolean;
      channelId: string | null;
      channelName: string | null;
      phoneE164: string | null;
      riskAccepted: boolean;
      metaPhoneNumberId: string | null;
      metaWabaId: string | null;
      hasMetaChannel: boolean;
      hasEvolutionChannel: boolean;
      webhookBaseUrl: string | null;
      metaWebhookUrl: string | null;
    };
    daily: DailyOutreachTracker;
    scheduler: {
      inFlight: boolean;
      inFlightStartedAt: string | null;
      lastStartedAt: string | null;
      nextAllowedAt: string | null;
      plannedAt: string | null;
      lastIntervalMs: number | null;
      withinBusinessHours: boolean;
      rotationCursor: number;
      recentDispatchLogs: DispatchLogEntry[];
    };
    counts: {
      total: number;
      queued: number;
      contacted: number;
      talking: number;
      saleAccepted: number;
      hotHandoff: number;
      converted: number;
      optedOut: number;
      closed: number;
    };
    analytics: ProspectingAnalytics;
    plansCatalog: typeof DOISEME_COMMERCIAL_PLANS;
    leads: MasterProspectingLead[];
  }> {
    const cfg = await this.getConfig();
    const [leads, daily, scheduler, channels, suppressions, contacts, conversations] = await Promise.all([
      readLeadsUnsafe(),
      readDailyTracker(cfg.timezone),
      readSchedulerUnsafe(),
      cfg.organizationId ? commRepository.listChannels(cfg.organizationId) : Promise.resolve([]),
      cfg.organizationId ? commRepository.listSuppressions(cfg.organizationId, 500) : Promise.resolve([]),
      cfg.organizationId ? commRepository.listContacts(cfg.organizationId, 500) : Promise.resolve([]),
      cfg.organizationId ? commRepository.listConversations(cfg.organizationId, 500) : Promise.resolve([])
    ]);

    const metaChannel =
      channels.find(isMetaChannelReady) ||
      channels.find((c) => c.provider === 'meta_cloud' && c.status === 'connected') ||
      channels.find((c) => c.provider === 'meta_cloud') ||
      null;

    const evoChannel =
      channels.find(isEvolutionChannelReady) ||
      channels.find((c) => c.provider === 'evolution' && c.status === 'connected') ||
      channels.find((c) => c.provider === 'evolution') ||
      null;

    const activeChannel = pickProspectingChannelFromList(channels, cfg.preferredProvider);
    const activeConnected = Boolean(
      activeChannel &&
        (activeChannel.provider === 'meta_cloud'
          ? isMetaChannelReady(activeChannel)
          : isEvolutionChannelReady(activeChannel))
    );
    const webhookBaseUrl = resolvePublicWebhookBaseUrl() || null;

    const convById = new Map(conversations.map((c) => [c.id, c]));
    const enrichedLeads: MasterProspectingLead[] = leads.map((lead) => {
      const matchedContact = contacts.find((c) =>
        phonesMatchBrazilianFlexible(c.phone_e164, lead.phoneE164)
      );
      const isSuppressed =
        suppressions.some((s) => phonesMatchBrazilianFlexible(s.phone_e164, lead.phoneE164)) ||
        Boolean(matchedContact && (matchedContact.suppressed || matchedContact.opt_in_status === 'opted_out'));
      const matchedConv =
        (lead.conversationId ? convById.get(lead.conversationId) : undefined) ||
        (matchedContact
          ? conversations.find((c) => c.contact_id === matchedContact.id)
          : undefined);

      let aiBlocked = false;
      let aiBlockReason: string | null = null;
      if (lead.status === 'opted_out') {
        aiBlocked = true;
        aiBlockReason = 'Opt-out registrado';
      } else if (lead.status === 'closed') {
        aiBlocked = true;
        aiBlockReason = 'Conversa encerrada';
      } else if (lead.status === 'hot_handoff' || lead.status === 'sale_accepted' || lead.status === 'converted') {
        aiBlocked = true;
        aiBlockReason = 'Handoff humano / venda encaminhada';
      } else if (isSuppressed) {
        aiBlocked = true;
        aiBlockReason = 'Contato bloqueado por opt-out/supressão';
      } else if (matchedConv && matchedConv.control_state !== 'BOT_ACTIVE') {
        aiBlocked = true;
        aiBlockReason =
          matchedConv.control_state === 'HUMAN_ACTIVE'
            ? 'Pausada por atendimento humano'
            : 'Conversa encerrada no canal';
      }

      return {
        ...lead,
        aiBlocked,
        aiBlockReason
      };
    });

    const counts = {
      total: enrichedLeads.length,
      queued: enrichedLeads.filter((l) => l.status === 'queued').length,
      contacted: enrichedLeads.filter((l) => l.status === 'contacted').length,
      talking: enrichedLeads.filter((l) => l.status === 'talking').length,
      saleAccepted: enrichedLeads.filter((l) => l.status === 'sale_accepted').length,
      hotHandoff: enrichedLeads.filter((l) => l.status === 'hot_handoff').length,
      converted: enrichedLeads.filter((l) => l.status === 'converted').length,
      optedOut: enrichedLeads.filter((l) => l.status === 'opted_out').length,
      closed: enrichedLeads.filter((l) => l.status === 'closed').length
    };

    return {
      config: toPublicConfig(cfg),
      channelStatus: {
        configuredOrg: Boolean(cfg.organizationId),
        connected: activeConnected,
        provider: activeChannel?.provider || null,
        isOfficial: activeChannel?.provider === 'meta_cloud',
        channelId: activeChannel?.id || null,
        channelName: activeChannel?.display_name || null,
        phoneE164: activeChannel?.phone_e164 || null,
        riskAccepted:
          activeChannel?.provider === 'meta_cloud'
            ? true
            : Boolean(activeChannel?.risk_ack_accepted_at),
        metaPhoneNumberId: metaChannel?.meta_phone_number_id || null,
        metaWabaId: metaChannel?.meta_waba_id || null,
        hasMetaChannel: Boolean(metaChannel),
        hasEvolutionChannel: Boolean(evoChannel),
        webhookBaseUrl,
        metaWebhookUrl: webhookBaseUrl
          ? `${webhookBaseUrl.replace(/\/+$/, '')}/api/comm/webhooks/meta`
          : null
      },
      daily,
      scheduler: {
        inFlight: scheduler.inFlight,
        inFlightStartedAt: scheduler.inFlightStartedAt,
        lastStartedAt: scheduler.lastStartedAt,
        nextAllowedAt: scheduler.nextAllowedAt,
        plannedAt: scheduler.plannedAt,
        lastIntervalMs: scheduler.lastIntervalMs,
        withinBusinessHours: isWithinBusinessHours(
          cfg.businessHoursStart,
          cfg.businessHoursEnd,
          cfg.timezone
        ),
        rotationCursor: scheduler.rotationCursor,
        recentDispatchLogs: scheduler.dispatchLogs.slice(0, 20)
      },
      counts,
      analytics: computeProspectingAnalytics(enrichedLeads),
      plansCatalog: DOISEME_COMMERCIAL_PLANS,
      leads: enrichedLeads
    };
  },

  async updateConfig(
    input: Omit<Partial<MasterProspectingConfig>, 'firstApproachVariations'> & {
      firstApproachVariations?: Array<{
        index?: number;
        key?: string;
        label?: string;
        template?: string;
        enabled?: boolean;
      }>;
    }
  ): Promise<MasterProspectingPublicConfig> {
    const existing = await this.getConfig();
    const explicitlyPassedSingleTemplate =
      typeof input.firstApproachTemplate === 'string' &&
      input.firstApproachTemplate.trim().length > 0 &&
      input.firstApproachTemplate.trim() !== existing.firstApproachTemplate &&
      !Array.isArray(input.firstApproachVariations);

    const clearedSingleTemplateOverride = Array.isArray(input.firstApproachVariations);

    const resolvedMinSeconds =
      input.randomIntervalMinSeconds !== undefined
        ? input.randomIntervalMinSeconds
        : input.randomIntervalMinMinutes !== undefined
          ? Math.round(Number(input.randomIntervalMinMinutes) * 60)
          : existing.randomIntervalMinSeconds;

    const resolvedMaxSeconds =
      input.randomIntervalMaxSeconds !== undefined
        ? input.randomIntervalMaxSeconds
        : input.randomIntervalMaxMinutes !== undefined
          ? Math.round(Number(input.randomIntervalMaxMinutes) * 60)
          : existing.randomIntervalMaxSeconds;

    const next = normalizeConfig({
      ...existing,
      ...input,
      randomIntervalMinSeconds: resolvedMinSeconds,
      randomIntervalMaxSeconds: resolvedMaxSeconds,
      useCustomSingleTemplate:
        input.useCustomSingleTemplate !== undefined
          ? Boolean(input.useCustomSingleTemplate)
          : clearedSingleTemplateOverride
            ? false
            : explicitlyPassedSingleTemplate
              ? true
              : existing.useCustomSingleTemplate,
      maxDiscountPercent: MAX_DISCOUNT_PERCENT,
      targetConversionRatePct: TARGET_CONVERSION_RATE_PCT,
      ingestTokenHash: existing.ingestTokenHash,
      ingestTokenLast4: existing.ingestTokenLast4,
      updatedAt: nowDate().toISOString()
    });

    if (next.enabled && !next.organizationId) {
      throw new CommDomainError(
        400,
        'PROSPECTING_ORG_REQUIRED',
        'Selecione o estabelecimento comercial que possui o WhatsApp conectado antes de ativar a Prospecção IA.'
      );
    }
    await writePlatformJson(CONFIG_KEY, next);
    return toPublicConfig(next);
  },

  async listMetaTemplatesForProspecting(): Promise<{
    ok: boolean;
    code: string;
    userMessage: string;
    channelId: string;
    channelName: string;
    wabaId: string | null;
    templates: MetaApprovedTemplateSummary[];
  }> {
    const cfg = await this.getConfig();
    if (!cfg.organizationId) {
      throw new CommDomainError(
        400,
        'PROSPECTING_ORG_REQUIRED',
        'Selecione e salve o estabelecimento comercial antes de consultar templates aprovados da Meta.'
      );
    }

    const channels = await commRepository.listChannels(cfg.organizationId);
    const metaChannel =
      channels.find(isMetaChannelReady) ||
      channels.find((c) => c.provider === 'meta_cloud' && c.status === 'connected') ||
      channels.find((c) => c.provider === 'meta_cloud') ||
      null;

    if (!metaChannel) {
      throw new CommDomainError(
        404,
        'META_CHANNEL_NOT_FOUND',
        'Nenhum canal WhatsApp Oficial (API Oficial da Meta) está cadastrado no perfil selecionado. Abra a Central de Comunicação desse perfil na aba API Oficial da Meta e conecte seu número primeiro.'
      );
    }

    const result = await fetchMetaApprovedTemplates(metaChannel);
    return {
      ...result,
      channelId: metaChannel.id,
      channelName: metaChannel.display_name,
      wabaId: metaChannel.meta_waba_id
    };
  },

  async rotateIngestToken(): Promise<{ token: string; config: MasterProspectingPublicConfig }> {
    const existing = await this.getConfig();
    const token = `dsm_b2b_${crypto.randomBytes(20).toString('hex')}`;
    const ingestTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const next: MasterProspectingConfig = {
      ...existing,
      ingestTokenHash,
      ingestTokenLast4: token.slice(-4),
      updatedAt: nowDate().toISOString()
    };
    await writePlatformJson(CONFIG_KEY, next);
    return { token, config: toPublicConfig(next) };
  },

  async verifyIngestToken(rawToken: string): Promise<boolean> {
    const token = String(rawToken || '').trim();
    if (!token || token.length < 16) return false;
    const cfg = await this.getConfig();
    if (!cfg.ingestTokenHash) return false;
    const candidateHash = crypto.createHash('sha256').update(token).digest('hex');
    const bufA = Buffer.from(candidateHash, 'utf8');
    const bufB = Buffer.from(cfg.ingestTokenHash, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  },

  async ingestLeads(
    rawItems: Array<{
      businessName?: string;
      businessType?: BeautyBusinessType | string;
      phone?: string;
      city?: string;
      neighborhood?: string;
      notes?: string;
    }>,
    source: 'manus' | 'manual' | 'csv'
  ): Promise<{
    addedCount: number;
    duplicateCount: number;
    invalidCount: number;
    leads: MasterProspectingLead[];
  }> {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new CommDomainError(400, 'EMPTY_LEADS_PAYLOAD', 'Informe pelo menos um contato válido.');
    }
    if (rawItems.length > 100) {
      throw new CommDomainError(
        400,
        'TOO_MANY_LEADS_AT_ONCE',
        'Envie no máximo 100 contatos por lote.'
      );
    }

    return enqueueLeadsMutation(async () => {
      const currentLeads = await readLeadsUnsafe();
      let addedCount = 0;
      let duplicateCount = 0;
      let invalidCount = 0;
      const now = nowDate().toISOString();
      const addedList: MasterProspectingLead[] = [];

      for (const item of rawItems) {
        const phoneE164 = normalizeBrE164(item?.phone);
        const businessName = String(item?.businessName || '')
          .replace(/[\x00-\x1F\x7F]/g, '')
          .trim()
          .slice(0, 100);
        if (!phoneE164 || phoneE164.length < 12 || !businessName) {
          invalidCount += 1;
          continue;
        }
        const alreadyExists =
          currentLeads.some((l) => phonesMatchBrazilianFlexible(l.phoneE164, phoneE164)) ||
          addedList.some((l) => phonesMatchBrazilianFlexible(l.phoneE164, phoneE164));
        if (alreadyExists) {
          duplicateCount += 1;
          continue;
        }

        const cleanNotes = String(item?.notes || '').trim().slice(0, 300);
        const businessType = normalizeBusinessType(item?.businessType, businessName, cleanNotes);

        addedList.push({
          id: crypto.randomUUID(),
          businessName,
          businessType,
          city: String(item?.city || '').trim().slice(0, 80),
          neighborhood: String(item?.neighborhood || '').trim().slice(0, 80),
          phoneE164,
          source,
          notes: cleanNotes,
          status: 'queued',
          aiTurnsCount: 0,
          approachIndex: null,
          approachKey: null,
          firstMessageSent: null,
          decisionMakerStatus: 'unknown',
          contactRole: null,
          identifiedNeed: null,
          chosenPlanId: null,
          billingCycle: null,
          regularPrice: null,
          discountPercent: null,
          finalPrice: null,
          agreedNextStep: null,
          ownerAlertSentAt: null,
          lastContactedAt: null,
          lastInboundAt: null,
          responseReceivedAt: null,
          decisionMakerReachedAt: null,
          qualifiedAt: null,
          saleAcceptedAt: null,
          paymentFormalizedAt: null,
          suppressedBeforeOutreach: false,
          summary: null,
          discoveredContactName: null,
          conversationId: null,
          createdAt: now,
          updatedAt: now
        });
        addedCount += 1;
      }

      const nextLeads = [...addedList, ...currentLeads].slice(0, MAX_LEADS_STORED);
      await writeLeadsUnsafe(nextLeads);

      return {
        addedCount,
        duplicateCount,
        invalidCount,
        leads: nextLeads
      };
    });
  },

  async updateLeadStatus(
    leadId: string,
    status: ProspectLeadStatus
  ): Promise<MasterProspectingLead> {
    const cfg = await this.getConfig();
    return enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      const idx = leads.findIndex((l) => l.id === leadId);
      if (idx < 0) {
        throw new CommDomainError(404, 'LEAD_NOT_FOUND', 'Lead não encontrado.');
      }
      const existing = leads[idx];
      const now = nowDate().toISOString();

      if ((status === 'talking' || status === 'queued') && cfg.organizationId) {
        await unlockLeadChannelRestrictions(cfg.organizationId, existing.phoneE164, existing.conversationId, now);
      }

      const updated: MasterProspectingLead = {
        ...existing,
        status,
        suppressedBeforeOutreach:
          status === 'talking' || status === 'queued' ? false : existing.suppressedBeforeOutreach,
        saleAcceptedAt:
          status === 'sale_accepted' || status === 'converted'
            ? existing.saleAcceptedAt || now
            : existing.saleAcceptedAt,
        paymentFormalizedAt:
          status === 'converted' ? existing.paymentFormalizedAt || now : existing.paymentFormalizedAt,
        updatedAt: now
      };
      leads[idx] = updated;
      await writeLeadsUnsafe(leads);
      return updated;
    });
  },

  async unlockLeadAi(leadId: string, ip?: string | null): Promise<MasterProspectingLead> {
    const cfg = await this.getConfig();
    return enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      const idx = leads.findIndex((l) => l.id === leadId);
      if (idx < 0) {
        throw new CommDomainError(404, 'LEAD_NOT_FOUND', 'Lead não encontrado.');
      }
      const existing = leads[idx];
      const now = nowDate().toISOString();

      if (cfg.organizationId) {
        await unlockLeadChannelRestrictions(
          cfg.organizationId,
          existing.phoneE164,
          existing.conversationId,
          now
        );
        await commRepository.insertAuditLog({
          id: crypto.randomUUID(),
          organization_id: cfg.organizationId,
          actor_user_id: null,
          actor_role: 'master',
          action: 'comm.b2b.ai_unlocked',
          resource_type: 'comm_prospect_lead',
          resource_id: existing.id,
          status: 'success',
          details_json: {
            lead_id: existing.id,
            previous_status: existing.status
          },
          ip: ip || null,
          created_at: now
        });
      }

      const nextStatus: ProspectLeadStatus =
        existing.lastContactedAt || existing.firstMessageSent || existing.lastInboundAt
          ? 'talking'
          : 'queued';

      const updated: MasterProspectingLead = {
        ...existing,
        status: nextStatus,
        suppressedBeforeOutreach: false,
        aiBlocked: false,
        aiBlockReason: null,
        updatedAt: now
      };
      leads[idx] = updated;
      await writeLeadsUnsafe(leads);
      return updated;
    });
  },

  async deleteLead(leadId: string): Promise<void> {
    await enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      const filtered = leads.filter((l) => l.id !== leadId);
      await writeLeadsUnsafe(filtered);
    });
  },

  async testSalesAgentSimulation(input: {
    businessName?: string;
    businessType?: BeautyBusinessType | string;
    city?: string;
    notes?: string;
    message: string;
    decisionMakerStatus?: DecisionMakerStatus;
    history?: Array<{ role: 'assistant' | 'user'; text: string }>;
  }): Promise<
    ProspectAiTurnDecision & {
      validatedOffer: ReturnType<typeof validateCommercialOffer> | null;
      previewOwnerSummary?: string;
    }
  > {
    const cleanMsg = String(input.message || '').trim();
    if (!cleanMsg) {
      throw new CommDomainError(400, 'EMPTY_MESSAGE', 'Digite uma mensagem simulada para testar a IA.');
    }
    const cfg = await this.getConfig();
    const businessName = String(input.businessName || 'Studio Bella Beauty').trim() || 'Studio Bella Beauty';
    const businessType = normalizeBusinessType(input.businessType, businessName, input.notes);
    const city = String(input.city || 'Curitiba').trim() || 'Curitiba';
    const notes = String(input.notes || 'Sem link de agendamento online na bio do Instagram.').trim();

    let decision: ProspectAiTurnDecision;
    try {
      decision = await generateProspectSalesTurn({
        businessName,
        businessType,
        city,
        neighborhood: 'Centro',
        notes,
        offerUrl: cfg.offerUrl,
        trialDays: cfg.trialDays,
        maxDiscountPercent: cfg.maxDiscountPercent,
        salesPlaybookPrompt: cfg.salesPlaybookPrompt,
        decisionMakerStatus: input.decisionMakerStatus || 'unknown',
        history: Array.isArray(input.history) ? input.history : [],
        latestUserMessage: cleanMsg
      });
    } catch (err: any) {
      const mapped = mapGeminiSdkError(err);
      throw new CommDomainError(mapped.statusCode, mapped.code, mapped.userMessage);
    }

    const validatedOffer = decision.chosenPlanId
      ? validateCommercialOffer({
          planId: decision.chosenPlanId,
          billingCycle: decision.billingCycle || 'monthly',
          discountPercent: decision.discountPercent ?? 0,
          maxDiscountPercent: cfg.maxDiscountPercent
        })
      : null;

    let previewOwnerSummary: string | undefined;
    if (decision.handoffToOwner) {
      const mockLead = normalizeLeadRecord({
        id: 'sim-preview',
        businessName,
        businessType,
        city,
        neighborhood: 'Centro',
        phoneE164: '+5541999998888',
        source: 'manual',
        decisionMakerStatus: decision.decisionMakerStatus || 'unknown',
        contactRole: decision.contactRole || null,
        identifiedNeed: decision.identifiedNeed || null,
        chosenPlanId: validatedOffer && validatedOffer.valid ? validatedOffer.planId : null,
        billingCycle: validatedOffer && validatedOffer.valid ? validatedOffer.billingCycle : null,
        regularPrice: validatedOffer && validatedOffer.valid ? validatedOffer.regularPrice : null,
        discountPercent: validatedOffer && validatedOffer.valid ? validatedOffer.discountPercent : null,
        finalPrice: validatedOffer && validatedOffer.valid ? validatedOffer.finalPrice : null,
        agreedNextStep: decision.agreedNextStep || null,
        discoveredContactName: decision.discoveredContactName || null,
        summary: decision.summaryForOwner
      });
      previewOwnerSummary = buildOwnerCommercialSummaryMessage({
        lead: mockLead,
        latestMessage: cleanMsg,
        summary: decision.summaryForOwner,
        saleAccepted: decision.stage === 'sale_accepted'
      });
    }

    return {
      ...decision,
      validatedOffer,
      previewOwnerSummary
    };
  },

  async dispatchNextOutreach(options?: {
    leadId?: string | null;
    bypassCadenceCheck?: boolean;
  }): Promise<{
    dispatched: boolean;
    reasonCode?: string;
    message: string;
    lead?: MasterProspectingLead;
    approachIndex?: number | null;
    plannedAt?: string;
    actualSentAt?: string;
    nextAllowedAt?: string | null;
    intervalMs?: number | null;
  }> {
    const cfg = await this.getConfig();
    if (!cfg.organizationId) {
      return {
        dispatched: false,
        reasonCode: 'ORG_NOT_SELECTED',
        message: 'Selecione o estabelecimento comercial com chip conectado antes de disparar.'
      };
    }

    if (!cfg.enabled) {
      return {
        dispatched: false,
        reasonCode: 'PROSPECTING_DISABLED',
        message:
          'Marque e salve "Ativar Luna (Assistente Comercial Virtual da Doiseme)" antes de disparar para que a Luna responda aos leads.'
      };
    }

    const channel = await resolveActiveProspectingChannel(
      cfg.organizationId,
      cfg.preferredProvider
    );
    if (!channel) {
      return {
        dispatched: false,
        reasonCode:
          cfg.preferredProvider === 'meta_cloud'
            ? 'META_CHANNEL_NOT_READY'
            : 'EVOLUTION_CHANNEL_NOT_READY',
        message:
          cfg.preferredProvider === 'meta_cloud'
            ? 'Conecte o canal WhatsApp Oficial (API Oficial da Meta) na Central de Comunicação do estabelecimento comercial selecionado.'
            : 'Conecte o WhatsApp Oficial (Meta Cloud API) ou o canal Evolution API (com termo aceito) na Central de Comunicação do estabelecimento selecionado.'
      };
    }

    if (channel.provider === 'evolution' && !isEvolutionChannelReady(channel)) {
      return {
        dispatched: false,
        reasonCode: 'EVOLUTION_CHANNEL_NOT_READY',
        message:
          'Conecte o canal Evolution API e aceite o termo de uso na Central de Comunicação do estabelecimento comercial selecionado.'
      };
    }

    if (channel.provider === 'meta_cloud') {
      if (!isMetaChannelReady(channel)) {
        return {
          dispatched: false,
          reasonCode: 'META_CHANNEL_NOT_READY',
          message:
            'Valide a conexão do canal WhatsApp Oficial (Phone Number ID + Token da Meta) na Central de Comunicação antes de disparar.'
        };
      }
      if (!cfg.metaTemplateName || !isValidMetaTemplateName(cfg.metaTemplateName)) {
        return {
          dispatched: false,
          reasonCode: 'META_TEMPLATE_REQUIRED',
          message:
            'Para iniciar 1ª abordagem pela API Oficial da Meta, informe ou selecione um Template Aprovado na configuração da Luna e salve.'
        };
      }
      if (!isValidMetaLanguageCode(cfg.metaTemplateLanguage)) {
        return {
          dispatched: false,
          reasonCode: 'META_INVALID_LANGUAGE_CODE',
          message: 'Código de idioma do template da Meta inválido (use ex.: pt_BR).'
        };
      }
    }

    const lockId = crypto.randomUUID();

    interface PreparedDispatch {
      blocked?: {
        dispatched: false;
        reasonCode: string;
        message: string;
        nextAllowedAt?: string | null;
      };
      lead?: MasterProspectingLead;
      leadIdx?: number;
      contact?: CommContact;
      conversation?: CommConversation;
      body?: string;
      metaTemplateComponents?: unknown[];
      metaRenderedParams?: string[];
      plannedAt?: string;
      approachIndex?: number | null;
      approachKey?: string | null;
      nextRotationCursor?: number;
    }

    // Phase A: Atomic pre-check & acquire persistent single-flight lock inside queue
    const prepared: PreparedDispatch = await enqueueLeadsMutation(async () => {
      const scheduler = await readSchedulerUnsafe();
      if (scheduler.inFlight) {
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'OUTREACH_IN_PROGRESS',
            message: 'Já existe uma inicialização de conversa em andamento. Aguarde a conclusão.'
          }
        };
      }

      if (
        !options?.bypassCadenceCheck &&
        !isWithinBusinessHours(cfg.businessHoursStart, cfg.businessHoursEnd, cfg.timezone)
      ) {
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'OUTSIDE_BUSINESS_HOURS',
            message: `Fora da janela comercial (${cfg.businessHoursStart} às ${cfg.businessHoursEnd}).`
          }
        };
      }

      const daily = await readDailyTracker(cfg.timezone);

      if (!options?.bypassCadenceCheck) {
        const currentMs = nowMs();
        const scheduledMs = scheduler.nextAllowedAt ? Date.parse(scheduler.nextAllowedAt) : NaN;
        const lastCompletedMs = scheduler.lastCompletedAt ? Date.parse(scheduler.lastCompletedAt) : NaN;
        const maxWindowMs = Number.isFinite(lastCompletedMs)
          ? lastCompletedMs + cfg.randomIntervalMaxSeconds * 1000
          : NaN;
        const effectiveScheduledMs =
          Number.isFinite(scheduledMs) && Number.isFinite(maxWindowMs)
            ? Math.min(scheduledMs, maxWindowMs)
            : scheduledMs;
        if (Number.isFinite(effectiveScheduledMs) && currentMs < effectiveScheduledMs) {
          const waitSec = Math.ceil((effectiveScheduledMs - currentMs) / 1000);
          return {
            blocked: {
              dispatched: false,
              reasonCode: 'CADENCE_COOLDOWN',
              message: `Aguarde ${waitSec}s até o próximo horário agendado (intervalo aleatório de ${formatIntervalSeconds(cfg.randomIntervalMinSeconds)}–${formatIntervalSeconds(cfg.randomIntervalMaxSeconds)}).`,
              nextAllowedAt: new Date(effectiveScheduledMs).toISOString()
            }
          };
        }
        if (!scheduler.nextAllowedAt && daily.lastSentAt) {
          const elapsedMs = currentMs - Date.parse(daily.lastSentAt);
          const minGapMs = cfg.randomIntervalMinSeconds * 1000;
          if (Number.isFinite(elapsedMs) && elapsedMs < minGapMs) {
            const waitSec = Math.ceil((minGapMs - elapsedMs) / 1000);
            return {
              blocked: {
                dispatched: false,
                reasonCode: 'CADENCE_COOLDOWN',
                message: `Aguarde ${waitSec}s para manter o intervalo mínimo entre novas conversas.`
              }
            };
          }
        }
      }

      const leads = await readLeadsUnsafe();
      const targetIdx = options?.leadId
        ? leads.findIndex((l) => l.id === options.leadId && l.status === 'queued')
        : leads.findIndex((l) => l.status === 'queued');

      if (targetIdx < 0) {
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'QUEUE_EMPTY',
            message: 'Nenhum lead na fila aguardando 1ª abordagem.'
          }
        };
      }

      const lead = leads[targetIdx];

      // Prevent duplicate 1st outreach if another lead record with the same phone was already contacted/handled
      const duplicateHandledLead = leads.find(
        (other) =>
          other.id !== lead.id &&
          other.status !== 'queued' &&
          phonesMatchBrazilianFlexible(other.phoneE164, lead.phoneE164)
      );
      const nowIso = nowDate().toISOString();
      if (duplicateHandledLead) {
        leads[targetIdx] = {
          ...lead,
          status: 'closed',
          aiBlocked: true,
          aiBlockReason: `Telefone já abordado anteriormente no registro "${duplicateHandledLead.businessName}".`,
          updatedAt: nowIso
        };
        await writeLeadsUnsafe(leads);
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'DUPLICATE_PHONE_ALREADY_CONTACTED',
            message: `Contato ${lead.businessName} já possui abordagem registrada em outro lead.`
          }
        };
      }

      const suppression = await commRepository.getSuppression(cfg.organizationId, lead.phoneE164);

      if (suppression) {
        leads[targetIdx] = {
          ...lead,
          status: 'opted_out',
          suppressedBeforeOutreach: true,
          updatedAt: nowIso
        };
        await writeLeadsUnsafe(leads);
        scheduler.dispatchLogs.unshift({
          id: crypto.randomUUID(),
          leadId: lead.id,
          businessName: lead.businessName,
          approachIndex: null,
          plannedAt: nowIso,
          actualSentAt: null,
          intervalMs: null,
          nextAllowedAt: scheduler.nextAllowedAt,
          result: 'blocked',
          reasonCode: 'CONTACT_SUPPRESSED',
          detail: 'Contato bloqueado na lista de descadastro/opt-out.'
        });
        await writeSchedulerUnsafe(scheduler);
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'CONTACT_SUPPRESSED',
            message: `Contato ${lead.businessName} está na lista de descadastro/bloqueio.`
          }
        };
      }

      let body: string;
      let approachIndex: number | null = null;
      let approachKey: string | null = null;
      let nextRotationCursor = scheduler.rotationCursor;
      let metaTemplateComponents: unknown[] | undefined;
      let metaRenderedParams: string[] = [];

      if (channel.provider === 'meta_cloud') {
        metaRenderedParams = cfg.metaTemplateBodyParams.map((rawParam) =>
          renderMetaParamForLead(rawParam, lead)
        );
        metaTemplateComponents = buildMetaTemplateComponents(metaRenderedParams);
        body = renderMetaPreviewBody(cfg, lead, metaRenderedParams);
        approachIndex = null;
        approachKey = `meta:${cfg.metaTemplateName}`;
      } else {
        const picked = pickApproachForLead(cfg, scheduler);
        body = renderApproachMessageForLead(picked.template, lead);
        approachIndex = picked.variation ? picked.variation.index : null;
        approachKey = picked.variation ? picked.variation.key : null;
        nextRotationCursor = picked.nextRotationCursor;
      }

      const existingContact = await commRepository.getContactByPhone(
        cfg.organizationId,
        lead.phoneE164
      );
      const contact: CommContact = await commRepository.upsertContact({
        ...(existingContact || {
          id: crypto.randomUUID(),
          organization_id: cfg.organizationId,
          phone_e164: lead.phoneE164,
          name: lead.businessName,
          email: null,
          client_id: null,
          source_product: 'manual',
          opt_in_status: 'unknown',
          consent_source: null,
          consent_at: null,
          opted_out_at: null,
          opt_out_reason: null,
          suppressed: false,
          suppressed_at: null,
          metadata_json: {},
          created_at: nowIso,
          updated_at: nowIso
        }),
        name: existingContact?.name || lead.businessName,
        updated_at: nowIso
      });

      let conversation = await commRepository.findConversationByChannelAndContact(
        cfg.organizationId,
        channel.id,
        contact.id
      );
      conversation = await commRepository.upsertConversation({
        ...(conversation || {
          id: crypto.randomUUID(),
          organization_id: cfg.organizationId,
          channel_id: channel.id,
          contact_id: contact.id,
          control_state: 'BOT_ACTIVE',
          assigned_user_id: null,
          human_paused_until: null,
          takeover_reason: null,
          source_product: 'manual',
          last_inbound_at: null,
          last_outbound_at: null,
          last_message_at: null,
          unread_count: 0,
          created_at: nowIso,
          updated_at: nowIso
        }),
        control_state: 'BOT_ACTIVE',
        human_paused_until: null,
        takeover_reason: null,
        updated_at: nowIso
      });

      // Check existing conversation messages for an already-sent B2B outreach to prevent cross-lead duplicates
      const priorConvMsgs = await commRepository.listMessages(
        cfg.organizationId,
        conversation.id,
        30
      );
      const alreadyOutreachedInConv = priorConvMsgs.find(
        (m) =>
          m.direction === 'outbound' &&
          m.status === 'sent' &&
          m.metadata_json &&
          (m.metadata_json as Record<string, unknown>).b2b_prospecting === true
      );
      if (alreadyOutreachedInConv) {
        leads[targetIdx] = {
          ...lead,
          status: 'contacted',
          firstMessageSent: lead.firstMessageSent || alreadyOutreachedInConv.body,
          lastContactedAt: lead.lastContactedAt || alreadyOutreachedInConv.created_at,
          conversationId: conversation.id,
          updatedAt: nowIso
        };
        await writeLeadsUnsafe(leads);
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'CONVERSATION_ALREADY_PROSPECTED',
            message: `Conversa já recebeu abordagem comercial anterior para ${lead.businessName}.`
          }
        };
      }

      // Reserve DB idempotency BEFORE calling external provider so multi-instance/retry races cannot duplicate
      const idempotencyKey = `b2b:first:${lead.id}`;
      const isMetaTemplate = channel.provider === 'meta_cloud';
      const { created: reserved, message: reservedMsg } = await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: cfg.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: isMetaTemplate ? 'template' : 'text',
        body,
        template_name: isMetaTemplate ? cfg.metaTemplateName : null,
        template_category: isMetaTemplate ? cfg.metaTemplateCategory : null,
        status: 'queued',
        error_code: null,
        error_message: null,
        actor_type: 'automation',
        actor_user_id: null,
        idempotency_key: idempotencyKey,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: 'first_approach',
          dispatch_state: 'in_flight',
          provider: channel.provider,
          approach_index: approachIndex,
          approach_key: approachKey,
          lead_id: lead.id,
          ...(isMetaTemplate
            ? {
                meta_template_name: cfg.metaTemplateName,
                meta_template_language: cfg.metaTemplateLanguage,
                meta_template_params: metaRenderedParams || []
              }
            : {})
        },
        created_at: nowIso,
        updated_at: nowIso
      });

      if (!reserved) {
        leads[targetIdx] = {
          ...lead,
          status: reservedMsg.status === 'sent' ? 'contacted' : 'closed',
          firstMessageSent: lead.firstMessageSent || reservedMsg.body || body,
          lastContactedAt: lead.lastContactedAt || reservedMsg.created_at || nowIso,
          conversationId: conversation.id,
          updatedAt: nowIso
        };
        await writeLeadsUnsafe(leads);
        return {
          blocked: {
            dispatched: false,
            reasonCode: 'IDEMPOTENT_DUPLICATE_PREVENTED',
            message: `Envio já registrado para ${lead.businessName}. Reenvio bloqueado para evitar duplicidade.`
          }
        };
      }

      const plannedAt =
        scheduler.nextAllowedAt &&
        Date.parse(scheduler.nextAllowedAt) <= nowMs() &&
        !options?.bypassCadenceCheck
          ? scheduler.nextAllowedAt
          : nowIso;

      // Mark inFlight BEFORE releasing queue lock so concurrent calls fail fast with OUTREACH_IN_PROGRESS
      scheduler.inFlight = true;
      scheduler.inFlightLockId = lockId;
      scheduler.inFlightStartedAt = nowIso;
      scheduler.plannedAt = plannedAt;
      await writeSchedulerUnsafe(scheduler);

      return {
        lead,
        leadIdx: targetIdx,
        contact,
        conversation,
        reservedMessageId: reservedMsg.id,
        idempotencyKey,
        body,
        metaTemplateComponents,
        metaRenderedParams,
        plannedAt,
        approachIndex,
        approachKey,
        nextRotationCursor
      };
    });

    if (prepared.blocked) {
      return prepared.blocked;
    }

    const {
      lead,
      contact,
      conversation,
      reservedMessageId,
      idempotencyKey,
      body,
      metaTemplateComponents,
      metaRenderedParams,
      plannedAt,
      approachIndex,
      approachKey,
      nextRotationCursor
    } = prepared as {
      lead: MasterProspectingLead;
      leadIdx: number;
      contact: CommContact;
      conversation: CommConversation;
      reservedMessageId: string;
      idempotencyKey: string;
      body: string;
      metaTemplateComponents?: unknown[];
      metaRenderedParams?: string[];
      plannedAt: string;
      approachIndex: number | null;
      approachKey: string | null;
      nextRotationCursor: number;
    };

    // Phase B: Send 1st approach message outside mutation lock while inFlight=true and DB idempotency row prevent concurrency
    const adapter = getProviderAdapter(channel.provider);
    let sendRes: Awaited<ReturnType<typeof adapter.sendText>>;
    try {
      markBotOutboundSent(channel.id, body);
      if (channel.provider === 'meta_cloud' && adapter.sendTemplate) {
        sendRes = await adapter.sendTemplate({
          channel,
          toPhoneE164: lead.phoneE164,
          templateName: cfg.metaTemplateName,
          languageCode: cfg.metaTemplateLanguage,
          components: metaTemplateComponents,
          idempotencyKey
        });
      } else {
        sendRes = await adapter.sendText({
          channel,
          toPhoneE164: lead.phoneE164,
          body,
          idempotencyKey
        });
      }
    } catch (err: any) {
      sendRes = {
        ok: false,
        code: 'DISPATCH_EXCEPTION',
        userMessage: String(err?.message || 'Erro inesperado ao enviar 1ª abordagem.')
      };
    }

    // Phase C: Persist execution result, random interval schedule, and transition lead out of queued (NEVER loop on failed/timeout)
    return enqueueLeadsMutation(async () => {
      const sentAt = nowDate().toISOString();
      const scheduler = await readSchedulerUnsafe();
      if (scheduler.inFlightLockId === lockId || scheduler.inFlight) {
        scheduler.inFlight = false;
        scheduler.inFlightLockId = null;
        scheduler.inFlightStartedAt = null;
      }

      const isMetaTemplate = channel.provider === 'meta_cloud';
      await commRepository.updateMessage(cfg.organizationId, reservedMessageId, {
        external_message_id:
          typeof sendRes.details?.externalMessageId === 'string'
            ? sendRes.details.externalMessageId
            : null,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: 'first_approach',
          dispatch_state: sendRes.ok ? 'sent' : 'failed',
          provider: channel.provider,
          approach_index: approachIndex,
          approach_key: approachKey,
          lead_id: lead.id,
          ...(isMetaTemplate
            ? {
                meta_template_name: cfg.metaTemplateName,
                meta_template_language: cfg.metaTemplateLanguage,
                meta_template_params: metaRenderedParams || []
              }
            : {})
        },
        updated_at: sentAt
      });

      const intervalMs = pickRandomIntervalMs(
        cfg.randomIntervalMinSeconds,
        cfg.randomIntervalMaxSeconds
      );
      const nextAllowedAt = new Date(Date.parse(sentAt) + intervalMs).toISOString();

      if (!sendRes.ok) {
        // Always advance cadence cooldown on failure so workers NEVER spin every 10s
        scheduler.lastStartedAt = plannedAt;
        scheduler.lastCompletedAt = sentAt;
        scheduler.nextAllowedAt = nextAllowedAt;
        scheduler.plannedAt = nextAllowedAt;
        scheduler.lastIntervalMs = intervalMs;
        scheduler.dispatchLogs.unshift({
          id: crypto.randomUUID(),
          leadId: lead.id,
          businessName: lead.businessName,
          approachIndex,
          plannedAt,
          actualSentAt: null,
          intervalMs,
          nextAllowedAt,
          result: 'failed',
          reasonCode: sendRes.code || 'SEND_FAILED',
          detail: sendRes.userMessage || 'Falha no envio da 1ª abordagem.'
        });
        await writeSchedulerUnsafe(scheduler);

        const isUncertainDelivery =
          sendRes.code === 'EVOLUTION_TIMEOUT' ||
          sendRes.code === 'META_TIMEOUT' ||
          sendRes.code === 'EVOLUTION_NETWORK_ERROR' ||
          sendRes.code === 'EVOLUTION_INVALID_RESPONSE' ||
          sendRes.code === 'DISPATCH_EXCEPTION' ||
          /\b(502|504|timeout|bad gateway)\b/i.test(String(sendRes.userMessage || ''));

        // NEVER leave a lead in 'queued' after an attempt — avoids duplicate WhatsApp loops!
        const leads = await readLeadsUnsafe();
        const idx = leads.findIndex((l) => l.id === lead.id);
        if (idx >= 0) {
          leads[idx] = {
            ...leads[idx],
            status: isUncertainDelivery ? 'contacted' : 'closed',
            firstMessageSent: isUncertainDelivery ? body : leads[idx].firstMessageSent,
            lastContactedAt: isUncertainDelivery ? sentAt : leads[idx].lastContactedAt,
            conversationId: conversation.id,
            aiBlocked: !isUncertainDelivery,
            aiBlockReason: isUncertainDelivery
              ? null
              : sendRes.userMessage || 'Falha ao enviar 1ª abordagem.',
            summary: isUncertainDelivery
              ? '1ª abordagem enviada com confirmação incerta da API (timeout/502). Reenvio automático bloqueado para evitar mensagens repetidas.'
              : leads[idx].summary,
            updatedAt: sentAt
          };
          await writeLeadsUnsafe(leads);
        }

        return {
          dispatched: false,
          reasonCode: sendRes.code,
          message:
            sendRes.userMessage ||
            (isMetaTemplate
              ? 'Falha ao enviar template pela API Oficial da Meta.'
              : 'Falha ao enviar abordagem pela Evolution API.'),
          plannedAt,
          nextAllowedAt,
          intervalMs
        };
      }

      scheduler.lastStartedAt = plannedAt;
      scheduler.lastCompletedAt = sentAt;
      scheduler.nextAllowedAt = nextAllowedAt;
      scheduler.plannedAt = nextAllowedAt;
      scheduler.lastIntervalMs = intervalMs;
      scheduler.rotationCursor = nextRotationCursor;
      scheduler.dispatchLogs.unshift({
        id: crypto.randomUUID(),
        leadId: lead.id,
        businessName: lead.businessName,
        approachIndex,
        plannedAt,
        actualSentAt: sentAt,
        intervalMs,
        nextAllowedAt,
        result: 'sent',
        reasonCode: 'DISPATCHED',
        detail: isMetaTemplate
          ? `Template oficial "${cfg.metaTemplateName}" enviado via Meta API · próximo em ${Math.round(intervalMs / 1000)}s.`
          : approachIndex
            ? `Abordagem ${approachIndex} enviada · próximo em ${Math.round(intervalMs / 1000)}s.`
            : `1ª abordagem enviada · próximo em ${Math.round(intervalMs / 1000)}s.`
      });
      await writeSchedulerUnsafe(scheduler);

      await commRepository.upsertConversation({
        ...conversation,
        last_outbound_at: sentAt,
        last_message_at: sentAt,
        updated_at: sentAt
      });
      await incrementDailyTracker(cfg.timezone, sentAt);

      const leads = await readLeadsUnsafe();
      const idx = leads.findIndex((l) => l.id === lead.id);
      const updatedLead: MasterProspectingLead = {
        ...(idx >= 0 ? leads[idx] : lead),
        status: 'contacted',
        approachIndex,
        approachKey,
        firstMessageSent: body,
        lastContactedAt: sentAt,
        conversationId: conversation.id,
        updatedAt: sentAt
      };
      if (idx >= 0) {
        leads[idx] = updatedLead;
        await writeLeadsUnsafe(leads);
      }

      return {
        dispatched: true,
        message: `1ª abordagem enviada para ${lead.businessName}!`,
        lead: updatedLead,
        approachIndex,
        plannedAt,
        actualSentAt: sentAt,
        nextAllowedAt,
        intervalMs
      };
    });
  },

  /**
   * Automatic queue tick invoked by the backend worker, cron, or active panel.
   * Respects enabled flag, business hours, daily cap, single-flight lock, and 30s-90s random interval.
   */
  async runScheduledOutreachTick(): Promise<{
    attempted: boolean;
    dispatched: boolean;
    reasonCode?: string;
    message?: string;
    nextAllowedAt?: string | null;
  }> {
    const cfg = await this.getConfig();
    if (!cfg.enabled || !cfg.organizationId) {
      return {
        attempted: false,
        dispatched: false,
        reasonCode: 'PROSPECTING_DISABLED_OR_NO_ORG'
      };
    }

    const leads = await readLeadsUnsafe();
    if (!leads.some((l) => l.status === 'queued')) {
      return {
        attempted: false,
        dispatched: false,
        reasonCode: 'QUEUE_EMPTY'
      };
    }

    const outcome = await this.dispatchNextOutreach({ bypassCadenceCheck: false });
    return {
      attempted: true,
      dispatched: outcome.dispatched,
      reasonCode: outcome.reasonCode,
      message: outcome.message,
      nextAllowedAt: outcome.nextAllowedAt
    };
  },

  /**
   * Returns true when this organization/profile is currently selected as the Master B2B prospecting channel.
   * While selected here, the organization's default tenant/barbershop booking bot MUST NOT reply.
   */
  async isOrganizationDedicatedToProspecting(organizationId: string): Promise<boolean> {
    if (!organizationId) return false;
    const cfg = await this.getConfig();
    return Boolean(cfg.organizationId && cfg.organizationId === organizationId);
  },

  /**
   * Intercepts inbound WhatsApp messages exclusively on the configured B2B commercial organization's channel.
   * Returns { handled: false } immediately for all other tenant accounts.
   * While cfg.organizationId matches params.channel.organization_id, ALWAYS returns { handled: true }
   * (even if paused or non-lead with engageAllInboundOnChannel=false) so the legacy/tenant barbearia bot never responds on this chip.
   */
  async handleInboundMessageIfActive(params: {
    channel: CommChannelRecord;
    contact: CommContact;
    conversation: CommConversation;
    inboundMessage: CommMessage;
    ip?: string | null;
  }): Promise<{ handled: boolean; replied: boolean; reason?: string }> {
    const cfg = await this.getConfig();
    if (!cfg.organizationId || cfg.organizationId !== params.channel.organization_id) {
      return { handled: false, replied: false };
    }

    if (!cfg.enabled) {
      return { handled: true, replied: false, reason: 'PROSPECTING_PAUSED_TENANT_BOT_SUPPRESSED' };
    }

    const bodyText = String(params.inboundMessage.body || '').trim();
    if (!bodyText) {
      return { handled: true, replied: false, reason: 'EMPTY_INBOUND_BODY' };
    }

    return enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      let leadIdx = leads.findIndex((l) =>
        phonesMatchBrazilianFlexible(l.phoneE164, params.contact.phone_e164)
      );
      const now = nowDate().toISOString();

      if (leadIdx < 0) {
        if (!cfg.engageAllInboundOnChannel) {
          return {
            handled: true,
            replied: false,
            reason: 'NON_LEAD_IGNORED_TENANT_BOT_SUPPRESSED'
          };
        }
        const contactName = params.contact.name?.trim() || 'Espaço Beleza Contato';
        const newLead = normalizeLeadRecord({
          id: crypto.randomUUID(),
          businessName: contactName,
          businessType: normalizeBusinessType(undefined, contactName, undefined),
          city: '',
          neighborhood: '',
          phoneE164: params.contact.phone_e164,
          source: 'inbound',
          notes: 'Iniciou contato direto no número comercial.',
          status: 'talking',
          aiTurnsCount: 0,
          ownerAlertSentAt: null,
          lastContactedAt: null,
          lastInboundAt: now,
          responseReceivedAt: now,
          summary: null,
          discoveredContactName: params.contact.name?.trim() || null,
          conversationId: params.conversation.id,
          createdAt: now,
          updatedAt: now
        });
        leads.unshift(newLead);
        leadIdx = 0;
        await writeLeadsUnsafe(leads);
      }

      const lead = leads[leadIdx];

      // Maintain mandatory automation stop conditions (NEVER stop by fixed turn count!):
      // 1) Human takeover active, 2) Conversation closed, 3) Sale accepted / Hot handoff / Converted / Opted-out / Closed
      if (
        params.conversation.control_state === 'HUMAN_ACTIVE' ||
        params.conversation.control_state === 'CLOSED' ||
        lead.status === 'sale_accepted' ||
        lead.status === 'hot_handoff' ||
        lead.status === 'converted' ||
        lead.status === 'opted_out' ||
        lead.status === 'closed'
      ) {
        leads[leadIdx] = {
          ...lead,
          lastInboundAt: now,
          responseReceivedAt: lead.responseReceivedAt || now,
          conversationId: params.conversation.id,
          updatedAt: now
        };
        await writeLeadsUnsafe(leads);
        return { handled: true, replied: false, reason: 'LEAD_ALREADY_HANDED_OFF_OR_CLOSED' };
      }

      // Check suppression list proactively
      const existingSuppression = await commRepository.getSuppression(
        params.channel.organization_id,
        params.contact.phone_e164
      );
      if (existingSuppression) {
        leads[leadIdx] = {
          ...lead,
          status: 'opted_out',
          lastInboundAt: now,
          conversationId: params.conversation.id,
          updatedAt: now
        };
        await writeLeadsUnsafe(leads);
        return { handled: true, replied: false, reason: 'CONTACT_SUPPRESSED' };
      }

      // Load latest messages and isolate current B2B prospecting session so prior legacy barbershop messages never pollute Luna's memory
      const recentMsgs = await commRepository.listMessages(
        params.channel.organization_id,
        params.conversation.id,
        60
      );
      const leadAnchorMs = Number.isFinite(Date.parse(lead.createdAt))
        ? Date.parse(lead.createdAt) - 120_000
        : 0;
      const firstB2bMsg = recentMsgs.find(
        (m) => m.metadata_json && (m.metadata_json as Record<string, unknown>).b2b_prospecting === true
      );
      const sessionStartMs =
        firstB2bMsg && Number.isFinite(Date.parse(firstB2bMsg.created_at))
          ? Date.parse(firstB2bMsg.created_at) - 60_000
          : leadAnchorMs;

      const history = recentMsgs
        .filter((m) => {
          if (m.id === params.inboundMessage.id || !m.body?.trim()) return false;
          const meta =
            m.metadata_json && typeof m.metadata_json === 'object'
              ? (m.metadata_json as Record<string, unknown>)
              : null;
          if (m.direction === 'outbound' && m.actor_type === 'automation' && !meta?.b2b_prospecting) {
            return false;
          }
          if (sessionStartMs > 0 && Number.isFinite(Date.parse(m.created_at))) {
            return Date.parse(m.created_at) >= sessionStartMs;
          }
          return true;
        })
        .map((m) => ({
          role: (m.direction === 'outbound' ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.body
        }));

      let decision: ProspectAiTurnDecision;
      try {
        decision = await generateProspectSalesTurn({
          businessName: lead.businessName,
          businessType: lead.businessType,
          city: lead.city,
          neighborhood: lead.neighborhood,
          notes: lead.notes,
          offerUrl: cfg.offerUrl,
          trialDays: cfg.trialDays,
          maxDiscountPercent: cfg.maxDiscountPercent,
          salesPlaybookPrompt: cfg.salesPlaybookPrompt,
          decisionMakerStatus: lead.decisionMakerStatus,
          history,
          latestUserMessage: bodyText
        });
      } catch (err: any) {
        const mapped = mapGeminiSdkError(err);
        await commRepository.insertAuditLog({
          id: crypto.randomUUID(),
          organization_id: params.channel.organization_id,
          actor_user_id: null,
          actor_role: 'system',
          action: 'comm.b2b.ai_error',
          resource_type: 'comm_conversation',
          resource_id: params.conversation.id,
          status: 'failed',
          details_json: {
            code: mapped.code,
            message: mapped.userMessage,
            lead_id: lead.id
          },
          ip: params.ip || null,
          created_at: nowDate().toISOString()
        });
        return { handled: true, replied: false, reason: mapped.code };
      }

      // Validate commercial plan & discount on backend before applying or recording offer
      const validatedOffer = decision.chosenPlanId
        ? validateCommercialOffer({
            planId: decision.chosenPlanId,
            billingCycle: decision.billingCycle || 'monthly',
            discountPercent: decision.discountPercent ?? 0,
            maxDiscountPercent: cfg.maxDiscountPercent
          })
        : null;

      if (decision.stage === 'sale_accepted' && (!validatedOffer || !validatedOffer.valid)) {
        decision = {
          ...decision,
          stage: 'hot_handoff',
          handoffToOwner: true,
          shouldPauseAutomation: true,
          reply:
            'Para confirmar o plano e os valores com total segurança, vou passar agora mesmo para o nosso responsável comercial finalizar com você.'
        };
      }

      const idempotencyKey = `b2b:ai:${params.channel.id}:${params.inboundMessage.id}`;
      const rawRemoteJid =
        params.inboundMessage.metadata_json &&
        typeof params.inboundMessage.metadata_json === 'object' &&
        typeof (params.inboundMessage.metadata_json as Record<string, unknown>).remote_jid === 'string'
          ? String((params.inboundMessage.metadata_json as Record<string, unknown>).remote_jid)
          : null;

      const reservedAt = nowDate().toISOString();
      const { created: aiReserved, message: reservedAiMsg } = await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: params.channel.organization_id,
        conversation_id: params.conversation.id,
        channel_id: params.channel.id,
        contact_id: params.contact.id,
        provider: params.channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: 'text',
        body: decision.reply,
        template_name: null,
        template_category: null,
        status: 'queued',
        error_code: null,
        error_message: null,
        actor_type: 'automation',
        actor_user_id: null,
        idempotency_key: idempotencyKey,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: decision.stage,
          lead_id: lead.id,
          dispatch_state: 'in_flight',
          handoff: decision.handoffToOwner,
          chosen_plan_id: validatedOffer && validatedOffer.valid ? validatedOffer.planId : null,
          discount_percent: validatedOffer && validatedOffer.valid ? validatedOffer.discountPercent : null
        },
        created_at: reservedAt,
        updated_at: reservedAt
      });

      if (!aiReserved) {
        return { handled: true, replied: false, reason: 'IDEMPOTENT_AI_REPLY_ALREADY_RESERVED' };
      }

      const adapter = getProviderAdapter(params.channel.provider);
      markBotOutboundSent(params.channel.id, decision.reply);
      let sendRes: Awaited<ReturnType<typeof adapter.sendText>>;
      try {
        sendRes = await adapter.sendText({
          channel: params.channel,
          toPhoneE164: params.contact.phone_e164,
          remoteJid: rawRemoteJid,
          body: decision.reply,
          idempotencyKey
        });
      } catch (err: any) {
        sendRes = {
          ok: false,
          code: 'AI_SEND_EXCEPTION',
          userMessage: String(err?.message || 'Erro ao enviar resposta da Luna.')
        };
      }

      const finishedAt = nowDate().toISOString();
      await commRepository.updateMessage(params.channel.organization_id, reservedAiMsg.id, {
        external_message_id:
          typeof sendRes.details?.externalMessageId === 'string'
            ? sendRes.details.externalMessageId
            : null,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: decision.stage,
          lead_id: lead.id,
          dispatch_state: sendRes.ok ? 'sent' : 'failed',
          handoff: decision.handoffToOwner,
          chosen_plan_id: validatedOffer && validatedOffer.valid ? validatedOffer.planId : null,
          discount_percent: validatedOffer && validatedOffer.valid ? validatedOffer.discountPercent : null
        },
        updated_at: finishedAt
      });

      let nextLeadStatus: ProspectLeadStatus = 'talking';
      let ownerAlertSentAt = lead.ownerAlertSentAt;
      const isOptOut =
        decision.stage === 'opted_out' || isProspectOptOutText(bodyText);
      const isSaleAccepted =
        decision.stage === 'sale_accepted' && Boolean(validatedOffer && validatedOffer.valid);

      const nextDecisionMakerStatus: DecisionMakerStatus =
        decision.decisionMakerStatus && decision.decisionMakerStatus !== 'unknown'
          ? decision.decisionMakerStatus
          : lead.decisionMakerStatus;

      const updatedSnapshot: MasterProspectingLead = {
        ...lead,
        decisionMakerStatus: nextDecisionMakerStatus,
        contactRole: decision.contactRole || lead.contactRole,
        identifiedNeed: decision.identifiedNeed || lead.identifiedNeed,
        chosenPlanId:
          validatedOffer && validatedOffer.valid ? validatedOffer.planId : lead.chosenPlanId,
        billingCycle:
          validatedOffer && validatedOffer.valid ? validatedOffer.billingCycle : lead.billingCycle,
        regularPrice:
          validatedOffer && validatedOffer.valid ? validatedOffer.regularPrice : lead.regularPrice,
        discountPercent:
          validatedOffer && validatedOffer.valid
            ? validatedOffer.discountPercent
            : lead.discountPercent,
        finalPrice:
          validatedOffer && validatedOffer.valid ? validatedOffer.finalPrice : lead.finalPrice,
        agreedNextStep: decision.agreedNextStep || lead.agreedNextStep,
        discoveredContactName: decision.discoveredContactName || lead.discoveredContactName,
        summary: decision.summaryForOwner || lead.summary,
        responseReceivedAt: lead.responseReceivedAt || now,
        decisionMakerReachedAt:
          nextDecisionMakerStatus === 'decision_maker'
            ? lead.decisionMakerReachedAt || finishedAt
            : lead.decisionMakerReachedAt,
        qualifiedAt:
          decision.identifiedNeed || decision.stage === 'pitching' || decision.stage === 'negotiating' || isSaleAccepted || decision.handoffToOwner
            ? lead.qualifiedAt || finishedAt
            : lead.qualifiedAt
      };

      if (isOptOut) {
        nextLeadStatus = 'opted_out';
        await commRepository.upsertSuppression({
          id: crypto.randomUUID(),
          organization_id: params.channel.organization_id,
          phone_e164: params.contact.phone_e164,
          reason: 'Lead B2B solicitou descadastro / opt-out comercial',
          source: 'whatsapp_bot',
          created_by_user_id: null,
          created_at: finishedAt
        });
        await commRepository.upsertConversation({
          ...params.conversation,
          control_state: 'CLOSED',
          last_outbound_at: sendRes.ok ? finishedAt : params.conversation.last_outbound_at,
          last_message_at: sendRes.ok ? finishedAt : params.conversation.last_message_at,
          updated_at: finishedAt
        });
      } else if (decision.stage === 'not_interested' || (decision.shouldPauseAutomation && !decision.handoffToOwner)) {
        nextLeadStatus = 'closed';
        await commRepository.upsertConversation({
          ...params.conversation,
          control_state: 'CLOSED',
          last_outbound_at: sendRes.ok ? finishedAt : params.conversation.last_outbound_at,
          last_message_at: sendRes.ok ? finishedAt : params.conversation.last_message_at,
          updated_at: finishedAt
        });
      } else if (decision.handoffToOwner || isSaleAccepted) {
        nextLeadStatus = isSaleAccepted ? 'sale_accepted' : 'hot_handoff';
        await commRepository.upsertConversation({
          ...params.conversation,
          control_state: 'HUMAN_ACTIVE',
          takeover_reason: isSaleAccepted
            ? 'Venda aceita pela Luna — aguardando formalização de pagamento e cadastro'
            : 'Lead B2B quente / pediu atendimento humano — encaminhado ao responsável',
          last_outbound_at: sendRes.ok ? finishedAt : params.conversation.last_outbound_at,
          last_message_at: sendRes.ok ? finishedAt : params.conversation.last_message_at,
          updated_at: finishedAt
        });

        if (!ownerAlertSentAt) {
          const alertRes = await sendOwnerHotLeadAlert({
            channel: params.channel,
            config: cfg,
            lead: updatedSnapshot,
            latestMessage: bodyText,
            summary: decision.summaryForOwner,
            saleAccepted: isSaleAccepted
          });
          if (alertRes.sent) {
            ownerAlertSentAt = finishedAt;
          }
          await commRepository.insertAuditLog({
            id: crypto.randomUUID(),
            organization_id: params.channel.organization_id,
            actor_user_id: null,
            actor_role: 'system',
            action: isSaleAccepted ? 'comm.b2b.sale_accepted' : 'comm.b2b.hot_handoff',
            resource_type: 'comm_conversation',
            resource_id: params.conversation.id,
            status: alertRes.sent ? 'success' : 'failed',
            details_json: {
              lead_id: lead.id,
              business_name: lead.businessName,
              chosen_plan_id: updatedSnapshot.chosenPlanId,
              discount_percent: updatedSnapshot.discountPercent,
              final_price: updatedSnapshot.finalPrice,
              owner_alert_sent: alertRes.sent,
              error: alertRes.error || null
            },
            ip: params.ip || null,
            created_at: finishedAt
          });
        }
      } else if (sendRes.ok) {
        await commRepository.upsertConversation({
          ...params.conversation,
          last_outbound_at: finishedAt,
          last_message_at: finishedAt,
          updated_at: finishedAt
        });
      }

      leads[leadIdx] = {
        ...updatedSnapshot,
        status: nextLeadStatus,
        aiTurnsCount: decision.fromRuleFallback ? lead.aiTurnsCount : lead.aiTurnsCount + 1,
        ownerAlertSentAt,
        lastInboundAt: now,
        saleAcceptedAt: isSaleAccepted ? lead.saleAcceptedAt || finishedAt : lead.saleAcceptedAt,
        conversationId: params.conversation.id,
        updatedAt: finishedAt
      };
      await writeLeadsUnsafe(leads);

      return {
        handled: true,
        replied: Boolean(sendRes.ok),
        reason: isSaleAccepted
          ? 'SALE_ACCEPTED'
          : decision.handoffToOwner
            ? 'HOT_HANDOFF'
            : decision.stage
      };
    });
  }
};

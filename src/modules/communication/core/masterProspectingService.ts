import crypto from 'crypto';
import { isExplicitLocalDevMode, isStrictStagingOrProductionRuntime } from '../../../config/envConfig.js';
import { cloudNicheDb } from '../../../db/cloudNicheDb.js';
import { isBackendSupabaseConfigured } from '../../../db/supabaseAdmin.js';
import { getProviderAdapter } from '../adapters/registry.js';
import { resolvePublicWebhookBaseUrl } from '../adapters/evolutionAdapter.js';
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
  mapGeminiSdkError,
  type ProspectAiTurnDecision
} from './masterProspectingAi.js';

const PLATFORM_ORG_KV_KEY = '__master_platform__';
const CONFIG_KEY = 'master_b2b_prospecting_config';
const LEADS_KEY = 'master_b2b_prospecting_leads';
const STATS_KEY = 'master_b2b_prospecting_daily';
const MAX_LEADS_STORED = 500;

export type ProspectLeadStatus =
  | 'queued'
  | 'contacted'
  | 'talking'
  | 'hot_handoff'
  | 'converted'
  | 'opted_out'
  | 'closed';

export interface MasterProspectingConfig {
  enabled: boolean;
  organizationId: string;
  ownerAlertWhatsapp: string;
  offerUrl: string;
  trialDays: number;
  dailyOutreachLimit: number;
  minDelayMinutes: number;
  businessHoursStart: string;
  businessHoursEnd: string;
  timezone: string;
  maxAiTurnsPerLead: number;
  engageAllInboundOnChannel: boolean;
  firstApproachTemplate: string;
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
  city: string;
  neighborhood: string;
  phoneE164: string;
  source: 'manus' | 'manual' | 'csv' | 'inbound';
  notes: string;
  status: ProspectLeadStatus;
  aiTurnsCount: number;
  ownerAlertSentAt: string | null;
  lastContactedAt: string | null;
  lastInboundAt: string | null;
  summary: string | null;
  discoveredContactName: string | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DailyOutreachTracker {
  dateStr: string;
  sentCount: number;
  lastSentAt: string | null;
}

const DEFAULT_FIRST_APPROACH_TEMPLATE =
  'Olá! Tudo bem? Vi a *{barbearia}* aqui no mapa de {cidade} e curti muito o trabalho de vocês.\n\nHoje os clientes de vocês já agendam sozinhos por um link no WhatsApp ou vocês ainda anotam os horários na conversa/caderno?';

const DEFAULT_SALES_PLAYBOOK = [
  'Objetivo: descobrir se está falando com o dono ou gerente da barbearia, entender como controlam agendamentos e retorno de clientes hoje, mostrar que o Doiseme Pro resolve faltas e clientes sumidos com bot no WhatsApp + link 24h, e convidar para um teste grátis.',
  'Diferenciais principais: 1) Bot no próprio WhatsApp da barbearia que agenda sozinho 24h; 2) Alerta automático de clientes inativos para chamar de volta no WhatsApp em 1 clique; 3) Controle de agenda por barbeiro, comissões e financeiro simples.',
  'Não negocie preço complexo nem envie textão: se perguntarem valor ou pedirem para ver/testar, diga que tem planos acessíveis a partir de R$ 59,90/mês com teste grátis e chame o especialista humano (handoffToOwner = true) para liberar na hora e ajudar a cadastrar.'
].join('\n');

let leadsWriteChain: Promise<unknown> = Promise.resolve();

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

function getLocalClockInTz(timezone: string, now = new Date()): { dateStr: string; hhmm: string } {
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
  now = new Date()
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

function normalizeConfig(raw: Partial<MasterProspectingConfig> | null): MasterProspectingConfig {
  const r = raw || {};
  return {
    enabled: Boolean(r.enabled),
    organizationId: String(r.organizationId || '').trim().slice(0, 80),
    ownerAlertWhatsapp: normalizeBrE164(r.ownerAlertWhatsapp),
    offerUrl: String(r.offerUrl || '').trim().slice(0, 300) || getDefaultOfferUrl(),
    trialDays: clampInt(r.trialDays, 1, 60, 7),
    dailyOutreachLimit: clampInt(r.dailyOutreachLimit, 1, 60, 20),
    minDelayMinutes: clampInt(r.minDelayMinutes, 1, 60, 3),
    businessHoursStart: normalizeHhMm(r.businessHoursStart, '09:00'),
    businessHoursEnd: normalizeHhMm(r.businessHoursEnd, '19:00'),
    timezone: String(r.timezone || 'America/Sao_Paulo').trim().slice(0, 60) || 'America/Sao_Paulo',
    maxAiTurnsPerLead: clampInt(r.maxAiTurnsPerLead, 2, 15, 6),
    engageAllInboundOnChannel:
      r.engageAllInboundOnChannel === undefined ? true : Boolean(r.engageAllInboundOnChannel),
    firstApproachTemplate:
      String(r.firstApproachTemplate || '').trim().slice(0, 1200) ||
      DEFAULT_FIRST_APPROACH_TEMPLATE,
    salesPlaybookPrompt:
      String(r.salesPlaybookPrompt || '').trim().slice(0, 3000) || DEFAULT_SALES_PLAYBOOK,
    ingestTokenHash:
      typeof r.ingestTokenHash === 'string' && /^[a-f0-9]{64}$/i.test(r.ingestTokenHash)
        ? r.ingestTokenHash
        : null,
    ingestTokenLast4:
      typeof r.ingestTokenLast4 === 'string' && r.ingestTokenLast4.trim()
        ? r.ingestTokenLast4.trim().slice(-4)
        : null,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : new Date().toISOString()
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

function renderFirstApproachMessage(
  template: string,
  lead: Pick<MasterProspectingLead, 'businessName' | 'city' | 'neighborhood'>
): string {
  const cityLabel = lead.city || 'sua região';
  const neighborhoodLabel = lead.neighborhood || cityLabel;
  return template
    .replace(/\{barbearia\}/gi, lead.businessName || 'sua barbearia')
    .replace(/\{cidade\}/gi, cityLabel)
    .replace(/\{bairro\}/gi, neighborhoodLabel)
    .trim()
    .slice(0, 1500);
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

async function resolveActiveEvolutionChannel(
  organizationId: string
): Promise<CommChannelRecord | null> {
  if (!organizationId) return null;
  const channels = await commRepository.listChannels(organizationId);
  return (
    channels.find(
      (c) => c.provider === 'evolution' && c.status === 'connected' && Boolean(c.risk_ack_accepted_at)
    ) ||
    channels.find((c) => c.provider === 'evolution' && c.status === 'connected') ||
    null
  );
}

async function readLeadsUnsafe(): Promise<MasterProspectingLead[]> {
  const raw = await readPlatformJson<MasterProspectingLead[]>(LEADS_KEY);
  return Array.isArray(raw) ? raw : [];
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

async function sendOwnerHotLeadAlert(params: {
  channel: CommChannelRecord;
  config: MasterProspectingConfig;
  lead: MasterProspectingLead;
  latestMessage: string;
  summary: string;
}): Promise<{ sent: boolean; error?: string }> {
  const ownerPhone = normalizeBrE164(params.config.ownerAlertWhatsapp);
  if (!ownerPhone) {
    return { sent: false, error: 'OWNER_ALERT_WHATSAPP_NOT_CONFIGURED' };
  }

  const cleanWaDigits = params.lead.phoneE164.replace(/\D/g, '');
  const location = [params.lead.neighborhood, params.lead.city].filter(Boolean).join(' · ') || 'Não informada';
  const contactLine = params.lead.discoveredContactName
    ? `${params.lead.discoveredContactName} (${formatBrPhoneDisplay(params.lead.phoneE164)})`
    : formatBrPhoneDisplay(params.lead.phoneE164);

  const alertBody = [
    '🔥 *LEAD QUENTE — PROSPECÇÃO B2B*',
    '',
    `💈 *Barbearia:* ${params.lead.businessName}`,
    `📍 *Região:* ${location}`,
    `👤 *Contato:* ${contactLine}`,
    `🔗 *Chamar no WhatsApp:* https://wa.me/${cleanWaDigits}`,
    '',
    `🧠 *Resumo da IA:* ${params.summary}`,
    `💬 *Última msg recebida:* "${String(params.latestMessage || '').trim().slice(0, 280)}"`,
    '',
    '_A IA foi pausada nessa conversa para você assumir e fechar o cadastro!_'
  ].join('\n');

  const adapter = getProviderAdapter(params.channel.provider);
  markBotOutboundSent(params.channel.id, alertBody);
  try {
    const res = await adapter.sendText({
      channel: params.channel,
      toPhoneE164: ownerPhone,
      body: alertBody,
      idempotencyKey: `b2b:alert:${params.lead.id}:${Date.now()}`
    });
    return { sent: Boolean(res.ok), error: res.ok ? undefined : res.userMessage };
  } catch (err: any) {
    return { sent: false, error: String(err?.message || 'Erro ao enviar alerta no WhatsApp.') };
  }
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
      channelId: string | null;
      channelName: string | null;
      phoneE164: string | null;
      riskAccepted: boolean;
    };
    daily: DailyOutreachTracker;
    counts: {
      total: number;
      queued: number;
      contacted: number;
      talking: number;
      hotHandoff: number;
      converted: number;
      optedOut: number;
    };
    leads: MasterProspectingLead[];
  }> {
    const cfg = await this.getConfig();
    const [leads, daily, channels] = await Promise.all([
      readLeadsUnsafe(),
      readDailyTracker(cfg.timezone),
      cfg.organizationId ? commRepository.listChannels(cfg.organizationId) : Promise.resolve([])
    ]);

    const evoChannel =
      channels.find((c) => c.provider === 'evolution' && c.status === 'connected') ||
      channels.find((c) => c.provider === 'evolution') ||
      null;

    const counts = {
      total: leads.length,
      queued: leads.filter((l) => l.status === 'queued').length,
      contacted: leads.filter((l) => l.status === 'contacted').length,
      talking: leads.filter((l) => l.status === 'talking').length,
      hotHandoff: leads.filter((l) => l.status === 'hot_handoff').length,
      converted: leads.filter((l) => l.status === 'converted').length,
      optedOut: leads.filter((l) => l.status === 'opted_out').length
    };

    return {
      config: toPublicConfig(cfg),
      channelStatus: {
        configuredOrg: Boolean(cfg.organizationId),
        connected: Boolean(evoChannel && evoChannel.status === 'connected' && evoChannel.risk_ack_accepted_at),
        channelId: evoChannel?.id || null,
        channelName: evoChannel?.display_name || null,
        phoneE164: evoChannel?.phone_e164 || null,
        riskAccepted: Boolean(evoChannel?.risk_ack_accepted_at)
      },
      daily,
      counts,
      leads
    };
  },

  async updateConfig(input: Partial<MasterProspectingConfig>): Promise<MasterProspectingPublicConfig> {
    const existing = await this.getConfig();
    const next = normalizeConfig({
      ...existing,
      ...input,
      ingestTokenHash: existing.ingestTokenHash,
      ingestTokenLast4: existing.ingestTokenLast4,
      updatedAt: new Date().toISOString()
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

  async rotateIngestToken(): Promise<{ token: string; config: MasterProspectingPublicConfig }> {
    const existing = await this.getConfig();
    const token = `dsm_b2b_${crypto.randomBytes(20).toString('hex')}`;
    const ingestTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const next: MasterProspectingConfig = {
      ...existing,
      ingestTokenHash,
      ingestTokenLast4: token.slice(-4),
      updatedAt: new Date().toISOString()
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
      const now = new Date().toISOString();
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

        addedList.push({
          id: crypto.randomUUID(),
          businessName,
          city: String(item?.city || '').trim().slice(0, 80),
          neighborhood: String(item?.neighborhood || '').trim().slice(0, 80),
          phoneE164,
          source,
          notes: String(item?.notes || '').trim().slice(0, 300),
          status: 'queued',
          aiTurnsCount: 0,
          ownerAlertSentAt: null,
          lastContactedAt: null,
          lastInboundAt: null,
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
    return enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      const idx = leads.findIndex((l) => l.id === leadId);
      if (idx < 0) {
        throw new CommDomainError(404, 'LEAD_NOT_FOUND', 'Lead não encontrado.');
      }
      const updated: MasterProspectingLead = {
        ...leads[idx],
        status,
        updatedAt: new Date().toISOString()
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
    city?: string;
    message: string;
    history?: Array<{ role: 'assistant' | 'user'; text: string }>;
  }): Promise<ProspectAiTurnDecision> {
    const cleanMsg = String(input.message || '').trim();
    if (!cleanMsg) {
      throw new CommDomainError(400, 'EMPTY_MESSAGE', 'Digite uma mensagem simulada para testar a IA.');
    }
    const cfg = await this.getConfig();
    try {
      return await generateProspectSalesTurn({
        businessName: String(input.businessName || 'Barbearia Exemplo').trim() || 'Barbearia Exemplo',
        city: String(input.city || 'Curitiba').trim() || 'Curitiba',
        neighborhood: 'Centro',
        notes: 'Avaliação 4.8 no Google Maps, sem link de agendamento na bio.',
        offerUrl: cfg.offerUrl,
        trialDays: cfg.trialDays,
        salesPlaybookPrompt: cfg.salesPlaybookPrompt,
        history: Array.isArray(input.history) ? input.history.slice(-8) : [],
        latestUserMessage: cleanMsg
      });
    } catch (err: any) {
      const mapped = mapGeminiSdkError(err);
      throw new CommDomainError(mapped.statusCode, mapped.code, mapped.userMessage);
    }
  },

  async dispatchNextOutreach(options?: {
    leadId?: string | null;
    bypassCadenceCheck?: boolean;
  }): Promise<{
    dispatched: boolean;
    reasonCode?: string;
    message: string;
    lead?: MasterProspectingLead;
  }> {
    const cfg = await this.getConfig();
    if (!cfg.organizationId) {
      return {
        dispatched: false,
        reasonCode: 'ORG_NOT_SELECTED',
        message: 'Selecione o estabelecimento comercial com chip conectado antes de disparar.'
      };
    }

    const channel = await resolveActiveEvolutionChannel(cfg.organizationId);
    if (!channel || !channel.risk_ack_accepted_at) {
      return {
        dispatched: false,
        reasonCode: 'EVOLUTION_CHANNEL_NOT_READY',
        message:
          'Conecte o canal Evolution API e aceite o termo de uso na Central de Comunicação do estabelecimento comercial selecionado.'
      };
    }

    if (
      !options?.bypassCadenceCheck &&
      !isWithinBusinessHours(cfg.businessHoursStart, cfg.businessHoursEnd, cfg.timezone)
    ) {
      return {
        dispatched: false,
        reasonCode: 'OUTSIDE_BUSINESS_HOURS',
        message: `Fora da janela segura (${cfg.businessHoursStart} às ${cfg.businessHoursEnd}).`
      };
    }

    const daily = await readDailyTracker(cfg.timezone);
    if (daily.sentCount >= cfg.dailyOutreachLimit) {
      return {
        dispatched: false,
        reasonCode: 'DAILY_LIMIT_REACHED',
        message: `Limite diário seguro atingido (${daily.sentCount}/${cfg.dailyOutreachLimit}).`
      };
    }

    if (!options?.bypassCadenceCheck && daily.lastSentAt) {
      const elapsedMs = Date.now() - Date.parse(daily.lastSentAt);
      const minGapMs = cfg.minDelayMinutes * 60_000;
      if (Number.isFinite(elapsedMs) && elapsedMs < minGapMs) {
        const waitSec = Math.ceil((minGapMs - elapsedMs) / 1000);
        return {
          dispatched: false,
          reasonCode: 'CADENCE_COOLDOWN',
          message: `Aguarde ${waitSec}s para manter o intervalo seguro entre disparos.`
        };
      }
    }

    return enqueueLeadsMutation(async () => {
      const leads = await readLeadsUnsafe();
      const targetIdx = options?.leadId
        ? leads.findIndex((l) => l.id === options.leadId && l.status === 'queued')
        : leads.findIndex((l) => l.status === 'queued');

      if (targetIdx < 0) {
        return {
          dispatched: false,
          reasonCode: 'QUEUE_EMPTY',
          message: 'Nenhum lead na fila aguardando 1ª abordagem.'
        };
      }

      const lead = leads[targetIdx];
      const suppression = await commRepository.getSuppression(cfg.organizationId, lead.phoneE164);
      if (suppression) {
        leads[targetIdx] = {
          ...lead,
          status: 'opted_out',
          updatedAt: new Date().toISOString()
        };
        await writeLeadsUnsafe(leads);
        return {
          dispatched: false,
          reasonCode: 'CONTACT_SUPPRESSED',
          message: `Contato ${lead.businessName} está na lista de descadastro/bloqueio.`
        };
      }

      const now = new Date().toISOString();
      const body = renderFirstApproachMessage(cfg.firstApproachTemplate, lead);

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
          created_at: now,
          updated_at: now
        }),
        name: existingContact?.name || lead.businessName,
        updated_at: now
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
          created_at: now,
          updated_at: now
        }),
        control_state: 'BOT_ACTIVE',
        human_paused_until: null,
        takeover_reason: null,
        updated_at: now
      });

      const idempotencyKey = `b2b:first:${lead.id}`;
      const adapter = getProviderAdapter(channel.provider);
      markBotOutboundSent(channel.id, body);
      const sendRes = await adapter.sendText({
        channel,
        toPhoneE164: lead.phoneE164,
        body,
        idempotencyKey
      });

      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: cfg.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id:
          typeof sendRes.details?.externalMessageId === 'string'
            ? sendRes.details.externalMessageId
            : null,
        direction: 'outbound',
        message_type: 'text',
        body,
        template_name: null,
        template_category: null,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        actor_type: 'automation',
        actor_user_id: null,
        idempotency_key: idempotencyKey,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: 'first_approach',
          lead_id: lead.id
        },
        created_at: now,
        updated_at: now
      });

      if (!sendRes.ok) {
        return {
          dispatched: false,
          reasonCode: sendRes.code,
          message: sendRes.userMessage || 'Falha ao enviar abordagem pela Evolution API.'
        };
      }

      await commRepository.upsertConversation({
        ...conversation,
        last_outbound_at: now,
        last_message_at: now,
        updated_at: now
      });
      await incrementDailyTracker(cfg.timezone, now);

      const updatedLead: MasterProspectingLead = {
        ...lead,
        status: 'contacted',
        lastContactedAt: now,
        conversationId: conversation.id,
        updatedAt: now
      };
      leads[targetIdx] = updatedLead;
      await writeLeadsUnsafe(leads);

      return {
        dispatched: true,
        message: `1ª abordagem enviada para ${lead.businessName}!`,
        lead: updatedLead
      };
    });
  },

  /**
   * Intercepts inbound WhatsApp messages exclusively on the configured B2B commercial organization's channel.
   * Returns { handled: false } immediately for all other tenant barbershops.
   */
  async handleInboundMessageIfActive(params: {
    channel: CommChannelRecord;
    contact: CommContact;
    conversation: CommConversation;
    inboundMessage: CommMessage;
    ip?: string | null;
  }): Promise<{ handled: boolean; replied: boolean; reason?: string }> {
    const cfg = await this.getConfig();
    if (!cfg.enabled || !cfg.organizationId || cfg.organizationId !== params.channel.organization_id) {
      return { handled: false, replied: false };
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
      const now = new Date().toISOString();

      if (leadIdx < 0) {
        if (!cfg.engageAllInboundOnChannel) {
          return { handled: false, replied: false };
        }
        const newLead: MasterProspectingLead = {
          id: crypto.randomUUID(),
          businessName: params.contact.name?.trim() || 'Barbearia Contato',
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
          summary: null,
          discoveredContactName: params.contact.name?.trim() || null,
          conversationId: params.conversation.id,
          createdAt: now,
          updatedAt: now
        };
        leads.unshift(newLead);
        leadIdx = 0;
        await writeLeadsUnsafe(leads);
      }

      const lead = leads[leadIdx];

      // Never hijack human-taken conversations or finished leads
      if (
        params.conversation.control_state === 'HUMAN_ACTIVE' ||
        params.conversation.control_state === 'CLOSED' ||
        lead.status === 'hot_handoff' ||
        lead.status === 'converted' ||
        lead.status === 'opted_out' ||
        lead.status === 'closed'
      ) {
        leads[leadIdx] = {
          ...lead,
          lastInboundAt: now,
          conversationId: params.conversation.id,
          updatedAt: now
        };
        await writeLeadsUnsafe(leads);
        return { handled: true, replied: false, reason: 'LEAD_ALREADY_HANDED_OFF_OR_CLOSED' };
      }

      // Hard AI turn ceiling -> prevent runaway Gemini token usage & escalate cleanly
      if (lead.aiTurnsCount >= cfg.maxAiTurnsPerLead) {
        const pausedAt = new Date().toISOString();
        await commRepository.upsertConversation({
          ...params.conversation,
          control_state: 'HUMAN_ACTIVE',
          takeover_reason: 'Teto de mensagens da IA B2B atingido — aguardando Master',
          updated_at: pausedAt
        });
        let ownerAlertSentAt = lead.ownerAlertSentAt;
        if (!ownerAlertSentAt && cfg.ownerAlertWhatsapp) {
          const alertRes = await sendOwnerHotLeadAlert({
            channel: params.channel,
            config: cfg,
            lead,
            latestMessage: bodyText,
            summary:
              lead.summary ||
              `Conversa atingiu o limite de ${cfg.maxAiTurnsPerLead} respostas automáticas e precisa de continuação humana.`
          });
          if (alertRes.sent) ownerAlertSentAt = pausedAt;
        }
        leads[leadIdx] = {
          ...lead,
          status: 'hot_handoff',
          ownerAlertSentAt,
          lastInboundAt: now,
          conversationId: params.conversation.id,
          updatedAt: pausedAt
        };
        await writeLeadsUnsafe(leads);
        return { handled: true, replied: false, reason: 'MAX_AI_TURNS_REACHED' };
      }

      // Load last 8 conversation messages for short contextual memory (excludes PII)
      const recentMsgs = await commRepository.listMessages(
        params.channel.organization_id,
        params.conversation.id,
        16
      );
      const history = recentMsgs
        .filter((m) => m.id !== params.inboundMessage.id && m.body?.trim())
        .slice(-8)
        .map((m) => ({
          role: (m.direction === 'outbound' ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.body
        }));

      let decision: ProspectAiTurnDecision;
      try {
        decision = await generateProspectSalesTurn({
          businessName: lead.businessName,
          city: lead.city,
          neighborhood: lead.neighborhood,
          notes: lead.notes,
          offerUrl: cfg.offerUrl,
          trialDays: cfg.trialDays,
          salesPlaybookPrompt: cfg.salesPlaybookPrompt,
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
          created_at: new Date().toISOString()
        });
        return { handled: true, replied: false, reason: mapped.code };
      }

      const idempotencyKey = `b2b:ai:${params.channel.id}:${params.inboundMessage.id}`;
      const rawRemoteJid =
        params.inboundMessage.metadata_json &&
        typeof params.inboundMessage.metadata_json === 'object' &&
        typeof (params.inboundMessage.metadata_json as Record<string, unknown>).remote_jid === 'string'
          ? String((params.inboundMessage.metadata_json as Record<string, unknown>).remote_jid)
          : null;

      const adapter = getProviderAdapter(params.channel.provider);
      markBotOutboundSent(params.channel.id, decision.reply);
      const sendRes = await adapter.sendText({
        channel: params.channel,
        toPhoneE164: params.contact.phone_e164,
        remoteJid: rawRemoteJid,
        body: decision.reply,
        idempotencyKey
      });

      const finishedAt = new Date().toISOString();
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: params.channel.organization_id,
        conversation_id: params.conversation.id,
        channel_id: params.channel.id,
        contact_id: params.contact.id,
        provider: params.channel.provider,
        external_message_id:
          typeof sendRes.details?.externalMessageId === 'string'
            ? sendRes.details.externalMessageId
            : null,
        direction: 'outbound',
        message_type: 'text',
        body: decision.reply,
        template_name: null,
        template_category: null,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        actor_type: 'automation',
        actor_user_id: null,
        idempotency_key: idempotencyKey,
        metadata_json: {
          b2b_prospecting: true,
          b2b_stage: decision.stage,
          lead_id: lead.id,
          handoff: decision.handoffToOwner
        },
        created_at: finishedAt,
        updated_at: finishedAt
      });

      let nextLeadStatus: ProspectLeadStatus = 'talking';
      let ownerAlertSentAt = lead.ownerAlertSentAt;

      if (decision.stage === 'not_interested') {
        nextLeadStatus = 'opted_out';
        await commRepository.upsertSuppression({
          id: crypto.randomUUID(),
          organization_id: params.channel.organization_id,
          phone_e164: params.contact.phone_e164,
          reason: 'Lead B2B recusou abordagem comercial',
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
      } else if (decision.handoffToOwner) {
        nextLeadStatus = 'hot_handoff';
        await commRepository.upsertConversation({
          ...params.conversation,
          control_state: 'HUMAN_ACTIVE',
          takeover_reason: 'Lead B2B quente — encaminhado ao WhatsApp do Master',
          last_outbound_at: sendRes.ok ? finishedAt : params.conversation.last_outbound_at,
          last_message_at: sendRes.ok ? finishedAt : params.conversation.last_message_at,
          updated_at: finishedAt
        });

        const updatedSnapshot: MasterProspectingLead = {
          ...lead,
          discoveredContactName: decision.discoveredContactName || lead.discoveredContactName,
          summary: decision.summaryForOwner
        };
        if (!ownerAlertSentAt) {
          const alertRes = await sendOwnerHotLeadAlert({
            channel: params.channel,
            config: cfg,
            lead: updatedSnapshot,
            latestMessage: bodyText,
            summary: decision.summaryForOwner
          });
          if (alertRes.sent) {
            ownerAlertSentAt = finishedAt;
          }
          await commRepository.insertAuditLog({
            id: crypto.randomUUID(),
            organization_id: params.channel.organization_id,
            actor_user_id: null,
            actor_role: 'system',
            action: 'comm.b2b.hot_handoff',
            resource_type: 'comm_conversation',
            resource_id: params.conversation.id,
            status: alertRes.sent ? 'success' : 'failed',
            details_json: {
              lead_id: lead.id,
              business_name: lead.businessName,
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
        ...lead,
        status: nextLeadStatus,
        aiTurnsCount: decision.fromRuleFallback ? lead.aiTurnsCount : lead.aiTurnsCount + 1,
        ownerAlertSentAt,
        lastInboundAt: now,
        summary: decision.summaryForOwner || lead.summary,
        discoveredContactName: decision.discoveredContactName || lead.discoveredContactName,
        conversationId: params.conversation.id,
        updatedAt: finishedAt
      };
      await writeLeadsUnsafe(leads);

      return {
        handled: true,
        replied: Boolean(sendRes.ok),
        reason: decision.handoffToOwner ? 'HOT_HANDOFF' : decision.stage
      };
    });
  }
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  KeyRound,
  MessageSquare,
  Phone,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck
} from 'lucide-react';
import { toast } from 'sonner';

type BeautyBusinessType = 'salon' | 'aesthetics' | 'lash' | 'nails' | 'beauty_general';
type ProspectLeadStatus =
  | 'queued'
  | 'contacted'
  | 'talking'
  | 'sale_accepted'
  | 'hot_handoff'
  | 'converted'
  | 'opted_out'
  | 'closed';

interface FirstApproachVariation {
  index: 1 | 2 | 3 | 4 | 5;
  key: string;
  label: string;
  template: string;
  enabled: boolean;
}

type ProspectingPreferredProvider = 'auto' | 'meta_cloud' | 'evolution';
type MetaTemplateCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';

interface MetaApprovedTemplateItem {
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

interface ProspectingConfig {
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
  maxAiTurnsPerLead: number;
  engageAllInboundOnChannel: boolean;
  approachSelectionMode: 'rotative' | 'random';
  firstApproachVariations: FirstApproachVariation[];
  firstApproachTemplate: string;
  useCustomSingleTemplate: boolean;
  maxDiscountPercent: number;
  targetConversionRatePct: number;
  salesPlaybookPrompt: string;
  ingestTokenLast4: string | null;
  hasIngestToken: boolean;
  geminiServerConfigured: boolean;
  updatedAt: string;
}

interface ProspectingLead {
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
  decisionMakerStatus: 'unknown' | 'gatekeeper' | 'decision_maker';
  contactRole: string | null;
  identifiedNeed: string | null;
  chosenPlanId: 'essencial' | 'profissional' | 'premium' | null;
  billingCycle: 'monthly' | 'annual' | null;
  regularPrice: number | null;
  discountPercent: number | null;
  finalPrice: number | null;
  agreedNextStep: string | null;
  ownerAlertSentAt: string | null;
  lastContactedAt: string | null;
  lastInboundAt: string | null;
  suppressedBeforeOutreach?: boolean;
  aiBlocked?: boolean;
  aiBlockReason?: string | null;
  summary: string | null;
  discoveredContactName: string | null;
  conversationId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface DispatchLogEntry {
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

interface ProspectingAnalytics {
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
    planId: string;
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

interface CommercialPlanSpec {
  id: 'essencial' | 'profissional' | 'premium';
  name: string;
  audience: string;
  monthlyPrice: number;
  annualPrice: number;
  maxProfessionalsLabel: string;
  verifiedFeatures: string[];
}

interface ProspectingStateResponse {
  config: ProspectingConfig;
  channelStatus: {
    configuredOrg: boolean;
    connected: boolean;
    provider?: 'meta_cloud' | 'evolution' | null;
    isOfficial?: boolean;
    channelId: string | null;
    channelName: string | null;
    phoneE164: string | null;
    riskAccepted: boolean;
    metaPhoneNumberId?: string | null;
    metaWabaId?: string | null;
    hasMetaChannel?: boolean;
    hasEvolutionChannel?: boolean;
    webhookBaseUrl?: string | null;
    metaWebhookUrl?: string | null;
  };
  daily: {
    dateStr: string;
    sentCount: number;
    lastSentAt: string | null;
  };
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
  plansCatalog: Record<'essencial' | 'profissional' | 'premium', CommercialPlanSpec>;
  leads: ProspectingLead[];
}

interface Props {
  shops: Array<{ id: string; name: string; slug?: string; segment?: string }>;
  onImpersonateShop?: (shop: any) => void;
}

const BUSINESS_TYPE_OPTIONS: Array<{ value: BeautyBusinessType; label: string }> = [
  { value: 'salon', label: 'Salão de beleza / cabeleireiros' },
  { value: 'aesthetics', label: 'Clínica / espaço de estética' },
  { value: 'lash', label: 'Lash designer / cílios' },
  { value: 'nails', label: 'Manicure / nail designer' },
  { value: 'beauty_general', label: 'Beleza (geral)' }
];

function getBusinessTypeShortLabel(type: BeautyBusinessType): string {
  switch (type) {
    case 'salon':
      return 'Salão';
    case 'aesthetics':
      return 'Estética';
    case 'lash':
      return 'Lash';
    case 'nails':
      return 'Nails';
    default:
      return 'Beleza';
  }
}

function formatBrPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  const local =
    digits.startsWith('55') && (digits.length === 12 || digits.length === 13)
      ? digits.slice(2)
      : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return digits;
}

function formatBrl(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `R$ ${val.toFixed(2).replace('.', ',')}`;
}

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getLeadStatusMeta(status: ProspectLeadStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'queued':
      return { label: 'Na fila', textClass: 'text-zinc-600 dark:text-zinc-400' };
    case 'contacted':
      return { label: '1ª msg enviada', textClass: 'text-sky-700 dark:text-sky-400' };
    case 'talking':
      return { label: 'Em conversa (Luna)', textClass: 'text-amber-700 dark:text-[#D4AF37]' };
    case 'sale_accepted':
      return { label: 'Venda Aceita', textClass: 'text-emerald-700 dark:text-emerald-400' };
    case 'hot_handoff':
      return { label: 'Handoff Humano', textClass: 'text-orange-600 dark:text-orange-400' };
    case 'converted':
      return { label: 'Pagamento Formalizado', textClass: 'text-emerald-800 dark:text-emerald-300' };
    case 'opted_out':
      return { label: 'Opt-out', textClass: 'text-red-600 dark:text-red-400' };
    case 'closed':
      return { label: 'Encerrado', textClass: 'text-zinc-500 dark:text-zinc-500' };
  }
}

export default function MasterProspectingTab({ shops, onImpersonateShop }: Props) {
  const [state, setState] = useState<ProspectingStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configDraft, setConfigDraft] = useState<ProspectingConfig | null>(null);

  // Analytics subtab
  const [analyticsView, setAnalyticsView] = useState<
    'approach' | 'businessType' | 'source' | 'plans'
  >('approach');

  // Official Meta Cloud API templates
  const [loadingMetaTemplates, setLoadingMetaTemplates] = useState(false);
  const [metaTemplates, setMetaTemplates] = useState<MetaApprovedTemplateItem[]>([]);
  const [metaTemplatesNotice, setMetaTemplatesNotice] = useState<string | null>(null);
  const [metaParamsText, setMetaParamsText] = useState('');

  // Manus token & bulk import
  const [rotatingToken, setRotatingToken] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [singleLead, setSingleLead] = useState({
    businessName: '',
    businessType: 'salon' as BeautyBusinessType,
    phone: '',
    city: '',
    neighborhood: '',
    notes: ''
  });
  const [addingLeads, setAddingLeads] = useState(false);

  // Dispatch & Filter
  const [dispatching, setDispatching] = useState(false);
  const [leadFilter, setLeadFilter] = useState<'all' | ProspectLeadStatus>('all');

  // Simulator
  const [simBusinessName, setSimBusinessName] = useState('Studio Bella Beleza');
  const [simBusinessType, setSimBusinessType] = useState<BeautyBusinessType>('salon');
  const [simCity, setSimCity] = useState('Curitiba');
  const [simDmStatus, setSimDmStatus] = useState<'unknown' | 'gatekeeper' | 'decision_maker'>(
    'unknown'
  );
  const [simMessage, setSimMessage] = useState(
    'Oi! Sou a dona do salão, como funciona a Doiseme e quanto custa?'
  );
  const [simHistory, setSimHistory] = useState<
    Array<{ role: 'assistant' | 'user'; text: string }>
  >([]);
  const [simulating, setSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [lastSimDecision, setLastSimDecision] = useState<{
    reply: string;
    stage: string;
    decisionMakerStatus?: string;
    handoffToOwner: boolean;
    shouldPauseAutomation?: boolean;
    identifiedNeed?: string | null;
    chosenPlanId?: string | null;
    discountPercent?: number;
    agreedNextStep?: string | null;
    summaryForOwner: string;
    validationWarning?: string | null;
    validatedOffer?: any;
    previewOwnerSummary?: string;
  } | null>(null);

  const loadState = useCallback(async (opts?: { silent?: boolean; preserveDraft?: boolean }) => {
    const token = localStorage.getItem('token');
    if (!opts?.silent) setLoading(true);
    try {
      const res = await fetch('/api/admin/master/prospecting/state', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.config) {
        if (!opts?.silent) {
          toast.error(data?.error || 'Erro ao carregar Prospecção IA.');
        }
        return;
      }
      setState(data);
      if (!opts?.preserveDraft) {
        setConfigDraft(data.config);
        setMetaParamsText(
          Array.isArray(data.config.metaTemplateBodyParams)
            ? data.config.metaTemplateBodyParams.join(' | ')
            : ''
        );
      }
    } catch {
      if (!opts?.silent) {
        toast.error('Erro de rede ao carregar Prospecção IA.');
      }
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    const enabled = Boolean(state?.config?.enabled && state?.config?.organizationId);
    const queuedCount = state?.counts?.queued ?? 0;
    if (!enabled || queuedCount <= 0) return;

    let cancelled = false;
    let timerId: number | undefined;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void runTick();
      }, delayMs);
    };

    const runTick = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext(15_000);
        return;
      }
      const token = localStorage.getItem('token');
      if (!token) return;
      try {
        const res = await fetch('/api/admin/master/prospecting/auto-tick', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.dispatched) {
          await loadState({ silent: true, preserveDraft: true });
        }
        const nextAllowedMs = data?.nextAllowedAt ? Date.parse(data.nextAllowedAt) : NaN;
        const waitMs = Number.isFinite(nextAllowedMs)
          ? Math.max(5_000, Math.min(20_000, nextAllowedMs - Date.now() + 800))
          : 15_000;
        scheduleNext(waitMs);
      } catch {
        scheduleNext(20_000);
      }
    };

    const nextAllowedMs = state?.scheduler?.nextAllowedAt
      ? Date.parse(state.scheduler.nextAllowedAt)
      : NaN;
    const initialDelay = Number.isFinite(nextAllowedMs)
      ? Math.max(1_500, Math.min(15_000, nextAllowedMs - Date.now() + 500))
      : 1_500;
    scheduleNext(initialDelay);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [
    state?.config?.enabled,
    state?.config?.organizationId,
    state?.counts?.queued,
    state?.scheduler?.nextAllowedAt,
    loadState
  ]);

  const parseMetaParamsInput = (raw: string): string[] =>
    raw
      .split('|')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)
      .slice(0, 20);

  const handleLoadMetaTemplates = async () => {
    setLoadingMetaTemplates(true);
    setMetaTemplatesNotice(null);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/meta-templates', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || data.userMessage || 'Erro ao carregar templates aprovados da Meta.';
        setMetaTemplatesNotice(msg);
        toast.error(msg);
        return;
      }
      const list = Array.isArray(data.templates) ? (data.templates as MetaApprovedTemplateItem[]) : [];
      setMetaTemplates(list);
      setMetaTemplatesNotice(
        data.userMessage ||
          (list.length > 0
            ? `${list.length} template(s) aprovado(s) carregado(s) da Meta.`
            : 'Nenhum template aprovado encontrado nesta conta WABA.')
      );
      if (data.ok) {
        toast.success(`${list.length} template(s) aprovado(s) encontrado(s) na Meta!`);
      } else {
        toast.warning(data.userMessage || 'Verifique o WABA ID e o token do canal Meta.');
      }
    } catch {
      const msg = 'Erro de rede ao consultar templates da Meta.';
      setMetaTemplatesNotice(msg);
      toast.error(msg);
    } finally {
      setLoadingMetaTemplates(false);
    }
  };

  const handleApplyMetaTemplate = (tpl: MetaApprovedTemplateItem) => {
    if (!configDraft) return;
    const defaultPlaceholders = ['{estabelecimento}', '{cidade}', '{bairro}', '{nicho}'];
    let suggestedParams: string[] = [];
    if (tpl.parameterFormat === 'NAMED' && tpl.bodyParameterNames.length > 0) {
      suggestedParams = tpl.bodyParameterNames.map((name, idx) => {
        const lower = name.toLowerCase();
        const value = lower.includes('cidade')
          ? '{cidade}'
          : lower.includes('bairro')
            ? '{bairro}'
            : lower.includes('nicho') || lower.includes('segment')
              ? '{nicho}'
              : defaultPlaceholders[idx] || '{estabelecimento}';
        return `${name}=${value}`;
      });
    } else if (tpl.bodyParameterCount > 0) {
      suggestedParams = Array.from({ length: tpl.bodyParameterCount }, (_, idx) => {
        return defaultPlaceholders[idx] || '{estabelecimento}';
      });
    }

    const catUpper = String(tpl.category || 'MARKETING').toUpperCase();
    const normalizedCat: MetaTemplateCategory =
      catUpper === 'UTILITY' || catUpper === 'AUTHENTICATION' ? catUpper : 'MARKETING';

    setConfigDraft({
      ...configDraft,
      metaTemplateName: tpl.name,
      metaTemplateLanguage: tpl.language || 'pt_BR',
      metaTemplateCategory: normalizedCat,
      metaTemplateBodyParams: suggestedParams,
      metaTemplatePreviewText: tpl.bodyText || configDraft.metaTemplatePreviewText
    });
    setMetaParamsText(suggestedParams.join(' | '));
    toast.success(`Template "${tpl.name}" aplicado! Clique em "Salvar Configuração" para ativar.`);
  };

  const handleSaveConfig = async (override?: Partial<ProspectingConfig>) => {
    if (!configDraft) return;
    const payload = { ...configDraft, ...(override || {}) };
    const parsedMetaParams = parseMetaParamsInput(metaParamsText);
    setSavingConfig(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          enabled: payload.enabled,
          organizationId: payload.organizationId,
          preferredProvider: payload.preferredProvider || 'auto',
          metaTemplateName: payload.metaTemplateName || '',
          metaTemplateLanguage: payload.metaTemplateLanguage || 'pt_BR',
          metaTemplateCategory: payload.metaTemplateCategory || 'MARKETING',
          metaTemplateBodyParams: parsedMetaParams,
          metaTemplatePreviewText: payload.metaTemplatePreviewText || '',
          metaOwnerAlertTemplateName: payload.metaOwnerAlertTemplateName || '',
          ownerAlertWhatsapp: payload.ownerAlertWhatsapp,
          offerUrl: payload.offerUrl,
          trialDays: Number(payload.trialDays),
          dailyOutreachLimit: Number(payload.dailyOutreachLimit),
          randomIntervalMinSeconds: Number(payload.randomIntervalMinSeconds || 30),
          randomIntervalMaxSeconds: Number(payload.randomIntervalMaxSeconds || 90),
          businessHoursStart: payload.businessHoursStart,
          businessHoursEnd: payload.businessHoursEnd,
          engageAllInboundOnChannel: payload.engageAllInboundOnChannel,
          approachSelectionMode: payload.approachSelectionMode,
          firstApproachVariations: payload.firstApproachVariations,
          useCustomSingleTemplate: false,
          salesPlaybookPrompt: payload.salesPlaybookPrompt
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao salvar configurações.');
        return;
      }
      toast.success('Configurações da Luna salvas!');
      await loadState();
    } catch {
      toast.error('Erro de conexão ao salvar configurações.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRotateToken = async () => {
    setRotatingToken(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/ingest-token/rotate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.token) {
        toast.error(data.error || 'Erro ao gerar token do Manus.');
        return;
      }
      setRevealedToken(data.token);
      toast.success('Novo token de integração gerado! Copie e guarde agora.');
      await loadState();
    } catch {
      toast.error('Erro de rede ao gerar token.');
    } finally {
      setRotatingToken(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado!`);
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  const ingestUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/comm/webhooks/b2b-prospecting/ingest`
      : '/api/comm/webhooks/b2b-prospecting/ingest';

  const manusPromptTemplate = useMemo(() => {
    const tokenPlaceholder = revealedToken || '<COLE_SEU_TOKEN_DO_PAINEL_MASTER>';
    return [
      'Pesquise negócios reais de beleza feminina (salões de beleza e cabeleireiros, clínicas e espaços de estética, lash designers / extensão de cílios, manicures e nail designers) no Google Maps / Instagram da cidade alvo que não tenham link de agendamento profissional na bio ou precisem organizar agenda/retornos.',
      'Para cada estabelecimento com WhatsApp válido, envie um POST JSON (em lotes de até 25 leads) para:',
      `URL: ${ingestUrl}`,
      `Header: x-prospecting-token: ${tokenPlaceholder}`,
      'Body JSON: { "leads": [{ "businessName": "Nome do Espaço", "businessType": "salon | aesthetics | lash | nails", "phone": "55DDD9XXXXXXXX", "city": "Cidade", "neighborhood": "Bairro", "notes": "Observação verificada (sem inventar)" }] }',
      'Não invente telefones, avaliações ou informações não confirmadas.'
    ].join('\n');
  }, [ingestUrl, revealedToken]);

  const handleAddSingleLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleLead.businessName.trim() || !singleLead.phone.trim()) {
      toast.error('Informe nome do estabelecimento e WhatsApp.');
      return;
    }
    setAddingLeads(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/leads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          source: 'manual',
          leads: [singleLead]
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao adicionar contato.');
        return;
      }
      if (data.addedCount === 0) {
        toast.warning(
          data.duplicateCount > 0 ? 'Este número já existe na lista.' : 'Número de WhatsApp inválido.'
        );
      } else {
        toast.success('Negócio de beleza adicionado na fila!');
        setSingleLead({
          businessName: '',
          businessType: 'salon',
          phone: '',
          city: '',
          neighborhood: '',
          notes: ''
        });
      }
      await loadState();
    } catch {
      toast.error('Erro de conexão ao adicionar contato.');
    } finally {
      setAddingLeads(false);
    }
  };

  const handleBulkImport = async () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      toast.error('Cole pelo menos uma linha no formato Nome ; WhatsApp ; Cidade.');
      return;
    }
    const leads = lines.map((line) => {
      const sep = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
      const parts = line.split(sep).map((p) => p.trim());
      return {
        businessName: parts[0] || '',
        phone: parts[1] || '',
        city: parts[2] || '',
        neighborhood: parts[3] || '',
        businessType: parts[4] || undefined,
        notes: parts[5] || ''
      };
    });

    setAddingLeads(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/leads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ source: 'csv', leads: leads.slice(0, 100) })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao importar lista.');
        return;
      }
      toast.success(
        `${data.addedCount} adicionado(s) · ${data.duplicateCount} duplicado(s) · ${data.invalidCount} inválido(s)`
      );
      setBulkText('');
      setShowBulkImport(false);
      await loadState();
    } catch {
      toast.error('Erro de conexão ao importar lista.');
    } finally {
      setAddingLeads(false);
    }
  };

  const handleDispatchNext = async (leadId?: string) => {
    setDispatching(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/dispatch-next', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          leadId: leadId || undefined,
          bypassCadenceCheck: true
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao disparar abordagem.');
        return;
      }
      if (data.dispatched) {
        toast.success(data.message || 'Abordagem enviada pela Luna!');
      } else {
        toast.warning(data.message || 'Nenhum envio realizado.');
      }
      await loadState();
    } catch {
      toast.error('Erro de rede ao disparar.');
    } finally {
      setDispatching(false);
    }
  };

  const handleUpdateLeadStatus = async (leadId: string, status: ProspectLeadStatus) => {
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(
        `/api/admin/master/prospecting/leads/${encodeURIComponent(leadId)}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ status })
        }
      );
      if (!res.ok) {
        toast.error('Erro ao atualizar status.');
        return;
      }
      toast.success('Status atualizado!');
      await loadState();
    } catch {
      toast.error('Erro de rede.');
    }
  };

  const handleUnlockLeadAi = async (leadId: string) => {
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(
        `/api/admin/master/prospecting/leads/${encodeURIComponent(leadId)}/unlock-ai`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Erro ao desbloquear atendimento por IA.');
        return;
      }
      toast.success('Atendimento por IA (Luna) desbloqueado para este lead!');
      await loadState();
    } catch {
      toast.error('Erro de rede ao desbloquear IA.');
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`/api/admin/master/prospecting/leads/${encodeURIComponent(leadId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        toast.error('Erro ao remover lead.');
        return;
      }
      toast.success('Lead removido.');
      await loadState();
    } catch {
      toast.error('Erro de rede.');
    }
  };

  const handleRunSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simMessage.trim()) return;
    setSimulating(true);
    setSimError(null);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/master/prospecting/test-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          businessName: simBusinessName,
          businessType: simBusinessType,
          city: simCity,
          decisionMakerStatus: simDmStatus,
          message: simMessage,
          history: simHistory
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.decision) {
        const msg = data.error || `Erro ao consultar IA Gemini (HTTP ${res.status}).`;
        setSimError(msg);
        toast.error(msg);
        return;
      }
      setLastSimDecision(data.decision);
      if (data.decision.decisionMakerStatus) {
        setSimDmStatus(data.decision.decisionMakerStatus);
      }
      setSimHistory((prev) => [
        ...prev,
        { role: 'user', text: simMessage },
        { role: 'assistant', text: data.decision.reply }
      ]);
      setSimMessage('');
    } catch {
      const msg = 'Erro de rede ao testar IA.';
      setSimError(msg);
      toast.error(msg);
    } finally {
      setSimulating(false);
    }
  };

  const updateVariation = (
    idx: number,
    patch: Partial<FirstApproachVariation>
  ) => {
    if (!configDraft) return;
    const nextVars = configDraft.firstApproachVariations.map((v) =>
      v.index === idx ? { ...v, ...patch } : v
    );
    setConfigDraft({ ...configDraft, firstApproachVariations: nextVars });
  };

  const filteredLeads = useMemo(() => {
    const all = state?.leads || [];
    if (leadFilter === 'all') return all;
    return all.filter((l) => l.status === leadFilter);
  }, [state?.leads, leadFilter]);

  const selectedShopObj = useMemo(
    () => shops.find((s) => s.id === configDraft?.organizationId) || null,
    [shops, configDraft?.organizationId]
  );

  if (loading && !configDraft) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Carregando Prospecção IA · Luna (Linha de Beleza Feminina)...
      </div>
    );
  }

  const analytics = state?.analytics;
  const scheduler = state?.scheduler;

  return (
    <div className="space-y-6">
      {/* Header & Top KPIs */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
              <h2 className="text-lg font-bold text-zinc-900 dark:text-white font-serif">
                Prospecção IA · Luna — Linha de Beleza Feminina
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Venda consultiva para salões de beleza, estética, lash designers e manicures/nail designers com 5 abordagens iniciais, cadência aleatória de 30s–1m30s e desconto progressivo validado até 30%.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadState()}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              disabled={savingConfig || !configDraft}
              onClick={() => void handleSaveConfig()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'Salvando...' : 'Salvar Configuração'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-zinc-100 dark:divide-zinc-800 bg-zinc-50/40 dark:bg-zinc-950/30">
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Na fila de envio</div>
            <div className="text-xl font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">
              {state?.counts.queued || 0}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Em conversa (Luna)</div>
            <div className="text-xl font-bold tabular-nums text-amber-700 dark:text-[#D4AF37] mt-0.5">
              {(state?.counts.contacted || 0) + (state?.counts.talking || 0)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Vendas Aceitas</div>
            <div className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
              {state?.counts.saleAccepted || 0}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Handoff Humano</div>
            <div className="text-xl font-bold tabular-nums text-orange-600 dark:text-orange-400 mt-0.5">
              {state?.counts.hotHandoff || 0}
            </div>
          </div>
          <div className="p-4 col-span-2 lg:col-span-1">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Disparos hoje / Limite</div>
            <div className="text-xl font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">
              {state?.daily.sentCount || 0} / {configDraft?.dailyOutreachLimit || 20}
            </div>
          </div>
        </div>
      </section>

      {/* Funnel & 25% Conversion Goal Analytics */}
      {analytics && (
        <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
              <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
                Funil Comercial &amp; Meta de Conversão ({analytics.targetConversionRatePct}%)
              </h3>
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Conversão formalizada atual:{' '}
              <span className="font-bold tabular-nums text-zinc-900 dark:text-white">
                {analytics.rates.formalizedConversionRatePct}%
              </span>{' '}
              (aceite comercial: {analytics.rates.acceptanceRatePct}% · meta referência:{' '}
              {analytics.targetConversionRatePct}%
              {!analytics.rates.minimumSampleForGoalMet ? ' · amostra insuficiente (<20 conversas)' : ''})
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 text-xs">
            {[
              { label: 'Leads recebidos', value: analytics.funnel.leadsReceived },
              { label: 'Elegíveis', value: analytics.funnel.eligibleLeads },
              { label: 'Conversas iniciadas', value: analytics.funnel.conversationsStarted },
              { label: 'Respostas recebidas', value: analytics.funnel.responsesReceived },
              { label: 'Decisores alcançados', value: analytics.funnel.decisionMakersReached },
              { label: 'Qualificados', value: analytics.funnel.qualifiedLeads },
              { label: 'Vendas aceitas', value: analytics.funnel.salesAccepted },
              { label: 'Pagtos formalizados', value: analytics.funnel.paymentsFormalized }
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/40 p-3"
              >
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-tight">
                  {item.label}
                </div>
                <div className="text-lg font-bold tabular-nums text-zinc-900 dark:text-white mt-1">
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'approach', label: 'Por Abordagem (1–5)' },
                  { id: 'businessType', label: 'Por Nicho de Beleza' },
                  { id: 'source', label: 'Por Origem' },
                  { id: 'plans', label: 'Por Plano & Desconto' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAnalyticsView(tab.id)}
                  className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    analyticsView === tab.id
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      : 'bg-zinc-100 dark:bg-zinc-800/70 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {analyticsView === 'approach' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                      <th className="py-2 pr-3 font-semibold">Abordagem</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Enviadas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Respostas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Taxa resp.</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Decisores</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Aceites</th>
                      <th className="py-2 pl-2 font-semibold tabular-nums">Convertidos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {analytics.byApproach.map((row) => (
                      <tr key={row.approachIndex}>
                        <td className="py-2 pr-3 font-medium text-zinc-800 dark:text-zinc-200">{row.label}</td>
                        <td className="py-2 px-2 tabular-nums">{row.sent}</td>
                        <td className="py-2 px-2 tabular-nums">{row.responses}</td>
                        <td className="py-2 px-2 tabular-nums">{row.responseRatePct}%</td>
                        <td className="py-2 px-2 tabular-nums">{row.decisionMakersReached}</td>
                        <td className="py-2 px-2 tabular-nums">{row.salesAccepted}</td>
                        <td className="py-2 pl-2 tabular-nums">{row.converted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {analyticsView === 'businessType' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                      <th className="py-2 pr-3 font-semibold">Segmento</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Leads</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Iniciadas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Respostas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Vendas Aceitas</th>
                      <th className="py-2 pl-2 font-semibold tabular-nums">Formalizados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {analytics.byBusinessType.map((row) => (
                      <tr key={row.key}>
                        <td className="py-2 pr-3 font-medium text-zinc-800 dark:text-zinc-200">{row.label}</td>
                        <td className="py-2 px-2 tabular-nums">{row.total}</td>
                        <td className="py-2 px-2 tabular-nums">{row.started}</td>
                        <td className="py-2 px-2 tabular-nums">{row.responses}</td>
                        <td className="py-2 px-2 tabular-nums">{row.salesAccepted}</td>
                        <td className="py-2 pl-2 tabular-nums">{row.converted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {analyticsView === 'source' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                      <th className="py-2 pr-3 font-semibold">Origem</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Leads</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Iniciadas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Respostas</th>
                      <th className="py-2 px-2 font-semibold tabular-nums">Vendas Aceitas</th>
                      <th className="py-2 pl-2 font-semibold tabular-nums">Formalizados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {analytics.bySource.map((row) => (
                      <tr key={row.key}>
                        <td className="py-2 pr-3 font-medium text-zinc-800 dark:text-zinc-200">{row.label}</td>
                        <td className="py-2 px-2 tabular-nums">{row.total}</td>
                        <td className="py-2 px-2 tabular-nums">{row.started}</td>
                        <td className="py-2 px-2 tabular-nums">{row.responses}</td>
                        <td className="py-2 px-2 tabular-nums">{row.salesAccepted}</td>
                        <td className="py-2 pl-2 tabular-nums">{row.converted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {analyticsView === 'plans' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-700 dark:text-zinc-300">Por Plano</div>
                  {analytics.byPlan.map((p) => (
                    <div
                      key={p.planId}
                      className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-zinc-800"
                    >
                      <span>{p.planName}</span>
                      <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                        {p.count} negociação(ões) · desc. médio {p.avgDiscountPct}%
                      </span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-700 dark:text-zinc-300">Por Faixa de Desconto</div>
                  {analytics.byDiscountBand.map((b) => (
                    <div
                      key={b.band}
                      className="flex items-center justify-between py-1.5 border-b border-zinc-100 dark:border-zinc-800"
                    >
                      <span>{b.band}</span>
                      <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                        {b.count} oferta(s) · {b.acceptedCount} aceite(s) · {b.convertedCount} pago(s)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {configDraft && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Channel, Scheduler, 5 Approaches & Playbook */}
          <div className="xl:col-span-7 space-y-6">
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="space-y-2 pb-4 border-b border-zinc-100 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={configDraft.enabled}
                      onChange={(e) => setConfigDraft({ ...configDraft, enabled: e.target.checked })}
                      className="w-4 h-4 rounded border-zinc-300"
                    />
                    <span className="text-sm font-bold text-zinc-900 dark:text-white">
                      Ativar Luna (Assistente Comercial Virtual da Doiseme) no WhatsApp selecionado
                    </span>
                  </label>
                </div>
                {configDraft.organizationId && !configDraft.enabled && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Luna está pausada no momento: o bot de barbearia continua bloqueado neste número, mas você precisa marcar e salvar esta opção para a Luna responder quando os leads retornarem.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Perfil / Estabelecimento do Chip Comercial *
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={configDraft.organizationId}
                      onChange={(e) => setConfigDraft({ ...configDraft, organizationId: e.target.value })}
                      className="flex-1 min-h-[44px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-base sm:text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    >
                      <option value="">Nenhum selecionado (liberar bot padrão dos perfis)</option>
                      {shops.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.slug || s.id})
                        </option>
                      ))}
                    </select>
                    {selectedShopObj && onImpersonateShop && (
                      <button
                        type="button"
                        onClick={() => onImpersonateShop(selectedShopObj)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Abrir Central desse perfil</span>
                      </button>
                    )}
                  </div>
                  {state?.channelStatus.configuredOrg && (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                        state.channelStatus.connected
                          ? state.channelStatus.isOfficial
                            ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300'
                            : 'border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/20 text-sky-800 dark:text-sky-300'
                          : 'border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          {state.channelStatus.connected
                            ? state.channelStatus.isOfficial
                              ? `API Oficial da Meta pronta: ${state.channelStatus.channelName || 'WhatsApp Oficial'} (${formatBrPhone(state.channelStatus.phoneE164 || '')})`
                              : `Evolution API pronta: ${state.channelStatus.channelName || 'WhatsApp'} (${formatBrPhone(state.channelStatus.phoneE164 || '')})`
                            : configDraft.preferredProvider === 'meta_cloud'
                              ? 'Nenhum canal API Oficial da Meta conectado neste perfil. Abra a Central desse perfil → API Oficial da Meta.'
                              : 'Nenhum canal WhatsApp (API Oficial da Meta ou Evolution com termo aceito) conectado neste perfil.'}
                        </span>
                        {state.channelStatus.metaWebhookUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                state.channelStatus.metaWebhookUrl!,
                                'URL do Webhook Oficial da Meta'
                              )
                            }
                            className="text-[11px] font-semibold underline inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copiar Webhook Meta</span>
                          </button>
                        )}
                      </div>
                      {state.channelStatus.isOfficial && state.channelStatus.metaPhoneNumberId && (
                        <div className="text-[11px] opacity-90 font-mono">
                          Phone Number ID: {state.channelStatus.metaPhoneNumberId}
                          {state.channelStatus.metaWabaId ? ` · WABA: ${state.channelStatus.metaWabaId}` : ''}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-1">
                    <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      Provedor WhatsApp da Luna
                    </label>
                    <select
                      value={configDraft.preferredProvider || 'auto'}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          preferredProvider: e.target.value as ProspectingPreferredProvider
                        })
                      }
                      className="w-full min-h-[42px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    >
                      <option value="auto">Automático (Recomendado: prioriza API Oficial da Meta, fallback Evolution)</option>
                      <option value="meta_cloud">Somente API Oficial da Meta (WhatsApp Cloud API — anti-banimento)</option>
                      <option value="evolution">Somente Evolution API (QR Code)</option>
                    </select>
                  </div>

                  {configDraft.organizationId && (
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
                      {state?.config.organizationId === configDraft.organizationId
                        ? 'Proteção ativa: enquanto este perfil estiver selecionado na Prospecção IA, o bot padrão de barbearia/agendamentos e o reengajamento de inativos deste número ficam automaticamente bloqueados (mesmo com a Luna pausada).'
                        : 'Ao salvar este perfil na prospecção, o bot padrão de barbearia/agendamentos deste número será bloqueado automaticamente.'}
                    </p>
                  )}
                  {state?.channelStatus.webhookBaseUrl &&
                    typeof window !== 'undefined' &&
                    state.channelStatus.webhookBaseUrl !== window.location.origin && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                        Webhook WhatsApp configurado para: <span className="font-mono">{state.channelStatus.webhookBaseUrl}</span> — envie este código atualizado para o GitHub/Vercel para que as respostas no WhatsApp usem as travas e a Luna atualizadas.
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    WhatsApp do Responsável Humano (Alertas &amp; Fechamento) *
                  </label>
                  <input
                    type="tel"
                    value={configDraft.ownerAlertWhatsapp}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, ownerAlertWhatsapp: e.target.value })
                    }
                    placeholder="5511999998888"
                    className="w-full min-h-[44px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-base sm:text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white font-mono tabular-nums outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Link Oficial de Cadastro / Sistema
                  </label>
                  <input
                    type="url"
                    value={configDraft.offerUrl}
                    onChange={(e) => setConfigDraft({ ...configDraft, offerUrl: e.target.value })}
                    placeholder="https://doisemepro.vercel.app/admin/register"
                    className="w-full min-h-[44px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-base sm:text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              {/* Random 1-5 min interval & Business hours */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Teste grátis (dias)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={configDraft.trialDays}
                    onChange={(e) => setConfigDraft({ ...configDraft, trialDays: Number(e.target.value) })}
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Limite diário
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={configDraft.dailyOutreachLimit}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, dailyOutreachLimit: Number(e.target.value) })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Intervalo mín. (seg)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={900}
                    value={configDraft.randomIntervalMinSeconds}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        randomIntervalMinSeconds: Number(e.target.value)
                      })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Intervalo máx. (seg · 90=1m30)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1800}
                    value={configDraft.randomIntervalMaxSeconds}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        randomIntervalMaxSeconds: Number(e.target.value)
                      })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Janela ({configDraft.businessHoursStart}–{configDraft.businessHoursEnd})
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="time"
                      value={configDraft.businessHoursStart}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, businessHoursStart: e.target.value })
                      }
                      className="w-1/2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-1.5 py-1.5 text-xs bg-white dark:bg-zinc-950 tabular-nums"
                    />
                    <input
                      type="time"
                      value={configDraft.businessHoursEnd}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, businessHoursEnd: e.target.value })
                      }
                      className="w-1/2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-1.5 py-1.5 text-xs bg-white dark:bg-zinc-950 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 p-3 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#B69121] dark:text-[#D4AF37]" />
                    Agendador Backend (entre inícios de novas conversas)
                  </span>
                  <span className="text-[11px] text-zinc-500 tabular-nums">
                    {scheduler?.withinBusinessHours ? 'Dentro da janela comercial' : 'Fora da janela comercial'}
                    {scheduler?.inFlight ? ' · Disparo em andamento' : ''}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                  <span>Último início: {formatDateTimeShort(scheduler?.lastStartedAt)}</span>
                  <span>Próximo liberado: {formatDateTimeShort(scheduler?.nextAllowedAt)}</span>
                  <span>
                    Último intervalo:{' '}
                    {scheduler?.lastIntervalMs ? `${Math.round(scheduler.lastIntervalMs / 1000)}s` : '—'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Quando a Luna está ativada e há leads na fila dentro da janela comercial, os disparos iniciam automaticamente respeitando o intervalo aleatório. Cliques manuais em &quot;Disparar Próximo&quot; ou &quot;Enviar 1ª msg&quot; enviam na hora sem bloqueio de tempo. Conversas já em andamento não sofrem pausa de turnos.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={configDraft.engageAllInboundOnChannel}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, engageAllInboundOnChannel: e.target.checked })
                  }
                  className="mt-0.5 rounded border-zinc-300"
                />
                <span>
                  Atender com a Luna também novos negócios de beleza que chamarem diretamente nesse número comercial.
                </span>
              </label>

              {/* Official Meta Cloud API First-Approach Approved Template */}
              <div className="space-y-3 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-zinc-900 dark:text-white inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>1ª Abordagem via API Oficial da Meta (Template Aprovado)</span>
                    </h4>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                      Na API Oficial da Meta, a 1ª mensagem proativa deve usar um template aprovado no WhatsApp Manager. Assim que a dona responder, a janela de 24h abre e a Luna conversa livremente em texto natural.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loadingMetaTemplates || !configDraft.organizationId}
                    onClick={() => void handleLoadMetaTemplates()}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingMetaTemplates ? 'animate-spin' : ''}`} />
                    <span>{loadingMetaTemplates ? 'Consultando...' : 'Carregar Templates da Meta'}</span>
                  </button>
                </div>

                {metaTemplatesNotice && (
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2">
                    {metaTemplatesNotice}
                  </p>
                )}

                {metaTemplates.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {metaTemplates.map((tpl) => {
                      const isSelected =
                        configDraft.metaTemplateName === tpl.name &&
                        configDraft.metaTemplateLanguage === tpl.language;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleApplyMetaTemplate(tpl)}
                          className={`w-full text-left rounded-xl border p-2.5 text-xs transition-colors ${
                            isSelected
                              ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30'
                              : 'border-zinc-200 dark:border-zinc-800 hover:border-[#D4AF37]/60 bg-zinc-50/40 dark:bg-zinc-950/30'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-zinc-900 dark:text-white">
                              {tpl.name}
                            </span>
                            <span className="text-[10px] text-zinc-500 font-semibold">
                              {tpl.language} · {tpl.category} · {tpl.bodyParameterCount} variável(is)
                            </span>
                          </div>
                          {tpl.bodyText && (
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-1 line-clamp-2">
                              {tpl.bodyText}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Nome do Template (ex.: luna_abordagem_1)
                    </label>
                    <input
                      type="text"
                      value={configDraft.metaTemplateName || ''}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          metaTemplateName: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '')
                        })
                      }
                      placeholder="luna_abordagem_1"
                      className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Idioma
                    </label>
                    <input
                      type="text"
                      value={configDraft.metaTemplateLanguage || 'pt_BR'}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, metaTemplateLanguage: e.target.value })
                      }
                      placeholder="pt_BR"
                      className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Categoria
                    </label>
                    <select
                      value={configDraft.metaTemplateCategory || 'MARKETING'}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          metaTemplateCategory: e.target.value as MetaTemplateCategory
                        })
                      }
                      className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    >
                      <option value="MARKETING">MARKETING</option>
                      <option value="UTILITY">UTILITY</option>
                      <option value="AUTHENTICATION">AUTHENTICATION</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Variáveis do corpo (separe com | )
                    </label>
                    <input
                      type="text"
                      value={metaParamsText}
                      onChange={(e) => setMetaParamsText(e.target.value)}
                      placeholder="{estabelecimento} | {cidade}"
                      className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    />
                    <p className="text-[10px] text-zinc-500 mt-1">
                      Deixe vazio se o template não tiver variáveis {'{{1}}'}. Placeholders: {'{estabelecimento}'}, {'{cidade}'}, {'{bairro}'}, {'{nicho}'}.
                    </p>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                      Template de Alerta p/ Marcus (opcional, sem variáveis)
                    </label>
                    <input
                      type="text"
                      value={configDraft.metaOwnerAlertTemplateName || ''}
                      onChange={(e) =>
                        setConfigDraft({
                          ...configDraft,
                          metaOwnerAlertTemplateName: e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9_]/g, '')
                        })
                      }
                      placeholder="alerta_lead_quente_luna"
                      className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-mono bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                    />
                    <p className="text-[10px] text-zinc-500 mt-1">
                      Usado como fallback se você não tiver enviado msg ao bot nas últimas 24h.
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                      Texto exato do template (salvo na memória da Luna para continuar a conversa)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          'Oi, tudo bem? Aqui é a Luna, assistente do Marcus 😊 Vi o perfil de {{1}} e adorei o trabalho. Pergunta rápida: quando chamam no WhatsApp fora do horário, quem responde e agenda?',
                          'Modelo de template da Luna para aprovar na Meta'
                        )
                      }
                      className="text-[11px] text-[#B69121] dark:text-[#D4AF37] font-semibold hover:underline inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copiar modelo p/ aprovar na Meta</span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={configDraft.metaTemplatePreviewText || ''}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, metaTemplatePreviewText: e.target.value })
                    }
                    placeholder="Oi, tudo bem? Aqui é a Luna, assistente do Marcus 😊 Vi o perfil de {{1}} e adorei o trabalho. Pergunta rápida: quando chamam no WhatsApp fora do horário, quem responde e agenda?"
                    className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 text-xs bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              {/* 5 First-Approach Variations (Evolution API) */}
              <div className="space-y-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                      5 Mensagens de 1ª Abordagem — Evolution API (Seleção Rotativa / Aleatória)
                    </h4>
                    <p className="text-[11px] text-zinc-500">
                      Adapta automaticamente contexto pertinente ao nicho do lead (salão, estética, cílios ou unhas). Placeholders: {'{estabelecimento}'}, {'{cidade}'}, {'{bairro}'}.
                    </p>
                  </div>
                  <select
                    value={configDraft.approachSelectionMode}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        approachSelectionMode: e.target.value === 'random' ? 'random' : 'rotative'
                      })
                    }
                    className="min-h-[34px] border border-zinc-200 dark:border-zinc-700 rounded-lg px-2.5 py-1 text-xs bg-white dark:bg-zinc-950"
                  >
                    <option value="rotative">Modo Rotativo (1 → 5)</option>
                    <option value="random">Modo Aleatório</option>
                  </select>
                </div>

                <div className="space-y-2.5">
                  {configDraft.firstApproachVariations.map((v) => (
                    <div
                      key={v.key}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 space-y-1.5 bg-zinc-50/40 dark:bg-zinc-950/30"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={v.enabled}
                            onChange={(e) => updateVariation(v.index, { enabled: e.target.checked })}
                            className="rounded border-zinc-300"
                          />
                          <span>{v.label}</span>
                        </label>
                      </div>
                      <textarea
                        rows={2}
                        value={v.template}
                        onChange={(e) => updateVariation(v.index, { template: e.target.value })}
                        className="w-full border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 text-xs bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Playbook Adicional da Luna (Diretrizes do Gestor · Gemini)
                </label>
                <textarea
                  rows={5}
                  value={configDraft.salesPlaybookPrompt}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, salesPlaybookPrompt: e.target.value })
                  }
                  className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 text-xs bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
            </section>
          </div>

          {/* Right: Catalog Policy, Manus, Simulator & Dispatch Logs */}
          <div className="xl:col-span-5 space-y-6">
            {/* Verified Pricing & Discount Guard */}
            {state?.plansCatalog && (
              <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
                    <h3 className="text-sm font-bold text-zinc-900 dark:text-white font-serif">
                      Tabela Oficial &amp; Trava de Desconto (Máx. 30%)
                    </h3>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  {(['essencial', 'profissional', 'premium'] as const).map((pid) => {
                    const p = state.plansCatalog[pid];
                    if (!p) return null;
                    return (
                      <div
                        key={pid}
                        className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold text-zinc-900 dark:text-white">{p.name}</div>
                          <div className="text-[11px] text-zinc-500">{p.maxProfessionalsLabel}</div>
                        </div>
                        <div className="text-right tabular-nums">
                          <div className="font-bold text-zinc-900 dark:text-white">
                            {formatBrl(p.monthlyPrice)}/mês
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            ou {formatBrl(p.annualPrice)}/ano
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Luna inicia no preço cheio (0%), negocia progressivamente após objeção real de preço e o backend bloqueia qualquer oferta acima de 30% ou plano não autorizado.
                </p>
              </section>
            )}

            {/* Manus Ingestion Card */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
                    Conexão com o Manus
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={rotatingToken}
                  onClick={() => void handleRotateToken()}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {rotatingToken
                    ? 'Gerando...'
                    : configDraft.hasIngestToken
                      ? 'Rotacionar Token'
                      : 'Gerar Token Manus'}
                </button>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Endpoint POST:</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(ingestUrl, 'URL do Manus')}
                    className="text-[#B69121] dark:text-[#D4AF37] font-semibold inline-flex items-center gap-1 hover:underline"
                  >
                    <Copy className="w-3 h-3" /> Copiar URL
                  </button>
                </div>
                <div className="font-mono text-[11px] text-zinc-800 dark:text-zinc-200 break-all">
                  {ingestUrl}
                </div>
                <div className="pt-1 border-t border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Token atual:</span>
                  <span className="font-mono text-zinc-800 dark:text-zinc-200">
                    {revealedToken
                      ? revealedToken
                      : configDraft.hasIngestToken
                        ? `••••••••${configDraft.ingestTokenLast4 || ''}`
                        : 'Não gerado ainda'}
                  </span>
                </div>
              </div>

              {revealedToken && (
                <button
                  type="button"
                  onClick={() => void handleCopyText(revealedToken, 'Token do Manus')}
                  className="w-full min-h-[40px] rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar Token Recém-Gerado</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyText(manusPromptTemplate, 'Prompt completo para o Manus')}
                className="w-full min-h-[42px] rounded-xl border border-[#D4AF37]/50 bg-[#D4AF37]/10 text-zinc-900 dark:text-[#D4AF37] text-xs font-bold hover:bg-[#D4AF37]/20 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>Copiar Prompt Manus (Beleza Feminina)</span>
              </button>
            </section>

            {/* Luna AI Simulator */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
                    Simular Conversa com a Luna
                  </h3>
                </div>
                {simHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSimHistory([]);
                      setLastSimDecision(null);
                      setSimDmStatus('unknown');
                    }}
                    className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                  >
                    Limpar chat
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={simBusinessName}
                  onChange={(e) => setSimBusinessName(e.target.value)}
                  placeholder="Nome do espaço"
                  className="min-h-[38px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-zinc-950"
                />
                <select
                  value={simBusinessType}
                  onChange={(e) => setSimBusinessType(e.target.value as BeautyBusinessType)}
                  className="min-h-[38px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-950"
                >
                  {BUSINESS_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={simCity}
                  onChange={(e) => setSimCity(e.target.value)}
                  placeholder="Cidade"
                  className="min-h-[38px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-zinc-950"
                />
              </div>

              {simHistory.length > 0 && (
                <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/50 p-3 text-xs">
                  {simHistory.map((m, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl max-w-[90%] ${
                        m.role === 'user'
                          ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 mr-auto'
                          : 'bg-[#D4AF37]/15 text-zinc-900 dark:text-zinc-100 ml-auto border border-[#D4AF37]/30'
                      }`}
                    >
                      <div className="text-[10px] font-semibold opacity-70 mb-0.5">
                        {m.role === 'user' ? 'Contato simulado' : 'Luna (Doiseme)'}
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
                    </div>
                  ))}
                </div>
              )}

              {lastSimDecision && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-1.5 bg-zinc-50/70 dark:bg-zinc-950/60">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <span>Estágio: {lastSimDecision.stage}</span>
                    <span aria-hidden="true">·</span>
                    <span>Decisor: {lastSimDecision.decisionMakerStatus || 'unknown'}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        lastSimDecision.handoffToOwner
                          ? 'text-orange-600 dark:text-orange-400'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }
                    >
                      Handoff: {lastSimDecision.handoffToOwner ? 'SIM' : 'Não'}
                    </span>
                  </div>
                  {lastSimDecision.validatedOffer && lastSimDecision.validatedOffer.valid && (
                    <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                      {lastSimDecision.validatedOffer.conditionsSummary}
                    </div>
                  )}
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Resumo: {lastSimDecision.summaryForOwner}
                  </p>
                  {lastSimDecision.previewOwnerSummary && (
                    <pre className="mt-1 p-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 text-[11px] whitespace-pre-wrap text-zinc-700 dark:text-zinc-300 font-sans">
                      {lastSimDecision.previewOwnerSummary}
                    </pre>
                  )}
                </div>
              )}

              {simError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  {simError}
                </div>
              )}

              <form onSubmit={handleRunSimulation} className="flex gap-2">
                <input
                  type="text"
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  placeholder="Ex.: Achei caro / Já uso sistema / Quero fechar o Plano Pro"
                  className="flex-1 min-h-[42px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-sm bg-white dark:bg-zinc-950 outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="submit"
                  disabled={simulating}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{simulating ? 'Gerando...' : 'Testar'}</span>
                </button>
              </form>
            </section>

            {/* Recent Scheduler Dispatch Logs */}
            {scheduler && scheduler.recentDispatchLogs.length > 0 && (
              <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-2.5">
                <h3 className="text-sm font-bold text-zinc-900 dark:text-white font-serif">
                  Últimos Disparos &amp; Agendamentos
                </h3>
                <div className="space-y-1.5 max-h-48 overflow-y-auto text-[11px]">
                  {scheduler.recentDispatchLogs.slice(0, 8).map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-zinc-100 dark:border-zinc-800 p-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">
                          {log.businessName || 'Lead'} {log.approachIndex ? `· Abordagem #${log.approachIndex}` : ''}
                        </div>
                        <div className="text-zinc-500 truncate">{log.detail}</div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums text-zinc-500">
                        <div>{log.result.toUpperCase()}</div>
                        <div>{formatDateTimeShort(log.actualSentAt || log.plannedAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {/* Leads Queue & Outreach Pipeline */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
              Fila de Negócios de Beleza &amp; Fechamentos ({filteredLeads.length})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Cadastre manualmente, importe em lote ou receba do Manus. Disparos automáticos respeitam janela comercial e intervalo aleatório de 30s–1m30s; cliques manuais enviam imediatamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBulkImport((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar Lista</span>
            </button>
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void handleDispatchNext()}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D4AF37] text-black text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{dispatching ? 'Enviando...' : 'Disparar Próximo da Fila'}</span>
            </button>
          </div>
        </div>

        {/* Add single lead */}
        <form
          onSubmit={handleAddSingleLead}
          className="p-4 sm:p-5 bg-zinc-50/60 dark:bg-zinc-950/40 border-b border-zinc-100 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5"
        >
          <input
            type="text"
            value={singleLead.businessName}
            onChange={(e) => setSingleLead({ ...singleLead, businessName: e.target.value })}
            placeholder="Nome do espaço *"
            className="lg:col-span-3 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900"
          />
          <select
            value={singleLead.businessType}
            onChange={(e) =>
              setSingleLead({ ...singleLead, businessType: e.target.value as BeautyBusinessType })
            }
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-zinc-900"
          >
            {BUSINESS_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            type="tel"
            value={singleLead.phone}
            onChange={(e) => setSingleLead({ ...singleLead, phone: e.target.value })}
            placeholder="WhatsApp (DDD + número) *"
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900 font-mono tabular-nums"
          />
          <input
            type="text"
            value={singleLead.city}
            onChange={(e) => setSingleLead({ ...singleLead, city: e.target.value })}
            placeholder="Cidade"
            className="lg:col-span-1 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900"
          />
          <input
            type="text"
            value={singleLead.notes}
            onChange={(e) => setSingleLead({ ...singleLead, notes: e.target.value })}
            placeholder="Obs. (opcional)"
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900"
          />
          <button
            type="submit"
            disabled={addingLeads}
            className="lg:col-span-2 min-h-[40px] px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adicionar Lead</span>
          </button>
        </form>

        {showBulkImport && (
          <div className="p-4 sm:p-5 border-b border-zinc-100 dark:border-zinc-800 space-y-3 bg-amber-50/30 dark:bg-zinc-950/60">
            <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Cole 1 negócio por linha: <span className="font-mono">Nome ; WhatsApp ; Cidade ; Bairro ; Segmento (salon/aesthetics/lash/nails) ; Obs</span>
            </label>
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={
                'Salão Flor de Lis ; 41999998888 ; Curitiba ; Centro ; salon ; 4 profissionais\nStudio Ana Lash ; 11988887777 ; São Paulo ; Pinheiros ; lash ; Sem link na bio'
              }
              className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 text-xs font-mono bg-white dark:bg-zinc-900"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkImport(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-zinc-600 dark:text-zinc-400"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={addingLeads}
                onClick={() => void handleBulkImport()}
                className="px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold"
              >
                Importar para a Fila
              </button>
            </div>
          </div>
        )}

        {/* Filter bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-zinc-100 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'queued', label: 'Na fila' },
              { id: 'contacted', label: 'Contatados' },
              { id: 'talking', label: 'Em conversa (Luna)' },
              { id: 'sale_accepted', label: 'Vendas Aceitas' },
              { id: 'hot_handoff', label: 'Handoff Humano' },
              { id: 'converted', label: 'Pagtos Formalizados' },
              { id: 'opted_out', label: 'Opt-out' },
              { id: 'closed', label: 'Encerrados' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLeadFilter(tab.id)}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                leadFilter === tab.id
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                  : 'bg-zinc-100 dark:bg-zinc-800/70 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Leads List */}
        {filteredLeads.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Nenhum lead nesta visualização ainda.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredLeads.map((lead) => {
              const statusMeta = getLeadStatusMeta(lead.status);
              const waDigits = lead.phoneE164.replace(/\D/g, '');
              return (
                <div
                  key={lead.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-bold text-sm text-zinc-900 dark:text-white truncate">
                        {lead.businessName}
                      </span>
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        · {getBusinessTypeShortLabel(lead.businessType)}
                      </span>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className={`text-xs font-semibold inline-flex items-center gap-1 ${statusMeta.textClass}`}>
                        {(lead.status === 'hot_handoff' || lead.status === 'sale_accepted') && (
                          <Flame className="w-3.5 h-3.5" />
                        )}
                        {statusMeta.label}
                      </span>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {lead.aiTurnsCount} turnos
                        {lead.approachIndex ? ` · Abordagem #${lead.approachIndex}` : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        <Phone className="w-3 h-3" />
                        {formatBrPhone(lead.phoneE164)}
                      </span>
                      {(lead.city || lead.neighborhood) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{[lead.neighborhood, lead.city].filter(Boolean).join(', ')}</span>
                        </>
                      )}
                      {lead.discoveredContactName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Contato: {lead.discoveredContactName}
                            {lead.contactRole ? ` (${lead.contactRole})` : ''}
                          </span>
                        </>
                      )}
                    </div>

                    {lead.chosenPlanId && (
                      <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
                        Plano: {lead.chosenPlanId} · Normal {formatBrl(lead.regularPrice)} · Desc.{' '}
                        {lead.discountPercent ?? 0}% · Final {formatBrl(lead.finalPrice)}/
                        {lead.billingCycle === 'annual' ? 'ano' : 'mês'}
                      </div>
                    )}

                    {(lead.identifiedNeed || lead.summary || lead.notes) && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        {lead.identifiedNeed ? `Necessidade: ${lead.identifiedNeed} · ` : ''}
                        {lead.summary ? `Resumo: ${lead.summary}` : lead.notes}
                        {lead.agreedNextStep ? ` · Próximo passo: ${lead.agreedNextStep}` : ''}
                      </p>
                    )}
                    {lead.aiBlocked &&
                      lead.aiBlockReason &&
                      lead.status !== 'hot_handoff' &&
                      lead.status !== 'sale_accepted' &&
                      lead.status !== 'opted_out' &&
                      lead.status !== 'closed' &&
                      lead.status !== 'converted' && (
                        <div className="text-xs font-medium text-amber-700 dark:text-amber-400">
                          IA bloqueada: {lead.aiBlockReason}
                        </div>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {lead.status === 'queued' && (
                      <button
                        type="button"
                        disabled={dispatching}
                        onClick={() => void handleDispatchNext(lead.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#D4AF37] text-black text-xs font-bold hover:opacity-90 inline-flex items-center gap-1"
                      >
                        <Send className="w-3 h-3" />
                        <span>Enviar 1ª msg</span>
                      </button>
                    )}
                    <a
                      href={`https://wa.me/${waDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>WhatsApp</span>
                    </a>
                    {lead.status !== 'converted' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateLeadStatus(lead.id, 'converted')}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" />
                        <span>Formalizar Pago</span>
                      </button>
                    )}
                    {(lead.aiBlocked ||
                      lead.status === 'hot_handoff' ||
                      lead.status === 'sale_accepted' ||
                      lead.status === 'opted_out' ||
                      lead.status === 'closed' ||
                      lead.status === 'converted') && (
                      <button
                        type="button"
                        onClick={() => void handleUnlockLeadAi(lead.id)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 inline-flex items-center gap-1"
                      >
                        <Bot className="w-3 h-3" />
                        <span>Desbloquear IA</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteLead(lead.id)}
                      aria-label="Remover lead"
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

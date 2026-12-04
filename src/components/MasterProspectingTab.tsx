import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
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
  Sparkles,
  Trash2,
  Upload,
  UserCheck
} from 'lucide-react';
import { toast } from 'sonner';

interface ProspectingConfig {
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
  ingestTokenLast4: string | null;
  hasIngestToken: boolean;
  geminiServerConfigured: boolean;
  updatedAt: string;
}

interface ProspectingLead {
  id: string;
  businessName: string;
  city: string;
  neighborhood: string;
  phoneE164: string;
  source: 'manus' | 'manual' | 'csv' | 'inbound';
  notes: string;
  status: 'queued' | 'contacted' | 'talking' | 'hot_handoff' | 'converted' | 'opted_out' | 'closed';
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

interface ProspectingStateResponse {
  config: ProspectingConfig;
  channelStatus: {
    configuredOrg: boolean;
    connected: boolean;
    channelId: string | null;
    channelName: string | null;
    phoneE164: string | null;
    riskAccepted: boolean;
  };
  daily: {
    dateStr: string;
    sentCount: number;
    lastSentAt: string | null;
  };
  counts: {
    total: number;
    queued: number;
    contacted: number;
    talking: number;
    hotHandoff: number;
    converted: number;
    optedOut: number;
  };
  leads: ProspectingLead[];
}

interface Props {
  shops: Array<{ id: string; name: string; slug?: string; segment?: string }>;
  onImpersonateShop?: (shop: any) => void;
}

function formatBrPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  const local = digits.startsWith('55') && (digits.length === 12 || digits.length === 13)
    ? digits.slice(2)
    : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return digits;
}

function getLeadStatusMeta(status: ProspectingLead['status']): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'queued':
      return { label: 'Na fila', textClass: 'text-zinc-600 dark:text-zinc-400' };
    case 'contacted':
      return { label: '1ª msg enviada', textClass: 'text-sky-700 dark:text-sky-400' };
    case 'talking':
      return { label: 'Em conversa IA', textClass: 'text-amber-700 dark:text-[#D4AF37]' };
    case 'hot_handoff':
      return { label: 'Quente (Handoff)', textClass: 'text-orange-600 dark:text-orange-400' };
    case 'converted':
      return { label: 'Convertido', textClass: 'text-emerald-700 dark:text-emerald-400' };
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

  // Manus token & bulk import
  const [rotatingToken, setRotatingToken] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [singleLead, setSingleLead] = useState({
    businessName: '',
    phone: '',
    city: '',
    neighborhood: '',
    notes: ''
  });
  const [addingLeads, setAddingLeads] = useState(false);

  // Dispatch & Filter
  const [dispatching, setDispatching] = useState(false);
  const [leadFilter, setLeadFilter] = useState<'all' | ProspectingLead['status']>('all');

  // Simulator
  const [simBusinessName, setSimBusinessName] = useState('Barbearia Corte Fino');
  const [simCity, setSimCity] = useState('Curitiba');
  const [simMessage, setSimMessage] = useState('Oi! Como funciona esse sistema e quanto custa?');
  const [simHistory, setSimHistory] = useState<Array<{ role: 'assistant' | 'user'; text: string }>>([]);
  const [simulating, setSimulating] = useState(false);
  const [lastSimDecision, setLastSimDecision] = useState<{
    reply: string;
    stage: string;
    handoffToOwner: boolean;
    summaryForOwner: string;
    discoveredContactName: string | null;
  } | null>(null);

  const loadState = useCallback(async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/master/prospecting/state', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.config) {
        toast.error(data?.error || 'Erro ao carregar Prospecção IA.');
        return;
      }
      setState(data);
      setConfigDraft(data.config);
    } catch {
      toast.error('Erro de rede ao carregar Prospecção IA.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleSaveConfig = async (override?: Partial<ProspectingConfig>) => {
    if (!configDraft) return;
    const payload = { ...configDraft, ...(override || {}) };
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
          ownerAlertWhatsapp: payload.ownerAlertWhatsapp,
          offerUrl: payload.offerUrl,
          trialDays: Number(payload.trialDays),
          dailyOutreachLimit: Number(payload.dailyOutreachLimit),
          minDelayMinutes: Number(payload.minDelayMinutes),
          businessHoursStart: payload.businessHoursStart,
          businessHoursEnd: payload.businessHoursEnd,
          maxAiTurnsPerLead: Number(payload.maxAiTurnsPerLead),
          engageAllInboundOnChannel: payload.engageAllInboundOnChannel,
          firstApproachTemplate: payload.firstApproachTemplate,
          salesPlaybookPrompt: payload.salesPlaybookPrompt
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao salvar configurações.');
        return;
      }
      toast.success('Configurações da Prospecção IA salvas!');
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
      'Pesquise barbearias reais no Google Maps / Instagram da minha cidade alvo que ainda não tenham link de agendamento profissional na bio ou que estejam buscando mais clientes.',
      'Para cada barbearia encontrada com WhatsApp válido, envie um POST JSON (em lotes de até 25 leads) para:',
      `URL: ${ingestUrl}`,
      `Header: x-prospecting-token: ${tokenPlaceholder}`,
      'Body JSON: { "leads": [{ "businessName": "Nome da Barbearia", "phone": "55DDD9XXXXXXXX", "city": "Cidade", "neighborhood": "Bairro", "notes": "Nota Maps / observação rápida" }] }',
      'Não invente telefones e envie apenas números reais de atendimento da barbearia.'
    ].join('\n');
  }, [ingestUrl, revealedToken]);

  const handleAddSingleLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleLead.businessName.trim() || !singleLead.phone.trim()) {
      toast.error('Informe nome da barbearia e WhatsApp.');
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
          data.duplicateCount > 0
            ? 'Este número já existe na lista.'
            : 'Número de WhatsApp inválido.'
        );
      } else {
        toast.success('Barbearia adicionada na fila!');
        setSingleLead({ businessName: '', phone: '', city: '', neighborhood: '', notes: '' });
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
        notes: parts[4] || ''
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
          bypassCadenceCheck: Boolean(leadId)
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Erro ao disparar abordagem.');
        return;
      }
      if (data.dispatched) {
        toast.success(data.message || 'Mensagem enviada!');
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

  const handleUpdateLeadStatus = async (leadId: string, status: ProspectingLead['status']) => {
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`/api/admin/master/prospecting/leads/${encodeURIComponent(leadId)}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status })
      });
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
          city: simCity,
          message: simMessage,
          history: simHistory
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.decision) {
        toast.error(data.error || 'Erro ao consultar IA Gemini.');
        return;
      }
      setLastSimDecision(data.decision);
      setSimHistory((prev) => [
        ...prev,
        { role: 'user', text: simMessage },
        { role: 'assistant', text: data.decision.reply }
      ]);
      setSimMessage('');
    } catch {
      toast.error('Erro de rede ao testar IA.');
    } finally {
      setSimulating(false);
    }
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
        Carregando módulo de Prospecção IA (B2B)...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
              <h2 className="text-lg font-bold text-zinc-900 dark:text-white font-serif">
                Prospecção Comercial IA (B2B · Exclusivo Master)
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              Receba listas do Manus, faça o primeiro contato em cadência segura e deixe o Gemini qualificar o dono da barbearia até chamar você no WhatsApp.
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

        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-100 dark:divide-zinc-800 bg-zinc-50/40 dark:bg-zinc-950/30">
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Na fila de envio</div>
            <div className="text-xl font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">
              {state?.counts.queued || 0}
            </div>
          </div>
          <div className="p-4 border-l border-zinc-100 dark:border-zinc-800 lg:border-l-0">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Em conversa (IA)</div>
            <div className="text-xl font-bold tabular-nums text-amber-700 dark:text-[#D4AF37] mt-0.5">
              {(state?.counts.contacted || 0) + (state?.counts.talking || 0)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Quentes (Handoff Master)</div>
            <div className="text-xl font-bold tabular-nums text-orange-600 dark:text-orange-400 mt-0.5">
              {state?.counts.hotHandoff || 0}
            </div>
          </div>
          <div className="p-4 border-l border-zinc-100 dark:border-zinc-800 lg:border-l-0">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Disparos hoje / Limite</div>
            <div className="text-xl font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">
              {state?.daily.sentCount || 0} / {configDraft?.dailyOutreachLimit || 20}
            </div>
          </div>
        </div>
      </section>

      {configDraft && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Channel, Cadence & AI Playbook */}
          <div className="xl:col-span-7 space-y-6">
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-zinc-800">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={configDraft.enabled}
                    onChange={(e) => setConfigDraft({ ...configDraft, enabled: e.target.checked })}
                    className="w-4 h-4 rounded border-zinc-300"
                  />
                  <span className="text-sm font-bold text-zinc-900 dark:text-white">
                    Ativar Agente Vendedor B2B no WhatsApp selecionado
                  </span>
                </label>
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
                      <option value="">Selecione um perfil isolado para prospecção...</option>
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
                    <p
                      className={`text-xs ${
                        state.channelStatus.connected
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {state.channelStatus.connected
                        ? `Canal Evolution pronto: ${state.channelStatus.channelName || 'WhatsApp'} (${formatBrPhone(state.channelStatus.phoneE164 || '')})`
                        : 'Nenhum canal Evolution conectado com termo aceito neste perfil. Use um chip secundário exclusivo na Central de Comunicação dele.'}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Seu WhatsApp para Alertas de Lead Quente *
                  </label>
                  <input
                    type="tel"
                    value={configDraft.ownerAlertWhatsapp}
                    onChange={(e) => setConfigDraft({ ...configDraft, ownerAlertWhatsapp: e.target.value })}
                    placeholder="5511999998888"
                    className="w-full min-h-[44px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-2 text-base sm:text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white font-mono tabular-nums outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Link de Cadastro / Oferta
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

              {/* Safety Cadence Controls */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Dias grátis (oferta)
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
                    Limite diário envios
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={configDraft.dailyOutreachLimit}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, dailyOutreachLimit: Number(e.target.value) })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Intervalo mín. (min)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={configDraft.minDelayMinutes}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, minDelayMinutes: Number(e.target.value) })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Janela início
                  </label>
                  <input
                    type="time"
                    value={configDraft.businessHoursStart}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, businessHoursStart: e.target.value })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Janela fim
                  </label>
                  <input
                    type="time"
                    value={configDraft.businessHoursEnd}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, businessHoursEnd: e.target.value })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                    Máx. turnos IA / lead
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={15}
                    value={configDraft.maxAiTurnsPerLead}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, maxAiTurnsPerLead: Number(e.target.value) })
                    }
                    className="w-full min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-950 tabular-nums"
                  />
                </div>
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
                  Atender também novas barbearias que chamarem diretamente nesse número comercial (substitui o bot padrão de agendamentos nesse perfil).
                </span>
              </label>

              <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    Mensagem de 1ª Abordagem (0 tokens de IA)
                  </label>
                  <span className="text-[11px] text-zinc-400 font-mono">
                    {'{barbearia}'} · {'{cidade}'} · {'{bairro}'}
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={configDraft.firstApproachTemplate}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, firstApproachTemplate: e.target.value })
                  }
                  className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                  Playbook / Roteiro do Consultor IA (Gemini Flash)
                </label>
                <textarea
                  rows={5}
                  value={configDraft.salesPlaybookPrompt}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, salesPlaybookPrompt: e.target.value })
                  }
                  className="w-full border border-zinc-200 dark:border-zinc-700 rounded-xl p-3 text-sm bg-white dark:bg-zinc-950 text-zinc-900 dark:text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
            </section>
          </div>

          {/* Right: Manus Integration + Gemini AI Live Simulator */}
          <div className="xl:col-span-5 space-y-6">
            {/* Manus Ingestion Card */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4">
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

              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Em vez de clicar no navegador, o Manus pesquisa barbearias da cidade e envia o JSON direto para sua fila segura.
              </p>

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
                <span>Copiar Instruções Prontas para o Manus</span>
              </button>
            </section>

            {/* Gemini AI Simulator */}
            <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
                  <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
                    Simular Conversa com a IA
                  </h3>
                </div>
                {simHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSimHistory([]);
                      setLastSimDecision(null);
                    }}
                    className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                  >
                    Limpar chat
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={simBusinessName}
                  onChange={(e) => setSimBusinessName(e.target.value)}
                  placeholder="Nome barbearia"
                  className="min-h-[38px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-zinc-950"
                />
                <input
                  type="text"
                  value={simCity}
                  onChange={(e) => setSimCity(e.target.value)}
                  placeholder="Cidade"
                  className="min-h-[38px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-zinc-950"
                />
              </div>

              {simHistory.length > 0 && (
                <div className="max-h-52 overflow-y-auto space-y-2 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950/50 p-3 text-xs">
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
                        {m.role === 'user' ? 'Dono simulado' : 'IA Vendedora'}
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
                    </div>
                  ))}
                </div>
              )}

              {lastSimDecision && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-1 bg-zinc-50/70 dark:bg-zinc-950/60">
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    <span>Estágio: {lastSimDecision.stage}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        lastSimDecision.handoffToOwner
                          ? 'text-orange-600 dark:text-orange-400'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }
                    >
                      Handoff WhatsApp Master: {lastSimDecision.handoffToOwner ? 'SIM (dispararia alerta)' : 'Não ainda'}
                    </span>
                  </div>
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Resumo: {lastSimDecision.summaryForOwner}
                  </p>
                </div>
              )}

              <form onSubmit={handleRunSimulation} className="flex gap-2">
                <input
                  type="text"
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  placeholder="Ex.: Sim, quero testar na minha barbearia"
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
          </div>
        </div>
      )}

      {/* Leads Queue & Outreach Pipeline */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-zinc-100 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-zinc-900 dark:text-white font-serif">
              Fila de Barbearias &amp; Handoffs ({filteredLeads.length})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Adicione contatos manualmente, importe uma lista ou conecte o Manus para alimentar a fila.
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
            placeholder="Nome da Barbearia *"
            className="lg:col-span-3 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900"
          />
          <input
            type="tel"
            value={singleLead.phone}
            onChange={(e) => setSingleLead({ ...singleLead, phone: e.target.value })}
            placeholder="WhatsApp (DDD + número) *"
            className="lg:col-span-3 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900 font-mono tabular-nums"
          />
          <input
            type="text"
            value={singleLead.city}
            onChange={(e) => setSingleLead({ ...singleLead, city: e.target.value })}
            placeholder="Cidade"
            className="lg:col-span-2 min-h-[40px] border border-zinc-200 dark:border-zinc-700 rounded-xl px-3 py-1.5 text-sm bg-white dark:bg-zinc-900"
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
              Cole 1 barbearia por linha: <span className="font-mono">Nome ; WhatsApp ; Cidade ; Bairro ; Observação</span>
            </label>
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'Barbearia Dom Pedro ; 41999998888 ; Curitiba ; Centro ; Sem link na bio\nStudio Alfa Barber ; 11988887777 ; São Paulo ; Pinheiros ; 4.9 estrelas Maps'}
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
              { id: 'talking', label: 'Em conversa IA' },
              { id: 'hot_handoff', label: 'Quentes (Handoff)' },
              { id: 'converted', label: 'Convertidos' },
              { id: 'opted_out', label: 'Opt-out' }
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
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className={`text-xs font-semibold inline-flex items-center gap-1 ${statusMeta.textClass}`}>
                        {lead.status === 'hot_handoff' && <Flame className="w-3.5 h-3.5" />}
                        {statusMeta.label}
                      </span>
                      <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {lead.aiTurnsCount} turnos IA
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
                          <span>Contato: {lead.discoveredContactName}</span>
                        </>
                      )}
                    </div>

                    {(lead.summary || lead.notes) && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                        {lead.summary ? `Resumo IA: ${lead.summary}` : lead.notes}
                      </p>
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
                        <span>Convertido</span>
                      </button>
                    )}
                    {lead.status === 'hot_handoff' && (
                      <button
                        type="button"
                        onClick={() => void handleUpdateLeadStatus(lead.id, 'talking')}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>Reativar IA</span>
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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  DollarSign,
  Edit3,
  KeyRound,
  Loader2,
  MessageCircle,
  MousePointerClick,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  TrendingUp,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { toast } from 'sonner';

interface SubAffiliateMetrics {
  clicksCount: number;
  uniqueClicks: number;
  lastClickedAt: string | null;
  referralsCount: number;
  trialCount: number;
  activePaidCount: number;
  conversionRate: number;
  pendingAmount: number;
  availableAmount: number;
  paidAmount: number;
  totalEarned: number;
  grossSalesAmount: number;
}

interface SubAffiliateItem {
  id: string;
  name: string;
  email: string;
  phoneWhatsapp: string;
  pixKey: string;
  code: string;
  commissionRate: number;
  commissionPercent: number;
  niche: string;
  notes: string;
  active: boolean;
  createdAt: string;
  createdBy: 'muse' | 'luna' | 'evolution';
  linkedAt: string;
  sourcePhone: string | null;
  metrics: SubAffiliateMetrics;
}

interface NetworkSummary {
  totalSubAffiliates: number;
  activeSubAffiliates: number;
  createdByLunaCount: number;
  createdByMuseCount: number;
  createdByEvolutionCount: number;
  totalClicks: number;
  uniqueClicks: number;
  totalReferrals: number;
  trialCount: number;
  activePaidCount: number;
  pendingAmount: number;
  availableAmount: number;
  paidAmount: number;
  totalEarned: number;
  totalGrossSales: number;
}

interface NetworkCommissionRow {
  id: string;
  affiliateId: string;
  affiliateName: string;
  affiliateCode: string;
  shopName: string;
  planName: string;
  grossAmount: number;
  commissionPercent: number;
  commissionAmount: number;
  status: string;
  createdAt: string;
}

interface CreatedCredentialsBanner {
  name: string;
  email: string;
  password: string;
  commissionPercent: number;
  referralUrl: string;
  lashSalesUrl: string;
  portalUrl: string;
  welcomeSent: boolean;
}

interface AffiliateNetworkPanelProps {
  token: string;
  refreshSignal?: number;
  onOpenWhatsAppChat?: (phone: string, name: string) => void;
}

const BEAUTY_NICHE_PRESETS = [
  'Beleza Feminina (Microinfluenciadora)',
  'Lash Designer / Extensão de Cílios',
  'Nails / Manicure & Alongamento',
  'Salão de Beleza Feminino',
  'Estética & Design de Sobrancelhas'
];

const formatBRL = (v: number) =>
  Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
};

export default function AffiliateNetworkPanel({
  token,
  refreshSignal = 0,
  onOpenWhatsAppChat
}: AffiliateNetworkPanelProps) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<NetworkSummary | null>(null);
  const [affiliates, setAffiliates] = useState<SubAffiliateItem[]>([]);
  const [recentCommissions, setRecentCommissions] = useState<NetworkCommissionRow[]>([]);
  const [maxCommission, setMaxCommission] = useState(40);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'muse' | 'luna' | 'evolution'>('all');

  // Create form modal
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [pixInput, setPixInput] = useState('');
  const [nicheInput, setNicheInput] = useState(BEAUTY_NICHE_PRESETS[0]);
  const [commissionInput, setCommissionInput] = useState(30);
  const [notesInput, setNotesInput] = useState('');
  const [sendWelcomeWpp, setSendWelcomeWpp] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<CreatedCredentialsBanner | null>(null);

  // Edit modal
  const [editingAff, setEditingAff] = useState<SubAffiliateItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editCommission, setEditCommission] = useState(30);
  const [editPhone, setEditPhone] = useState('');
  const [editPix, setEditPix] = useState('');
  const [editNiche, setEditNiche] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  const loadNetwork = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/affiliate/me/sub-affiliates', {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao carregar sua rede de afiliados.');
        return;
      }
      setSummary(data.summary || null);
      setAffiliates(Array.isArray(data.affiliates) ? data.affiliates : []);
      setRecentCommissions(Array.isArray(data.recentCommissions) ? data.recentCommissions : []);
      if (typeof data.maxCommissionPercent === 'number') {
        setMaxCommission(data.maxCommissionPercent);
      }
    } catch {
      toast.error('Erro de conexão ao carregar relatórios da rede.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadNetwork();
  }, [loadNetwork, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameInput.trim() || !emailInput.trim()) {
      toast.error('Preencha nome e e-mail do novo afiliado.');
      return;
    }
    if (commissionInput < 5 || commissionInput > maxCommission) {
      toast.error(`A comissão deve estar entre 5% e ${maxCommission}%.`);
      return;
    }

    setCreating(true);
    try {
      const res = await fetch('/api/affiliate/me/sub-affiliates', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: nameInput.trim(),
          email: emailInput.trim().toLowerCase(),
          password: passwordInput.trim() || undefined,
          code: codeInput.trim() || undefined,
          phoneWhatsapp: phoneInput.trim() || undefined,
          pixKey: pixInput.trim() || undefined,
          niche: nicheInput.trim() || BEAUTY_NICHE_PRESETS[0],
          commissionPercent: Number(commissionInput),
          notes: notesInput.trim() || undefined,
          sendWhatsAppWelcome: Boolean(sendWelcomeWpp && phoneInput.trim()),
          origin: typeof window !== 'undefined' ? window.location.origin : ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível criar o afiliado.');
        return;
      }

      setCreatedBanner({
        name: data.affiliate.name,
        email: data.affiliate.email,
        password: data.temporaryPassword,
        commissionPercent: data.affiliate.commissionPercent,
        referralUrl: data.urls?.referralUrl || '',
        lashSalesUrl: data.urls?.lashSalesUrl || '',
        portalUrl: data.urls?.portalUrl || '',
        welcomeSent: Boolean(data.welcomeSent)
      });

      toast.success(
        data.welcomeSent
          ? `Afiliado ${data.affiliate.name} criado e boas-vindas enviadas no WhatsApp 1!`
          : `Afiliado ${data.affiliate.name} criado com ${data.affiliate.commissionPercent}% de comissão!`
      );

      setNameInput('');
      setEmailInput('');
      setPasswordInput('');
      setCodeInput('');
      setPhoneInput('');
      setPixInput('');
      setNotesInput('');
      setShowCreateForm(false);
      await loadNetwork();
    } catch {
      toast.error('Erro de conexão ao criar afiliado.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (aff: SubAffiliateItem) => {
    setEditingAff(aff);
    setEditName(aff.name);
    setEditCommission(Math.min(maxCommission, Math.max(5, aff.commissionPercent)));
    setEditPhone(aff.phoneWhatsapp || '');
    setEditPix(aff.pixKey || '');
    setEditNiche(aff.niche || BEAUTY_NICHE_PRESETS[0]);
    setEditNotes(aff.notes || '');
    setEditActive(aff.active);
    setEditNewPassword('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAff) return;
    if (editCommission < 5 || editCommission > maxCommission) {
      toast.error(`A comissão deve estar entre 5% e ${maxCommission}%.`);
      return;
    }
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/affiliate/me/sub-affiliates/${encodeURIComponent(editingAff.id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          name: editName.trim(),
          commissionPercent: Number(editCommission),
          phoneWhatsapp: editPhone.trim(),
          pixKey: editPix.trim(),
          niche: editNiche.trim(),
          notes: editNotes.trim(),
          active: editActive,
          newPassword: editNewPassword.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao salvar alterações.');
        return;
      }
      toast.success(`Afiliado ${data.affiliate.name} atualizado!`);
      setEditingAff(null);
      await loadNetwork();
    } catch {
      toast.error('Erro de rede ao atualizar afiliado.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickToggleActive = async (aff: SubAffiliateItem) => {
    try {
      const res = await fetch(`/api/affiliate/me/sub-affiliates/${encodeURIComponent(aff.id)}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ active: !aff.active })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao alterar status.');
        return;
      }
      toast.success(aff.active ? `${aff.name} pausado(a).` : `${aff.name} reativado(a)!`);
      await loadNetwork();
    } catch {
      toast.error('Erro de conexão.');
    }
  };

  const copyToClipboard = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
      toast.success(label);
    } catch {
      toast.error('Não foi possível copiar automaticamente.');
    }
  };

  const filteredAffiliates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return affiliates.filter((a) => {
      if (originFilter !== 'all' && a.createdBy !== originFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.code.toLowerCase().includes(q) ||
        (a.niche || '').toLowerCase().includes(q)
      );
    });
  }, [affiliates, searchQuery, originFilter]);

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://doisemepro.vercel.app';
  const networkPaidConv =
    summary && summary.totalClicks > 0
      ? ((summary.activePaidCount / summary.totalClicks) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-[#121212] border border-pink-500/25 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold text-white">
              Minha Rede de Afiliados · Beleza Feminina
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-md bg-pink-500/15 border border-pink-500/30 text-pink-200">
              Comissões até {maxCommission}%
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Crie, edite e acompanhe os relatórios completos de todos os afiliados cadastrados por você, pela Luna IA ou via WhatsApp Evolution API.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#e2be4a] text-black text-xs font-bold transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            Novo Afiliado (até {maxCommission}%)
          </button>
          <button
            type="button"
            onClick={loadNetwork}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-white/10 bg-white/5 text-zinc-200 text-xs font-semibold hover:bg-white/10"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {/* Created Credentials Success Card */}
      {createdBanner && (
        <div className="bg-emerald-950/35 border border-emerald-500/40 rounded-2xl p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Afiliado {createdBanner.name} criado com {createdBanner.commissionPercent}% de comissão recorrente!
            </div>
            <button
              type="button"
              onClick={() => setCreatedBanner(null)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs bg-black/50 border border-white/10 rounded-xl p-3.5 font-mono text-zinc-200">
            <div>E-mail: <strong className="text-white">{createdBanner.email}</strong></div>
            <div>Senha provisória: <strong className="text-[#D4AF37]">{createdBanner.password}</strong></div>
            <div className="truncate">Link Beleza: {createdBanner.referralUrl}</div>
            <div className="truncate">Link Lash: {createdBanner.lashSalesUrl}</div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-300">
              {createdBanner.welcomeSent
                ? 'Mensagem de boas-vindas com acesso e links já foi enviada no WhatsApp 1.'
                : 'Copie o kit de acesso abaixo e envie para a nova parceira.'}
            </span>
            <button
              type="button"
              onClick={() => {
                const msg = `Oi ${createdBanner.name}! 🎉 Sua conta de parceira(o) DoisemePRO já está ativa!\n\n💰 Comissão recorrente: ${createdBanner.commissionPercent}%\n🔗 Página Beleza Feminina: ${createdBanner.referralUrl}\n🔗 Página Lash Designers: ${createdBanner.lashSalesUrl}\n🔐 Painel do Afiliado: ${createdBanner.portalUrl}\n• E-mail: ${createdBanner.email}\n• Senha: ${createdBanner.password}`;
                copyToClipboard(msg, 'welcome-kit', 'Kit de acesso e links copiado!');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              {copiedId === 'welcome-kit' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copiar Kit de Boas-vindas
            </button>
          </div>
        </div>
      )}

      {/* Create Sub-Affiliate Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="bg-[#121212] border border-[#D4AF37]/40 rounded-2xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-white">Cadastrar Novo Afiliado (Microinfluenciadora · Beleza Feminina)</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Nome completo *</label>
              <input
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ex: Juliana Lash Creator"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">E-mail de acesso *</label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="juliana@email.com"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Senha (vazio = gera forte)</label>
              <input
                type="text"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Deixe vazio para senha automática"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">WhatsApp (com DDD)</label>
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="Ex: 11999998888"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Código do link (opcional)</label>
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Ex: juliana-lash"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Chave PIX (opcional)</label>
              <input
                type="text"
                value={pixInput}
                onChange={(e) => setPixInput(e.target.value)}
                placeholder="CPF, e-mail ou celular"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1">Nicho (Beleza Feminina)</label>
              <select
                value={nicheInput}
                onChange={(e) => setNicheInput(e.target.value)}
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] outline-none"
              >
                {BEAUTY_NICHE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-zinc-400 mb-1">
                Comissão Recorrente (5% até {maxCommission}%) *
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={5}
                  max={maxCommission}
                  value={commissionInput}
                  onChange={(e) =>
                    setCommissionInput(Math.min(maxCommission, Math.max(5, Number(e.target.value) || 5)))
                  }
                  className="w-24 bg-black/50 border border-[#D4AF37]/50 rounded-xl px-3 py-2 text-sm font-bold text-[#D4AF37] outline-none tabular-nums"
                />
                {[20, 25, 30, 35, 40].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setCommissionInput(pct)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                      commissionInput === pct
                        ? 'bg-[#D4AF37] border-[#D4AF37] text-black'
                        : 'bg-black/40 border-white/10 text-zinc-300 hover:border-white/30'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sendWelcomeWpp}
                onChange={(e) => setSendWelcomeWpp(e.target.checked)}
                className="accent-[#D4AF37]"
              />
              Enviar acesso, senha e links prontos pelo WhatsApp 1 assim que criar
            </label>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#e2be4a] text-black text-xs font-bold disabled:opacity-50"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {creating ? 'Criando afiliado...' : 'Criar Afiliado'}
            </button>
          </div>
        </form>
      )}

      {/* Consolidated Network KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121212] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
            <span>Afiliados Criados</span>
            <Users className="w-4 h-4 text-pink-400" />
          </div>
          <div className="text-2xl font-bold text-white tabular-nums">
            {summary?.totalSubAffiliates || 0}
          </div>
          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
            {summary?.activeSubAffiliates || 0} ativos · {summary?.createdByLunaCount || 0} Luna · {summary?.createdByEvolutionCount || 0} Evo
          </p>
        </div>

        <div className="bg-[#121212] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
            <span>Cliques da Rede</span>
            <MousePointerClick className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="text-2xl font-bold text-white tabular-nums">
            {summary?.totalClicks || 0}
          </div>
          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
            {summary?.uniqueClicks || 0} únicos · conv. paga {networkPaidConv}%
          </p>
        </div>

        <div className="bg-[#121212] border border-white/10 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
            <span>Lojas pela Rede</span>
            <Store className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-400 tabular-nums">
            {summary?.totalReferrals || 0}
          </div>
          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
            {summary?.trialCount || 0} em teste · {summary?.activePaidCount || 0} pagantes ativos
          </p>
        </div>

        <div className="bg-[#121212] border border-[#D4AF37]/30 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
            <span>Comissões &amp; Volume</span>
            <DollarSign className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="text-2xl font-bold text-[#D4AF37] tabular-nums">
            R$ {formatBRL(summary?.totalEarned || 0)}
          </div>
          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
            Vendas R$ {formatBRL(summary?.totalGrossSales || 0)} · PIX lib. R$ {formatBRL(summary?.availableAmount || 0)}
          </p>
        </div>
      </div>

      {/* Affiliates Management & Reports Table */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              Relatório Individual de Todos os Afiliados ({filteredAffiliates.length})
            </h3>
            <p className="text-xs text-zinc-400">
              Controle de comissão (até {maxCommission}%), links, cliques, testes, assinantes ativos e ganhos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar afiliado..."
                className="bg-black/50 border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#D4AF37] outline-none"
              />
            </div>
            <div className="inline-flex bg-black/50 border border-white/10 rounded-xl p-0.5 text-[11px]">
              {(['all', 'muse', 'luna', 'evolution'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setOriginFilter(f)}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                    originFilter === f ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {f === 'all' ? 'Todos' : f === 'muse' ? 'Painel' : f === 'luna' ? 'Luna IA' : 'Evolution'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-3 px-5">Afiliado &amp; Links</th>
                <th className="py-3 px-4">Origem / Status</th>
                <th className="py-3 px-4 text-center">Comissão</th>
                <th className="py-3 px-4 text-right">Cliques / Cadastros</th>
                <th className="py-3 px-4 text-right">Testes / Pagos</th>
                <th className="py-3 px-4 text-right">Comissões</th>
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {loading && affiliates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-zinc-400">
                    <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37] mx-auto mb-2" />
                    Carregando relatório da rede...
                  </td>
                </tr>
              ) : filteredAffiliates.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-zinc-500">
                    Nenhum afiliado criado ainda. Clique em <strong>Novo Afiliado</strong> acima, crie direto de uma conversa do WhatsApp 1 ou peça à Luna no WhatsApp 2!
                  </td>
                </tr>
              ) : (
                filteredAffiliates.map((aff) => {
                  const refUrl = `${baseOrigin}/r/${aff.code}`;
                  const lashUrl = `${baseOrigin}/lash/${aff.code}`;
                  return (
                    <tr key={aff.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-white text-sm">{aff.name}</div>
                        <div className="text-[11px] text-zinc-400">{aff.email}</div>
                        <div className="text-[11px] text-pink-300/90 mt-0.5">{aff.niche || 'Beleza Feminina'}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          <button
                            type="button"
                            onClick={() => copyToClipboard(refUrl, `r-${aff.id}`, `Link /r/${aff.code} copiado!`)}
                            className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 border border-white/10 text-zinc-300 hover:text-white"
                          >
                            {copiedId === `r-${aff.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            /r/{aff.code}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(lashUrl, `l-${aff.id}`, `Link /lash/${aff.code} copiado!`)}
                            className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-pink-500/10 border border-pink-500/25 text-pink-200 hover:bg-pink-500/20"
                          >
                            {copiedId === `l-${aff.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            /lash/{aff.code}
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                              aff.createdBy === 'luna'
                                ? 'text-[#D4AF37]'
                                : aff.createdBy === 'evolution'
                                ? 'text-emerald-300'
                                : 'text-zinc-300'
                            }`}
                          >
                            {aff.createdBy === 'luna' && <Sparkles className="w-3 h-3" />}
                            {aff.createdBy === 'evolution' && <MessageCircle className="w-3 h-3" />}
                            {aff.createdBy === 'luna'
                              ? 'Criado pela Luna'
                              : aff.createdBy === 'evolution'
                              ? 'Via Evolution'
                              : 'Criado no Painel'}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              aff.active ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {aff.active ? '• Ativo' : '• Pausado'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#D4AF37] font-bold tabular-nums">
                          {aff.commissionPercent}%
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-white">{aff.metrics.clicksCount} cliques</div>
                        <div className="text-[11px] text-zinc-400">
                          {aff.metrics.uniqueClicks} únicos · {aff.metrics.referralsCount} cad.
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-emerald-400">
                          {aff.metrics.activePaidCount} pagante(s)
                        </div>
                        <div className="text-[11px] text-amber-300">
                          {aff.metrics.trialCount} em teste ({aff.metrics.conversionRate}%)
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right tabular-nums whitespace-nowrap">
                        <div className="font-bold text-[#D4AF37]">
                          R$ {formatBRL(aff.metrics.totalEarned)}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Lib: R$ {formatBRL(aff.metrics.availableAmount)} · Pago: R$ {formatBRL(aff.metrics.paidAmount)}
                        </div>
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {aff.phoneWhatsapp && onOpenWhatsAppChat && (
                            <button
                              type="button"
                              onClick={() => onOpenWhatsAppChat(aff.phoneWhatsapp, aff.name)}
                              className="p-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                              title="Abrir conversa no WhatsApp 1"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(aff)}
                            className="p-1.5 rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/15"
                            title="Editar comissão, PIX ou senha"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickToggleActive(aff)}
                            className={`p-1.5 rounded-lg border ${
                              aff.active
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                            }`}
                            title={aff.active ? 'Pausar afiliado' : 'Reativar afiliado'}
                          >
                            {aff.active ? <PauseCircle className="w-3.5 h-3.5" /> : <PlayCircle className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Sub-Affiliate Modal */}
      {editingAff && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-[#141414] border border-white/15 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Editar Afiliado · {editingAff.name}</h3>
              <button
                type="button"
                onClick={() => setEditingAff(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Nome</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Comissão (5% até {maxCommission}%)</label>
                <input
                  type="number"
                  min={5}
                  max={maxCommission}
                  value={editCommission}
                  onChange={(e) =>
                    setEditCommission(Math.min(maxCommission, Math.max(5, Number(e.target.value) || 5)))
                  }
                  className="w-full bg-black/60 border border-[#D4AF37]/50 rounded-xl px-3 py-2 text-sm font-bold text-[#D4AF37] outline-none tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">WhatsApp</label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Chave PIX</label>
                <input
                  type="text"
                  value={editPix}
                  onChange={(e) => setEditPix(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Nicho</label>
                <input
                  type="text"
                  value={editNiche}
                  onChange={(e) => setEditNiche(e.target.value)}
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Redefinir senha (opcional)</label>
                <input
                  type="text"
                  value={editNewPassword}
                  onChange={(e) => setEditNewPassword(e.target.value)}
                  placeholder="Deixe vazio para manter a senha atual"
                  className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-zinc-600 outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
                className="accent-emerald-500"
              />
              Conta ativa (pode acessar o portal e gerar novas comissões)
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditingAff(null)}
                className="px-4 py-2 rounded-xl text-xs text-zinc-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#D4AF37] text-black text-xs font-bold hover:bg-[#e2be4a] disabled:opacity-50"
              >
                {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                Salvar Alterações
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Consolidated Recent Commissions Across All Sub-Affiliates */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-sm font-bold text-white">Últimas Comissões Geradas pela Rede</h3>
          </div>
          <span className="text-xs text-zinc-400 tabular-nums">{recentCommissions.length} registro(s)</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-3 px-5">Data</th>
                <th className="py-3 px-4">Afiliado</th>
                <th className="py-3 px-4">Loja / Plano</th>
                <th className="py-3 px-4 text-right">Assinatura</th>
                <th className="py-3 px-4 text-right">Comissão</th>
                <th className="py-3 px-5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {recentCommissions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-5 text-center text-zinc-500">
                    Assim que seus afiliados converterem as primeiras lojas pagantes, o extrato consolidado aparecerá aqui.
                  </td>
                </tr>
              ) : (
                recentCommissions.map((row) => (
                  <tr key={row.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-5 text-zinc-400 tabular-nums">{formatDate(row.createdAt)}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{row.affiliateName}</div>
                      <div className="text-[11px] font-mono text-zinc-400">/{row.affiliateCode}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-zinc-200">{row.shopName}</div>
                      <div className="text-[11px] text-zinc-400">{row.planName} · {row.commissionPercent}%</div>
                    </td>
                    <td className="py-3 px-4 text-right text-zinc-300 tabular-nums">
                      R$ {formatBRL(row.grossAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-[#D4AF37] tabular-nums">
                      R$ {formatBRL(row.commissionAmount)}
                    </td>
                    <td className="py-3 px-5 text-right font-semibold">
                      {row.status === 'paid' && <span className="text-emerald-400">Pago</span>}
                      {row.status === 'available' && <span className="text-emerald-300">Liberado PIX</span>}
                      {row.status === 'pending' && <span className="text-amber-300">D+15</span>}
                      {row.status === 'reversed' && <span className="text-red-400">Estornado</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

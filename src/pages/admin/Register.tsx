import { useState, useEffect, FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Scissors,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowLeft,
  ArrowRight,
  Globe,
  Handshake,
  Calendar,
  Sparkles,
  Check,
  UtensilsCrossed,
  ShoppingBag
} from 'lucide-react';
import { toast } from 'sonner';
import { SEGMENTS, getSegment, isDeliverySegment } from '../../lib/segments';
import { SegmentIcon } from '../../components/SegmentIcon';
import { captureReferralFromSearch, clearStoredReferralCode, getReferralFromUrlSearch, trackAffiliateClick } from '../../lib/referral';
import { saveRememberedEmail, storeBrowserPasswordCredential } from '../../lib/browserCredentials';

function toSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

interface OfficialRegisterPlan {
  slug: 'individual' | 'pro' | 'completo';
  name: string;
  priceLabel: string;
  limitLabel: string;
}

const OFFICIAL_REGISTER_PLANS: Record<OfficialRegisterPlan['slug'], OfficialRegisterPlan> = {
  individual: {
    slug: 'individual',
    name: 'Individual',
    priceLabel: 'R$ 79,90/mês',
    limitLabel: '1 profissional · 7 dias grátis'
  },
  pro: {
    slug: 'pro',
    name: 'Pro',
    priceLabel: 'R$ 119,90/mês',
    limitLabel: 'até 4 profissionais · 7 dias grátis'
  },
  completo: {
    slug: 'completo',
    name: 'Completo',
    priceLabel: 'R$ 139,90/mês',
    limitLabel: 'equipe ilimitada · 7 dias grátis'
  }
};

function resolveRegisterPlanSlug(raw: string | null): OfficialRegisterPlan['slug'] | null {
  const normalized = String(raw || '').trim().toLowerCase();
  if (normalized === 'individual' || normalized === 'essencial') return 'individual';
  if (normalized === 'pro' || normalized === 'profissional') return 'pro';
  if (normalized === 'completo' || normalized === 'premium') return 'completo';
  return null;
}

interface RegisterProps {
  defaultSegment?: string;
}

export default function Register({ defaultSegment }: RegisterProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isDeliveryRegistration = Boolean(defaultSegment && isDeliverySegment(defaultSegment));
  const nichoParam = searchParams.get('nicho');
  const hasUrlRef = Boolean(searchParams.get('ref'));
  const resolvedInitialPlan = resolveRegisterPlanSlug(searchParams.get('plano'));
  const [selectedPlanSlug, setSelectedPlanSlug] = useState<OfficialRegisterPlan['slug']>(
    resolvedInitialPlan || 'completo'
  );
  const resolvedInitialSegment = isDeliveryRegistration
    ? 'delivery'
    : nichoParam && SEGMENTS[nichoParam] && !isDeliverySegment(nichoParam)
    ? nichoParam
    : defaultSegment && SEGMENTS[defaultSegment] && !isDeliverySegment(defaultSegment)
    ? defaultSegment
    : hasUrlRef && SEGMENTS['beauty_salon']
    ? 'beauty_salon'
    : 'barbershop';

  const selectableRegisterSegments = isDeliveryRegistration
    ? [getSegment('delivery')]
    : Object.values(SEGMENTS).filter((seg) => !isDeliverySegment(seg.id));

  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [segment, setSegment] = useState(resolvedInitialSegment);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [seedStarterServices, setSeedStarterServices] = useState(true);
  const [createOwnerAsProfessional, setCreateOwnerAsProfessional] = useState(true);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    reason?: string;
    normalizedSlug?: string;
  }>({ checking: false, available: null });

  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [partnerInfo, setPartnerInfo] = useState<{ firstName: string; code: string } | null>(null);

  const selectedPreset = getSegment(segment);
  const isDelivery = isDeliverySegment(segment);

  useEffect(() => {
    const explicitUrlRef = getReferralFromUrlSearch(window.location.search);
    const activeRef = captureReferralFromSearch(window.location.search);
    if (!activeRef) return;
    setReferralCode(activeRef);
    fetch(`/api/public/affiliate/${encodeURIComponent(activeRef)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.valid && data?.firstName) {
          setPartnerInfo({ firstName: data.firstName, code: data.code });
          if (explicitUrlRef) {
            trackAffiliateClick(data.code);
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!slugManuallyEdited) {
      setSlug(toSlug(businessName));
    }
  }, [businessName, slugManuallyEdited]);

  useEffect(() => {
    const clean = toSlug(slug);
    if (!clean || clean.length < 3) {
      setSlugStatus({
        checking: false,
        available: clean.length > 0 ? false : null,
        reason: clean.length > 0 ? 'O link deve ter pelo menos 3 caracteres.' : undefined,
        normalizedSlug: clean
      });
      return;
    }

    let cancelled = false;
    setSlugStatus((prev) => ({ ...prev, checking: true }));

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-slug/${encodeURIComponent(clean)}`);
        const data = await res.json();
        if (!cancelled) {
          setSlugStatus({
            checking: false,
            available: Boolean(data.available),
            reason: data.reason,
            normalizedSlug: data.normalizedSlug || clean
          });
        }
      } catch {
        if (!cancelled) {
          setSlugStatus({ checking: false, available: null });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('A senha deve ter no mínimo 8 caracteres, com letras e números.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas digitadas não coincidem.');
      return;
    }
    if (slugStatus.available === false) {
      setError(slugStatus.reason || 'Escolha outro link personalizado disponível.');
      return;
    }
    if (!acceptedTerms) {
      setError('Você precisa aceitar os Termos de Uso e a Política de Privacidade (LGPD) para criar sua conta.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          businessName: businessName.trim(),
          ownerName: ownerName.trim(),
          slug: toSlug(slug),
          email: email.trim(),
          phone: phone.trim(),
          segment,
          password,
          confirmPassword,
          seedStarterServices,
          createOwnerAsProfessional,
          acceptedTerms,
          referralCode: referralCode || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível concluir o cadastro.');
        return;
      }

      clearStoredReferralCode();
      saveRememberedEmail('admin', email.trim());
      await storeBrowserPasswordCredential({
        email: email.trim(),
        password,
        name: ownerName.trim() || businessName.trim()
      });

      try {
        localStorage.setItem('token', data.token);
        if (data.user) {
          localStorage.setItem('user', JSON.stringify(data.user));
        }
        window.dispatchEvent(new Event('storage'));
        toast.success(
          isDelivery
            ? `Bem-vindo ao Doiseme Delivery! Seu Cardápio Digital já está ativo por ${data.trialDays || 7} dias grátis.`
            : `Bem-vindo ao DoisemePRO! Seus ${data.trialDays || 7} dias grátis começaram.`
        );
        navigate(data.defaultHomePath || (isDelivery ? '/admin/cardapio/dashboard' : '/admin/onboarding'));
      } catch {
        setError("Seu navegador bloqueou o armazenamento da sessão. Use o botão 'Abrir em Nova Aba' para acessar o painel.");
      }
    } catch (err: any) {
      setError(err.message || 'Erro de conexão com o servidor.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Editorial / Onboarding Preview Column */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-[#121212] border border-white/10 rounded-3xl p-8">
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3">
              <Link to={isDelivery ? '/delivery' : '/'} className="flex items-center gap-2.5">
                {isDelivery ? (
                  <UtensilsCrossed className="w-7 h-7 text-orange-500" />
                ) : (
                  <Scissors className="w-7 h-7 text-[#D4AF37]" />
                )}
                <span className="text-xl font-bold font-serif tracking-wide text-white whitespace-nowrap">
                  DOISEME
                  <span
                    className={`font-sans font-extrabold text-sm px-1.5 py-0.5 rounded ml-1 ${
                      isDelivery
                        ? 'text-orange-400 bg-orange-500/15'
                        : 'text-[#D4AF37] text-xs bg-[#D4AF37]/15'
                    }`}
                  >
                    {isDelivery ? 'DELIVERY' : 'PRO'}
                  </span>
                </span>
              </Link>
              <Link
                to={isDelivery ? '/delivery' : '/'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-white/[0.03] text-xs font-medium text-zinc-300 hover:text-white hover:border-white/25 transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {isDelivery ? 'Voltar para Delivery' : 'Voltar para Home'}
              </Link>
            </div>

            <div className="space-y-3">
              <p className={`text-xs font-semibold uppercase tracking-widest ${isDelivery ? 'text-orange-400' : 'text-[#D4AF37]'}`}>
                Teste grátis por 7 dias
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-white text-balance leading-tight">
                {isDelivery
                  ? 'Coloque seu Cardápio Digital no ar e venda sem comissão.'
                  : 'Coloque sua agenda online no ar em menos de dois minutos.'}
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                {isDelivery
                  ? 'Cadastro completo com cardápio próprio, adicionais e variações, taxa de entrega, WhatsApp automático por status e painel de pedidos.'
                  : 'Cadastro completo com link exclusivo de agendamento, controle financeiro, comissões e gestão adaptada ao seu nicho.'}
              </p>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-4">
              <div className="flex items-start gap-3">
                {isDelivery ? (
                  <ShoppingBag className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
                ) : (
                  <Calendar className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="text-sm font-semibold text-white">
                    {isDelivery ? 'Cardápio Digital sem taxas por pedido' : 'Agenda e página pública pronta'}
                  </p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {isDelivery
                      ? 'Seus clientes fazem pedidos com PIX, Cartão ou Dinheiro direto pelo navegador, sem precisar baixar aplicativo.'
                      : `Seus ${selectedPreset.terms.clientPlural.toLowerCase()} agendam direto pelo seu link sem baixar aplicativo.`}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Sparkles className={`w-5 h-5 shrink-0 mt-0.5 ${isDelivery ? 'text-orange-400' : 'text-[#D4AF37]'}`} />
                <div>
                  <p className="text-sm font-semibold text-white">
                    {isDelivery ? 'Atualizações automáticas no WhatsApp' : `Adaptado para ${selectedPreset.name}`}
                  </p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {isDelivery
                      ? 'Avise seus clientes automaticamente quando o pedido for confirmado, entrar em preparo e sair para entrega.'
                      : `Terminologia configurada para ${selectedPreset.terms.professionalPlural.toLowerCase()} e ${selectedPreset.terms.servicePlural.toLowerCase()}.`}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Globe className={`w-5 h-5 shrink-0 mt-0.5 ${isDelivery ? 'text-orange-400' : 'text-[#D4AF37]'}`} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">
                    {isDelivery ? 'Seu link exclusivo do Cardápio' : 'Seu endereço de agendamento'}
                  </p>
                  <p className={`text-xs font-mono truncate mt-0.5 ${isDelivery ? 'text-orange-400' : 'text-[#D4AF37]'}`}>
                    {isDelivery
                      ? `/b/${toSlug(slug) || 'seu-delivery'}/cardapio`
                      : `/b/${toSlug(slug) || 'seu-espaco'}`}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-white/10 flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${selectedPreset.defaultColors.primary}20`, color: selectedPreset.defaultColors.primary }}
            >
              <SegmentIcon iconName={selectedPreset.icon} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-zinc-400">Nicho selecionado</p>
              <p className="text-sm font-semibold text-white truncate">{selectedPreset.name}</p>
            </div>
          </div>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 bg-[#141414] border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
            <div>
              <h2 className="text-2xl font-bold text-white">
                {isDelivery ? 'Criar conta do seu Delivery' : 'Criar conta do estabelecimento'}
              </h2>
              <p className="text-xs text-zinc-400 mt-1">Sem cartão de crédito necessário durante o período de teste.</p>
            </div>
            <Link
              to={isDelivery ? '/delivery/login' : '/admin/login'}
              className={`text-xs font-semibold hover:underline whitespace-nowrap shrink-0 ${
                isDelivery ? 'text-orange-400' : 'text-[#D4AF37]'
              }`}
            >
              Já tenho conta → Entrar
            </Link>
          </div>

          {partnerInfo && (
            <div className="mb-5 px-4 py-3.5 rounded-xl border border-[#D4AF37]/35 bg-[#D4AF37]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-start gap-2.5 text-zinc-200">
                <Handshake className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <div>
                  <p>
                    Indicação verificada pelo parceiro <strong className="text-white">{partnerInfo.firstName}</strong>
                  </p>
                  <p className="text-emerald-400 mt-0.5">
                    Sua conta iniciará com 7 dias grátis e ficará vinculada à indicação deste parceiro.
                  </p>
                </div>
              </div>
              <Link
                to={`/r/${encodeURIComponent(partnerInfo.code)}`}
                className="font-mono text-[#D4AF37] hover:underline shrink-0"
              >
                Ver oferta ({partnerInfo.code})
              </Link>
            </div>
          )}

          {!isDelivery && (
            <div className="mb-5 p-4 rounded-xl border border-white/10 bg-black/40 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                  Plano selecionado para após os 7 dias grátis
                </span>
                <span className="text-xs font-bold text-white tabular-nums">
                  {OFFICIAL_REGISTER_PLANS[selectedPlanSlug].name} — {OFFICIAL_REGISTER_PLANS[selectedPlanSlug].priceLabel}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['individual', 'pro', 'completo'] as const).map((slugKey) => {
                  const plan = OFFICIAL_REGISTER_PLANS[slugKey];
                  const active = selectedPlanSlug === slugKey;
                  return (
                    <button
                      key={slugKey}
                      type="button"
                      onClick={() => setSelectedPlanSlug(slugKey)}
                      className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                        active
                          ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white'
                          : 'bg-white/[0.02] border-white/10 text-zinc-400 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{plan.name}</div>
                      <div className="text-[11px] font-semibold text-[#D4AF37] tabular-nums mt-0.5">
                        {plan.priceLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-zinc-400">
                {OFFICIAL_REGISTER_PLANS[selectedPlanSlug].limitLabel} · Sem cobrança durante o período de teste.
              </p>
            </div>
          )}

          {error && (
            <div className="bg-red-500/10 border border-red-500/40 text-red-400 p-3.5 rounded-xl text-sm flex items-start gap-2.5 mb-6">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form method="post" autoComplete="on" onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Nome do Estabelecimento *
                </label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Ex: Studio Vitta"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Nicho / Segmento *
                </label>
                <select
                  value={segment}
                  disabled={isDeliveryRegistration}
                  onChange={(e) => setSegment(e.target.value)}
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:border-[#D4AF37] outline-none transition-colors disabled:opacity-80 disabled:cursor-not-allowed"
                >
                  {selectableRegisterSegments.map((seg) => (
                    <option key={seg.id} value={seg.id} className="bg-[#141414] text-white">
                      {seg.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Link Personalizado (Slug) *
              </label>
              <div className="flex items-center bg-black/50 border border-white/10 rounded-xl overflow-hidden focus-within:border-[#D4AF37] transition-colors">
                <span className="px-3.5 py-2.5 text-xs font-mono text-zinc-500 border-r border-white/10 bg-white/[0.02] shrink-0">
                  doiseme.com/b/
                </span>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugManuallyEdited(true);
                    setSlug(toSlug(e.target.value));
                  }}
                  placeholder="studio-vitta"
                  className="w-full bg-transparent px-3 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600 outline-none"
                />
                <div className="pr-3 shrink-0">
                  {slugStatus.checking ? (
                    <Loader2 className="w-4 h-4 text-zinc-400 animate-spin" />
                  ) : slugStatus.available === true ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : slugStatus.available === false ? (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  ) : null}
                </div>
              </div>
              {slugStatus.available === true && (
                <p className="text-xs text-emerald-400 mt-1.5">Link disponível para uso imediato.</p>
              )}
              {slugStatus.available === false && slugStatus.reason && (
                <p className="text-xs text-red-400 mt-1.5">{slugStatus.reason}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Seu Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ex: Mariana Costa"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  WhatsApp Comercial
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="register-email" className="block text-xs font-medium text-zinc-400 mb-1.5">
                E-mail de Acesso *
              </label>
              <input
                id="register-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@empresa.com"
                className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="register-password" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Senha (mín. 8 caracteres, letras e números) *
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-black/50 border border-white/10 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="register-confirm-password" className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Confirmar Senha *
                </label>
                <div className="relative">
                  <input
                    id="register-confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-black/50 border border-white/10 rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#D4AF37] outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    aria-label="Mostrar ou ocultar confirmação de senha"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Starter options */}
            <div className="pt-2 space-y-2.5 border-t border-white/10">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={seedStarterServices}
                  onClick={() => setSeedStarterServices(!seedStarterServices)}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                    seedStarterServices
                      ? isDelivery
                        ? 'bg-orange-500 border-orange-500 text-white'
                        : 'bg-[#D4AF37] border-[#D4AF37] text-black'
                      : 'border-white/20 bg-black/40 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs text-zinc-300">
                  {isDelivery
                    ? 'Carregar cardápio inicial de exemplo (com categorias, itens, fotos e adicionais prontos para editar)'
                    : `Criar ${selectedPreset.terms.servicePlural.toLowerCase()} iniciais sugeridos para ${selectedPreset.name}`}
                </span>
              </label>

              {!isDelivery && (
                <label className="flex items-center gap-3 cursor-pointer select-none">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={createOwnerAsProfessional}
                    onClick={() => setCreateOwnerAsProfessional(!createOwnerAsProfessional)}
                    className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                      createOwnerAsProfessional
                        ? 'bg-[#D4AF37] border-[#D4AF37] text-black'
                        : 'border-white/20 bg-black/40 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs text-zinc-300">
                    Me cadastrar como primeiro {selectedPreset.terms.professional.toLowerCase()} ativo na agenda
                  </span>
                </label>
              )}
              <label className="flex items-start gap-3 cursor-pointer select-none pt-1">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={acceptedTerms}
                  onClick={() => setAcceptedTerms(!acceptedTerms)}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 mt-0.5 ${
                    acceptedTerms
                      ? 'bg-[#D4AF37] border-[#D4AF37] text-black'
                      : 'border-white/30 bg-black/40 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs text-zinc-300 leading-relaxed">
                  Li e aceito os{' '}
                  <Link
                    to="/termos"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-[#D4AF37] underline hover:opacity-80 font-medium"
                  >
                    Termos de Uso
                  </Link>{' '}
                  e a{' '}
                  <Link
                    to="/privacidade"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-[#D4AF37] underline hover:opacity-80 font-medium"
                  >
                    Política de Privacidade (LGPD)
                  </Link>
                  . *
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isLoading || slugStatus.checking || slugStatus.available === false || !acceptedTerms}
              className={`w-full font-bold py-3 px-6 rounded-xl mt-2 transition-colors disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap ${
                isDelivery
                  ? 'bg-orange-500 text-white hover:bg-orange-600'
                  : 'bg-[#D4AF37] text-black hover:bg-[#e3be46]'
              }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {isDelivery ? 'Preparando seu Cardápio...' : 'Criando seu painel...'}
                </>
              ) : (
                <>
                  {isDelivery ? 'Criar Meu Cardápio Grátis' : 'Criar Minha Conta Grátis'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

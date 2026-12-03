import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bike,
  Check,
  ChefHat,
  CreditCard,
  Layers,
  Menu,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Store,
  UtensilsCrossed,
  X
} from 'lucide-react';
import deliveryHeroImg from '../../assets/images/delivery_hero_kitchen_1796264282343.jpg';
import deliveryMobileImg from '../../assets/images/delivery_menu_mobile_1796264284238.jpg';
import deliveryDispatchImg from '../../assets/images/delivery_dispatch_bag_1796264284464.jpg';
import {
  captureReferralFromSearch,
  getActiveReferralCode,
  trackSalesChannelClick,
  trackSalesChannelVisit
} from '../../lib/referral';

interface PlanOption {
  id: string;
  name: string;
  subtitle: string;
  monthlyPrice: number;
  annualPrice: number;
  highlighted?: boolean;
  badge?: string;
  features: string[];
}

const DELIVERY_PLAN_OVERRIDES: Record<
  string,
  { name: string; subtitle: string; badge: string; features: string[] }
> = {
  premium: {
    name: 'Delivery Completo',
    subtitle: 'Cardápio digital sem comissão, automação completa no WhatsApp e campanhas de recompra.',
    badge: 'Mais Escolhido',
    features: [
      'Cardápio digital ilimitado com categorias, fotos e grupos de adicionais',
      'Bot WhatsApp com atualização automática nas 4 fases do pedido',
      'Disparo programado para clientes inativos voltarem a pedir',
      'Dashboard de faturamento, ticket médio, taxa de entrega e financeiro completo',
      'Suporte prioritário no WhatsApp e zero comissão por pedido'
    ]
  },
  profissional: {
    name: 'Delivery Pro',
    subtitle: 'Operação organizada para hamburguerias, pizzarias, açaís e restaurantes em crescimento.',
    badge: 'Ideal para Cozinhas',
    features: [
      'Cardápio digital completo com combos, variações e itens em promoção',
      'Painel de pedidos em tempo real: confirmar, preparar, rota e entregue',
      'Cálculo automático de entrega grátis acima de um valor e pedido mínimo',
      'Controle financeiro de entradas, despesas e histórico de clientes'
    ]
  },
  essencial: {
    name: 'Cardápio Direto',
    subtitle: 'Saia das taxas dos marketplaces e receba pedidos organizados pelo seu próprio link.',
    badge: 'Começo Rápido',
    features: [
      'Link exclusivo /b/sua-casa/cardapio para bio do Instagram e WhatsApp',
      'Checkout rápido com PIX, Cartão e Dinheiro com cálculo de troco',
      'Opção de entrega (Delivery) ou retirada no balcão configurável',
      'Abertura e fechamento da cozinha em 1 clique direto no painel'
    ]
  }
};

const PLAN_PRIORITY: Record<string, number> = {
  premium: 0,
  profissional: 1,
  essencial: 2
};

const DEFAULT_DELIVERY_PLANS: PlanOption[] = [
  {
    id: 'premium',
    ...DELIVERY_PLAN_OVERRIDES.premium,
    monthlyPrice: 139.9,
    annualPrice: 1197.0,
    highlighted: true
  },
  {
    id: 'profissional',
    ...DELIVERY_PLAN_OVERRIDES.profissional,
    monthlyPrice: 119.9,
    annualPrice: 1039.0,
    highlighted: false
  },
  {
    id: 'essencial',
    ...DELIVERY_PLAN_OVERRIDES.essencial,
    monthlyPrice: 79.9,
    annualPrice: 659.0,
    highlighted: false
  }
];

const WHATSAPP_PHASES = [
  {
    phase: '01 · Confirmado',
    title: 'Pedido confirmado automaticamente',
    preview:
      'Olá! Seu pedido #1042 foi confirmado na cozinha. Tempo estimado de entrega: 35–45 min.',
    icon: Check
  },
  {
    phase: '02 · Em preparo',
    title: 'Aviso na hora que vai para a chapa',
    preview:
      'Seu pedido #1042 já está em preparo! Nossa equipe está montando tudo fresquinho agora.',
    icon: ChefHat
  },
  {
    phase: '03 · Saiu para entrega',
    title: 'Motoboy em rota com link de rastreio',
    preview:
      'Boas notícias: o pedido #1042 saiu para entrega! Acompanhe o status ao vivo pelo link.',
    icon: Bike
  },
  {
    phase: '04 · Entregue',
    title: 'Confirmação e fidelização pós-entrega',
    preview:
      'Pedido #1042 entregue! Bom apetite. Quando quiser repetir, peça direto sem taxas aqui.',
    icon: PackageCheck
  }
];

const formatBRL = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function DeliveryLanding() {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');
  const [plans, setPlans] = useState<PlanOption[]>(DEFAULT_DELIVERY_PLANS);
  const [supportWhatsapp, setSupportWhatsapp] = useState<string>('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeRefCode, setActiveRefCode] = useState<string | null>(() => getActiveReferralCode());

  // Commission Savings Calculator State
  const [monthlyOrders, setMonthlyOrders] = useState<number>(280);
  const [avgTicket, setAvgTicket] = useState<number>(56);
  const [marketplaceFeePct, setMarketplaceFeePct] = useState<number>(23);

  // Image error safety states
  const [heroImgError, setHeroImgError] = useState(false);
  const [mobileImgError, setMobileImgError] = useState(false);
  const [dispatchImgError, setDispatchImgError] = useState(false);

  useEffect(() => {
    trackSalesChannelVisit('propria');
    const captured = captureReferralFromSearch(window.location.search);
    if (captured) setActiveRefCode(captured);

    fetch('/api/public/plans')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.plans?.length) {
          const adapted: PlanOption[] = [...data.plans]
            .map((p: any) => {
              const override = DELIVERY_PLAN_OVERRIDES[p.id];
              return {
                id: p.id,
                name: override?.name || p.name,
                subtitle: override?.subtitle || p.subtitle,
                badge: override?.badge || p.badge,
                features: override?.features || p.features || [],
                monthlyPrice: Number(p.monthlyPrice || 0),
                annualPrice: Number(p.annualPrice || 0),
                highlighted: p.id === 'premium' || Boolean(p.highlighted)
              };
            })
            .sort((a, b) => (PLAN_PRIORITY[a.id] ?? 99) - (PLAN_PRIORITY[b.id] ?? 99));
          setPlans(adapted);
        }
      })
      .catch(() => {});

    fetch('/api/public/support-contact')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.configured && data?.whatsapp) setSupportWhatsapp(data.whatsapp);
      })
      .catch(() => {});
  }, []);

  const featuredPlan = plans.find((p) => p.id === 'premium') || plans[0];
  const featuredMonthlyEquivalent = (featuredPlan?.annualPrice || 1197) / 12;

  const grossDeliveryRevenue = monthlyOrders * avgTicket;
  const monthlyFeeBurned = grossDeliveryRevenue * (marketplaceFeePct / 100);
  const netMonthlySavings = Math.max(0, monthlyFeeBurned - featuredMonthlyEquivalent);
  const netAnnualSavings = netMonthlySavings * 12;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#0B0907] text-[#FAF8F5] font-sans antialiased selection:bg-[#EA580C] selection:text-white">
      {/* Top Bar (Strict 3-Zone Contract: Brand Wordmark — Single-Line Links — 1 Primary CTA) */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#0B0907]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link to="/delivery" className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <span className="font-serif text-xl font-bold tracking-[0.12em] uppercase text-white">
              Doiseme
            </span>
            <span className="text-xs font-extrabold tracking-widest uppercase text-[#FB923C]">
              Delivery
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-300">
            <a
              href="#cardapio"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Cardápio Digital
            </a>
            <a
              href="#whatsapp"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              WhatsApp Bot
            </a>
            <a
              href="#economia"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Calculadora
            </a>
            <a
              href="#planos"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Planos
            </a>
            <Link
              to="/delivery/login"
              className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Entrar
            </Link>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              to="/delivery/cadastro"
              onClick={() => trackSalesChannelClick('propria', 'delivery_hero_header')}
              className="hidden sm:inline-flex items-center gap-2 bg-[#EA580C] text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl hover:bg-[#F97316] transition-colors whitespace-nowrap"
            >
              Criar meu Cardápio
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-lg border border-white/15 text-zinc-200 hover:text-white"
              aria-label="Abrir menu"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#120E0B] px-4 py-4 space-y-3 text-sm">
            <a
              href="#cardapio"
              onClick={() => setMobileNavOpen(false)}
              className="block py-1.5 text-zinc-200 hover:text-white"
            >
              Cardápio Digital
            </a>
            <a
              href="#whatsapp"
              onClick={() => setMobileNavOpen(false)}
              className="block py-1.5 text-zinc-200 hover:text-white"
            >
              WhatsApp Automático
            </a>
            <a
              href="#economia"
              onClick={() => setMobileNavOpen(false)}
              className="block py-1.5 text-zinc-200 hover:text-white"
            >
              Calculadora de Economia
            </a>
            <a
              href="#planos"
              onClick={() => setMobileNavOpen(false)}
              className="block py-1.5 text-zinc-200 hover:text-white"
            >
              Planos
            </a>
            <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
              <Link
                to="/delivery/login"
                onClick={() => setMobileNavOpen(false)}
                className="w-full text-center py-2.5 rounded-xl border border-white/15 text-zinc-200 font-semibold"
              >
                Entrar no Painel Delivery
              </Link>
              <Link
                to="/delivery/cadastro"
                onClick={() => setMobileNavOpen(false)}
                className="w-full text-center py-2.5 rounded-xl bg-[#EA580C] text-white font-bold"
              >
                Testar 7 dias grátis
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div
          className="absolute inset-x-0 -top-40 h-96 bg-gradient-to-b from-[#EA580C]/20 via-[#F59E0B]/5 to-transparent blur-3xl pointer-events-none"
          aria-hidden="true"
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 sm:pt-20 sm:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center relative">
          <div className="lg:col-span-6 space-y-7">
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#FB923C]">
              Plataforma exclusiva para Delivery &amp; Gastronomia
            </p>

            <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight text-white leading-[1.08] text-balance">
              Pare de pagar até 27% de comissão em cada pedido do seu Delivery.
            </h1>

            <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl">
              Tenha seu <strong className="text-white">Cardápio Digital próprio</strong> com adicionais
              inteligentes, cálculo de entrega, PIX direto na sua conta e um{' '}
              <strong className="text-white">bot no WhatsApp</strong> que avisa seu cliente em tempo real — do
              preparo até a saída do motoboy.
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5 pt-1">
              <Link
                to="/delivery/cadastro"
                onClick={() => trackSalesChannelClick('propria', 'delivery_hero_cta')}
                className="inline-flex items-center justify-center gap-2.5 bg-[#EA580C] text-white font-bold text-sm sm:text-base px-7 py-4 rounded-xl hover:bg-[#F97316] transition-colors whitespace-nowrap"
              >
                Criar meu Cardápio Grátis
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/delivery/login"
                className="inline-flex items-center justify-center gap-2 border border-white/15 bg-white/[0.03] text-zinc-200 font-semibold text-sm sm:text-base px-6 py-4 rounded-xl hover:bg-white/[0.07] hover:text-white transition-colors whitespace-nowrap"
              >
                Já tenho conta · Entrar
              </Link>
            </div>

            <div className="pt-4 border-t border-white/10 grid grid-cols-3 gap-4 sm:gap-6 tabular-nums">
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-white">0%</p>
                <p className="text-xs text-zinc-400 mt-0.5">Comissão sobre seus pedidos</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-[#FB923C]">4 fases</p>
                <p className="text-xs text-zinc-400 mt-0.5">Status automático no WhatsApp</p>
              </div>
              <div>
                <p className="text-2xl sm:text-3xl font-bold text-white">7 dias</p>
                <p className="text-xs text-zinc-400 mt-0.5">Grátis para testar sem cartão</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative rounded-3xl overflow-hidden border border-white/15 bg-gradient-to-br from-[#23150C] via-[#150F0B] to-[#0B0907] shadow-2xl aspect-[16/10]">
              {!heroImgError ? (
                <img
                  src={deliveryHeroImg}
                  alt="Cozinha de delivery artesanal preparando hambúrgueres e embalagens para entrega"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <UtensilsCrossed className="w-12 h-12 text-[#FB923C] mb-3" />
                  <p className="text-base font-bold text-white">Doiseme Delivery · Operação Própria</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0B0907]/90 via-transparent to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 sm:bottom-6 sm:left-6 sm:right-6 bg-[#120E0B]/92 backdrop-blur-md border border-white/15 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#FB923C]">
                    Link próprio pronto na hora
                  </p>
                  <p className="text-sm sm:text-base font-bold text-white mt-0.5">
                    Seu cliente pede em 3 toques direto do celular
                  </p>
                </div>
                <div className="text-left sm:text-right shrink-0 tabular-nums">
                  <p className="text-xs text-zinc-400">Exemplo de endereço</p>
                  <p className="text-xs sm:text-sm font-mono text-[#F59E0B]">/b/sua-casa/cardapio</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: Core Digital Menu Showcase */}
      <section id="cardapio" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-24 border-b border-white/10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 order-2 lg:order-1">
            <div className="rounded-3xl overflow-hidden border border-white/15 bg-gradient-to-br from-[#21150D] to-[#110D0A] shadow-xl aspect-[4/3]">
              {!mobileImgError ? (
                <img
                  src={deliveryMobileImg}
                  alt="Cliente escolhendo lanches e porções no cardápio digital pelo celular"
                  referrerPolicy="no-referrer"
                  onError={() => setMobileImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                  <Smartphone className="w-12 h-12 text-[#FB923C] mb-3" />
                  <p className="text-base font-bold text-white">Cardápio Digital Responsivo</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 order-1 lg:order-2 space-y-6">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
              01 · Cardápio Digital de Alta Conversão
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
              Tudo o que seu cliente precisa para montar o pedido e aumentar seu ticket médio.
            </h2>
            <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
              Não é apenas uma lista de fotos. Seu cardápio vem estruturado para vender mais em cada pedido, com
              adicionais que multiplicam o faturamento sem depender de atendente no WhatsApp.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-2xl bg-[#14100D] border border-white/10 space-y-1.5">
                <Layers className="w-5 h-5 text-[#FB923C]" />
                <h3 className="text-sm font-bold text-white">Adicionais e Variações</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Grupos obrigatórios (ponto da carne, tamanho, sabor) e extras opcionais (bacon, borda, bebidas).
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#14100D] border border-white/10 space-y-1.5">
                <Bike className="w-5 h-5 text-[#FB923C]" />
                <h3 className="text-sm font-bold text-white">Entrega &amp; Retirada</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Taxa fixa, frete grátis acima de um valor configurado, pedido mínimo e retirada no balcão.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#14100D] border border-white/10 space-y-1.5">
                <CreditCard className="w-5 h-5 text-[#FB923C]" />
                <h3 className="text-sm font-bold text-white">PIX, Cartão ou Dinheiro</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Chave PIX exibida no checkout e campo automático de troco para pagamento em dinheiro.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#14100D] border border-white/10 space-y-1.5">
                <SlidersHorizontal className="w-5 h-5 text-[#FB923C]" />
                <h3 className="text-sm font-bold text-white">Marca e Cores Próprias</h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Logo, foto de capa, paleta de cores da sua casa e botão rápido de abrir/fechar cozinha.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 02: Kitchen Operations + WhatsApp Automation */}
      <section id="whatsapp" className="bg-[#110D0A] border-b border-white/10 py-20 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6 space-y-6">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
                02 · Gestão de Pedidos &amp; Bot WhatsApp
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
                A cada clique na cozinha, seu cliente recebe a atualização no WhatsApp.
              </h2>
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                Acabe com mensagens de “já saiu meu pedido?”. Quando você muda o status no painel, o sistema
                envia automaticamente a mensagem personalizada com previsão e link de acompanhamento ao vivo.
              </p>

              <div className="space-y-3 pt-1">
                {WHATSAPP_PHASES.map((step) => {
                  const Icon = step.icon;
                  return (
                    <div
                      key={step.phase}
                      className="p-4 rounded-2xl bg-[#19130F] border border-white/10 flex items-start gap-3.5"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#EA580C]/15 border border-[#EA580C]/30 text-[#FB923C] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#FB923C]">
                            {step.phase}
                          </span>
                          <span className="text-xs font-bold text-white">{step.title}</span>
                        </div>
                        <p className="text-xs text-zinc-400 italic">“{step.preview}”</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-6 space-y-5">
              <div className="rounded-3xl overflow-hidden border border-white/15 bg-[#1B140F] shadow-xl aspect-[4/3]">
                {!dispatchImgError ? (
                  <img
                    src={deliveryDispatchImg}
                    alt="Equipe da cozinha embalando pedidos quentes para o entregador"
                    referrerPolicy="no-referrer"
                    onError={() => setDispatchImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
                    <Bike className="w-12 h-12 text-[#FB923C] mb-3" />
                    <p className="text-base font-bold text-white">Expedição Rápida e Rastreamento</p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl bg-[#19130F] border border-white/10 space-y-1.5">
                  <BarChart3 className="w-5 h-5 text-[#F59E0B]" />
                  <h3 className="text-sm font-bold text-white">Dashboard de Vendas</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Acompanhe faturamento do dia, semana ou mês, itens campeões, ticket médio e entregas vs retiradas.
                  </p>
                </div>
                <div className="p-5 rounded-2xl bg-[#19130F] border border-white/10 space-y-1.5">
                  <Store className="w-5 h-5 text-[#F59E0B]" />
                  <h3 className="text-sm font-bold text-white">Nicho Separado &amp; Limpo</h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Ao entrar no painel Delivery, você vê apenas cardápio, pedidos, clientes, financeiro e WhatsApp.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 03: Interactive Marketplace Savings Calculator */}
      <section id="economia" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-24 border-b border-white/10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
              03 · Simulador de Economia Real
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
              Veja quanto dinheiro fica no seu caixa usando canal próprio.
            </h2>
            <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
              Use os aplicativos apenas para conquistar o cliente na primeira compra. Na entrega, envie seu cardápio
              próprio e economize milhares de reais todo mês em comissões.
            </p>
          </div>

          <div className="lg:col-span-7 bg-[#14100D] border border-white/15 rounded-3xl p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-medium">Pedidos / mês</span>
                  <span className="font-bold text-white tabular-nums">{monthlyOrders}</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={1200}
                  step={10}
                  value={monthlyOrders}
                  onChange={(e) => setMonthlyOrders(Number(e.target.value))}
                  aria-label="Pedidos por mês"
                  className="w-full accent-[#EA580C] cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-medium">Ticket médio</span>
                  <span className="font-bold text-white tabular-nums">R$ {avgTicket}</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={180}
                  step={1}
                  value={avgTicket}
                  onChange={(e) => setAvgTicket(Number(e.target.value))}
                  aria-label="Ticket médio em reais"
                  className="w-full accent-[#EA580C] cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400 font-medium">Taxa do app</span>
                  <span className="font-bold text-[#FB923C] tabular-nums">{marketplaceFeePct}%</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={30}
                  step={1}
                  value={marketplaceFeePct}
                  onChange={(e) => setMarketplaceFeePct(Number(e.target.value))}
                  aria-label="Taxa percentual do aplicativo terceirizado"
                  className="w-full accent-[#EA580C] cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-white/10 tabular-nums">
              <div className="p-4 rounded-2xl bg-black/35 border border-white/10">
                <p className="text-xs text-zinc-400">Taxa paga aos apps/mês</p>
                <p className="text-xl font-bold text-red-400 mt-1">R$ {formatBRL(monthlyFeeBurned)}</p>
              </div>
              <div className="p-4 rounded-2xl bg-[#1D120B] border border-[#EA580C]/40">
                <p className="text-xs text-zinc-300">Economia líquida/mês</p>
                <p className="text-xl font-bold text-[#FB923C] mt-1">R$ {formatBRL(netMonthlySavings)}</p>
              </div>
              <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-500/30">
                <p className="text-xs text-zinc-300">Economia em 12 meses</p>
                <p className="text-xl font-bold text-emerald-400 mt-1">R$ {formatBRL(netAnnualSavings)}</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-zinc-400 tabular-nums">
                Já descontando a mensalidade do plano Delivery Completo (R$ {formatBRL(featuredMonthlyEquivalent)}/mês no anual).
              </p>
              <Link
                to="/delivery/cadastro"
                onClick={() => trackSalesChannelClick('propria', 'delivery_calculator_cta')}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#EA580C] text-white text-xs sm:text-sm font-bold hover:bg-[#F97316] transition-colors whitespace-nowrap shrink-0"
              >
                Começar grátis agora
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Pricing Section */}
      <section id="planos" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 sm:py-24">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div className="space-y-3 max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FB923C]">
              Preço fixo mensal · Zero taxa por pedido
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Teste 7 dias grátis com Cardápio Digital pronto para vender.
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto bg-[#14100D] border border-white/10 rounded-xl p-1 gap-1 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors text-center ${
                billingCycle === 'annual'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Anual (Até 33% off)
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors text-center ${
                billingCycle === 'monthly'
                  ? 'bg-[#EA580C] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Mensal
            </button>
          </div>
        </div>

        {activeRefCode && (
          <div className="mb-8 px-5 py-4 rounded-2xl border border-[#EA580C]/40 bg-[#1B120C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-white">
                Indicação de parceiro ativa ({activeRefCode.toUpperCase()}).
              </p>
              <p className="text-xs text-zinc-300 mt-0.5">
                Sua conta Delivery recebe o desconto promocional exclusivo vinculado a este parceiro.
              </p>
            </div>
            <Link
              to={`/delivery/cadastro?ref=${encodeURIComponent(activeRefCode)}`}
              className="inline-flex items-center justify-center gap-2 bg-[#EA580C] text-white font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl hover:bg-[#F97316] transition-colors whitespace-nowrap shrink-0"
            >
              Criar Cardápio com Desconto
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map((plan) => {
            const displayPrice =
              billingCycle === 'annual' ? plan.annualPrice / 12 : plan.monthlyPrice;
            const annualSavings = Math.max(0, plan.monthlyPrice * 12 - plan.annualPrice);
            const dailyCost = displayPrice / 30;
            return (
              <div
                key={plan.id}
                className={`min-w-0 rounded-2xl p-6 sm:p-7 flex flex-col justify-between transition-colors ${
                  plan.highlighted
                    ? 'bg-[#1B120C] border-2 border-[#EA580C]'
                    : 'bg-[#14100D] border border-white/10'
                }`}
              >
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xl font-bold text-white">{plan.name}</h3>
                    {(plan.badge || plan.highlighted) && (
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider ${
                          plan.highlighted ? 'text-[#FB923C]' : 'text-zinc-400'
                        }`}
                      >
                        {plan.badge || 'Recomendado'}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-zinc-300">{plan.subtitle}</p>

                  <div className="pt-2 pb-4 border-b border-white/10">
                    {billingCycle === 'annual' && (
                      <p className="text-xs text-zinc-500 line-through tabular-nums">
                        De R$ {formatBRL(plan.monthlyPrice)}/mês no mensal
                      </p>
                    )}
                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-sm text-zinc-400">R$</span>
                      <span className="text-4xl font-bold text-white">
                        {formatBRL(displayPrice)}
                      </span>
                      <span className="text-sm text-zinc-400">/mês</span>
                    </div>
                    {billingCycle === 'annual' ? (
                      <p className="text-xs text-[#FB923C] mt-1 tabular-nums">
                        Apenas R$ {formatBRL(dailyCost)}/dia · R$ {formatBRL(plan.annualPrice)}/ano (Economize R${' '}
                        {formatBRL(annualSavings)})
                      </p>
                    ) : (
                      <p className="text-xs text-zinc-400 mt-1 tabular-nums">
                        Menos de R$ {formatBRL(dailyCost)}/dia · Pagamento mensal via PIX ou Cartão
                      </p>
                    )}
                  </div>

                  <ul className="space-y-3 text-sm text-zinc-200">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#FB923C] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={`/delivery/cadastro?plano=${plan.id}`}
                  onClick={() =>
                    trackSalesChannelClick('propria', `delivery_${plan.id}_${billingCycle}`)
                  }
                  className={`mt-8 w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-bold text-sm transition-colors ${
                    plan.highlighted
                      ? 'bg-[#EA580C] text-white hover:bg-[#F97316]'
                      : 'bg-white text-black hover:bg-zinc-200'
                  }`}
                >
                  Testar 7 dias grátis
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            );
          })}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm text-zinc-400 text-center">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#FB923C]" />
            7 dias grátis sem cadastrar cartão de crédito
          </span>
          <span className="text-zinc-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#FB923C]" />
            Ativação instantânea com cardápio de exemplo pronto para editar
          </span>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#080605]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="font-serif font-bold tracking-wider uppercase text-white">Doiseme</span>
            <span className="text-xs font-extrabold uppercase text-[#FB923C]">Delivery</span>
            <span className="text-zinc-600" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-zinc-500">Cardápio Digital &amp; Pedidos sem Comissão</span>
          </div>

          <div className="flex flex-wrap items-center gap-5 sm:gap-6 text-xs sm:text-sm">
            <Link to="/termos" className="hover:text-white transition-colors">
              Termos de Uso
            </Link>
            <Link to="/privacidade" className="hover:text-white transition-colors">
              Privacidade (LGPD)
            </Link>
            <Link to="/delivery/cadastro" className="hover:text-white transition-colors">
              Criar Cardápio
            </Link>
            <Link to="/delivery/login" className="hover:text-white transition-colors">
              Entrar (Delivery)
            </Link>
            <Link to="/" className="hover:text-white transition-colors">
              Versão Agendamentos
            </Link>
            {supportWhatsapp && (
              <a
                href={`https://wa.me/${supportWhatsapp}?text=${encodeURIComponent(
                  'Olá! Quero saber mais sobre o Doiseme Delivery e Cardápio Digital.'
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                Suporte WhatsApp
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

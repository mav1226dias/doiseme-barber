import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Check,
  CreditCard,
  Menu,
  MessageCircle,
  Repeat,
  ShieldCheck,
  Sparkles,
  Wallet,
  X
} from 'lucide-react';
import ownerControlImg from '../../assets/images/sales_owner_control_1795203706375.jpg';
import {
  normalizeReferralCode,
  saveReferralCode,
  trackAffiliateClick,
  trackSalesChannelClick,
  trackSalesChannelVisit
} from '../../lib/referral';
import { SalesRoiCalculatorSection } from '../../components/SalesConversionSections';

interface OfficialPlanOption {
  slug: 'individual' | 'pro' | 'completo';
  name: string;
  badge: string;
  limitLabel: string;
  subtitle: string;
  monthlyPrice: number;
  highlighted: boolean;
  ctaLabel: string;
  features: string[];
}

const OFFICIAL_BEAUTY_PLANS: OfficialPlanOption[] = [
  {
    slug: 'completo',
    name: 'Completo',
    badge: 'Destaque · Mais escolhido',
    limitLabel: 'Equipe ilimitada · 7 dias grátis',
    subtitle:
      'Para salões, clínicas de estética e estúdios que querem agenda cheia, retorno automático de clientes e controle financeiro completo.',
    monthlyPrice: 139.9,
    highlighted: true,
    ctaLabel: 'Testar Completo 7 dias grátis',
    features: [
      'Profissionais e serviços ilimitados no mesmo painel',
      'Agendamento online 24h sem app e sem senha na bio e no WhatsApp',
      'Confirmação e lembretes automáticos no WhatsApp contra faltas',
      'Alerta de retorno em 20 dias para resgatar clientes que somem',
      'Pacotes, sessões com contagem automática e financeiro completo com comissões'
    ]
  },
  {
    slug: 'pro',
    name: 'Pro',
    badge: 'Até 4 profissionais',
    limitLabel: 'Até 4 profissionais · 7 dias grátis',
    subtitle:
      'Ideal para espaços em crescimento com até 4 profissionais que precisam de agenda organizada, lembretes e cálculo automático de comissões.',
    monthlyPrice: 119.9,
    highlighted: false,
    ctaLabel: 'Testar Pro 7 dias grátis',
    features: [
      'Até 4 profissionais ativos com agendas individuais 24h',
      'Confirmação e lembretes automáticos no WhatsApp',
      'Alerta de retorno em 20 dias e histórico completo de cada cliente',
      'Controle financeiro diário de entradas, despesas e comissões automáticas'
    ]
  },
  {
    slug: 'individual',
    name: 'Individual',
    badge: '1 profissional',
    limitLabel: '1 profissional · 7 dias grátis',
    subtitle:
      'Para quem atende sozinha em salão, estética, lash ou nails e quer parar de perder mensagens no WhatsApp durante o atendimento.',
    monthlyPrice: 79.9,
    highlighted: false,
    ctaLabel: 'Testar Individual 7 dias grátis',
    features: [
      '1 profissional com link exclusivo de agendamento 24h sem app e sem senha',
      'Confirmação e lembretes automáticos para reduzir faltas sem aviso',
      'Alerta de retorno em 20 dias quando a cliente passa do prazo',
      'Pacotes, histórico de atendimentos e controle financeiro no celular'
    ]
  }
];

const FEATURED_PLAN = OFFICIAL_BEAUTY_PLANS.find((p) => p.highlighted) || OFFICIAL_BEAUTY_PLANS[0];

const formatBRL = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function AffiliateSalesPage() {
  const { code } = useParams<{ code: string }>();
  const normalizedCode = normalizeReferralCode(code);

  const [resolvedRefCode, setResolvedRefCode] = useState<string>(normalizedCode || '');
  const [whatsappNumber, setWhatsappNumber] = useState<string>('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    trackSalesChannelVisit('propria');
    if (normalizedCode) {
      setResolvedRefCode(normalizedCode);
      saveReferralCode(normalizedCode);
    }

    let cancelled = false;

    if (normalizedCode) {
      fetch(`/api/public/affiliate/${encodeURIComponent(normalizedCode)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled) return;
          if (data?.valid && data?.code) {
            setResolvedRefCode(data.code);
            saveReferralCode(data.code);
            trackAffiliateClick(data.code);
            if (data.demoWhatsapp) {
              setWhatsappNumber(String(data.demoWhatsapp));
            }
          }
        })
        .catch(() => {});
    }

    fetch('/api/public/support-contact')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.configured && data?.whatsapp) {
          setWhatsappNumber((prev) => prev || String(data.whatsapp));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [normalizedCode]);

  const effectiveRefCode = resolvedRefCode || normalizedCode || '';

  const buildRegisterUrl = (plano: OfficialPlanOption['slug'] = FEATURED_PLAN.slug) => {
    const params = new URLSearchParams();
    if (effectiveRefCode) params.set('ref', effectiveRefCode);
    params.set('plano', plano);
    return `/cadastro?${params.toString()}`;
  };

  const primaryCtaUrl = buildRegisterUrl(FEATURED_PLAN.slug);

  const whatsappCtaText = effectiveRefCode
    ? `Olá! Quero ver uma demonstração rápida do DoisemePRO para meu espaço de beleza (ref=${effectiveRefCode}).`
    : 'Olá! Quero ver uma demonstração rápida do DoisemePRO para meu espaço de beleza.';

  const whatsappHref = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(whatsappCtaText)}`
    : null;

  const painPoints = [
    {
      num: '01.',
      title: 'Mensagem perdida enquanto você está atendendo',
      text: 'A cliente chama no WhatsApp enquanto você está com as mãos ocupadas no cabelo, na maca ou na mesa de unhas — ou fora do horário. Quando você responde, ela já marcou em outro espaço.'
    },
    {
      num: '02.',
      title: 'Falta sem aviso que trava a sua agenda',
      text: 'Um procedimento de beleza ocupa de 1h a 3h do seu dia. Sem confirmação e lembrete automático no WhatsApp, uma ausência de última hora vira horário perdido e caixa parado.'
    },
    {
      num: '03.',
      title: 'Cliente que some por 15 a 20 dias sem retorno',
      text: 'Passa a janela ideal da manutenção, retoque ou hidratação e ninguém avisa. Sem alerta de retorno no momento certo, a cliente esfria e você perde recorrência todo mês.'
    },
    {
      num: '04.',
      title: 'Agenda no papel, WhatsApp bagunçado e caixa no escuro',
      text: 'No fim do expediente você ainda precisa rolar dezenas de conversas para conferir horários, sessões de pacotes, comissões e quanto realmente sobrou de lucro.'
    }
  ];

  const solutionCards = [
    {
      icon: CalendarClock,
      title: 'Agendamento online 24h sem app e sem senha',
      text: 'Sua cliente abre o link na bio do Instagram ou no WhatsApp, escolhe o serviço, a profissional e o horário livre em segundos — sem baixar nada.'
    },
    {
      icon: BellRing,
      title: 'Confirmação e lembrete automático no WhatsApp',
      text: 'Confirmação imediata e lembretes automáticos antes do atendimento para reduzir faltas sem você precisar mandar mensagem uma por uma.'
    },
    {
      icon: Repeat,
      title: 'Alerta de retorno em 20 dias quando a cliente some',
      text: 'O sistema sinaliza automaticamente quem passou de 20 dias sem voltar (ou no prazo que você definir) para reativar direto no WhatsApp em 1 clique.'
    },
    {
      icon: Wallet,
      title: 'Pacotes, sessões e financeiro completo no celular',
      text: 'Controle automático de pacotes e retornos, entradas, despesas, cálculo de comissões da equipe e lucro líquido real na palma da mão.'
    }
  ];

  const onboardingSteps = [
    {
      step: '01',
      title: 'Teste 7 dias grátis sem cartão',
      text: 'Crie sua conta em menos de 2 minutos apenas com nome, e-mail e WhatsApp. Sem cobrança e sem compromisso durante o teste.'
    },
    {
      step: '02',
      title: 'Cadastro assistido do seu espaço',
      text: 'Serviços, duração, preços, horários e equipe prontos rapidamente para salão de beleza, estética, lash ou nails.'
    },
    {
      step: '03',
      title: 'Link pronto no Instagram e WhatsApp',
      text: 'Coloque seu endereço exclusivo na bio e nas respostas rápidas para receber agendamentos 24h enquanto você atende.'
    }
  ];

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#0A0A0A] text-white font-sans antialiased selection:bg-[#D4AF37] selection:text-black">
      {/* Top Bar */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#0A0A0A]/90 backdrop-blur-md w-full">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
          <Link to="/" className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <span className="font-serif text-lg sm:text-xl font-bold tracking-[0.14em] uppercase text-white">
              Doiseme
            </span>
            <span className="text-xs font-extrabold tracking-widest uppercase text-[#D4AF37]">
              PRO
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-300">
            <a href="#problema" className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              O Problema
            </a>
            <a href="#solucao" className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Como Funciona
            </a>
            <a href="#simulador" className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Simulador
            </a>
            <a href="#planos" className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Planos
            </a>
            <Link to="/admin/login" className="hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Entrar
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              to={primaryCtaUrl}
              onClick={() => trackSalesChannelClick('propria', `header_${FEATURED_PLAN.slug}`)}
              className="hidden sm:inline-flex items-center gap-2 bg-[#D4AF37] text-black font-bold text-sm px-4 py-2 rounded-lg hover:bg-[#e3c04f] transition-colors whitespace-nowrap shrink-0"
            >
              Testar 7 dias grátis
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="md:hidden p-2 text-zinc-300 hover:text-white rounded-lg border border-white/10 shrink-0"
              aria-label="Abrir menu"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#101010] px-4 py-4 space-y-2.5">
            <a href="#problema" onClick={() => setMobileNavOpen(false)} className="block py-2 text-sm text-zinc-300 hover:text-white">
              O Problema
            </a>
            <a href="#solucao" onClick={() => setMobileNavOpen(false)} className="block py-2 text-sm text-zinc-300 hover:text-white">
              Solução e Recursos
            </a>
            <a href="#simulador" onClick={() => setMobileNavOpen(false)} className="block py-2 text-sm text-zinc-300 hover:text-white">
              Simulador de Retorno
            </a>
            <a href="#planos" onClick={() => setMobileNavOpen(false)} className="block py-2 text-sm text-[#D4AF37] font-semibold">
              Planos e Preços
            </a>
            <Link to="/admin/login" onClick={() => setMobileNavOpen(false)} className="block py-2 text-sm text-zinc-300 hover:text-white">
              Já sou cliente · Entrar
            </Link>
            <Link
              to={primaryCtaUrl}
              onClick={() => {
                setMobileNavOpen(false);
                trackSalesChannelClick('propria', `mobile_header_${FEATURED_PLAN.slug}`);
              }}
              className="flex items-center justify-center gap-2 w-full bg-[#D4AF37] text-black font-bold text-sm py-2.5 rounded-lg"
            >
              Testar 7 dias grátis
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}
      </header>

      {/* Hero Section: Beleza Feminina (Salão, Estética, Lash, Nails) */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 min-w-0 flex flex-col justify-center space-y-5 sm:space-y-6">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-[#D4AF37] font-semibold">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Salão de beleza · Estética · Lash · Nails</span>
              </div>

              <h1
                className="font-serif font-bold text-white leading-[1.08] tracking-tight text-balance break-words"
                style={{ fontSize: 'clamp(1.85rem, 4.3vw, 3.6rem)' }}
              >
                Sua agenda cheia sem parar o atendimento para responder WhatsApp.
              </h1>

              <p className="text-sm sm:text-lg text-zinc-300 leading-relaxed max-w-2xl">
                Agendamento online 24h sem app e sem senha, confirmação e lembrete automático no WhatsApp e alerta de retorno em 20 dias quando a cliente some — feito para <strong className="text-white">salões, clínicas de estética, lash e nails</strong>.
              </p>

              {/* Official 3-Plan Quick Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-4 border-y border-white/10">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#D4AF37]">Completo (Destaque)</p>
                  <p className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">R$ 139,90/mês</p>
                  <p className="text-[11px] text-zinc-400">Equipe ilimitada</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-200">Pro</p>
                  <p className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">R$ 119,90/mês</p>
                  <p className="text-[11px] text-zinc-400">Até 4 profissionais</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-200">Individual</p>
                  <p className="text-base sm:text-lg font-bold text-white tabular-nums mt-0.5">R$ 79,90/mês</p>
                  <p className="text-[11px] text-zinc-400">1 profissional · 7 dias grátis</p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <Link
                  to={primaryCtaUrl}
                  onClick={() => trackSalesChannelClick('propria', `hero_${FEATURED_PLAN.slug}`)}
                  className="inline-flex items-center justify-center gap-2 bg-[#D4AF37] text-black font-bold text-sm sm:text-base px-5 sm:px-6 py-3.5 rounded-xl hover:bg-[#e3c04f] transition-colors text-center"
                >
                  <span>Quero testar 7 dias grátis</span>
                  <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                </Link>
                {whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackSalesChannelClick('propria', 'hero_whatsapp')}
                    className="inline-flex items-center justify-center gap-2 border border-white/20 bg-white/[0.03] text-white font-semibold text-sm px-5 py-3.5 rounded-xl hover:bg-white/10 transition-colors text-center"
                  >
                    <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Ver demonstração no WhatsApp</span>
                  </a>
                ) : (
                  <a
                    href="#planos"
                    className="inline-flex items-center justify-center gap-2 border border-white/20 bg-white/[0.03] text-white font-semibold text-sm px-5 py-3.5 rounded-xl hover:bg-white/10 transition-colors text-center"
                  >
                    Comparar os 3 planos
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-400">
                <span>7 dias grátis sem cartão</span>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span>PIX ou Cartão via Mercado Pago</span>
                <span className="text-zinc-600" aria-hidden="true">·</span>
                <span>Funciona direto no celular</span>
              </div>
            </div>

            {/* Right Visual Anchor */}
            <div className="lg:col-span-5 relative min-h-[280px] sm:min-h-[340px] lg:min-h-[480px] rounded-2xl overflow-hidden border border-white/10 bg-[#141414]">
              <img
                src={ownerControlImg}
                alt="Profissional de beleza acompanhando agenda online 24h e financeiro pelo celular no DoisemePRO"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div
                className="absolute inset-0 flex flex-col justify-end p-5 sm:p-7"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(10,10,10,0.06) 0%, rgba(10,10,10,0.65) 56%, rgba(10,10,10,0.95) 100%)'
                }}
              >
                <p className="text-xs uppercase tracking-[0.14em] text-[#D4AF37] font-semibold">
                  Agenda 24h + Lembretes + Retorno 20d
                </p>
                <p className="text-base sm:text-xl font-bold text-white mt-1.5 leading-snug">
                  Suas clientes agendam sozinhas, recebem lembrete automático e voltam no prazo certo.
                </p>
                <p className="text-xs text-zinc-300 mt-2">
                  Evitar 2 faltas ou recuperar 2 clientes por mês já paga o sistema inteiro.
                </p>
              </div>
            </div>
          </div>

          {/* 4-Column Outcomes Strip */}
          <div className="mt-10 pt-8 border-t border-white/10 grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
            <div className="min-w-0">
              <p className="text-xl sm:text-3xl font-bold text-[#D4AF37] tabular-nums">24h / dia</p>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Agendamento online sem app e sem senha direto pelo link na bio e no WhatsApp
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-3xl font-bold text-white tabular-nums">Automático</p>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Confirmação e lembretes no WhatsApp para derrubar faltas de última hora
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-3xl font-bold text-emerald-400 tabular-nums">20 dias</p>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                Alerta automático quando a cliente some para reativar a manutenção ou retoque
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xl sm:text-3xl font-bold text-white tabular-nums">R$ 4,60/dia</p>
              <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                No plano Completo — evitar 2 faltas ou recuperar 2 clientes já paga o mês inteiro
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: Dor (Beleza Feminina) */}
      <section id="problema" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 border-b border-white/10">
        <div className="max-w-3xl mb-10 sm:mb-12 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
            A rotina de quem atende o dia inteiro
          </p>
          <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
            Você entrega um atendimento impecável, mas perde clientes no WhatsApp e nas faltas sem aviso?
          </h2>
          <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
            Quem trabalha com salão de beleza, estética, lash ou nails não pode parar o procedimento a cada mensagem. Sem organização automática, o faturamento vaza todos os dias.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {painPoints.map((item) => (
            <div
              key={item.num}
              className="bg-[#121212] border border-white/10 rounded-2xl p-6 space-y-2.5"
            >
              <span className="text-xs font-mono font-bold text-[#D4AF37]">{item.num}</span>
              <h3 className="text-lg font-bold text-white leading-snug">{item.title}</h3>
              <p className="text-sm text-zinc-400 leading-relaxed">{item.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 02: Solução */}
      <section id="solucao" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 border-b border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10 sm:mb-12">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
              Tudo o que seu espaço precisa em um só lugar
            </p>
            <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Agenda no piloto automático para você focar no atendimento — e no lucro real.
            </h2>
          </div>

          <Link
            to={primaryCtaUrl}
            onClick={() => trackSalesChannelClick('propria', `solucao_${FEATURED_PLAN.slug}`)}
            className="inline-flex items-center justify-center gap-2 bg-[#D4AF37] text-black font-bold text-sm px-5 py-3 rounded-xl hover:bg-[#e3c04f] transition-colors shrink-0"
          >
            <span>Quero testar 7 dias grátis</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
          {solutionCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="bg-[#141414] border border-white/10 rounded-2xl p-6 sm:p-7 space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">{card.title}</h3>
                <p className="text-sm text-zinc-300 leading-relaxed">{card.text}</p>
              </div>
            );
          })}
        </div>

        {/* 3 Steps */}
        <div className="mt-10 pt-10 border-t border-white/10">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#D4AF37] mb-5">
            Como funciona em 3 passos simples
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {onboardingSteps.map((st) => (
              <div
                key={st.step}
                className="bg-[#111111] border border-white/10 rounded-2xl p-5 space-y-2"
              >
                <span className="text-xs font-mono font-bold text-[#D4AF37]">Passo {st.step}</span>
                <h3 className="text-base font-bold text-white">{st.title}</h3>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{st.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 03: Interactive ROI Simulator */}
      <SalesRoiCalculatorSection
        planMonthlyPrice={FEATURED_PLAN.monthlyPrice}
        planName={`Plano ${FEATURED_PLAN.name}`}
        ctaHref={primaryCtaUrl}
        ctaLabel="Testar 7 dias grátis agora"
        onCtaClick={() => trackSalesChannelClick('propria', `roi_${FEATURED_PLAN.slug}`)}
      />

      {/* Section 04: 3 Official Plans */}
      <section id="planos" className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 border-b border-white/10">
        <div className="max-w-3xl mb-10 sm:mb-12 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Planos Oficiais DoisemePRO
          </p>
          <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
            Escolha o plano ideal para o seu momento e comece com 7 dias grátis.
          </h2>
          <p className="text-sm sm:text-base text-zinc-300">
            Sem cartão de crédito no teste. Evitar 2 faltas ou recuperar 2 clientes por mês já paga o sistema.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {OFFICIAL_BEAUTY_PLANS.map((plan) => {
            const isHighlighted = plan.highlighted;
            return (
              <div
                key={plan.slug}
                className={`min-w-0 rounded-2xl p-6 sm:p-7 flex flex-col justify-between transition-colors ${
                  isHighlighted
                    ? 'bg-[#19150B] border-2 border-[#D4AF37]'
                    : 'bg-[#121212] border border-white/10'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h3 className="text-2xl font-bold text-white">{plan.name}</h3>
                    <span
                      className={`text-xs font-bold uppercase tracking-wider ${
                        isHighlighted ? 'text-[#D4AF37]' : 'text-zinc-400'
                      }`}
                    >
                      {plan.badge}
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-emerald-400">{plan.limitLabel}</p>
                  <p className="text-sm text-zinc-300 leading-relaxed">{plan.subtitle}</p>

                  <div className="pt-3 pb-4 border-y border-white/10 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums pt-1">
                      <span className="text-sm text-zinc-400">R$</span>
                      <span
                        className={`text-3xl sm:text-4xl font-bold ${
                          isHighlighted ? 'text-[#D4AF37]' : 'text-white'
                        }`}
                      >
                        {formatBRL(plan.monthlyPrice)}
                      </span>
                      <span className="text-sm text-zinc-400">/mês</span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      7 dias grátis · PIX ou Mercado Pago · sem fidelidade
                    </p>
                  </div>

                  <ul className="space-y-2.5 text-sm text-zinc-200">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  to={buildRegisterUrl(plan.slug)}
                  onClick={() => trackSalesChannelClick('propria', `plan_${plan.slug}`)}
                  className={`mt-7 w-full inline-flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl font-bold text-sm transition-colors text-center ${
                    isHighlighted
                      ? 'bg-[#D4AF37] text-black hover:bg-[#e3c04f]'
                      : 'bg-white text-black hover:bg-zinc-200'
                  }`}
                >
                  <span>{plan.ctaLabel}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </div>
            );
          })}
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs sm:text-sm text-zinc-400 text-center">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
            Teste grátis por 7 dias sem cadastrar cartão
          </span>
          <span className="text-zinc-600 hidden sm:inline" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#D4AF37] shrink-0" />
            Pagamento via PIX ou Mercado Pago
          </span>
        </div>
      </section>

      {/* Section 05: FAQ & Final CTA */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 py-16 sm:py-24">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Dúvidas Frequentes
          </p>
          <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white tracking-tight text-balance">
            Tudo direto ao ponto para você começar hoje sem risco.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 mb-12">
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-6 space-y-2">
            <h3 className="text-base font-bold text-white">Preciso cadastrar cartão nos 7 dias grátis?</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Não. Você cria sua conta agora só com nome e e-mail e já testa o agendamento 24h, lembretes automáticos, alerta de retorno em 20 dias e financeiro sem cadastrar cartão.
            </p>
          </div>
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-6 space-y-2">
            <h3 className="text-base font-bold text-white">Serve para salão, estética, lash e nails?</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Sim. Você escolhe o segmento do seu espaço no cadastro e o sistema já adapta serviços, prazos de retorno e agendamentos para a sua rotina.
            </p>
          </div>
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-6 space-y-2">
            <h3 className="text-base font-bold text-white">Minha cliente precisa baixar aplicativo?</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Não. Ela abre seu link direto no navegador pelo Instagram ou WhatsApp, escolhe o horário sem senha e recebe confirmação automática.
            </p>
          </div>
          <div className="bg-[#141414] border border-white/10 rounded-2xl p-6 space-y-2">
            <h3 className="text-base font-bold text-white">Posso trocar de plano ou cancelar quando quiser?</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Sim. Você alterna entre Individual (R$ 79,90), Pro (R$ 119,90) e Completo (R$ 139,90) ou cancela sem multa diretamente pelo painel.
            </p>
          </div>
        </div>

        <div className="bg-[#15130D] border border-[#D4AF37]/40 rounded-3xl p-6 sm:p-10 text-center space-y-5">
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white text-balance">
            Deixe sua agenda trabalhando 24h enquanto você foca nos atendimentos.
          </h2>
          <p className="text-sm sm:text-base text-zinc-300 max-w-xl mx-auto">
            Comece seus 7 dias grátis no plano Completo (R$ 139,90/mês · equipe ilimitada), ou escolha Individual (R$ 79,90) e Pro (R$ 119,90) quando preferir.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-1">
            <Link
              to={primaryCtaUrl}
              onClick={() => trackSalesChannelClick('propria', `footer_${FEATURED_PLAN.slug}`)}
              className="inline-flex items-center justify-center gap-2 bg-[#D4AF37] text-black font-bold text-sm sm:text-base px-6 py-3.5 rounded-xl hover:bg-[#e3c04f] transition-colors text-center"
            >
              <span>Quero testar 7 dias grátis</span>
              <ArrowRight className="w-5 h-5 shrink-0" />
            </Link>
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackSalesChannelClick('propria', 'footer_whatsapp')}
                className="inline-flex items-center justify-center gap-2 border border-white/15 bg-black/40 text-zinc-200 font-semibold text-sm px-6 py-3.5 rounded-xl hover:bg-white/10 transition-colors text-center"
              >
                <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Tirar dúvida no WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 bg-[#070707]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-9 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-zinc-400">
          <div className="flex items-center gap-2">
            <span className="font-serif font-bold tracking-wider uppercase text-white">Doiseme</span>
            <span className="text-xs font-extrabold text-[#D4AF37]">PRO</span>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            <span className="text-xs text-zinc-500">Agendamento 24h, Retenção &amp; Financeiro</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6 text-xs sm:text-sm">
            <Link to="/" className="hover:text-white transition-colors">
              Página Principal
            </Link>
            <Link to="/termos" className="hover:text-white transition-colors">
              Termos de Uso
            </Link>
            <Link to="/privacidade" className="hover:text-white transition-colors">
              Privacidade (LGPD)
            </Link>
            <Link to="/admin/login" className="hover:text-white transition-colors">
              Acessar Painel
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

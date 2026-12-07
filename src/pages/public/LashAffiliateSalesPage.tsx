import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Menu,
  MessageCircle,
  Quote,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
  X
} from 'lucide-react';
import {
  normalizeReferralCode,
  saveReferralCode,
  trackAffiliateClick,
  trackSalesChannelClick,
  trackSalesChannelVisit
} from '../../lib/referral';

const DEFAULT_LASH_CODE = 'muse';

interface DemoService {
  id: string;
  name: string;
  price: number;
  duration: string;
}

const DEMO_SERVICES: DemoService[] = [
  { id: 'classica', name: 'Extensão Clássica', price: 140, duration: '1h45' },
  { id: 'brasileiro', name: 'Volume Brasileiro', price: 180, duration: '2h00' },
  { id: 'manutencao', name: 'Manutenção', price: 90, duration: '1h15' },
  { id: 'remocao', name: 'Remoção', price: 40, duration: '30 min' }
];

const DEMO_DAYS = [
  { id: 'amanha', label: 'Amanhã', dateLabel: 'Qui, 15' },
  { id: 'sexta', label: 'Sexta', dateLabel: 'Sex, 16' },
  { id: 'sabado', label: 'Sábado', dateLabel: 'Sáb, 17' }
];

const DEMO_SLOTS = [
  { time: '09:00', available: true },
  { time: '11:00', available: false },
  { time: '13:30', available: true },
  { time: '15:30', available: true },
  { time: '17:30', available: true },
  { time: '19:00', available: true }
];

const AVERAGE_MAINTENANCE_PRICE = 90;
const INDIVIDUAL_MONTHLY_PRICE = 79.9;

const formatBRL = (value: number) =>
  Number(value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function LashAffiliateSalesPage() {
  const { code } = useParams<{ code?: string }>();
  const resolvedCode = normalizeReferralCode(code) || DEFAULT_LASH_CODE;

  const [effectiveCode, setEffectiveCode] = useState<string>(resolvedCode);
  const [demoWhatsapp, setDemoWhatsapp] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive Hero Live Demo state
  const [selectedServiceId, setSelectedServiceId] = useState<string>('brasileiro');
  const [selectedDayId, setSelectedDayId] = useState<string>('amanha');
  const [selectedSlot, setSelectedSlot] = useState<string>('15:30');
  const [demoConfirmed, setDemoConfirmed] = useState<boolean>(false);

  // Interactive Missed-Appointments Calculator (0 to 5)
  const [missedCount, setMissedCount] = useState<number>(2);

  // Interactive FAQ Accordion
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Mobile sticky bar visibility after scrolling past Hero
  const heroRef = useRef<HTMLElement | null>(null);
  const [showMobileStickyBar, setShowMobileStickyBar] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    trackSalesChannelVisit('propria');
    setEffectiveCode(resolvedCode);
    saveReferralCode(resolvedCode);

    let cancelled = false;

    fetch(`/api/public/affiliate/${encodeURIComponent(resolvedCode)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.valid && data?.code) {
          setEffectiveCode(data.code);
          saveReferralCode(data.code);
          trackAffiliateClick(data.code);
          if (data.demoWhatsapp) {
            setDemoWhatsapp(String(data.demoWhatsapp));
          }
        }
      })
      .catch(() => {});

    fetch('/api/public/support-contact')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.configured && data?.whatsapp) {
          setDemoWhatsapp((prev) => prev || String(data.whatsapp));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [resolvedCode]);

  useEffect(() => {
    const heroEl = heroRef.current;
    if (!heroEl) return;

    const handleScroll = () => {
      const rect = heroEl.getBoundingClientRect();
      setShowMobileStickyBar(rect.bottom < 72);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const buildTrialUrl = (plano: 'individual' | 'pro' | 'completo' = 'individual') => {
    const params = new URLSearchParams();
    if (effectiveCode) params.set('ref', effectiveCode);
    params.set('nicho', 'lash_design');
    params.set('plano', plano);
    return `/cadastro?${params.toString()}`;
  };

  const handleTrackPrimaryClick = (tag: string) => {
    trackSalesChannelClick('propria', tag);
  };

  const whatsappMessage = effectiveCode
    ? `Olá! Sou lash designer e quero ver uma demo de 15 min do DoisemePRO no WhatsApp (ref=${effectiveCode}).`
    : 'Olá! Sou lash designer e quero ver uma demo de 15 min do DoisemePRO no WhatsApp.';

  const demoWhatsappHref = demoWhatsapp
    ? `https://wa.me/${demoWhatsapp}?text=${encodeURIComponent(whatsappMessage)}`
    : buildTrialUrl('individual');

  const selectedService = DEMO_SERVICES.find((s) => s.id === selectedServiceId) || DEMO_SERVICES[0];
  const selectedDay = DEMO_DAYS.find((d) => d.id === selectedDayId) || DEMO_DAYS[0];

  const monthlyLossFromNoShows = missedCount * AVERAGE_MAINTENANCE_PRICE;
  const netSavedAfterSystem = Math.max(0, monthlyLossFromNoShows - INDIVIDUAL_MONTHLY_PRICE);

  const painPoints = [
    {
      num: '01.',
      cost: 'Perda de R$ 140 a R$ 180 por cliente',
      title: 'Mensagem perdida enquanto você está na pinça',
      text: 'A cliente chama às 21h ou durante uma extensão. Como você não pode largar o procedimento para responder, quando pega o celular ela já agendou em outro estúdio.'
    },
    {
      num: '02.',
      cost: 'Prejuízo de R$ 90 a R$ 180 por furo',
      title: 'Falta sem aviso de 2h na maca',
      text: 'Cada atendimento bloqueia de 1h30 a 2h do seu dia. Sem confirmação e lembrete automático no WhatsApp, uma ausência de última hora vira horário vazio que não volta.'
    },
    {
      num: '03.',
      cost: 'Perda de R$ 270 a R$ 450/mês',
      title: 'Cliente que some por 15 a 20 dias',
      text: 'Passa a janela certa da manutenção, os cílios caem e ela vai adiando o retorno. Perder só 3 a 5 manutenções por mês já drena centenas de reais do seu caixa.'
    },
    {
      num: '04.',
      cost: '4 a 6 horas por semana fora do expediente',
      title: 'Agenda no papel ou WhatsApp bagunçado',
      text: 'No fim do dia você ainda rola dezenas de conversas para conferir horário, valor de manutenção, saldo de pacote e quanto sobrou de lucro depois dos insumos.'
    }
  ];

  const testimonialSlots = [
    {
      slot: 'Depoimento 01',
      placeholderName: '[Nome da Lash Designer]',
      placeholderStudio: '[Nome do Estúdio] · [Cidade/UF]',
      prompt: 'Espaço reservado para depoimento real sobre redução de faltas e organização da agenda.'
    },
    {
      slot: 'Depoimento 02',
      placeholderName: '[Nome da Lash Designer]',
      placeholderStudio: '[Nome do Estúdio] · [Cidade/UF]',
      prompt: 'Espaço reservado para depoimento real sobre clientes recuperadas com o alerta de 20 dias.'
    },
    {
      slot: 'Depoimento 03',
      placeholderName: '[Nome da Lash Designer]',
      placeholderStudio: '[Nome do Estúdio] · [Cidade/UF]',
      prompt: 'Espaço reservado para depoimento real sobre tempo ganho no WhatsApp e controle financeiro.'
    }
  ];

  const faqItems = [
    {
      q: 'Já uso o Trinks (ou outro sistema). Vale a pena trocar?',
      a: 'Sim, principalmente se você atende sozinha ou em estúdio enxuto. O DoisemePRO foi pensado para ser direto no celular, sem menus pesados: suas clientes agendam sem baixar app nem criar senha, o bot no WhatsApp 24h já vem incluso e o alerta de 20 dias ajuda a não perder manutenção — a partir de R$ 79,90/mês com 7 dias grátis para testar lado a lado.'
    },
    {
      q: 'Preciso trocar meu número de WhatsApp?',
      a: 'Não. Você continua usando exatamente o mesmo número de WhatsApp do seu estúdio. O link de agendamento 24h funciona na sua bio do Instagram e nas suas respostas rápidas, e a conexão do WhatsApp mantém seu número atual.'
    },
    {
      q: 'Não sei mexer em sistema. É difícil de configurar?',
      a: 'Não precisa entender de tecnologia. Em menos de 2 minutos você cria a conta já com os serviços de lash pré-configurados (extensão, volume, manutenção e remoção), ajusta seus valores e horários pelo celular e ainda conta com suporte para deixar tudo pronto.'
    },
    {
      q: 'Minhas clientes vão conseguir agendar sozinhas?',
      a: 'Sim. É tão simples quanto a demonstração ali no topo da página: ela toca no link, escolhe o procedimento, seleciona o horário livre e confirma — sem baixar aplicativo, sem criar login e sem precisar lembrar senha.'
    },
    {
      q: 'Posso cancelar quando quiser? Tem fidelidade?',
      a: 'Pode cancelar quando quiser, direto no painel, sem multa e sem burocracia. Não existe fidelidade no plano mensal.'
    },
    {
      q: 'Como funciona o teste grátis de 7 dias?',
      a: 'Você cria sua conta agora sem cadastrar cartão de crédito e usa o sistema completo no seu estúdio por 7 dias reais com suas clientes. Só paga depois dos 7 dias, via PIX ou Mercado Pago, se fizer sentido para a sua rotina.'
    }
  ];

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#FDF8FA] text-[#23151E] font-sans antialiased selection:bg-[#A33765] selection:text-white">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-40 bg-[#FDF8FA]/95 backdrop-blur-md border-b border-[#EBDCE6]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link
            to={buildTrialUrl('individual')}
            onClick={() => handleTrackPrimaryClick('brand_individual')}
            className="font-serif text-lg sm:text-xl font-bold tracking-[0.1em] uppercase text-[#23151E] whitespace-nowrap shrink-0"
          >
            Doiseme <span className="text-[#A33765]">PRO</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5E4B57]">
            <a href="#dor" className="hover:text-[#23151E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Rotina
            </a>
            <a href="#veja-funcionando" className="hover:text-[#23151E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Por dentro
            </a>
            <a href="#calculadora" className="hover:text-[#23151E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Calculadora
            </a>
            <a href="#planos" className="hover:text-[#23151E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Planos
            </a>
            <a href="#faq" className="hover:text-[#23151E] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Dúvidas
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={buildTrialUrl('individual')}
              onClick={() => handleTrackPrimaryClick('header_individual')}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#A33765] text-white text-xs font-semibold hover:bg-[#8A2B54] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              Quero testar 7 dias grátis
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menu"
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#EBDCE6] text-[#23151E]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#EBDCE6] bg-[#FDF8FA] px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2 text-sm font-medium text-[#4A3844]">
              <a href="#dor" onClick={() => setMobileMenuOpen(false)} className="py-2">
                Rotina
              </a>
              <a href="#veja-funcionando" onClick={() => setMobileMenuOpen(false)} className="py-2">
                Veja funcionando
              </a>
              <a href="#calculadora" onClick={() => setMobileMenuOpen(false)} className="py-2">
                Calculadora de faltas
              </a>
              <a href="#planos" onClick={() => setMobileMenuOpen(false)} className="py-2">
                Planos
              </a>
              <a href="#faq" onClick={() => setMobileMenuOpen(false)} className="py-2">
                Dúvidas frequentes
              </a>
            </div>
            <Link
              to={buildTrialUrl('individual')}
              onClick={() => {
                setMobileMenuOpen(false);
                handleTrackPrimaryClick('mobile_menu_individual');
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#A33765] text-white text-sm font-semibold min-h-[46px]"
            >
              <span>Quero testar 7 dias grátis</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        )}
      </header>

      <main>
        {/* 1. HERO COM DEMONSTRAÇÃO AO VIVO */}
        <section ref={heroRef} className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-12 sm:pt-14 sm:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left: Direct High-Conversion Copy */}
            <div className="lg:col-span-6 flex flex-col justify-center space-y-5 sm:space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#8A2B54]">
                <span>Para Lash Designers</span>
                <span aria-hidden="true" className="text-[#C8A8BC]">·</span>
                <span>Estúdio Solo</span>
                <span aria-hidden="true" className="text-[#C8A8BC]">·</span>
                <span>Individual R$ 79,90/mês</span>
              </div>

              <h1
                className="font-serif font-bold leading-[1.1] tracking-tight text-[#23151E] text-balance"
                style={{ fontSize: 'clamp(2rem, 4.1vw, 3.35rem)' }}
              >
                Sua agenda cheia sem você parar o atendimento para responder WhatsApp.
              </h1>

              <p className="text-base sm:text-lg text-[#5E4B57] leading-relaxed max-w-xl">
                Agendamento online 24h sem app e sem senha, confirmação e lembrete automático no WhatsApp, e alerta quando a cliente some por 20 dias.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <Link
                  to={buildTrialUrl('individual')}
                  onClick={() => handleTrackPrimaryClick('hero_individual')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#A33765] text-white text-sm font-semibold hover:bg-[#8A2B54] transition-colors min-h-[48px] text-center whitespace-nowrap"
                >
                  <span>Quero testar 7 dias grátis</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>

                <a
                  href={demoWhatsappHref}
                  target={demoWhatsapp ? '_blank' : undefined}
                  rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                  onClick={() => handleTrackPrimaryClick('hero_demo_whatsapp')}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#DFC9D8] bg-white text-[#23151E] text-sm font-semibold hover:border-[#A33765] transition-colors min-h-[48px] text-center"
                >
                  <MessageCircle className="w-4 h-4 shrink-0 text-[#A33765]" />
                  <span>Ver demo de 15 min no WhatsApp</span>
                </a>
              </div>

              <p className="text-xs sm:text-sm font-medium text-[#5E4B57] flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                <ShieldCheck className="w-4 h-4 text-[#A33765] shrink-0" />
                <span>7 dias grátis · Sem cartão · Cancele quando quiser</span>
              </p>
            </div>

            {/* Right: Interactive Live Simulated Lash Booking Demo */}
            <div className="lg:col-span-6 flex flex-col">
              <div className="rounded-2xl border border-[#E6D1DF] bg-white p-5 sm:p-6 shadow-sm flex-1 flex flex-col justify-between space-y-5">
                <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-[#F2E6EE]">
                  <div>
                    <p className="text-xs font-semibold text-[#A33765]">
                      Demonstração ao vivo · Toque para testar
                    </p>
                    <h2 className="text-base sm:text-lg font-bold text-[#23151E] mt-0.5">
                      Assim sua cliente agenda em 20 segundos
                    </h2>
                  </div>
                  <span className="text-xs font-mono text-[#7D4B82] whitespace-nowrap shrink-0">
                    Link 24h
                  </span>
                </div>

                {!demoConfirmed ? (
                  <div className="space-y-5">
                    {/* Service Selection */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#5E4B57]">
                        1. Escolha o procedimento
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {DEMO_SERVICES.map((svc) => {
                          const active = svc.id === selectedServiceId;
                          return (
                            <button
                              key={svc.id}
                              type="button"
                              onClick={() => setSelectedServiceId(svc.id)}
                              className={`text-left p-3 rounded-xl border transition-colors min-h-[60px] flex items-center justify-between gap-2 ${
                                active
                                  ? 'border-[#A33765] bg-[#FDF2F7] text-[#23151E]'
                                  : 'border-[#EBDCE6] bg-[#FDF8FA] text-[#4A3844] hover:border-[#C99DB8]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-bold leading-tight truncate">
                                  {svc.name}
                                </div>
                                <div className="text-xs text-[#6F5A67] mt-0.5">{svc.duration}</div>
                              </div>
                              <div className="text-sm font-bold text-[#A33765] tabular-nums shrink-0">
                                R$ {svc.price}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Day & Time Selection */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#5E4B57]">
                          2. Escolha o dia e horário livre
                        </p>
                        <div className="flex items-center gap-1 p-0.5 bg-[#F6EDF3] rounded-lg">
                          {DEMO_DAYS.map((day) => {
                            const active = day.id === selectedDayId;
                            return (
                              <button
                                key={day.id}
                                type="button"
                                onClick={() => setSelectedDayId(day.id)}
                                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                                  active
                                    ? 'bg-white text-[#23151E] shadow-xs'
                                    : 'text-[#6F5A67] hover:text-[#23151E]'
                                }`}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {DEMO_SLOTS.map((slot) => {
                          const active = slot.time === selectedSlot && slot.available;
                          return (
                            <button
                              key={slot.time}
                              type="button"
                              disabled={!slot.available}
                              onClick={() => setSelectedSlot(slot.time)}
                              className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold tabular-nums transition-colors min-h-[44px] ${
                                !slot.available
                                  ? 'border-[#F2E6EE] bg-[#FAF5F8] text-[#B8A5B1] line-through cursor-not-allowed'
                                  : active
                                  ? 'border-[#A33765] bg-[#A33765] text-white'
                                  : 'border-[#EBDCE6] bg-white text-[#23151E] hover:border-[#A33765]'
                              }`}
                            >
                              {slot.time}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Confirm Action */}
                    <div className="pt-1 space-y-2">
                      <button
                        type="button"
                        onClick={() => setDemoConfirmed(true)}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#23151E] text-white text-sm font-semibold hover:bg-[#3A2433] transition-colors min-h-[48px]"
                      >
                        <span>
                          Confirmar {selectedService.name} ({selectedDay.label} · {selectedSlot})
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                      <p className="text-[11px] text-center text-[#6F5A67]">
                        Sem baixar app · Sem senha · Confirmação automática no WhatsApp
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 py-1">
                    <div className="p-4 rounded-xl bg-[#FDF2F7] border border-[#E6C5D7] space-y-2.5">
                      <div className="flex items-center gap-2 text-[#8A2B54] font-bold text-sm">
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                        <span>Horário confirmado na agenda!</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs text-[#4A3844] pt-1">
                        <div>
                          <span className="text-[#7A6372]">Procedimento</span>
                          <p className="font-bold text-[#23151E]">{selectedService.name}</p>
                        </div>
                        <div>
                          <span className="text-[#7A6372]">Valor e duração</span>
                          <p className="font-bold text-[#23151E] tabular-nums">
                            R$ {formatBRL(selectedService.price)} · {selectedService.duration}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#7A6372]">Data e hora</span>
                          <p className="font-bold text-[#23151E] tabular-nums">
                            {selectedDay.label} ({selectedDay.dateLabel}) às {selectedSlot}
                          </p>
                        </div>
                        <div>
                          <span className="text-[#7A6372]">Lembrete WhatsApp</span>
                          <p className="font-bold text-[#8A2B54]">Programado automático</p>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#F6EDF3] border border-[#EBDCE6] text-xs text-[#4A3844] space-y-1 leading-relaxed">
                      <p className="font-bold text-[#23151E]">
                        Mensagem automática enviada no WhatsApp da cliente:
                      </p>
                      <p>
                        &quot;Oi! Seu horário de {selectedService.name} (R$ {selectedService.price}) está confirmado para {selectedDay.label} às {selectedSlot}. Vamos te enviar um lembrete antes do atendimento.&quot;
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      <Link
                        to={buildTrialUrl('individual')}
                        onClick={() => handleTrackPrimaryClick('live_demo_confirm_individual')}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#A33765] text-white text-xs sm:text-sm font-semibold hover:bg-[#8A2B54] transition-colors min-h-[46px]"
                      >
                        <span>Quero isso na minha agenda</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => setDemoConfirmed(false)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl border border-[#DFC9D8] bg-white text-[#23151E] text-xs font-semibold hover:border-[#A33765] transition-colors min-h-[46px] whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Testar outro horário</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. BARRA DE PROVA SOCIAL + ESPAÇO RESERVADO PARA 3 DEPOIMENTOS REAIS */}
        <section className="border-y border-[#EBDCE6] bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-[#23151E]">Teste grátis de 7 dias</p>
                <p className="text-xs text-[#6F5A67]">Sem cartão e sem fidelidade</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-[#23151E]">Agendamento 24h</p>
                <p className="text-xs text-[#6F5A67]">Link direto na bio, sem app e sem senha</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-[#23151E]">Bot WhatsApp 24h incluso</p>
                <p className="text-xs text-[#6F5A67]">Confirmação e lembretes automáticos</p>
              </div>
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-bold text-[#23151E]">Alerta de retorno em 20 dias</p>
                <p className="text-xs text-[#6F5A67]">Avise na janela exata da manutenção</p>
              </div>
            </div>

            {/* 3 Reserved Slots for Real Lash Designer Testimonials */}
            <div className="pt-7 border-t border-[#F2E6EE] space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-[#8A2B54]">
                  Depoimentos de lash designers
                </p>
                <p className="text-xs text-[#6F5A67]">
                  Espaço reservado para depoimentos reais (nome, estúdio e cidade)
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {testimonialSlots.map((item) => (
                  <div
                    key={item.slot}
                    className="p-5 rounded-2xl border border-dashed border-[#DFC9D8] bg-[#FDF8FA] flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2">
                      <Quote className="w-4 h-4 text-[#B7779B]" />
                      <p className="text-xs sm:text-sm text-[#6F5A67] leading-relaxed">
                        {item.prompt}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-[#EFE3EB]">
                      <p className="text-xs font-bold text-[#23151E]">{item.placeholderName}</p>
                      <p className="text-[11px] text-[#7A6372] mt-0.5">{item.placeholderStudio}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 3. SEÇÃO DOR (4 CARDS COM CUSTO EM R$) */}
        <section id="dor" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-[#8A2B54]">
              O que pesa no bolso de quem atende sozinha
            </p>
            <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#23151E] text-balance">
              Cada mensagem perdida e cada falta sem aviso custam muito mais do que o sistema.
            </h2>
            <p className="text-sm sm:text-base text-[#5E4B57] leading-relaxed">
              Quando suas mãos estão na pinça, não dá para parar a extensão para responder WhatsApp. Sem automação, o dinheiro escapa todo mês nos detalhes.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
            {painPoints.map((item) => (
              <div
                key={item.num}
                className="p-6 rounded-2xl border border-[#EBDCE6] bg-white flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-[#7D4B82] tabular-nums">{item.num}</span>
                    <span className="font-bold text-[#A33765] tabular-nums">{item.cost}</span>
                  </div>
                  <h3 className="text-lg font-bold text-[#23151E] leading-snug">{item.title}</h3>
                  <p className="text-sm text-[#5E4B57] leading-relaxed">{item.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
            <Link
              to={buildTrialUrl('individual')}
              onClick={() => handleTrackPrimaryClick('pain_individual')}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#A33765] text-white text-sm font-semibold hover:bg-[#8A2B54] transition-colors min-h-[48px]"
            >
              <span>Quero testar 7 dias grátis</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
            <a
              href={demoWhatsappHref}
              target={demoWhatsapp ? '_blank' : undefined}
              rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
              onClick={() => handleTrackPrimaryClick('pain_demo_whatsapp')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#DFC9D8] bg-white text-[#23151E] text-sm font-semibold hover:border-[#A33765] transition-colors min-h-[48px] text-center"
            >
              <MessageCircle className="w-4 h-4 shrink-0 text-[#A33765]" />
              <span>Ver demo de 15 min no WhatsApp</span>
            </a>
          </div>
        </section>

        {/* 4. SEÇÃO "VEJA FUNCIONANDO" — 3 TELAS DO PAINEL LASH EM MOLDURA DE CELULAR */}
        <section id="veja-funcionando" className="border-t border-[#EBDCE6] bg-[#F6EDF3]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-[#8A2B54]">
                Veja funcionando no celular
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#23151E] text-balance">
                Tudo o que seu estúdio de cílios precisa na palma da mão.
              </h2>
              <p className="text-sm sm:text-base text-[#5E4B57] leading-relaxed">
                Interface simples e direta, feita para você conferir agenda, comandos no WhatsApp e financeiro em segundos entre um atendimento e outro.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              {/* Phone 1: Agenda do Estúdio */}
              <div className="flex flex-col justify-between space-y-4">
                <div className="rounded-[28px] border-[6px] border-[#23151E] bg-[#FDF8FA] overflow-hidden shadow-sm flex-1 flex flex-col">
                  <div className="bg-[#23151E] text-white px-4 py-2.5 flex items-center justify-between text-[11px]">
                    <span className="font-semibold">Agenda · Hoje</span>
                    <span className="font-mono text-[#E8B8CF] tabular-nums">4 atendimentos</span>
                  </div>
                  <div className="p-4 space-y-2.5 flex-1">
                    {[
                      { hora: '09:00', nome: 'Camila R.', servico: 'Volume Brasileiro', valor: 'R$ 180', status: 'Confirmada' },
                      { hora: '11:30', nome: 'Juliana M.', servico: 'Manutenção 20d', valor: 'R$ 90', status: 'Lembrete enviado' },
                      { hora: '14:00', nome: 'Horário livre', servico: 'Disponível no link 24h', valor: '—', status: 'Aberto' },
                      { hora: '16:00', nome: 'Larissa S.', servico: 'Extensão Clássica', valor: 'R$ 140', status: 'Confirmada' }
                    ].map((row) => (
                      <div
                        key={row.hora}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                          row.status === 'Aberto'
                            ? 'border-dashed border-[#D6BACD] bg-white/70 text-[#6F5A67]'
                            : 'border-[#EBDCE6] bg-white text-[#23151E]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono font-bold text-[#A33765] tabular-nums shrink-0">
                            {row.hora}
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold truncate">{row.nome}</p>
                            <p className="text-[11px] text-[#6F5A67] truncate">{row.servico}</p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold tabular-nums">{row.valor}</p>
                          <p className="text-[10px] text-[#8A2B54]">{row.status}</p>
                        </div>
                      </div>
                    ))}
                    <div className="p-2.5 rounded-xl bg-[#FDF2F7] border border-[#E6C5D7] text-[11px] text-[#8A2B54] flex items-center gap-2">
                      <BellRing className="w-3.5 h-3.5 shrink-0" />
                      <span>3 clientes completam 20 dias hoje · Chamar no WhatsApp</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-1 px-1">
                  <h3 className="text-base font-bold text-[#23151E]">01. Agenda Lash + Retorno 20d</h3>
                  <p className="text-xs sm:text-sm text-[#5E4B57] leading-relaxed">
                    Resolve horários perdidos e clientes sumidas: mostra confirmações, horários livres no link 24h e quem está na hora da manutenção.
                  </p>
                </div>
              </div>

              {/* Phone 2: WhatsApp Bot /agenda e /resultado */}
              <div className="flex flex-col justify-between space-y-4">
                <div className="rounded-[28px] border-[6px] border-[#23151E] bg-[#ECE5DD] overflow-hidden shadow-sm flex-1 flex flex-col">
                  <div className="bg-[#075E54] text-white px-4 py-2.5 flex items-center justify-between text-[11px]">
                    <span className="font-semibold">WhatsApp · Bot do Estúdio</span>
                    <span className="text-[#B7E4D8]">24h</span>
                  </div>
                  <div className="p-3.5 space-y-2.5 text-[11px] flex-1">
                    <div className="ml-auto max-w-[78%] rounded-xl rounded-tr-none bg-[#DCF8C6] text-[#1D2B1F] px-3 py-2 font-mono font-semibold">
                      /agenda
                    </div>
                    <div className="mr-auto max-w-[90%] rounded-xl rounded-tl-none bg-white text-[#23151E] px-3 py-2 space-y-1 shadow-xs">
                      <p className="font-bold text-[#075E54]">Agenda de hoje (3 confirmadas):</p>
                      <p className="tabular-nums">• 09:00 — Camila R. (Vol. Brasileiro)</p>
                      <p className="tabular-nums">• 11:30 — Juliana M. (Manutenção)</p>
                      <p className="tabular-nums">• 16:00 — Larissa S. (Clássica)</p>
                    </div>
                    <div className="ml-auto max-w-[78%] rounded-xl rounded-tr-none bg-[#DCF8C6] text-[#1D2B1F] px-3 py-2 font-mono font-semibold">
                      /resultado
                    </div>
                    <div className="mr-auto max-w-[90%] rounded-xl rounded-tl-none bg-white text-[#23151E] px-3 py-2 space-y-1 shadow-xs">
                      <p className="font-bold text-[#075E54]">Resumo do mês até hoje:</p>
                      <p className="tabular-nums">Faturamento: <strong>R$ 6.840,00</strong></p>
                      <p className="tabular-nums">Lucro líquido: <strong>R$ 6.120,00</strong></p>
                      <p>Retorno 20 dias: 3 clientes pendentes</p>
                    </div>
                  </div>
                </div>
                <div className="space-y-1 px-1">
                  <h3 className="text-base font-bold text-[#23151E]">02. WhatsApp com /agenda e /resultado</h3>
                  <p className="text-xs sm:text-sm text-[#5E4B57] leading-relaxed">
                    Resolve o atendimento com as mãos ocupadas: envia lembretes para clientes e responde comandos rápidos /agenda e /resultado para você.
                  </p>
                </div>
              </div>

              {/* Phone 3: Financeiro Completo */}
              <div className="flex flex-col justify-between space-y-4">
                <div className="rounded-[28px] border-[6px] border-[#23151E] bg-[#FDF8FA] overflow-hidden shadow-sm flex-1 flex flex-col">
                  <div className="bg-[#23151E] text-white px-4 py-2.5 flex items-center justify-between text-[11px]">
                    <span className="font-semibold">Financeiro · Mês Atual</span>
                    <span className="text-[#E8B8CF]">Lucro real</span>
                  </div>
                  <div className="p-4 space-y-3 flex-1">
                    <div className="p-3 rounded-xl bg-[#A33765] text-white space-y-0.5">
                      <p className="text-[11px] text-[#F8D9E8]">Lucro líquido no bolso</p>
                      <p className="font-serif text-2xl font-bold tabular-nums">R$ 6.120,00</p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-xl bg-white border border-[#EBDCE6]">
                        <p className="text-[11px] text-[#6F5A67]">Entradas</p>
                        <p className="font-bold text-[#23151E] tabular-nums mt-0.5">R$ 6.840,00</p>
                      </div>
                      <div className="p-2.5 rounded-xl bg-white border border-[#EBDCE6]">
                        <p className="text-[11px] text-[#6F5A67]">Insumos e custos</p>
                        <p className="font-bold text-[#A33765] tabular-nums mt-0.5">- R$ 720,00</p>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-[#EBDCE6] space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-[#5E4B57]">
                        <span className="font-semibold text-[#23151E]">Últimos 5 dias</span>
                        <span className="tabular-nums">Meta batida</span>
                      </div>
                      <div className="flex items-end gap-2 h-16 pt-2">
                        {[55, 72, 64, 88, 96].map((h, i) => (
                          <div key={i} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                            <div
                              className="w-full rounded-t-md bg-[#A33765]/85"
                              style={{ height: `${h}%` }}
                            />
                            <span className="text-[10px] text-[#7A6372]">
                              {['Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][i]}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#5E4B57] px-1">
                      <span>Pacotes com contagem automática</span>
                      <span className="font-bold text-[#23151E] tabular-nums">9 ativos</span>
                    </div>
                  </div>
                </div>
                <div className="space-y-1 px-1">
                  <h3 className="text-base font-bold text-[#23151E]">03. Financeiro &amp; Pacotes</h3>
                  <p className="text-xs sm:text-sm text-[#5E4B57] leading-relaxed">
                    Resolve caderno bagunçado e falta de clareza: controla faturamento, insumos, saldo de pacotes de manutenção e lucro real do mês.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. CALCULADORA SIMPLES DE FALTAS (0 A 5 × R$ 90 VS R$ 79,90/MÊS) */}
        <section id="calculadora" className="border-t border-[#EBDCE6] bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
            <div className="rounded-3xl border border-[#E6D1DF] bg-[#FDF8FA] p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-5">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#8A2B54]">
                    Conta direta na ponta do lápis
                  </p>
                  <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#23151E] leading-tight text-balance">
                    Quantas faltas você teve no último mês?
                  </h2>
                  <p className="text-sm text-[#5E4B57] leading-relaxed">
                    Selecione de 0 a 5 faltas considerando uma manutenção média de <strong className="text-[#23151E]">R$ 90,00</strong> e compare com o investimento do sistema.
                  </p>
                </div>

                {/* 0 to 5 Touch Selector */}
                <div className="space-y-3">
                  <div className="grid grid-cols-6 gap-2">
                    {[0, 1, 2, 3, 4, 5].map((num) => {
                      const active = missedCount === num;
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setMissedCount(num)}
                          aria-pressed={active}
                          className={`py-3 rounded-xl border text-base font-bold tabular-nums transition-colors min-h-[48px] ${
                            active
                              ? 'border-[#A33765] bg-[#A33765] text-white'
                              : 'border-[#EBDCE6] bg-white text-[#23151E] hover:border-[#A33765]'
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={1}
                    value={missedCount}
                    aria-label="Quantidade de faltas no último mês"
                    onChange={(e) => setMissedCount(Number(e.target.value))}
                    className="w-full accent-[#A33765] cursor-pointer h-2 rounded-lg bg-[#EBDCE6]"
                  />
                  <div className="flex justify-between text-[11px] text-[#7A6372] tabular-nums">
                    <span>0 faltas</span>
                    <span>Manutenção média: R$ 90</span>
                    <span>5 faltas</span>
                  </div>
                </div>
              </div>

              {/* Live Calculation Output */}
              <div className="lg:col-span-6 rounded-2xl border border-[#E6C5D7] bg-white p-6 space-y-5">
                <div className="divide-y divide-[#F2E6EE] text-sm">
                  <div className="pb-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#5E4B57]">
                      Perda estimada ({missedCount} {missedCount === 1 ? 'falta' : 'faltas'} × R$ 90)
                    </span>
                    <span className="text-xl font-bold text-[#A33765] tabular-nums shrink-0">
                      R$ {formatBRL(monthlyLossFromNoShows)}
                    </span>
                  </div>
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#5E4B57]">DoisemePRO Individual</span>
                    <span className="text-base font-bold text-[#23151E] tabular-nums shrink-0">
                      R$ 79,90/mês
                    </span>
                  </div>
                  <div className="pt-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#5E4B57]">Saldo protegido evitando essas faltas</span>
                    <span className="text-xl font-bold text-[#23151E] tabular-nums shrink-0">
                      {missedCount === 0 ? 'R$ 0,00' : `+ R$ ${formatBRL(netSavedAfterSystem)}`}
                    </span>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-[#4A3844] leading-relaxed bg-[#FDF2F7] border border-[#F0D6E4] rounded-xl p-3.5">
                  {missedCount === 0
                    ? 'Mesmo sem faltas no último mês, recuperar apenas 1 manutenção de R$ 90 com o alerta de 20 dias já paga o Plano Individual (R$ 79,90/mês).'
                    : missedCount === 1
                    ? 'Apenas 1 falta de R$ 90 já custa mais do que a mensalidade inteira do Plano Individual (R$ 79,90/mês).'
                    : `Evitar ${missedCount} faltas no mês protege R$ ${formatBRL(monthlyLossFromNoShows)} — sobram R$ ${formatBRL(netSavedAfterSystem)} livres no seu caixa. No plano Completo são apenas R$ 4,60/dia.`}
                </p>

                <Link
                  to={buildTrialUrl('individual')}
                  onClick={() => handleTrackPrimaryClick('calculator_individual')}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#A33765] text-white text-sm font-semibold hover:bg-[#8A2B54] transition-colors min-h-[48px]"
                >
                  <span>Quero testar 7 dias grátis</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 6. PLANOS — INDIVIDUAL EM DESTAQUE + PRO E COMPLETO */}
        <section id="planos" className="border-t border-[#EBDCE6] bg-[#FDF8FA]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-[#8A2B54]">
                Planos transparentes · Sem surpresas
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#23151E] text-balance">
                Comece simples com 7 dias grátis sem cartão e cresça no seu ritmo.
              </h2>
              <p className="text-sm sm:text-base text-[#5E4B57]">
                Evitar 2 faltas ou recuperar 2 clientes por mês já paga o sistema. Custo de R$ 4,60/dia no Completo — e menos de R$ 2,70/dia no Individual.
              </p>
            </div>

            {/* Featured Plan: Individual R$ 79,90/mês */}
            <div className="rounded-3xl border-2 border-[#A33765] bg-white p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center shadow-sm">
              <div className="lg:col-span-7 space-y-5">
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#A33765]">
                    Recomendado para quem atende sozinha · 1 profissional · 7 dias grátis
                  </p>
                  <h3 className="font-serif text-2xl sm:text-3xl font-bold text-[#23151E]">
                    Individual
                  </h3>
                  <p className="text-sm text-[#5E4B57] leading-relaxed">
                    Tudo o que a lash designer solo precisa para encher a agenda sem parar a pinça para responder WhatsApp.
                  </p>
                </div>

                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-[#35232E]">
                  {[
                    '1 profissional com link de agendamento 24h',
                    'Sem app e sem senha para a cliente',
                    'Bot WhatsApp 24h com confirmação e lembretes',
                    'Alerta de retorno em 20 dias',
                    'Pacotes e sessões com contagem automática',
                    'Financeiro completo de entradas e lucro',
                    '7 dias grátis sem cartão de crédito',
                    'Pagamento via PIX ou Mercado Pago'
                  ].map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-[#A33765] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5 lg:border-l lg:border-[#EBDCE6] lg:pl-8 space-y-5">
                <div className="space-y-1">
                  <p className="text-xs text-[#6F5A67]">Plano Individual</p>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="font-serif text-4xl sm:text-5xl font-bold text-[#23151E]">
                      R$ 79,90
                    </span>
                    <span className="text-sm text-[#5E4B57]">/mês</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E4B57] pt-1">
                    <span className="inline-flex items-center gap-1">
                      <CreditCard className="w-3.5 h-3.5 text-[#A33765]" />
                      PIX ou Mercado Pago
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#A33765]" />
                      7 dias grátis sem cartão
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <Link
                    to={buildTrialUrl('individual')}
                    onClick={() => handleTrackPrimaryClick('plan_individual')}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#A33765] text-white text-sm font-semibold hover:bg-[#8A2B54] transition-colors min-h-[48px]"
                  >
                    <span>Quero testar 7 dias grátis</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </Link>
                  <a
                    href={demoWhatsappHref}
                    target={demoWhatsapp ? '_blank' : undefined}
                    rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                    onClick={() => handleTrackPrimaryClick('plan_demo_whatsapp')}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#DFC9D8] bg-[#FDF8FA] text-[#23151E] text-xs sm:text-sm font-semibold hover:border-[#A33765] transition-colors min-h-[46px] text-center"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0 text-[#A33765]" />
                    <span>Ver demo de 15 min no WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Secondary Plans: Pro & Completo */}
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#6F5A67]">
                Atende com equipe ou quer profissionais ilimitados? Também existem estas opções:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-6 rounded-2xl border border-[#EBDCE6] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-base font-bold text-[#23151E]">
                      Pro — <span className="tabular-nums text-[#A33765]">R$ 119,90/mês</span>
                    </div>
                    <p className="text-xs text-[#5E4B57] leading-relaxed">
                      Até 4 profissionais, comissões automáticas, agendas individuais 24h e financeiro da equipe · 7 dias grátis.
                    </p>
                  </div>
                  <Link
                    to={buildTrialUrl('pro')}
                    onClick={() => handleTrackPrimaryClick('plan_pro')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#DFC9D8] text-xs font-semibold text-[#23151E] hover:border-[#A33765] hover:text-[#A33765] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                  >
                    <span>Testar Pro 7 dias grátis</span>
                  </Link>
                </div>

                <div className="p-6 rounded-2xl border border-[#EBDCE6] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-base font-bold text-[#23151E]">
                      Completo — <span className="tabular-nums text-[#A33765]">R$ 139,90/mês</span>
                    </div>
                    <p className="text-xs text-[#5E4B57] leading-relaxed">
                      Equipe ilimitada, campanhas de retorno, pacotes recorrentes e financeiro avançado (R$ 4,60/dia) · 7 dias grátis.
                    </p>
                  </div>
                  <Link
                    to={buildTrialUrl('completo')}
                    onClick={() => handleTrackPrimaryClick('plan_completo')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#DFC9D8] text-xs font-semibold text-[#23151E] hover:border-[#A33765] hover:text-[#A33765] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                  >
                    <span>Testar Completo 7 dias grátis</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. FAQ DE OBJEÇÕES (6 PERGUNTAS) */}
        <section id="faq" className="border-t border-[#EBDCE6] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-8">
            <div className="space-y-2.5 text-center max-w-2xl mx-auto">
              <p className="text-xs font-semibold text-[#8A2B54]">
                Dúvidas frequentes
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#23151E] text-balance">
                Respostas diretas antes de você testar.
              </h2>
            </div>

            <div className="divide-y divide-[#EBDCE6] border-y border-[#EBDCE6]">
              {faqItems.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full py-5 flex items-center justify-between gap-4 text-left"
                    >
                      <span className="text-sm sm:text-base font-bold text-[#23151E]">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#A33765] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="pb-5 pr-6 text-sm text-[#5E4B57] leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 8. DOIS CTAS FINAIS */}
        <section className="border-t border-[#EBDCE6] bg-[#23151E] text-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-20 text-center space-y-6">
            <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-balance">
              Sua próxima cliente pode agendar hoje mesmo sem você largar a pinça.
            </h2>
            <p className="text-sm sm:text-base text-[#E2CFDB] max-w-xl mx-auto leading-relaxed">
              Comece agora com 7 dias grátis sem cartão no Plano Individual (R$ 79,90/mês) ou veja tudo ao vivo em 15 minutos no WhatsApp.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
              <Link
                to={buildTrialUrl('individual')}
                onClick={() => handleTrackPrimaryClick('footer_individual')}
                className="inline-flex items-center justify-center gap-2 px-7 py-4 rounded-xl bg-[#D96B98] text-white text-sm font-bold hover:bg-[#C45583] transition-colors min-h-[50px]"
              >
                <span>Quero testar 7 dias grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <a
                href={demoWhatsappHref}
                target={demoWhatsapp ? '_blank' : undefined}
                rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                onClick={() => handleTrackPrimaryClick('footer_demo_whatsapp')}
                className="inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl border border-white/20 bg-white/[0.06] text-white text-sm font-semibold hover:bg-white/15 transition-colors min-h-[50px] text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0 text-[#F2B5CF]" />
                <span>Ver demo de 15 min no WhatsApp</span>
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-[#D5BDCB] pt-2">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#F2B5CF]" />
                Agendamento 24h sem app
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[#F2B5CF]" />
                Bot WhatsApp incluso
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#F2B5CF]" />
                PIX ou Mercado Pago
              </span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#EBDCE6] bg-[#FDF8FA] pb-24 md:pb-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6F5A67]">
          <span className="font-serif font-bold tracking-[0.1em] uppercase text-[#23151E]">
            Doiseme <span className="text-[#A33765]">PRO</span>
          </span>
          <div className="flex items-center gap-5">
            <Link to="/termos" className="hover:text-[#23151E] transition-colors">
              Termos de Uso
            </Link>
            <Link to="/privacidade" className="hover:text-[#23151E] transition-colors">
              Privacidade
            </Link>
          </div>
        </div>
      </footer>

      {/* 9. MOBILE STICKY BAR (VISÍVEL APÓS ROLAR O HERO) */}
      <div
        className={`md:hidden fixed bottom-0 inset-x-0 z-50 border-t border-[#E6C5D7] bg-white/95 backdrop-blur-md px-4 py-2.5 shadow-lg transition-transform duration-200 ${
          showMobileStickyBar ? 'translate-y-0' : 'translate-y-full pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#23151E] tabular-nums leading-tight">
              R$ 79,90<span className="text-xs font-normal text-[#5E4B57]">/mês</span>
            </p>
            <p className="text-[11px] text-[#8A2B54] font-medium truncate">
              Individual · 7 dias grátis
            </p>
          </div>
          <Link
            to={buildTrialUrl('individual')}
            onClick={() => handleTrackPrimaryClick('mobile_sticky_individual')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#A33765] text-white text-xs font-bold hover:bg-[#8A2B54] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <span>Testar 7 dias grátis</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Link>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  CreditCard,
  Menu,
  MessageCircle,
  Wallet,
  X
} from 'lucide-react';
import lashHeroImg from '../../assets/images/lash_studio_hero_1796584123678.jpg';
import lashDeskImg from '../../assets/images/lash_workspace_calm_1796584123848.jpg';
import {
  normalizeReferralCode,
  saveReferralCode,
  trackAffiliateClick,
  trackSalesChannelClick,
  trackSalesChannelVisit
} from '../../lib/referral';

const DEFAULT_LASH_CODE = 'muse-lash';

export default function LashAffiliateSalesPage() {
  const { code } = useParams<{ code?: string }>();
  const resolvedCode = normalizeReferralCode(code) || DEFAULT_LASH_CODE;

  const [effectiveCode, setEffectiveCode] = useState<string>(resolvedCode);
  const [demoWhatsapp, setDemoWhatsapp] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
    trackSalesChannelVisit('propria');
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

  const buildTrialUrl = (plano: 'essencial' | 'profissional' | 'premium' = 'essencial') => {
    const params = new URLSearchParams();
    if (effectiveCode) params.set('ref', effectiveCode);
    params.set('nicho', 'lash_design');
    params.set('plano', plano);
    return `/cadastro?${params.toString()}`;
  };

  const handleTrackPrimaryClick = (plano: string) => {
    trackSalesChannelClick('propria', plano);
  };

  const demoWhatsappHref = demoWhatsapp
    ? `https://wa.me/${demoWhatsapp}?text=${encodeURIComponent(
        'Olá! Sou lash designer e quero ver uma demonstração de 15 minutos do DoisemePRO no WhatsApp.'
      )}`
    : buildTrialUrl('essencial');

  const painPoints = [
    {
      num: '01.',
      title: 'Mensagem perdida fora do horário',
      text: 'A cliente chama às 21h ou enquanto você está com as duas pinças na mão. Quando você consegue responder, ela já agendou em outro estúdio.'
    },
    {
      num: '02.',
      title: 'Falta sem aviso na maca',
      text: 'Um atendimento de extensão bloqueia 1h30 a 2h da sua agenda. Uma falta de última hora significa horário perdido que não volta mais.'
    },
    {
      num: '03.',
      title: 'Cliente que some por 15 a 20 dias',
      text: 'Passa a janela certa da manutenção, os cílios caem e a cliente adia o retorno. Sem aviso no momento certo, você perde recorrência todo mês.'
    },
    {
      num: '04.',
      title: 'Agenda no papel ou no WhatsApp bagunçado',
      text: 'No fim do dia você ainda precisa rolar dezenas de conversas para conferir horário, procedimento combinado e quanto entrou no caixa.'
    }
  ];

  const solutionItems = [
    {
      title: 'Link de agendamento 24h sem app e sem senha',
      text: 'Sua cliente escolhe extensão, manutenção ou remoção e confirma o horário livre direto pelo link na bio, sem baixar nada.'
    },
    {
      title: 'Bot no WhatsApp 24h',
      text: 'Responde automaticamente quem chama enquanto você está atendendo ou fora do expediente e já direciona para o agendamento.'
    },
    {
      title: 'Confirmação e lembretes automáticos',
      text: 'Envia confirmação imediata e lembretes antes do horário para reduzir esquecimentos e evitar buracos na sua agenda.'
    },
    {
      title: 'Alerta de retorno em 20 dias',
      text: 'Identifica automaticamente clientes que completaram 15 a 20 dias desde o último atendimento para você chamar na hora da manutenção.'
    },
    {
      title: 'Pacotes e sessões com contagem automática',
      text: 'Venda pacotes de aplicação + manutenções com saldo de sessões descontado automaticamente a cada comparecimento.'
    },
    {
      title: 'Financeiro completo',
      text: 'Acompanhe faturamento do dia e do mês, despesas de insumos e lucro líquido real sem depender de caderno ou planilhas.'
    }
  ];

  const steps = [
    {
      num: '01.',
      title: 'Teste 7 dias grátis',
      text: 'Crie sua conta em poucos minutos e use na prática com suas clientes reais durante 7 dias, sem precisar cadastrar cartão.'
    },
    {
      num: '02.',
      title: 'Cadastro assistido',
      text: 'Configure seus procedimentos de cílios, tempo de duração, valores e horários de atendimento com orientação direta passo a passo.'
    },
    {
      num: '03.',
      title: 'Link pronto para Instagram e WhatsApp',
      text: 'Coloque seu link de agenda na bio do Instagram e nas mensagens rápidas do WhatsApp para começar a receber agendamentos no mesmo dia.'
    }
  ];

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#FAF8F5] text-[#181615] font-sans antialiased selection:bg-[#181615] selection:text-[#FAF8F5]">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-50 bg-[#FAF8F5]/95 backdrop-blur-md border-b border-[#E7E2DA]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          <Link
            to={buildTrialUrl('essencial')}
            className="font-serif text-lg sm:text-xl font-bold tracking-[0.1em] uppercase text-[#181615] whitespace-nowrap shrink-0"
          >
            Doiseme PRO
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#57514B]">
            <a href="#rotina" className="hover:text-[#181615] transition-colors whitespace-nowrap shrink-0">
              Rotina
            </a>
            <a href="#solucao" className="hover:text-[#181615] transition-colors whitespace-nowrap shrink-0">
              Solução
            </a>
            <a href="#como-funciona" className="hover:text-[#181615] transition-colors whitespace-nowrap shrink-0">
              Como funciona
            </a>
            <a href="#planos" className="hover:text-[#181615] transition-colors whitespace-nowrap shrink-0">
              Planos
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to={buildTrialUrl('essencial')}
              onClick={() => handleTrackPrimaryClick('essencial')}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#181615] text-[#FAF8F5] text-xs font-semibold hover:bg-[#2F2B28] transition-colors whitespace-nowrap shrink-0"
            >
              Quero testar 7 dias grátis
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Abrir menu"
              className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#E7E2DA] text-[#181615]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E7E2DA] bg-[#FAF8F5] px-4 py-4 space-y-3">
            <div className="flex flex-col gap-2.5 text-sm font-medium text-[#3F3A36]">
              <a href="#rotina" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Rotina
              </a>
              <a href="#solucao" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Solução
              </a>
              <a href="#como-funciona" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Como funciona
              </a>
              <a href="#planos" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                Planos
              </a>
            </div>
            <Link
              to={buildTrialUrl('essencial')}
              onClick={() => {
                setMobileMenuOpen(false);
                handleTrackPrimaryClick('essencial');
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold"
            >
              Quero testar 7 dias grátis
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        )}
      </header>

      <main>
        {/* HERO SECTION */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#7A6A58]">
                <span>Para Lash Designers</span>
                <span aria-hidden="true">·</span>
                <span>Atendimento Solo</span>
                <span aria-hidden="true">·</span>
                <span>7 dias grátis</span>
              </div>

              <h1 className="font-serif text-[2rem] sm:text-[2.75rem] lg:text-[3.25rem] font-bold leading-[1.12] tracking-tight text-[#181615] text-balance">
                Sua agenda cheia sem você parar o atendimento para responder WhatsApp.
              </h1>

              <p className="text-base sm:text-lg text-[#4B4641] leading-relaxed max-w-xl">
                Agendamento online 24h, confirmação e lembrete automático, e alerta quando a cliente some.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <Link
                  to={buildTrialUrl('essencial')}
                  onClick={() => handleTrackPrimaryClick('essencial')}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[48px] text-center"
                >
                  <span>Quero testar 7 dias grátis</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>

                <a
                  href={demoWhatsappHref}
                  target={demoWhatsapp ? '_blank' : undefined}
                  rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#D4CEC4] bg-white text-[#181615] text-sm font-semibold hover:border-[#181615] transition-colors min-h-[48px] text-center"
                >
                  <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                  <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
                </a>
              </div>

              <p className="text-xs text-[#6B645D] pt-1">
                Plano Individual R$ 79,90/mês · Sem cartão no teste · PIX ou Mercado Pago
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="relative h-64 sm:h-80 lg:h-full min-h-[280px] rounded-2xl overflow-hidden border border-[#E7E2DA] bg-[#ECE6DC]">
                <img
                  src={lashHeroImg}
                  alt="Estúdio organizado de lash designer com maca limpa e pinças preparadas"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 1: DOR */}
        <section id="rotina" className="border-t border-[#E7E2DA] bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-[#8A5A2B]">
                O problema na rotina de quem atende sozinha
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#181615] text-balance">
                Quando suas mãos estão na pinça, o celular não para — e a agenda paga a conta.
              </h2>
              <p className="text-sm sm:text-base text-[#57514B] leading-relaxed">
                Quem trabalha sozinha faz tudo: atende, higieniza, responde mensagem, lembra horário e cobra manutenção. Sem organização automática, dinheiro escapa todo mês nos detalhes.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {painPoints.map((item) => (
                <div
                  key={item.num}
                  className="p-6 rounded-2xl border border-[#E7E2DA] bg-[#FAF8F5] space-y-2.5"
                >
                  <div className="text-xs font-mono font-semibold text-[#8A5A2B] tabular-nums">
                    {item.num}
                  </div>
                  <h3 className="text-lg font-bold text-[#181615] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#57514B] leading-relaxed">
                    {item.text}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <Link
                to={buildTrialUrl('essencial')}
                onClick={() => handleTrackPrimaryClick('essencial')}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[48px]"
              >
                <span>Quero testar 7 dias grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <a
                href={demoWhatsappHref}
                target={demoWhatsapp ? '_blank' : undefined}
                rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#D4CEC4] bg-white text-[#181615] text-sm font-semibold hover:border-[#181615] transition-colors min-h-[48px] text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
              </a>
            </div>
          </div>
        </section>

        {/* SECTION 2: SOLUÇÃO */}
        <section id="solucao" className="border-t border-[#E7E2DA] bg-[#FAF8F5]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-[#8A5A2B]">
                    A solução no DoisemePRO
                  </p>
                  <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#181615] text-balance">
                    Sua agenda funciona sozinha enquanto você foca no atendimento.
                  </h2>
                  <p className="text-sm sm:text-base text-[#57514B] leading-relaxed">
                    Tudo no celular, sem complicação técnica. Do primeiro agendamento até o aviso de manutenção em 20 dias e o fechamento do caixa.
                  </p>
                </div>

                <div className="relative h-60 sm:h-72 lg:flex-1 min-h-[240px] rounded-2xl overflow-hidden border border-[#E7E2DA] bg-[#ECE6DC]">
                  <img
                    src={lashDeskImg}
                    alt="Bancada limpa de estúdio de cílios com celular e paleta de fios"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {solutionItems.map((item, idx) => (
                  <div
                    key={item.title}
                    className="p-5 sm:p-6 rounded-2xl border border-[#E7E2DA] bg-white flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <span className="text-xs font-mono text-[#8A5A2B] tabular-nums">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      <h3 className="text-base font-bold text-[#181615] leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-sm text-[#57514B] leading-relaxed">
                        {item.text}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Link
                to={buildTrialUrl('essencial')}
                onClick={() => handleTrackPrimaryClick('essencial')}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[48px]"
              >
                <span>Quero testar 7 dias grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <a
                href={demoWhatsappHref}
                target={demoWhatsapp ? '_blank' : undefined}
                rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#D4CEC4] bg-white text-[#181615] text-sm font-semibold hover:border-[#181615] transition-colors min-h-[48px] text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
              </a>
            </div>
          </div>
        </section>

        {/* SECTION 3: COMO FUNCIONA EM 3 PASSOS */}
        <section id="como-funciona" className="border-t border-[#E7E2DA] bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-[#8A5A2B]">
                Como funciona em 3 passos
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#181615] text-balance">
                Do cadastro ao primeiro agendamento online no mesmo dia.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="p-6 rounded-2xl border border-[#E7E2DA] bg-[#FAF8F5] space-y-3"
                >
                  <div className="font-mono text-sm font-bold text-[#8A5A2B] tabular-nums">
                    {step.num}
                  </div>
                  <h3 className="text-lg font-bold text-[#181615]">{step.title}</h3>
                  <p className="text-sm text-[#57514B] leading-relaxed">{step.text}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Link
                to={buildTrialUrl('essencial')}
                onClick={() => handleTrackPrimaryClick('essencial')}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[48px]"
              >
                <span>Quero testar 7 dias grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <a
                href={demoWhatsappHref}
                target={demoWhatsapp ? '_blank' : undefined}
                rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-[#D4CEC4] bg-white text-[#181615] text-sm font-semibold hover:border-[#181615] transition-colors min-h-[48px] text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
              </a>
            </div>
          </div>
        </section>

        {/* SECTION 4: PROVA / CONTA SIMPLES */}
        <section className="border-t border-[#E7E2DA] bg-[#181615] text-[#FAF8F5]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-7 space-y-4">
                <p className="text-xs font-semibold text-[#D4B07A]">
                  A conta na ponta do lápis
                </p>
                <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight leading-tight text-balance">
                  Evitar 2 faltas ou recuperar 2 clientes por mês já paga o sistema.
                </h2>
                <p className="text-sm sm:text-base text-[#D4CFC7] leading-relaxed max-w-xl">
                  Não é promessa de faturamento milagroso: é conta direta de estúdio. Cada horário vazio de manutenção custa muito mais do que o valor mensal da ferramenta.
                </p>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                  <Link
                    to={buildTrialUrl('essencial')}
                    onClick={() => handleTrackPrimaryClick('essencial')}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#FAF8F5] text-[#181615] text-sm font-bold hover:bg-[#EAE4DC] transition-colors min-h-[48px]"
                  >
                    <span>Quero testar 7 dias grátis</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </Link>
                  <a
                    href={demoWhatsappHref}
                    target={demoWhatsapp ? '_blank' : undefined}
                    rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl border border-white/20 text-[#FAF8F5] text-sm font-semibold hover:bg-white/10 transition-colors min-h-[48px] text-center"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0 text-[#D4B07A]" />
                    <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
                <div className="p-6 rounded-2xl border border-white/15 bg-white/[0.04] space-y-1.5">
                  <div className="text-xs text-[#C7C0B6]">Investimento diário</div>
                  <div className="font-serif text-3xl sm:text-4xl font-bold text-[#FAF8F5] tabular-nums">
                    R$ 4,60 por dia
                  </div>
                  <p className="text-xs text-[#B8B1A7] leading-relaxed">
                    Custo de R$ 4,60 por dia no plano completo — e no Plano Individual sai por menos de R$ 2,70 por dia.
                  </p>
                </div>

                <div className="p-6 rounded-2xl border border-white/15 bg-white/[0.04] space-y-1.5">
                  <div className="text-xs text-[#C7C0B6]">Retorno imediato</div>
                  <div className="font-serif text-2xl sm:text-3xl font-bold text-[#D4B07A] tabular-nums">
                    2 manutenções / mês
                  </div>
                  <p className="text-xs text-[#B8B1A7] leading-relaxed">
                    Evitar 2 faltas com lembrete automático ou trazer 2 clientes de volta em 20 dias já cobre toda a mensalidade e gera sobra no caixa.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: PLANO EM DESTAQUE + OPÇÕES */}
        <section id="planos" className="border-t border-[#E7E2DA] bg-[#FAF8F5]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 space-y-10">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-[#8A5A2B]">
                Plano recomendado para quem atende sozinha
              </p>
              <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#181615] text-balance">
                Comece simples, teste 7 dias grátis e pague só se fizer sentido.
              </h2>
            </div>

            {/* Featured Plan: Individual R$ 79,90/mês */}
            <div className="rounded-2xl border border-[#181615] bg-white p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#8A5A2B]">
                    Plano Individual · 1 profissional · 7 dias grátis
                  </div>
                  <h3 className="font-serif text-2xl sm:text-3xl font-bold text-[#181615]">
                    Agenda Individual
                  </h3>
                  <p className="text-sm text-[#57514B]">
                    Ideal para lash designer solo que quer agenda online 24h, menos faltas e financeiro organizado no celular.
                  </p>
                </div>

                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-[#2F2B28]">
                  {[
                    '1 profissional com agenda online 24h',
                    'Link pronto para Instagram e WhatsApp',
                    'Sem app e sem senha para a cliente',
                    'Confirmação e lembretes automáticos',
                    'Histórico completo de clientes',
                    'Controle financeiro diário e mensal',
                    '7 dias grátis para testar sem compromisso',
                    'Pagamento via PIX ou Mercado Pago'
                  ].map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-[#8A5A2B] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5 lg:border-l lg:border-[#E7E2DA] lg:pl-8 space-y-5">
                <div className="space-y-1">
                  <div className="text-xs text-[#6B645D]">Valor mensal</div>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="font-serif text-4xl sm:text-5xl font-bold text-[#181615]">
                      R$ 79,90
                    </span>
                    <span className="text-sm text-[#57514B]">/mês</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[#57514B] pt-1">
                    <span className="inline-flex items-center gap-1">
                      <CreditCard className="w-3.5 h-3.5 text-[#8A5A2B]" />
                      PIX ou Mercado Pago
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#8A5A2B]" />
                      7 dias grátis
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <Link
                    to={buildTrialUrl('essencial')}
                    onClick={() => handleTrackPrimaryClick('essencial')}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[48px]"
                  >
                    <span>Quero testar 7 dias grátis</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </Link>
                  <a
                    href={demoWhatsappHref}
                    target={demoWhatsapp ? '_blank' : undefined}
                    rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#D4CEC4] bg-[#FAF8F5] text-[#181615] text-xs sm:text-sm font-semibold hover:border-[#181615] transition-colors min-h-[46px] text-center"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                    <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Optional Plans (Pro & Completo only as secondary options) */}
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#6B645D]">
                Precisa de equipe ou recursos avançados de retorno e pacotes? Também existem estas opções:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 rounded-2xl border border-[#E7E2DA] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-[#181615]">
                      Plano Pro — <span className="tabular-nums">R$ 119,90/mês</span>
                    </div>
                    <p className="text-xs text-[#57514B]">
                      Opção para estúdios com até 4 profissionais, comissões automáticas e gestão financeira da equipe.
                    </p>
                  </div>
                  <Link
                    to={buildTrialUrl('profissional')}
                    onClick={() => handleTrackPrimaryClick('profissional')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D4CEC4] text-xs font-semibold text-[#181615] hover:border-[#181615] transition-colors whitespace-nowrap shrink-0"
                  >
                    Quero testar 7 dias grátis
                  </Link>
                </div>

                <div className="p-5 rounded-2xl border border-[#E7E2DA] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-[#181615]">
                      Plano Completo — <span className="tabular-nums">R$ 139,90/mês</span>
                    </div>
                    <p className="text-xs text-[#57514B]">
                      Opção completa com alerta de retorno em 20 dias, pacotes de sessões automáticos e equipe ilimitada (R$ 4,60/dia).
                    </p>
                  </div>
                  <Link
                    to={buildTrialUrl('premium')}
                    onClick={() => handleTrackPrimaryClick('premium')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#D4CEC4] text-xs font-semibold text-[#181615] hover:border-[#181615] transition-colors whitespace-nowrap shrink-0"
                  >
                    Quero testar 7 dias grátis
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FINAL CTA BLOCK */}
        <section className="border-t border-[#E7E2DA] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-20 text-center space-y-6">
            <h2 className="font-serif text-2xl sm:text-4xl font-bold tracking-tight text-[#181615] text-balance">
              Pare de perder horário entre um atendimento e outro.
            </h2>
            <p className="text-sm sm:text-base text-[#57514B] max-w-xl mx-auto leading-relaxed">
              Teste o DoisemePRO por 7 dias grátis no seu estúdio ou veja tudo funcionando ao vivo em uma conversa rápida de 15 minutos no WhatsApp.
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
              <Link
                to={buildTrialUrl('essencial')}
                onClick={() => handleTrackPrimaryClick('essencial')}
                className="inline-flex items-center justify-center gap-2 px-7 py-4 rounded-xl bg-[#181615] text-[#FAF8F5] text-sm font-semibold hover:bg-[#2F2B28] transition-colors min-h-[50px]"
              >
                <span>Quero testar 7 dias grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <a
                href={demoWhatsappHref}
                target={demoWhatsapp ? '_blank' : undefined}
                rel={demoWhatsapp ? 'noopener noreferrer' : undefined}
                className="inline-flex items-center justify-center gap-2 px-6 py-4 rounded-xl border border-[#D4CEC4] bg-[#FAF8F5] text-[#181615] text-sm font-semibold hover:border-[#181615] transition-colors min-h-[50px] text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0 text-[#8A5A2B]" />
                <span>Quero ver uma demonstração de 15 minutos no WhatsApp</span>
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-[#6B645D] pt-2">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#8A5A2B]" />
                Link 24h sem app
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#8A5A2B]" />
                PIX ou Mercado Pago
              </span>
              <span aria-hidden="true">·</span>
              <span>Cancele quando quiser</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E7E2DA] bg-[#FAF8F5]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B645D]">
          <span className="font-serif font-bold tracking-[0.1em] uppercase text-[#181615]">
            Doiseme PRO
          </span>
          <div className="flex items-center gap-5">
            <Link to="/termos" className="hover:text-[#181615] transition-colors">
              Termos de Uso
            </Link>
            <Link to="/privacidade" className="hover:text-[#181615] transition-colors">
              Privacidade
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

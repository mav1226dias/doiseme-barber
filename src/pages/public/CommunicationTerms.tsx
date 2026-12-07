import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, Scissors } from 'lucide-react';

export default function CommunicationTerms() {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-zinc-200 selection:bg-[#D4AF37] selection:text-black">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0a0a0a]/90 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <Scissors className="w-6 h-6 text-[#D4AF37]" />
            <div className="flex items-center">
              <span className="font-serif font-bold text-lg tracking-wider uppercase text-white">
                Doiseme
              </span>
              <span className="text-[#D4AF37] font-sans font-extrabold text-xs px-1.5 py-0.5 rounded bg-[#D4AF37]/15 ml-1.5">
                PRO
              </span>
            </div>
          </Link>

          <Link
            to="/admin/comunicacao"
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-zinc-300 hover:text-white transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar para a Central</span>
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-10">
        <div className="space-y-4 border-b border-white/10 pb-8">
          <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#D4AF37] font-semibold">
            <FileText className="w-4 h-4" />
            Termo de Responsabilidade · Versão 2026.12
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-white tracking-tight">
            Termos de Uso da Ferramenta de Comunicação (Evolution API)
          </h1>
          <p className="text-sm text-zinc-400">
            Aplicável a todos os usuários, administradores, profissionais e estabelecimentos que utilizam a Central de Comunicação via Evolution API no DoisemePRO.
          </p>
        </div>

        <article className="space-y-8 text-sm sm:text-base leading-relaxed text-zinc-300">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">1. Objeto da Ferramenta</h2>
            <p>
              Este Termo regula a ativação e utilização da ferramenta de integração com o WhatsApp disponibilizada na <strong className="text-white">Central de Comunicação do DoisemePRO</strong> por meio da <strong className="text-white">Evolution API</strong>, utilizada para atendimento, envio e recebimento de mensagens, confirmações, lembretes e acompanhamento de conversas do estabelecimento.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">
              2. Responsabilidade Integral pela Utilização
            </h2>
            <p>
              Ao aceitar estes Termos de Uso e iniciar a ferramenta, o usuário e/ou estabelecimento contratante assume <strong className="text-white">responsabilidade exclusiva e integral</strong> por toda a utilização do recurso, incluindo:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-zinc-300">
              <li>
                A escolha, titularidade, manutenção e guarda da conta e do número de telefone conectado ao WhatsApp;
              </li>
              <li>
                Todo o conteúdo das mensagens enviadas, frequência de disparos, horários de envio e interações realizadas manualmente ou por automação;
              </li>
              <li>
                A autorização concedida a membros de sua equipe ou operadores para acessar e utilizar a Central de Comunicação em nome do estabelecimento.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">
              3. Natureza da Conexão e Políticas de Terceiros (WhatsApp / Meta)
            </h2>
            <p>
              O usuário declara plena ciência de que a integração via Evolution API constitui uma conexão com plataforma de terceiros (WhatsApp LLC / Meta Platforms) fora da API Comercial Oficial da Meta, estando integralmente sujeita às regras, atualizações técnicas e políticas de moderação do próprio WhatsApp.
            </p>
            <p>
              Em razão disso, o usuário reconhece e assume integralmente o risco de ocorrência de instabilidades, desconexões inesperadas, limitações temporárias de envio, bloqueios ou <strong className="text-white">banimento temporário ou permanente do número telefônico conectado</strong>, caso o uso viole os Termos de Serviço do WhatsApp ou seja sinalizado por destinatários.
            </p>
            <p>
              Como boa prática operacional, recomenda-se a utilização de um número dedicado exclusivamente ao atendimento comercial e o envio de mensagens apenas para contatos que possuam relacionamento prévio com o estabelecimento.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">
              4. Consentimento de Contatos, Antispam e LGPD
            </h2>
            <ul className="list-disc pl-5 space-y-2 text-zinc-300">
              <li>
                O usuário compromete-se a utilizar a ferramenta em conformidade com a <strong className="text-white">Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD)</strong>, responsabilizando-se pela base legal e consentimento (opt-in) dos destinatários.
              </li>
              <li>
                É vedado o uso da ferramenta para prática de spam, envio de conteúdo ilícito, enganoso, ofensivo, fraudulento ou não solicitado.
              </li>
              <li>
                O usuário compromete-se a respeitar prontamente pedidos de descadastro ou bloqueio (opt-out) solicitados por qualquer cliente ou contato.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">
              5. Isenção de Responsabilidade da Plataforma DoisemePRO
            </h2>
            <p>
              O <strong className="text-white">DoisemePRO</strong> fornece exclusivamente a interface de software para conexão e organização da comunicação, não possuindo vínculo societário, parceria oficial nem controle sobre as decisões da Meta/WhatsApp ou de provedores externos.
            </p>
            <p>
              Em nenhuma hipótese o DoisemePRO será responsabilizado por bloqueios, restrições, suspensão ou banimento de números telefônicos, perda de conversas ou contatos no aplicativo WhatsApp, interrupções temporárias do serviço de terceiros, lucros cessantes ou danos decorrentes do uso da ferramenta pelo usuário ou por sua equipe.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-white">
              6. Registro Eletrônico de Aceite e Vigência
            </h2>
            <p>
              Ao selecionar a caixa de confirmação de aceite e clicar em <strong className="text-white">&quot;Iniciar ferramenta&quot;</strong> na Central de Comunicação, o sistema registrará automaticamente no banco de dados a confirmação do aceite, identificando a conta, o usuário responsável, a versão deste documento e a <strong className="text-white">data e hora exatas</strong> da aceitação, servindo como comprovante eletrônico de ciência e concordância integral.
            </p>
            <p>
              Este Termo complementa os{' '}
              <Link to="/termos" className="text-[#D4AF37] underline hover:opacity-80">
                Termos de Uso Gerais
              </Link>{' '}
              e a{' '}
              <Link to="/privacidade" className="text-[#D4AF37] underline hover:opacity-80">
                Política de Privacidade (LGPD)
              </Link>{' '}
              do DoisemePRO.
            </p>
          </section>
        </article>

        <div className="pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-400">
          <span>DoisemePRO · Termos de Uso da Central de Comunicação</span>
          <Link
            to="/admin/comunicacao"
            className="text-zinc-200 hover:text-[#D4AF37] underline transition-colors"
          >
            Voltar para a Central de Comunicação
          </Link>
        </div>
      </main>
    </div>
  );
}

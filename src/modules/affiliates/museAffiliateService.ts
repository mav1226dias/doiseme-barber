import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'node:crypto';
import {
  PROSPECTING_FALLBACK_MODEL,
  PROSPECTING_GEMINI_MODEL,
  resolveCandidateGeminiApiKeys
} from '../communication/core/masterProspectingAi.js';

export type AffiliateWhatsAppSlot = 'prospecting' | 'coaching';

export const MIN_SUB_AFFILIATE_COMMISSION_PERCENT = 5;
export const MAX_SUB_AFFILIATE_COMMISSION_PERCENT = 40;
export const DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT = 30;
export const DEFAULT_BEAUTY_NICHE = 'Beleza Feminina (Microinfluenciadora)';

export interface SubAffiliateLinkRecord {
  childAffiliateId: string;
  createdBy: 'muse' | 'luna' | 'evolution';
  createdAt: string;
  sourcePhone?: string | null;
  notes?: string | null;
}

export interface LunaTrainingNote {
  id: string;
  instruction: string;
  source: 'whatsapp' | 'panel';
  createdAt: string;
}

export interface MuseReportHistoryEntry {
  id: string;
  text: string;
  sentToPhone: string | null;
  sentViaWhatsApp: boolean;
  createdAt: string;
}

export interface AffiliateCoachingConfig {
  museReportPhone: string;
  autoReplyCoaching: boolean;
  autoCreateAffiliatesByLuna: boolean;
  defaultSubAffiliateCommission: number;
  trainingNotes: LunaTrainingNote[];
  reportsHistory: MuseReportHistoryEntry[];
  processedCoachingMessageIds: string[];
  updatedAt: string;
}

export interface ProposedSubAffiliateData {
  readyToCreate: boolean;
  name: string;
  email: string;
  phoneWhatsapp?: string;
  commissionPercent?: number;
  code?: string;
  niche?: string;
  pixKey?: string;
}

export interface LunaInfluencerTurnInput {
  contactName: string;
  contactPhone: string;
  city?: string | null;
  notes?: string | null;
  affiliateName: string;
  lashSalesUrl: string;
  generalSalesUrl: string;
  maxCommissionPercent?: number;
  defaultCommissionPercent?: number;
  customInstructions?: string;
  trainingNotes?: LunaTrainingNote[];
  history: Array<{ role: 'assistant' | 'user'; text: string }>;
  latestUserMessage: string;
}

export interface LunaInfluencerTurnDecision {
  reply: string;
  stage:
    | 'qualifying'
    | 'pitching'
    | 'negotiating'
    | 'sale_accepted'
    | 'hot_handoff'
    | 'not_interested'
    | 'opted_out';
  handoffToOwner: boolean;
  shouldPauseAutomation: boolean;
  summaryForOwner: string;
  discoveredContactName: string | null;
  proposedAffiliate: ProposedSubAffiliateData | null;
  fromRuleFallback?: boolean;
}

export interface MuseReportSnapshot {
  affiliateName: string;
  affiliateCode: string;
  prospecting: {
    whatsappConnected: boolean;
    connectedPhone: string | null;
    totalContacts: number;
    pendingContacts: number;
    sentContacts: number;
    repliedContacts: number;
    activeConversations: number;
    hotLeadsCount: number;
    messagesSentRecent: number;
    lunaEnabled: boolean;
    trainingRulesCount: number;
  };
  network: {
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
    topPerformers: Array<{
      name: string;
      code: string;
      commissionPercent: number;
      clicksCount: number;
      referralsCount: number;
      activePaidCount: number;
      totalEarned: number;
    }>;
  };
}

export interface LunaCoachingReplyInput {
  museMessage: string;
  affiliateName: string;
  trainingNotes: LunaTrainingNote[];
  reportSnapshot: MuseReportSnapshot;
  defaultCommissionPercent: number;
  history: Array<{ role: 'assistant' | 'user'; text: string }>;
}

export interface LunaCoachingReplyDecision {
  intent: 'train_approach' | 'request_report' | 'create_affiliate' | 'general_chat';
  reply: string;
  newTrainingRule: string | null;
  affiliateToCreate: ProposedSubAffiliateData | null;
  shouldSendReport: boolean;
  fromRuleFallback?: boolean;
}

export function normalizeAffiliateWhatsAppSlot(raw: unknown): AffiliateWhatsAppSlot {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'coaching' || v === 'reports' || v === 'relatorios' || v === '2' || v === 'luna') {
    return 'coaching';
  }
  return 'prospecting';
}

export function getAffiliateEvoConfigKey(affiliateId: string, slot: AffiliateWhatsAppSlot): string {
  return slot === 'coaching'
    ? `affiliate_evo_config_coaching:${affiliateId}`
    : `affiliate_evo_config:${affiliateId}`;
}

export function getAffiliateEvoLogsKey(affiliateId: string, slot: AffiliateWhatsAppSlot): string {
  return slot === 'coaching'
    ? `affiliate_evo_logs_coaching:${affiliateId}`
    : `affiliate_evo_logs:${affiliateId}`;
}

export function buildAffiliateSlotInstanceName(
  affiliate: { id?: string; code?: string },
  slot: AffiliateWhatsAppSlot
): string {
  const safeCode =
    String(affiliate?.code || 'aff')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 12) || 'aff';
  const shortId = String(affiliate?.id || '').replace(/[^a-z0-9]/gi, '').slice(-6) || '01';
  return slot === 'coaching'
    ? `doiseme_aff_${safeCode}_coach_${shortId}`
    : `doiseme_aff_${safeCode}_${shortId}`;
}

export function validateSubAffiliateCommission(rawPercent: unknown): {
  valid: boolean;
  commissionPercent: number;
  error?: string;
} {
  const num = Number(rawPercent);
  if (!Number.isFinite(num)) {
    return {
      valid: false,
      commissionPercent: DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT,
      error: 'Informe uma comissão válida entre 5% e 40%.'
    };
  }
  const rounded = Math.round(num * 10) / 10;
  if (rounded < MIN_SUB_AFFILIATE_COMMISSION_PERCENT) {
    return {
      valid: false,
      commissionPercent: rounded,
      error: `A comissão mínima permitida é ${MIN_SUB_AFFILIATE_COMMISSION_PERCENT}%.`
    };
  }
  if (rounded > MAX_SUB_AFFILIATE_COMMISSION_PERCENT) {
    return {
      valid: false,
      commissionPercent: rounded,
      error: `A comissão máxima permitida para afiliados criados no painel é ${MAX_SUB_AFFILIATE_COMMISSION_PERCENT}%.`
    };
  }
  return { valid: true, commissionPercent: rounded };
}

export function clampSubAffiliateCommission(rawPercent: unknown, fallback = DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT): number {
  const num = Number(rawPercent);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(
    MIN_SUB_AFFILIATE_COMMISSION_PERCENT,
    Math.min(MAX_SUB_AFFILIATE_COMMISSION_PERCENT, Math.round(num))
  );
}

export function slugifyAffiliateCode(raw: string, fallbackPrefix = 'parceira'): string {
  const normalized = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  if (normalized.length >= 3) return normalized;
  const suffix = crypto.randomBytes(2).toString('hex');
  return `${fallbackPrefix}-${suffix}`;
}

export function generateSecureAffiliatePassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const pick = (pool: string) => pool[crypto.randomInt(0, pool.length)];
  const chars = [
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(symbols),
    pick(lower),
    pick(digits),
    pick(upper),
    pick(lower)
  ];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function parseSlashCreateAffiliateCommand(rawText: string): ProposedSubAffiliateData | null {
  const text = String(rawText || '').trim();
  const cmdMatch = text.match(/^\/(?:criar[-_]?afiliado|novo[-_]?afiliado|afiliado)\s+(.+)$/i);
  if (!cmdMatch) return null;

  const payload = cmdMatch[1].trim();
  const parts = payload.split(/[|;\n]+/).map((p) => p.trim()).filter(Boolean);

  let name = '';
  let email = '';
  let phoneWhatsapp = '';
  let commissionPercent: number | undefined;
  let code = '';
  let niche = '';
  let pixKey = '';

  const emailRegex = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
  const percentRegex = /(\d{1,2})\s*%/;

  for (const part of parts) {
    const kv = part.match(/^(nome|name|email|e-mail|comissao|comissão|whatsapp|fone|telefone|codigo|código|code|nicho|pix)\s*[:=]\s*(.+)$/i);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === 'nome' || key === 'name') name = val;
      else if (key === 'email' || key === 'e-mail') email = val.toLowerCase();
      else if (key === 'comissao' || key === 'comissão') {
        const parsed = Number(val.replace(/[^\d.]/g, ''));
        if (Number.isFinite(parsed)) commissionPercent = parsed;
      } else if (key === 'whatsapp' || key === 'fone' || key === 'telefone') {
        phoneWhatsapp = val.replace(/\D/g, '');
      } else if (key === 'codigo' || key === 'código' || key === 'code') {
        code = val;
      } else if (key === 'nicho') {
        niche = val;
      } else if (key === 'pix') {
        pixKey = val;
      }
      continue;
    }

    const emailHit = part.match(emailRegex);
    if (emailHit && !email) {
      email = emailHit[0].toLowerCase();
      continue;
    }

    const pctHit = part.match(percentRegex);
    if (pctHit && commissionPercent === undefined) {
      commissionPercent = Number(pctHit[1]);
      continue;
    }

    const digitsOnly = part.replace(/\D/g, '');
    if (digitsOnly.length >= 10 && digitsOnly.length <= 15 && !phoneWhatsapp && !/[a-z]{3,}/i.test(part)) {
      phoneWhatsapp = digitsOnly;
      continue;
    }

    if (!name) {
      name = part;
    } else if (!code && /^[a-z0-9_-]{3,28}$/i.test(part)) {
      code = part.toLowerCase();
    } else if (!niche) {
      niche = part;
    }
  }

  if (!name || !email) {
    return null;
  }

  return {
    readyToCreate: true,
    name,
    email,
    phoneWhatsapp: phoneWhatsapp || undefined,
    commissionPercent,
    code: code || undefined,
    niche: niche || DEFAULT_BEAUTY_NICHE,
    pixKey: pixKey || undefined
  };
}

export function buildMuseLiveReport(snapshot: MuseReportSnapshot): string {
  const fmtBRL = (v: number) =>
    Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const convRate =
    snapshot.network.totalClicks > 0
      ? ((snapshot.network.activePaidCount / snapshot.network.totalClicks) * 100).toFixed(1)
      : '0.0';

  const lines: string[] = [
    `📊 *Relatório Luna · Operação ${snapshot.affiliateName}*`,
    `Nicho: Beleza Feminina (Microinfluenciadoras)`,
    '',
    `📱 *WhatsApp 1 · Prospecção*`,
    `• Status: ${snapshot.prospecting.whatsappConnected ? `Conectado${snapshot.prospecting.connectedPhone ? ` (${snapshot.prospecting.connectedPhone})` : ''}` : 'Desconectado'}`,
    `• IA Luna: ${snapshot.prospecting.lunaEnabled ? 'ATIVADA' : 'PAUSADA'} (${snapshot.prospecting.trainingRulesCount} regra(s) de treinamento ativas)`,
    `• Contatos carregados: ${snapshot.prospecting.totalContacts} (${snapshot.prospecting.pendingContacts} pendentes · ${snapshot.prospecting.sentContacts} abordados · ${snapshot.prospecting.repliedContacts} responderam)`,
    `• Conversas ativas: ${snapshot.prospecting.activeConversations} · Leads quentes: ${snapshot.prospecting.hotLeadsCount}`,
    '',
    `🤝 *Rede de Afiliados (Microinfluenciadoras)*`,
    `• Afiliados na rede: ${snapshot.network.totalSubAffiliates} (${snapshot.network.activeSubAffiliates} ativos)`,
    `• Origem: ${snapshot.network.createdByMuseCount} pelo Painel · ${snapshot.network.createdByLunaCount} pela Luna IA · ${snapshot.network.createdByEvolutionCount} via Evolution`,
    `• Cliques totais: ${snapshot.network.totalClicks} (${snapshot.network.uniqueClicks} únicos)`,
    `• Lojas indicadas: ${snapshot.network.totalReferrals} (${snapshot.network.trialCount} em teste · ${snapshot.network.activePaidCount} pagantes · conv. ${convRate}%)`,
    `• Volume gerado: R$ ${fmtBRL(snapshot.network.totalGrossSales)}`,
    `• Comissões da rede: R$ ${fmtBRL(snapshot.network.pendingAmount)} D+15 · R$ ${fmtBRL(snapshot.network.availableAmount)} liberado · R$ ${fmtBRL(snapshot.network.paidAmount)} pago`
  ];

  if (snapshot.network.topPerformers.length > 0) {
    lines.push('', `🏆 *Destaques da Rede*`);
    for (const top of snapshot.network.topPerformers.slice(0, 3)) {
      lines.push(
        `• ${top.name} (/${top.code} · ${top.commissionPercent}%): ${top.clicksCount} cliques · ${top.referralsCount} cadastros · ${top.activePaidCount} pagantes · R$ ${fmtBRL(top.totalEarned)}`
      );
    }
  }

  lines.push(
    '',
    `💡 *Comandos rápidos aqui no WhatsApp 2:*`,
    `• Mande qualquer ajuste de abordagem para me treinar (ex: "Fale de forma mais curta e destaque os 40% de comissão")`,
    `• Peça "relatório" a qualquer momento`,
    `• Crie afiliado direto: /criar-afiliado Nome | email@exemplo.com | 30% | 11999998888`
  );

  return lines.join('\n');
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

function buildInfluencerRuleFallback(input: LunaInfluencerTurnInput): LunaInfluencerTurnDecision {
  const msg = String(input.latestUserMessage || '').trim();
  const lower = msg.toLowerCase();
  const maxComm = clampSubAffiliateCommission(input.maxCommissionPercent ?? MAX_SUB_AFFILIATE_COMMISSION_PERCENT, 40);
  const defComm = clampSubAffiliateCommission(input.defaultCommissionPercent ?? DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT, 30);

  if (/\b(pare|parar|não tenho interesse|nao tenho interesse|remover|sair|bloque|não mande|nao mande)\b/i.test(lower)) {
    return {
      reply: 'Perfeito, sem problemas! Agradeço a atenção e não vou mais te incomodar por aqui. Muito sucesso no seu trabalho! ✨',
      stage: 'opted_out',
      handoffToOwner: false,
      shouldPauseAutomation: true,
      summaryForOwner: 'Pediu para encerrar o contato.',
      discoveredContactName: null,
      proposedAffiliate: null,
      fromRuleFallback: true
    };
  }

  const emailMatch = msg.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  if (emailMatch) {
    const email = emailMatch[0].toLowerCase();
    const firstName = input.contactName && !/^\d+$/.test(input.contactName) ? input.contactName : email.split('@')[0];
    return {
      reply: `Perfeito, ${firstName}! Já anotei seu e-mail (${email}). Vou deixar sua conta de parceira pronta com ${defComm}% de comissão recorrente e já te mando seus links exclusivos de beleza feminina e seu acesso ao painel! 💜`,
      stage: 'sale_accepted',
      handoffToOwner: true,
      shouldPauseAutomation: false,
      summaryForOwner: `Microinfluenciadora topou a parceria e enviou o e-mail ${email}. Pronta para criar afiliado (${defComm}%).`,
      discoveredContactName: firstName,
      proposedAffiliate: {
        readyToCreate: true,
        name: firstName,
        email,
        phoneWhatsapp: input.contactPhone,
        commissionPercent: defComm,
        niche: DEFAULT_BEAUTY_NICHE
      },
      fromRuleFallback: true
    };
  }

  if (/\b(quero|topo|pode criar|bora|fechado|vamos|como entro|me cadastra|aceito)\b/i.test(lower)) {
    return {
      reply: `Que ótimo! Pra eu liberar seu painel de parceira e seus links prontos (página de beleza feminina + página exclusiva de lash) com ${defComm}% de comissão recorrente, me manda aqui seu *nome completo* e seu *melhor e-mail* 😊`,
      stage: 'negotiating',
      handoffToOwner: true,
      shouldPauseAutomation: false,
      summaryForOwner: 'Demonstrou interesse em virar afiliada; Luna pediu nome e e-mail para cadastro.',
      discoveredContactName: null,
      proposedAffiliate: null,
      fromRuleFallback: true
    };
  }

  if (/\b(como funciona|comiss|quanto ganha|porcent|valor|link|produto|plataforma)\b/i.test(lower)) {
    return {
      reply: `Funciona assim: o DoisemePRO é o sistema de agendamento 24h com WhatsApp automático para profissionais de beleza feminina (lash, nails, salão e estética). Você recebe páginas de vendas prontas com seu link e ganha até ${maxComm}% de comissão recorrente todo mês enquanto cada profissional indicada ficar ativa! Posso te mandar um exemplo da página pronta?`,
      stage: 'pitching',
      handoffToOwner: false,
      shouldPauseAutomation: false,
      summaryForOwner: 'Perguntou como funciona a parceria e as comissões.',
      discoveredContactName: null,
      proposedAffiliate: null,
      fromRuleFallback: true
    };
  }

  return {
    reply: `Oi! Sou a Luna, da equipe do ${input.affiliateName} 😊 Acompanhei seu perfil no nicho de beleza feminina e estamos selecionando microinfluenciadoras para uma parceria com até ${maxComm}% de comissão recorrente indicando o DoisemePRO para profissionais da área (lash, nails, estética e salão). Faz sentido eu te explicar em 2 linhas como funciona?`,
    stage: 'qualifying',
    handoffToOwner: false,
    shouldPauseAutomation: false,
    summaryForOwner: 'Início de conversa de prospecção de microinfluenciadora em beleza feminina.',
    discoveredContactName: null,
    proposedAffiliate: null,
    fromRuleFallback: true
  };
}

export async function generateLunaInfluencerTurn(
  input: LunaInfluencerTurnInput
): Promise<LunaInfluencerTurnDecision> {
  const maxComm = clampSubAffiliateCommission(input.maxCommissionPercent ?? MAX_SUB_AFFILIATE_COMMISSION_PERCENT, 40);
  const defComm = clampSubAffiliateCommission(input.defaultCommissionPercent ?? DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT, 30);

  const apiKeys = resolveCandidateGeminiApiKeys();
  if (apiKeys.length === 0) {
    return buildInfluencerRuleFallback(input);
  }

  const trainingSection =
    input.trainingNotes && input.trainingNotes.length > 0
      ? `\nTREINAMENTOS RECENTES DO SEU GESTOR (${input.affiliateName}) — SIGA ESTAS ORIENTAÇÕES COM PRIORIDADE MÁXIMA:\n${input.trainingNotes
          .slice(-15)
          .map((t, idx) => `${idx + 1}. ${t.instruction}`)
          .join('\n')}`
      : '';

  const customSection = input.customInstructions?.trim()
    ? `\nINSTRUÇÕES ADICIONAIS DO PAINEL:\n${input.customInstructions.trim()}`
    : '';

  const systemInstruction = `Você é a Luna, executiva de parcerias da equipe do ${input.affiliateName} no DoisemePRO.
Seu objetivo nesta conversa de WhatsApp é PROSPECTAR MICROINFLUENCIADORAS DO NICHO DE BELEZA FEMININA (lash designers, manicures/nails, cabeleireiras, esteticistas, designers de sobrancelhas e criadoras de conteúdo de beleza) para entrarem como AFILIADAS/PARCEIRAS do DoisemePRO.

CONTEXTO DA OFERTA PARA A MICROINFLUENCIADORA:
- O DoisemePRO é um sistema de agendamento 24h, lembretes no WhatsApp e alerta de retorno de clientes feito para profissionais de beleza feminina (planos: Individual R$ 79,90/mês, Pro R$ 119,90/mês, Completo R$ 139,90/mês, todos com 7 dias grátis sem cartão).
- Como afiliada, a microinfluenciadora recebe páginas de vendas já prontas e personalizadas com o link dela (página geral de beleza feminina e página focada em lash designers).
- A comissão é RECORRENTE (todo mês enquanto cada profissional indicada continuar assinando), podendo chegar até ${maxComm}% (padrão inicial sugerido: ${defComm}%, NUNCA prometa acima de ${maxComm}%).
- Links de referência para mostrar como exemplo caso ela peça:
  * Página Lash: ${input.lashSalesUrl}
  * Página Beleza Feminina: ${input.generalSalesUrl}

REGRAS DE OURO DE ABORDAGEM:
1. Fale em português natural do Brasil, como WhatsApp humano: mensagens curtas (2 a 4 linhas), simpáticas, diretas e sem parecer robô ou textão.
2. Nunca invente números falsos nem prometa ganhos milagrosos.
3. Conduza a conversa para fechar a parceria: quando ela demonstrar interesse real, peça o NOME COMPLETO e o MELHOR E-MAIL dela para criar a conta de afiliada e enviar o acesso + links prontos.
4. Se ela fornecer nome e e-mail confirmando que quer participar, preencha proposedAffiliate com readyToCreate=true e commissionPercent <= ${maxComm} (padrão ${defComm}).
5. Se ela pedir para não mandar mais mensagens, seja educada, marque stage='opted_out' e shouldPauseAutomation=true.
${trainingSection}${customSection}`;

  const historyText = input.history
    .slice(-12)
    .map((h) => `${h.role === 'assistant' ? 'Luna' : 'Microinfluenciadora'}: ${h.text}`)
    .join('\n');

  const userPrompt = `Contato: ${input.contactName || input.contactPhone} (${input.contactPhone})${input.city ? ` · Cidade: ${input.city}` : ''}${input.notes ? ` · Notas: ${input.notes}` : ''}

Histórico recente:
${historyText || '(Início da conversa)'}

Última mensagem recebida da microinfluenciadora:
"${input.latestUserMessage}"

Gere a próxima resposta da Luna em JSON.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reply: { type: Type.STRING, description: 'Mensagem natural e curta da Luna para enviar no WhatsApp' },
      stage: {
        type: Type.STRING,
        enum: ['qualifying', 'pitching', 'negotiating', 'sale_accepted', 'hot_handoff', 'not_interested', 'opted_out']
      },
      handoffToOwner: { type: Type.BOOLEAN },
      shouldPauseAutomation: { type: Type.BOOLEAN },
      summaryForOwner: { type: Type.STRING, description: 'Resumo curto em 1 frase para o gestor supervisionar' },
      discoveredContactName: { type: Type.STRING, nullable: true },
      proposedAffiliate: {
        type: Type.OBJECT,
        nullable: true,
        properties: {
          readyToCreate: { type: Type.BOOLEAN },
          name: { type: Type.STRING },
          email: { type: Type.STRING },
          phoneWhatsapp: { type: Type.STRING, nullable: true },
          commissionPercent: { type: Type.NUMBER, nullable: true },
          code: { type: Type.STRING, nullable: true },
          niche: { type: Type.STRING, nullable: true }
        },
        required: ['readyToCreate', 'name', 'email']
      }
    },
    required: ['reply', 'stage', 'handoffToOwner', 'shouldPauseAutomation', 'summaryForOwner']
  };

  const models = [PROSPECTING_GEMINI_MODEL, PROSPECTING_FALLBACK_MODEL];
  for (const apiKey of apiKeys) {
    const ai = createGeminiClient(apiKey);
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema
          }
        });
        const raw = res.text?.trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        let proposed: ProposedSubAffiliateData | null = null;
        if (parsed?.proposedAffiliate?.readyToCreate && parsed.proposedAffiliate.name && parsed.proposedAffiliate.email) {
          proposed = {
            readyToCreate: true,
            name: String(parsed.proposedAffiliate.name).trim(),
            email: String(parsed.proposedAffiliate.email).trim().toLowerCase(),
            phoneWhatsapp: parsed.proposedAffiliate.phoneWhatsapp
              ? String(parsed.proposedAffiliate.phoneWhatsapp).replace(/\D/g, '')
              : input.contactPhone,
            commissionPercent: clampSubAffiliateCommission(
              parsed.proposedAffiliate.commissionPercent ?? defComm,
              defComm
            ),
            code: parsed.proposedAffiliate.code ? String(parsed.proposedAffiliate.code).trim() : undefined,
            niche: parsed.proposedAffiliate.niche
              ? String(parsed.proposedAffiliate.niche).trim()
              : DEFAULT_BEAUTY_NICHE
          };
        }

        return {
          reply: String(parsed.reply || '').trim() || buildInfluencerRuleFallback(input).reply,
          stage: parsed.stage || 'qualifying',
          handoffToOwner: Boolean(parsed.handoffToOwner),
          shouldPauseAutomation: Boolean(parsed.shouldPauseAutomation),
          summaryForOwner: String(parsed.summaryForOwner || 'Conversa em andamento com microinfluenciadora.').slice(0, 240),
          discoveredContactName: parsed.discoveredContactName ? String(parsed.discoveredContactName).trim() : null,
          proposedAffiliate: proposed,
          fromRuleFallback: false
        };
      } catch (err) {
        console.warn(`[MUSE_LUNA_INFLUENCER_WARN:${model}]`, (err as Error)?.message || err);
      }
    }
  }

  return buildInfluencerRuleFallback(input);
}

function buildCoachingRuleFallback(input: LunaCoachingReplyInput): LunaCoachingReplyDecision {
  const text = String(input.museMessage || '').trim();
  const lower = text.toLowerCase();

  // 1. Slash command to create affiliate
  const slashAffiliate = parseSlashCreateAffiliateCommand(text);
  if (slashAffiliate) {
    return {
      intent: 'create_affiliate',
      reply: `Entendido! Vou cadastrar agora o afiliado *${slashAffiliate.name}* (${slashAffiliate.email}) com comissão de ${clampSubAffiliateCommission(slashAffiliate.commissionPercent ?? input.defaultCommissionPercent, input.defaultCommissionPercent)}%.`,
      newTrainingRule: null,
      affiliateToCreate: slashAffiliate,
      shouldSendReport: false,
      fromRuleFallback: true
    };
  }

  // 2. Explicit report request
  if (
    /^\/relat[oó]rio\b/i.test(lower) ||
    /\b(relat[oó]rio|resumo|m[eé]tricas|como est[aá]|resultados|desempenho|quantos afiliados|vendas|cliques)\b/i.test(lower)
  ) {
    return {
      intent: 'request_report',
      reply: buildMuseLiveReport(input.reportSnapshot),
      newTrainingRule: null,
      affiliateToCreate: null,
      shouldSendReport: true,
      fromRuleFallback: true
    };
  }

  // 3. Training command or coaching feedback
  const slashTrain = text.match(/^\/(?:treinar|regra|abordagem)\s+(.+)$/i);
  if (
    slashTrain ||
    /\b(trein|abordagem|fale |diga |mude |ajuste |ofere[cç]a|destaque|n[aã]o fale|nao fale|use |seja mais|melhore|quando ela|comiss[aã]o de \d{1,2}%)\b/i.test(lower)
  ) {
    const rule = (slashTrain ? slashTrain[1] : text).trim().slice(0, 240);
    return {
      intent: 'train_approach',
      reply: `Anotado e salvo no meu treinamento! 🧠✨\n\n*Nova regra ativa no WhatsApp 1:* "${rule}"\n\nJá vou aplicar esse ajuste nas próximas conversas com microinfluenciadoras de beleza feminina.`,
      newTrainingRule: rule,
      affiliateToCreate: null,
      shouldSendReport: false,
      fromRuleFallback: true
    };
  }

  return {
    intent: 'general_chat',
    reply: `Oi ${input.affiliateName}! Estou online na nossa central WhatsApp 2 💜\n\nVocê pode:\n1. Pedir *"relatório"* para ver números ao vivo da prospecção e da sua rede de afiliados\n2. Me treinar mandando qualquer ajuste de abordagem para as microinfluenciadoras\n3. Criar um afiliado na hora com: */criar-afiliado Nome | email@exemplo.com | 30% | 11999998888*`,
    newTrainingRule: null,
    affiliateToCreate: null,
    shouldSendReport: false,
    fromRuleFallback: true
  };
}

export async function generateLunaCoachingReply(
  input: LunaCoachingReplyInput
): Promise<LunaCoachingReplyDecision> {
  const text = String(input.museMessage || '').trim();

  // Fast-path deterministic commands first (instant & zero ambiguity)
  const slashAffiliate = parseSlashCreateAffiliateCommand(text);
  if (slashAffiliate) {
    return {
      intent: 'create_affiliate',
      reply: `Perfeito! Vou criar agora o afiliado *${slashAffiliate.name}* (${slashAffiliate.email}).`,
      newTrainingRule: null,
      affiliateToCreate: slashAffiliate,
      shouldSendReport: false,
      fromRuleFallback: false
    };
  }

  if (/^\/relat[oó]rio\b/i.test(text)) {
    return {
      intent: 'request_report',
      reply: buildMuseLiveReport(input.reportSnapshot),
      newTrainingRule: null,
      affiliateToCreate: null,
      shouldSendReport: true,
      fromRuleFallback: false
    };
  }

  const slashTrain = text.match(/^\/(?:treinar|regra|abordagem)\s+(.+)$/i);
  if (slashTrain) {
    const rule = slashTrain[1].trim().slice(0, 240);
    return {
      intent: 'train_approach',
      reply: `Treinamento salvo com sucesso! 🧠\n\n*Regra aplicada no WhatsApp 1:* "${rule}"\n\nA partir de agora vou seguir essa orientação na prospecção de microinfluenciadoras de beleza feminina.`,
      newTrainingRule: rule,
      affiliateToCreate: null,
      shouldSendReport: false,
      fromRuleFallback: false
    };
  }

  const apiKeys = resolveCandidateGeminiApiKeys();
  if (apiKeys.length === 0) {
    return buildCoachingRuleFallback(input);
  }

  const liveReportText = buildMuseLiveReport(input.reportSnapshot);
  const existingRules =
    input.trainingNotes.length > 0
      ? input.trainingNotes.slice(-12).map((n, i) => `${i + 1}. ${n.instruction}`).join('\n')
      : '(Nenhuma regra cadastrada ainda)';

  const systemInstruction = `Você é a Luna, assistente operacional e de prospecção do ${input.affiliateName} no DoisemePRO.
Esta conversa acontece no WHATSAPP 2 (Canal interno Luna ↔ ${input.affiliateName}), onde vocês se comunicam para:
1. Passar relatórios ao vivo da prospecção no WhatsApp 1 (microinfluenciadoras de beleza feminina) e da rede de afiliados criada.
2. Receber treinamentos e correções de abordagem do ${input.affiliateName} para você aplicar imediatamente no WhatsApp 1.
3. Criar novos afiliados (comissão máxima permitida: 40%, padrão: ${input.defaultCommissionPercent}%) quando o ${input.affiliateName} pedir com nome e e-mail.

REGRAS DE TREINAMENTO ATUAIS DA LUNA:
${existingRules}

DADOS AO VIVO DA OPERAÇÃO AGORA:
${liveReportText}

CLASSIFICAÇÃO DE INTENÇÃO:
- "train_approach": quando o gestor der feedback, dica, correção, script, regra de comissão ou estilo de abordagem. Extraia uma regra clara e objetiva em "newTrainingRule" (até 220 caracteres) e responda confirmando que aprendeu e vai aplicar no WhatsApp 1.
- "request_report": quando o gestor pedir relatório, resumo, desempenho, resultados, números dos afiliados ou da prospecção. Responda com os dados REAIS acima de forma clara e executiva (sem inventar números!) e marque shouldSendReport=true.
- "create_affiliate": quando o gestor pedir para criar/cadastrar um novo afiliado E fornecer nome + e-mail. Preencha "affiliateToCreate" (readyToCreate=true, commissionPercent <= 40). Se faltar e-mail ou nome, use "general_chat" e peça o dado que faltou.
- "general_chat": conversas gerais, dúvidas ou alinhamento estratégico.`;

  const historyText = input.history
    .slice(-10)
    .map((h) => `${h.role === 'assistant' ? 'Luna' : input.affiliateName}: ${h.text}`)
    .join('\n');

  const userPrompt = `Histórico recente no WhatsApp 2:
${historyText || '(Início da conversa)'}

Nova mensagem do ${input.affiliateName}:
"${text}"

Responda em JSON estruturado.`;

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      intent: {
        type: Type.STRING,
        enum: ['train_approach', 'request_report', 'create_affiliate', 'general_chat']
      },
      reply: { type: Type.STRING },
      newTrainingRule: { type: Type.STRING, nullable: true },
      shouldSendReport: { type: Type.BOOLEAN },
      affiliateToCreate: {
        type: Type.OBJECT,
        nullable: true,
        properties: {
          readyToCreate: { type: Type.BOOLEAN },
          name: { type: Type.STRING },
          email: { type: Type.STRING },
          phoneWhatsapp: { type: Type.STRING, nullable: true },
          commissionPercent: { type: Type.NUMBER, nullable: true },
          code: { type: Type.STRING, nullable: true },
          niche: { type: Type.STRING, nullable: true },
          pixKey: { type: Type.STRING, nullable: true }
        },
        required: ['readyToCreate', 'name', 'email']
      }
    },
    required: ['intent', 'reply', 'shouldSendReport']
  };

  const models = [PROSPECTING_GEMINI_MODEL, PROSPECTING_FALLBACK_MODEL];
  for (const apiKey of apiKeys) {
    const ai = createGeminiClient(apiKey);
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema
          }
        });
        const raw = res.text?.trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        let affiliateToCreate: ProposedSubAffiliateData | null = null;
        if (
          parsed?.affiliateToCreate?.readyToCreate &&
          parsed.affiliateToCreate.name &&
          parsed.affiliateToCreate.email
        ) {
          affiliateToCreate = {
            readyToCreate: true,
            name: String(parsed.affiliateToCreate.name).trim(),
            email: String(parsed.affiliateToCreate.email).trim().toLowerCase(),
            phoneWhatsapp: parsed.affiliateToCreate.phoneWhatsapp
              ? String(parsed.affiliateToCreate.phoneWhatsapp).replace(/\D/g, '')
              : undefined,
            commissionPercent: clampSubAffiliateCommission(
              parsed.affiliateToCreate.commissionPercent ?? input.defaultCommissionPercent,
              input.defaultCommissionPercent
            ),
            code: parsed.affiliateToCreate.code ? String(parsed.affiliateToCreate.code).trim() : undefined,
            niche: parsed.affiliateToCreate.niche
              ? String(parsed.affiliateToCreate.niche).trim()
              : DEFAULT_BEAUTY_NICHE,
            pixKey: parsed.affiliateToCreate.pixKey ? String(parsed.affiliateToCreate.pixKey).trim() : undefined
          };
        }

        return {
          intent: parsed.intent || 'general_chat',
          reply: String(parsed.reply || '').trim() || buildCoachingRuleFallback(input).reply,
          newTrainingRule: parsed.newTrainingRule ? String(parsed.newTrainingRule).trim().slice(0, 240) : null,
          affiliateToCreate,
          shouldSendReport: Boolean(parsed.shouldSendReport),
          fromRuleFallback: false
        };
      } catch (err) {
        console.warn(`[MUSE_LUNA_COACHING_WARN:${model}]`, (err as Error)?.message || err);
      }
    }
  }

  return buildCoachingRuleFallback(input);
}

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export const PROSPECTING_GEMINI_MODEL = 'gemini-4-hydrogen';

export type ProspectAiStage = 'qualifying' | 'pitching' | 'hot_handoff' | 'not_interested';

export interface ProspectAiTurnInput {
  businessName: string;
  city?: string | null;
  neighborhood?: string | null;
  notes?: string | null;
  offerUrl: string;
  trialDays: number;
  salesPlaybookPrompt: string;
  history: Array<{ role: 'assistant' | 'user'; text: string }>;
  latestUserMessage: string;
}

export interface ProspectAiTurnDecision {
  reply: string;
  stage: ProspectAiStage;
  handoffToOwner: boolean;
  summaryForOwner: string;
  discoveredContactName: string | null;
  fromRuleFallback?: boolean;
}

export type ProspectAiGeneratorFn = (
  input: ProspectAiTurnInput
) => Promise<ProspectAiTurnDecision>;

let testAiGeneratorOverride: ProspectAiGeneratorFn | null = null;

/** Test hook so unit tests run deterministically without external Gemini API calls. */
export function setMasterProspectingAiGeneratorForTests(
  fn: ProspectAiGeneratorFn | null
): void {
  testAiGeneratorOverride = fn;
}

export function resolveServerGeminiApiKey(env: NodeJS.ProcessEnv = process.env): string {
  return String(
    env.GEMINI_API_KEY ||
      env.GOOGLE_GEMINI_API_KEY ||
      env.GOOGLE_AI_API_KEY ||
      env.GEMINI_PROSPECTING_API_KEY ||
      ''
  ).trim();
}

export function hasServerGeminiApiKey(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(resolveServerGeminiApiKey(env));
}

const OPT_OUT_PATTERNS = [
  'sair',
  'parar',
  'pare',
  'stop',
  'nao tenho interesse',
  'não tenho interesse',
  'sem interesse',
  'nao quero',
  'não quero',
  'me tira da lista',
  'tirar da lista',
  'remover da lista',
  'nao mande mais',
  'não mande mais',
  'para de mandar',
  'bloqueado'
];

function normalizeForRuleCheck(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isProspectOptOutText(raw: string): boolean {
  const norm = normalizeForRuleCheck(raw);
  if (!norm) return false;
  return OPT_OUT_PATTERNS.some((phrase) => {
    const cleanPhrase = normalizeForRuleCheck(phrase);
    return norm === cleanPhrase || norm.includes(cleanPhrase);
  });
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveServerGeminiApiKey();
  if (!apiKey) {
    const err: any = new Error(
      'Chave do Gemini não configurada no servidor. Em Settings > Secrets do AI Studio, cadastre como GOOGLE_GEMINI_API_KEY (ou GEMINI_API_KEY na Vercel).'
    );
    err.code = 'GEMINI_API_KEY_MISSING';
    err.statusCode = 503;
    throw err;
  }

  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

export function mapGeminiSdkError(err: any): {
  statusCode: number;
  code: string;
  userMessage: string;
} {
  const status = Number(err?.status || err?.statusCode || 0);
  const msg = String(err?.message || '');

  if (err?.code === 'GEMINI_API_KEY_MISSING') {
    return {
      statusCode: 503,
      code: 'GEMINI_API_KEY_MISSING',
      userMessage:
        'Chave do Gemini não configurada no servidor. Em Settings > Secrets do AI Studio, cadastre com o nome GOOGLE_GEMINI_API_KEY (na Vercel pode usar GEMINI_API_KEY ou GOOGLE_GEMINI_API_KEY).'
    };
  }
  if (status === 401 || status === 403 || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      statusCode: 502,
      code: 'GEMINI_AUTH_FAILED',
      userMessage:
        'Chave do Gemini recusada ou sem permissão (401/403). Verifique o segredo GOOGLE_GEMINI_API_KEY em Settings > Secrets.'
    };
  }
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      statusCode: 429,
      code: 'GEMINI_RATE_LIMITED',
      userMessage:
        'Limite de requisições do Gemini atingido no momento (429). A automação pausará esta conversa com segurança.'
    };
  }
  if (status === 404 || msg.includes('NOT_FOUND')) {
    return {
      statusCode: 502,
      code: 'GEMINI_MODEL_NOT_FOUND',
      userMessage: `Modelo Gemini (${PROSPECTING_GEMINI_MODEL}) indisponível na conta configurada.`
    };
  }
  return {
    statusCode: 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    userMessage: 'Falha momentânea ao consultar a IA do Gemini.'
  };
}

function buildSystemInstruction(input: ProspectAiTurnInput): string {
  const locationLabel = [input.neighborhood, input.city].filter(Boolean).join(', ') || 'cidade local';
  const contextNotes = input.notes ? `Observação da pesquisa: ${input.notes.slice(0, 220)}.` : '';

  return [
    'Você é um consultor comercial humano e objetivo da Doiseme Pro conversando via WhatsApp com donos/gestores de barbearias.',
    `Estabelecimento prospectado: "${input.businessName}" (${locationLabel}).`,
    contextNotes,
    `Oferta disponível: teste grátis de ${input.trialDays} dias no sistema completo (link online 24h de agendamento, bot de WhatsApp que agenda sozinho, lembrete automático de retorno de clientes sumidos e financeiro/comissões). Link de cadastro/teste: ${input.offerUrl}`,
    `Diretrizes de abordagem do gestor:\n${input.salesPlaybookPrompt}`,
    'Regras rígidas de WhatsApp:',
    '1. Responda sempre em português do Brasil, tom natural, próximo e respeitoso — NUNCA diga que é um robô ou IA, nem use jargão corporativo robótico.',
    '2. Mensagens CURTAS (no máximo 2 a 3 frases curtas, até ~320 caracteres) e apenas 1 pergunta direta por vez para manter o papo leve.',
    '3. Se estiver falando com um barbeiro/recepcionista e não com o dono, peça educadamente para encaminhar para o dono ou perguntar o melhor contato dele.',
    '4. Defina handoffToOwner = true IMEDIATAMENTE quando o dono demonstrar interesse real: pedir para testar, perguntar preço/como cadastrar, aceitar ver funcionando, enviar nome/dados para criar conta ou pedir atendimento humano.',
    '5. Quando handoffToOwner = true, responda confirmando que o especialista da equipe já vai chamar ele no WhatsApp agora mesmo para liberar o teste e ajudar a configurar tudo em poucos minutos (não precisa despejar tutorial longo).',
    '6. Quando o contato disser que não quer ou pedir para parar, defina stage = "not_interested" e handoffToOwner = false com despedida educada curta.',
    '7. Retorne APENAS JSON válido seguindo exatamente o schema.'
  ]
    .filter(Boolean)
    .join('\n');
}

export async function generateProspectSalesTurn(
  input: ProspectAiTurnInput
): Promise<ProspectAiTurnDecision> {
  if (isProspectOptOutText(input.latestUserMessage)) {
    return {
      reply: 'Combinado! Obrigado pela atenção e sucesso aí na barbearia. Qualquer coisa no futuro estamos à disposição.',
      stage: 'not_interested',
      handoffToOwner: false,
      summaryForOwner: 'Contato solicitou encerramento/sem interesse.',
      discoveredContactName: null,
      fromRuleFallback: true
    };
  }

  if (testAiGeneratorOverride) {
    return testAiGeneratorOverride(input);
  }

  const ai = getGeminiClient();
  const recentHistory = input.history.slice(-8);
  const transcriptLines = recentHistory.map((item) =>
    `${item.role === 'assistant' ? 'Consultor Doiseme' : 'Contato Barbearia'}: ${String(item.text || '').slice(0, 500)}`
  );
  transcriptLines.push(`Contato Barbearia: ${String(input.latestUserMessage || '').slice(0, 700)}`);

  const contents = [
    'Histórico recente da conversa (do mais antigo para o mais recente):',
    ...transcriptLines,
    '',
    'Gere a próxima resposta curta no WhatsApp e classifique o estágio comercial em JSON.'
  ].join('\n');

  const response = await ai.models.generateContent({
    model: PROSPECTING_GEMINI_MODEL,
    contents,
    config: {
      systemInstruction: buildSystemInstruction(input),
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: 'Mensagem curta e natural em português para enviar no WhatsApp.'
          },
          stage: {
            type: Type.STRING,
            description: 'Um entre: qualifying, pitching, hot_handoff, not_interested'
          },
          handoffToOwner: {
            type: Type.BOOLEAN,
            description: 'true quando o dono demonstrou interesse em testar/assinar/falar com humano e deve ser enviado ao Master.'
          },
          summaryForOwner: {
            type: Type.STRING,
            description: 'Resumo objetivo de 1-2 frases para o WhatsApp do Master com o contexto comercial.'
          },
          discoveredContactName: {
            type: Type.STRING,
            description: 'Primeiro nome do contato/dono se mencionado na conversa, ou string vazia.'
          }
        },
        required: ['reply', 'stage', 'handoffToOwner', 'summaryForOwner']
      }
    }
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    const err: any = new Error('Resposta vazia recebida do modelo Gemini.');
    err.code = 'GEMINI_EMPTY_RESPONSE';
    err.statusCode = 502;
    throw err;
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    const err: any = new Error('Falha ao interpretar JSON estruturado retornado pelo Gemini.');
    err.code = 'GEMINI_INVALID_JSON';
    err.statusCode = 502;
    throw err;
  }

  const rawStage = String(parsed.stage || '').trim();
  const stage: ProspectAiStage =
    rawStage === 'hot_handoff' ||
    rawStage === 'not_interested' ||
    rawStage === 'pitching'
      ? rawStage
      : 'qualifying';

  const handoffToOwner = Boolean(parsed.handoffToOwner) || stage === 'hot_handoff';
  const reply = String(parsed.reply || '')
    .trim()
    .slice(0, 1200);
  if (!reply) {
    const err: any = new Error('O modelo Gemini retornou resposta sem texto.');
    err.code = 'GEMINI_EMPTY_REPLY';
    err.statusCode = 502;
    throw err;
  }

  const rawSummary = String(parsed.summaryForOwner || '').trim().slice(0, 400);
  const rawName = String(parsed.discoveredContactName || '').trim().slice(0, 80);

  return {
    reply,
    stage: handoffToOwner ? 'hot_handoff' : stage,
    handoffToOwner,
    summaryForOwner: rawSummary || 'Lead em atendimento B2B.',
    discoveredContactName: rawName || null
  };
}

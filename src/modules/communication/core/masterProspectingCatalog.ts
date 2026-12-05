export type BeautyBusinessType =
  | 'salon'
  | 'aesthetics'
  | 'lash'
  | 'nails'
  | 'beauty_general';

export type CommercialPlanId = 'essencial' | 'profissional' | 'premium';
export type BillingCycle = 'monthly' | 'annual';
export type DecisionMakerStatus = 'unknown' | 'gatekeeper' | 'decision_maker';
export type ApproachSelectionMode = 'rotative' | 'random';

export interface FirstApproachVariation {
  index: 1 | 2 | 3 | 4 | 5;
  key: string;
  label: string;
  template: string;
  enabled: boolean;
}

export interface CommercialPlanSpec {
  id: CommercialPlanId;
  name: string;
  audience: string;
  monthlyPrice: number;
  annualPrice: number;
  maxProfessionalsLabel: string;
  verifiedFeatures: string[];
}

export const MAX_DISCOUNT_PERCENT = 30;
export const TARGET_CONVERSION_RATE_PCT = 25;
export const DEFAULT_RANDOM_INTERVAL_MIN_SECONDS = 30;
export const DEFAULT_RANDOM_INTERVAL_MAX_SECONDS = 90;
export const DEFAULT_RANDOM_INTERVAL_MIN_MINUTES = 1;
export const DEFAULT_RANDOM_INTERVAL_MAX_MINUTES = 5;

export const BEAUTY_BUSINESS_LABELS: Record<BeautyBusinessType, string> = {
  salon: 'Salão de beleza / cabeleireiros',
  aesthetics: 'Clínica / espaço de estética',
  lash: 'Lash designer / cílios',
  nails: 'Manicure / nail designer',
  beauty_general: 'Negócio de beleza'
};

export const DOISEME_COMMERCIAL_PLANS: Record<CommercialPlanId, CommercialPlanSpec> = {
  essencial: {
    id: 'essencial',
    name: 'Agenda Individual',
    audience: 'Profissional autônoma(o) que atende sozinha(o) (1 profissional)',
    monthlyPrice: 79.9,
    annualPrice: 958.8,
    maxProfessionalsLabel: '1 profissional',
    verifiedFeatures: [
      'Link exclusivo de agendamento online 24h (Instagram, Google e WhatsApp)',
      'Serviços "Sob Avaliação": bloqueia o tempo máximo de segurança na agenda (ex: luzes/mechas de 1h a 4h) até você avaliar e definir o tempo e valor exatos',
      'Agenda inteligente sem conflitos nem furos de horário + bloqueio de horários e folgas',
      'Histórico de visitas e atendimentos para saber quem precisa retornar',
      'Controle financeiro essencial do faturamento diário para 1 profissional'
    ]
  },
  profissional: {
    id: 'profissional',
    name: 'Plano Pro',
    audience: 'Espaços, estúdios e salões com até 4 profissionais',
    monthlyPrice: 119.9,
    annualPrice: 1438.8,
    maxProfessionalsLabel: 'Até 4 profissionais',
    verifiedFeatures: [
      'Agenda inteligente por profissional (até 4 profissionais) com link online 24h',
      'Serviços "Sob Avaliação" com reserva de tempo máximo e ajuste de tempo/valor após avaliação do cabelo ou procedimento',
      'Controle financeiro na palma da mão (caixa diário e despesas) + consulta rápida pelo WhatsApp',
      'Cálculo automático de comissões para a equipe',
      'Alertas de retorno de clientes para fidelizar e reduzir faltas e sumiços',
      'Ficha e histórico completo de atendimentos de cada cliente'
    ]
  },
  premium: {
    id: 'premium',
    name: 'Plano Completo',
    audience: 'Salões e clínicas de estética com equipe maior ou busca ativa por retorno',
    monthlyPrice: 139.9,
    annualPrice: 1678.8,
    maxProfessionalsLabel: 'Profissionais ilimitados',
    verifiedFeatures: [
      'Equipe e serviços ilimitados + agenda online 24h sem conflitos + Serviços "Sob Avaliação" com triagem e bloqueio de tempo máximo no WhatsApp',
      'Remarketing automático no WhatsApp para recuperar clientes inativos que sumiram',
      'Comandos de gestão pelo próprio WhatsApp (/agenda, /resultado e encaixe rápido) sem precisar abrir o computador',
      'Controle financeiro completo: receitas, despesas, comissões e lucro líquido',
      'Pacotes recorrentes de sessões, combos, loja/catálogo digital e campanhas para preencher horários fracos',
      'Implantação assistida + suporte prioritário no WhatsApp'
    ]
  }
};

export const DEFAULT_LUNA_APPROACH_VARIATIONS: FirstApproachVariation[] = [
  {
    index: 1,
    key: 'direct_cordial',
    label: 'Abordagem 1 — Direta e cordial',
    template:
      'Oi, tudo bem? Sou a Luna, assistente comercial virtual da Doiseme. Estou entrando em contato com alguns negócios de beleza da região e queria falar com quem cuida da parte de agenda e atendimento. Você consegue me indicar a pessoa responsável?',
    enabled: true
  },
  {
    index: 2,
    key: 'agenda_focus',
    label: 'Abordagem 2 — Foco em agenda',
    template:
      'Olá! Aqui é a Luna, assistente comercial virtual da Doiseme. Gostaria de apresentar uma solução para organizar agendamentos e facilitar o atendimento em negócios de beleza. Quem seria a melhor pessoa para conversar sobre isso por aí?',
    enabled: true
  },
  {
    index: 3,
    key: 'management_focus',
    label: 'Abordagem 3 — Foco em gestão',
    template:
      'Oi, tudo bem? Sou a Luna, da Doiseme. Ajudamos negócios de beleza a organizar a rotina de agendamentos e clientes. Você poderia me dizer quem é responsável pela gestão do espaço?',
    enabled: true
  },
  {
    index: 4,
    key: 'decision_maker_focus',
    label: 'Abordagem 4 — Foco no responsável',
    template:
      'Olá! Meu nome é Luna, sou assistente comercial virtual da Doiseme. Quero apresentar uma ferramenta voltada à rotina de salões e profissionais de beleza. Estou falando com o proprietário ou com quem cuida das decisões do negócio?',
    enabled: true
  },
  {
    index: 5,
    key: 'simple_conversational',
    label: 'Abordagem 5 — Simples e conversacional',
    template:
      'Oi! Sou a Luna, assistente comercial virtual da Doiseme. Queria conversar rapidinho com a pessoa responsável pela agenda e organização dos atendimentos. Você poderia me orientar sobre quem procurar?',
    enabled: true
  }
];

function stripAccentsLower(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function normalizeBusinessType(
  raw?: unknown,
  businessName?: string,
  notes?: string
): BeautyBusinessType {
  const val = stripAccentsLower(raw);
  if (val === 'salon' || val === 'beauty_salon' || val === 'salao' || val === 'hair') {
    return 'salon';
  }
  if (val === 'aesthetics' || val === 'estetica' || val === 'clinica') {
    return 'aesthetics';
  }
  if (val === 'lash' || val === 'lash_design' || val === 'cilios') {
    return 'lash';
  }
  if (val === 'nails' || val === 'nail' || val === 'manicure' || val === 'esmalteria') {
    return 'nails';
  }
  if (val === 'beauty_general' || val === 'beleza' || val === 'geral') {
    return 'beauty_general';
  }

  const hintText = stripAccentsLower(`${businessName || ''} ${notes || ''}`);
  if (/\b(lash|cilios|extensao de cilios|extensionista)\b/.test(hintText)) {
    return 'lash';
  }
  if (/\b(nail|unha|unhas|manicure|pedicure|esmalteria|alongamento de unhas)\b/.test(hintText)) {
    return 'nails';
  }
  if (/\b(estetica|clinica de estetica|harmonizacao|limpeza de pele|depilacao|biomedicina)\b/.test(hintText)) {
    return 'aesthetics';
  }
  if (/\b(salao|cabeleireir|hair|megahair|loiros|coloracao)\b/.test(hintText)) {
    return 'salon';
  }
  return 'beauty_general';
}

export function getNicheAdaptationDescriptor(businessType: BeautyBusinessType): {
  pluralLabel: string;
  focusLabel: string;
} {
  switch (businessType) {
    case 'salon':
      return {
        pluralLabel: 'salões de beleza com equipe e agenda de profissionais',
        focusLabel: 'organizar a agenda da equipe e os horários dos profissionais'
      };
    case 'aesthetics':
      return {
        pluralLabel: 'clínicas e espaços de estética',
        focusLabel: 'organizar horários e facilitar o atendimento'
      };
    case 'lash':
      return {
        pluralLabel: 'profissionais de extensão de cílios',
        focusLabel: 'organizar a agenda de cílios e acompanhar retornos'
      };
    case 'nails':
      return {
        pluralLabel: 'manicures e nail designers',
        focusLabel: 'organizar a agenda e a recorrência das clientes'
      };
    default:
      return {
        pluralLabel: 'negócios de beleza',
        focusLabel: 'organizar agendamentos e facilitar o atendimento'
      };
  }
}

export function renderApproachMessageForLead(
  template: string,
  lead: {
    businessName?: string | null;
    businessType?: BeautyBusinessType;
    city?: string | null;
    neighborhood?: string | null;
  }
): string {
  const businessType = lead.businessType || 'beauty_general';
  const descriptor = getNicheAdaptationDescriptor(businessType);
  const cityLabel = String(lead.city || '').trim() || 'sua região';
  const neighborhoodLabel = String(lead.neighborhood || '').trim() || cityLabel;
  const businessLabel = String(lead.businessName || '').trim() || 'seu espaço';

  let text = String(template || '').trim();

  // Gentle niche adaptation only when lead businessType is specifically known and template uses generic phrases
  if (businessType !== 'beauty_general') {
    if (text.includes('negócios de beleza')) {
      text = text.replace(/negócios de beleza/gi, descriptor.pluralLabel);
    } else if (text.includes('salões e profissionais de beleza')) {
      text = text.replace(/salões e profissionais de beleza/gi, descriptor.pluralLabel);
    } else if (businessType === 'lash' && text.includes('agenda e organização dos atendimentos')) {
      text = text.replace(
        /agenda e organização dos atendimentos/gi,
        'agenda de cílios e retornos das clientes'
      );
    } else if (businessType === 'nails' && text.includes('agenda e organização dos atendimentos')) {
      text = text.replace(
        /agenda e organização dos atendimentos/gi,
        'agenda e recorrência dos atendimentos'
      );
    } else if (businessType === 'aesthetics' && text.includes('agenda e organização dos atendimentos')) {
      text = text.replace(
        /agenda e organização dos atendimentos/gi,
        'horários e organização do atendimento'
      );
    } else if (businessType === 'salon' && text.includes('agenda e organização dos atendimentos')) {
      text = text.replace(
        /agenda e organização dos atendimentos/gi,
        'agenda da equipe e organização dos atendimentos'
      );
    }
  }

  return text
    .replace(/\{estabelecimento\}/gi, businessLabel)
    .replace(/\{negocio\}/gi, businessLabel)
    .replace(/\{barbearia\}/gi, businessLabel)
    .replace(/\{cidade\}/gi, cityLabel)
    .replace(/\{bairro\}/gi, neighborhoodLabel)
    .replace(/\{segmento\}/gi, BEAUTY_BUSINESS_LABELS[businessType])
    .replace(/\{foco_nicho\}/gi, descriptor.focusLabel)
    .trim()
    .slice(0, 1500);
}

export function formatBrlCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `R$ ${safe.toFixed(2).replace('.', ',')}`;
}

export interface ValidatedCommercialOffer {
  valid: true;
  reasonCode?: string;
  planId: CommercialPlanId;
  planName: string;
  billingCycle: BillingCycle;
  periodLabel: 'mês' | 'ano';
  regularPrice: number;
  discountPercent: number;
  finalPrice: number;
  conditionsSummary: string;
}

export function normalizePlanId(raw: unknown): CommercialPlanId | null {
  const s = stripAccentsLower(raw);
  if (!s) return null;
  if (s === 'essencial' || s === 'individual' || s === 'agenda individual') return 'essencial';
  if (s === 'profissional' || s === 'pro' || s === 'plano pro') return 'profissional';
  if (s === 'premium' || s === 'completo' || s === 'plano completo') return 'premium';
  return null;
}

export function normalizeBillingCycle(raw: unknown): BillingCycle | null {
  const s = stripAccentsLower(raw);
  if (!s || s === 'monthly' || s === 'mensal' || s === 'mes') return 'monthly';
  if (s === 'annual' || s === 'anual' || s === 'ano') return 'annual';
  return null;
}

export function validateCommercialOffer(params: {
  planId: unknown;
  billingCycle?: unknown;
  discountPercent?: unknown;
  maxDiscountPercent?: number;
}): ValidatedCommercialOffer | { valid: false; reasonCode: string; message: string } {
  const planId = normalizePlanId(params.planId);
  if (!planId) {
    return {
      valid: false,
      reasonCode: 'UNVERIFIED_PLAN_ID',
      message: 'Plano comercial não encontrado no catálogo autorizado da Doiseme.'
    };
  }

  const billingCycle = normalizeBillingCycle(params.billingCycle);
  if (!billingCycle) {
    return {
      valid: false,
      reasonCode: 'INVALID_BILLING_CYCLE',
      message: 'Periodicidade comercial inválida (use monthly ou annual).'
    };
  }

  const maxCap = Math.min(
    MAX_DISCOUNT_PERCENT,
    Math.max(0, Math.floor(Number(params.maxDiscountPercent ?? MAX_DISCOUNT_PERCENT)))
  );

  const rawDiscount =
    params.discountPercent === undefined || params.discountPercent === null || params.discountPercent === ''
      ? 0
      : Number(params.discountPercent);

  if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
    return {
      valid: false,
      reasonCode: 'INVALID_DISCOUNT_PERCENT',
      message: 'Percentual de desconto inválido.'
    };
  }

  const roundedDiscount = Math.round(rawDiscount * 100) / 100;
  if (roundedDiscount > maxCap) {
    return {
      valid: false,
      reasonCode: 'DISCOUNT_EXCEEDS_MAX_30',
      message: `Desconto de ${roundedDiscount}% excede o limite máximo autorizado de ${maxCap}%.`
    };
  }

  const spec = DOISEME_COMMERCIAL_PLANS[planId];
  const regularPrice = billingCycle === 'annual' ? spec.annualPrice : spec.monthlyPrice;
  const finalPrice = Math.round(regularPrice * (1 - roundedDiscount / 100) * 100) / 100;
  const periodLabel: 'mês' | 'ano' = billingCycle === 'annual' ? 'ano' : 'mês';
  const discountLabel = roundedDiscount > 0 ? `desconto de ${roundedDiscount}%` : 'sem desconto (valor integral)';
  const conditionsSummary = `${spec.name} (${billingCycle === 'annual' ? 'anual' : 'mensal'}): valor normal ${formatBrlCurrency(regularPrice)}/${periodLabel} · ${discountLabel} · valor final ${formatBrlCurrency(finalPrice)}/${periodLabel}`;

  return {
    valid: true,
    planId,
    planName: spec.name,
    billingCycle,
    periodLabel,
    regularPrice,
    discountPercent: roundedDiscount,
    finalPrice,
    conditionsSummary
  };
}

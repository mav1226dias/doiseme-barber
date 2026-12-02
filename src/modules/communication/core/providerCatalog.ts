import type { CommChannelRecord, CommChannelPublicView, CommProvider } from '../types.js';

export const EVOLUTION_RISK_ACK_VERSION = '2026-01-evolution-unofficial-v1';

export interface ProviderCatalogEntry {
  provider: CommProvider;
  label: string;
  classification: 'Conexão não oficial' | 'API oficial da Meta';
  hasConnectionLicenseFee: boolean;
  licenseFeeSummary: string;
  infrastructureAndOperationalCostsNotice: string;
  riskDisclaimer: string | null;
  secondaryNumberRecommendation: string | null;
  requiresRiskAcknowledgement: boolean;
  coexistenceNotice: string | null;
  requiresOfficialModuleAccess: boolean;
}

export const PROVIDER_CATALOG: Record<CommProvider, ProviderCatalogEntry> = {
  evolution: {
    provider: 'evolution',
    label: 'Evolution API',
    classification: 'Conexão não oficial',
    hasConnectionLicenseFee: false,
    licenseFeeSummary:
      'Sem mensalidade adicional de licença de conexão na plataforma.',
    infrastructureAndOperationalCostsNotice:
      'A ausência de mensalidade de licença não significa operação gratuita em todos os aspectos: podem existir custos próprios de infraestrutura, VPS, hospedagem, domínio/SSL e manutenção do servidor da Evolution API.',
    riskDisclaimer:
      'Conexão não oficial sujeita a desconexões inesperadas, restrições temporárias ou banimento temporário ou permanente do número pelo WhatsApp.',
    secondaryNumberRecommendation:
      'Recomenda-se fortemente utilizar um número secundário dedicado e nunca o número principal da empresa.',
    requiresRiskAcknowledgement: true,
    coexistenceNotice: null,
    requiresOfficialModuleAccess: false
  },
  meta_cloud: {
    provider: 'meta_cloud',
    label: 'WhatsApp Cloud API Oficial',
    classification: 'API oficial da Meta',
    hasConnectionLicenseFee: true,
    licenseFeeSummary:
      'Módulo oficial sujeito à mensalidade própria da plataforma (quando comercializado) e às tarifas de mensagens da Meta cobradas separadamente.',
    infrastructureAndOperationalCostsNotice:
      'Integração oficial via WhatsApp Cloud API (configuração administrativa de Phone Number ID, WABA ID e token criptografado). Não há cobrança ativa da plataforma nem tabela de tarifas Meta cadastrada nesta etapa; o fluxo OAuth / Embedded Signup segue pendente para etapa futura.',
    riskDisclaimer: null,
    secondaryNumberRecommendation: null,
    requiresRiskAcknowledgement: false,
    coexistenceNotice:
      'A coexistência com o aplicativo WhatsApp Business depende da elegibilidade da conta, do número e do fluxo oficial configurado junto à Meta; não é garantida para todos os números.',
    requiresOfficialModuleAccess: true
  }
};

export interface UserFriendlyError {
  code: string;
  message: string;
}

const ERROR_DICTIONARY: Record<string, string> = {
  COMM_MIGRATION_REQUIRED:
    'As tabelas da Central de Comunicação ainda não foram criadas no Supabase. Execute o script supabase_communication_migration.sql no SQL Editor.',
  COMM_ENCRYPTION_KEY_MISSING:
    'Chave de criptografia (COMM_ENCRYPTION_KEY) não configurada no servidor.',
  CHANNEL_PHONE_CONFLICT:
    'Este número já está conectado ou em conexão em outro canal/modalidade. Cada número pode operar em apenas um adaptador por vez.',
  EVOLUTION_RISK_ACK_REQUIRED:
    'É obrigatório ler e aceitar explicitamente o aviso de risco da conexão não oficial antes de iniciar a conexão.',
  OFFICIAL_MODULE_NOT_ENABLED:
    'O módulo oficial do WhatsApp Cloud API não está habilitado para esta organização.',
  SEND_NOT_ENABLED_IN_FOUNDATION:
    'O envio real de mensagens ainda não está habilitado nesta etapa de fundação.',
  PROVIDER_NOT_CONFIGURED:
    'As credenciais ou variáveis de ambiente necessárias para este provedor ainda não foram configuradas no servidor.',
  HUMAN_TAKEOVER_ACTIVE:
    'Automação bloqueada: um atendente humano está com esta conversa ativa.',
  CONTACT_OPTED_OUT:
    'Envio bloqueado: o contato solicitou opt-out ou está na lista de supressão.',
  META_OUTSIDE_24H_WINDOW:
    'Envio de texto livre bloqueado pela regra da janela de 24 horas da Meta. Envie um template aprovado ou aguarde nova mensagem do cliente.',
  CONTACT_CONSENT_REQUIRED:
    'Envio de template bloqueado: é obrigatório que o contato possua consentimento (opt-in) explícito registrado com origem e data.',
  CHANNEL_META_PHONE_ID_CONFLICT:
    'Este Phone Number ID da Meta já está vinculado a outro canal.',
  META_NUMBER_NOT_READY:
    'O número foi localizado na Meta, mas ainda não está em estado CONNECTED/verificado para envio.',
  META_TEMPLATE_NOT_APPROVED:
    'O template e idioma informados não foram encontrados com status APPROVED nesta conta WABA.',
  META_TEMPLATE_CATEGORY_MISMATCH:
    'A categoria informada na requisição diverge da categoria real aprovada pela Meta para este template.',
  META_TEMPLATE_PARAMETERS_MISMATCH:
    'Os parâmetros enviados não correspondem à quantidade ou nomes exigidos pelo template aprovado.',
  META_TEMPLATE_UNSUPPORTED_COMPONENTS:
    'Este template exige parâmetros dinâmicos de cabeçalho ou botão ainda não suportados no envio manual simplificado.'
};

export function formatUserFriendlyCommError(code: string, fallbackMessage?: string): UserFriendlyError {
  const cleanCode = String(code || 'COMM_UNKNOWN_ERROR').trim();
  return {
    code: cleanCode,
    message: ERROR_DICTIONARY[cleanCode] || fallbackMessage || 'Ocorreu um erro na Central de Comunicação.'
  };
}

/**
 * Normalizes Brazilian and international phone numbers to E.164 digits only (no leading '+').
 * Returns empty string if input has fewer than 10 digits or more than 15 digits.
 */
export function normalizePhoneE164(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  if (digits.length >= 12 && digits.length <= 15) {
    return digits;
  }
  return '';
}

export function toPublicChannelView(channel: CommChannelRecord): CommChannelPublicView {
  return {
    id: channel.id,
    organization_id: channel.organization_id,
    provider: channel.provider,
    display_name: channel.display_name,
    phone_e164: channel.phone_e164,
    status: channel.status,
    last_error_code: channel.last_error_code,
    last_error_message: channel.last_error_message,
    last_checked_at: channel.last_checked_at,
    external_instance_id: channel.external_instance_id,
    meta_waba_id: channel.meta_waba_id,
    meta_phone_number_id: channel.meta_phone_number_id,
    coexistence_eligible: channel.coexistence_eligible,
    has_credentials: Boolean(channel.credentials_encrypted),
    has_webhook_secret: Boolean(channel.webhook_secret_hash),
    risk_ack_accepted_at: channel.risk_ack_accepted_at,
    risk_ack_version: channel.risk_ack_version,
    created_at: channel.created_at,
    updated_at: channel.updated_at
  };
}

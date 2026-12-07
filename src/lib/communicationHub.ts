import axios from 'axios';
import api from './api';

export type CommProvider = 'evolution' | 'meta_cloud';

export type CommChannelStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'suspended';

export type CommOfficialModuleStatus = 'disabled' | 'enabled' | 'suspended';

export interface CommPermissions {
  role: 'master' | 'admin' | 'barber';
  canViewOverview: boolean;
  canManageSettings: boolean;
  canManageChannels: boolean;
  canAcceptRiskNotice: boolean;
  canManageContacts: boolean;
  canManageConsentAndOptOut: boolean;
  canViewConversations: boolean;
  canHandleHumanTakeover: boolean;
  canViewEvents: boolean;
  canViewAuditLogs: boolean;
  canManageOfficialModuleAccess: boolean;
}

export interface CommSettings {
  organization_id: string;
  timezone: string;
  quiet_hours_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  max_automated_messages_per_contact_per_day: number;
  human_takeover_default_pause_minutes: number;
  allow_staff_takeover: boolean;
  auto_resume_bot_after_pause: boolean;
  official_module_enabled: boolean;
  official_module_status: CommOfficialModuleStatus;
  official_module_updated_by: string | null;
  official_module_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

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

export interface ProviderOverviewItem {
  provider: CommProvider;
  catalog: ProviderCatalogEntry;
  adapterConfigured: boolean;
  missingRequirements: string[];
  accessEnabled: boolean;
  officialModuleStatus?: CommOfficialModuleStatus;
}

export interface StorageBackendStatus {
  mode: 'supabase' | 'local_dev';
  isProductionOrVercel: boolean;
  hasServiceRoleKey: boolean;
  tables: Array<{ table: string; ready: boolean; error?: string }>;
}

export interface CommChannelPublicView {
  id: string;
  organization_id: string;
  provider: CommProvider;
  display_name: string;
  phone_e164: string | null;
  status: CommChannelStatus;
  last_error_code: string | null;
  last_error_message: string | null;
  last_checked_at: string | null;
  external_instance_id: string | null;
  meta_waba_id: string | null;
  meta_phone_number_id: string | null;
  coexistence_eligible: boolean | null;
  has_credentials: boolean;
  has_webhook_secret: boolean;
  risk_ack_accepted_at: string | null;
  risk_ack_version: string | null;
  created_at: string;
  updated_at: string;
}

export interface EvolutionTermsAcceptanceStatus {
  accepted: boolean;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  acceptedByEmail: string | null;
  acceptedByRole: string | null;
  version: string;
}

export interface CommunicationOverview {
  organizationId: string;
  permissions: CommPermissions;
  settings: CommSettings;
  encryptionKeyConfigured: boolean;
  storage: StorageBackendStatus;
  providers: ProviderOverviewItem[];
  channels: CommChannelPublicView[];
  evolutionTermsAcceptance?: EvolutionTermsAcceptanceStatus;
  foundationNotice: string;
}

export interface ProviderActionResult {
  ok: boolean;
  code: string;
  userMessage: string;
  status?: CommChannelStatus;
  details?: Record<string, unknown>;
}

export interface CommApiError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface CreateEvolutionChannelPayload {
  provider: 'evolution';
  display_name: string;
  phone?: string | null;
  external_instance_id?: string | null;
}

export interface CreateMetaCloudChannelPayload {
  provider: 'meta_cloud';
  display_name: string;
  phone?: string | null;
  meta_waba_id?: string | null;
  meta_phone_number_id?: string | null;
  credentials_json?: { accessToken: string } | null;
}

export interface ConfigureMetaChannelPayload {
  meta_waba_id?: string | null;
  meta_phone_number_id?: string | null;
  phone?: string | null;
  access_token?: string | null;
}

export interface MetaApprovedTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  bodyText: string;
  bodyParameterCount: number;
}

export interface ListMetaTemplatesResponse {
  ok: boolean;
  code: string;
  userMessage: string;
  templates: MetaApprovedTemplate[];
}

export interface SendManualTemplatePayload {
  to_phone: string;
  template_name: string;
  language_code: string;
  template_category?: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
  body_parameters?: string[];
  idempotency_key?: string | null;
}

export type CreateChannelPayload = CreateEvolutionChannelPayload | CreateMetaCloudChannelPayload;

export type ChannelDisplayState =
  | 'no_channel'
  | 'connected'
  | 'connecting'
  | 'disconnected'
  | 'configuration_pending'
  | 'suspended'
  | 'error';

export interface ProviderTabUiSummary {
  state: ChannelDisplayState;
  label: string;
  description: string;
  missingRequirements: string[];
  hasStoragePending: boolean;
}

export interface EphemeralEvolutionConnectState {
  qrDataUrl: string | null;
  pairingCode: string | null;
  webhookConfigured: boolean;
  webhookNotice: string | null;
  receivedAt: string;
  expiresAt: number;
}

export interface EvolutionDiagnosticCheckItem {
  key: string;
  label: string;
  status: 'ok' | 'warning' | 'error';
  message: string;
  code?: string;
}

export interface EvolutionChannelDiagnostics {
  channelId: string;
  provider: 'evolution';
  checkedAt: string;
  overallStatus: 'healthy' | 'degraded' | 'error';
  instanceName: string | null;
  channelStatus: CommChannelStatus;
  liveState: string | null;
  webhookReady: boolean;
  checks: EvolutionDiagnosticCheckItem[];
  recommendedAction: string | null;
}

export interface SendManualTextPayload {
  to_phone: string;
  body: string;
  idempotency_key?: string | null;
}

export interface SendManualTextResponse {
  result: ProviderActionResult;
  message: {
    id: string;
    conversation_id: string;
    status: string;
    external_message_id: string | null;
    error_code: string | null;
    error_message: string | null;
    created_at: string;
  };
  conversation: {
    id: string;
    control_state: string;
    last_message_at: string | null;
  };
}

export type CommSourceProduct = 'appointments' | 'delivery' | 'store' | 'manual' | 'inbound';
export type CommOptInStatus = 'unknown' | 'opted_in' | 'opted_out';
export type CommControlState = 'BOT_ACTIVE' | 'HUMAN_ACTIVE' | 'CLOSED';
export type CommMessageDirection = 'inbound' | 'outbound';
export type CommMessageStatus =
  | 'received'
  | 'queued'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'blocked';

export interface CommContact {
  id: string;
  organization_id: string;
  phone_e164: string;
  name: string;
  email: string | null;
  client_id: string | null;
  source_product: CommSourceProduct;
  opt_in_status: CommOptInStatus;
  consent_source: string | null;
  consent_at: string | null;
  opted_out_at: string | null;
  opt_out_reason: string | null;
  suppressed: boolean;
  suppressed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommSuppression {
  id: string;
  organization_id: string;
  phone_e164: string;
  reason: string;
  source: string;
  created_by_user_id: string | null;
  created_at: string;
}

export interface CommConversation {
  id: string;
  organization_id: string;
  channel_id: string;
  contact_id: string;
  control_state: CommControlState;
  assigned_user_id: string | null;
  human_paused_until: string | null;
  takeover_reason: string | null;
  source_product: CommSourceProduct;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  last_message_at: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
}

export interface CommMessage {
  id: string;
  organization_id: string;
  conversation_id: string;
  channel_id: string;
  contact_id: string;
  provider: CommProvider;
  external_message_id: string | null;
  direction: CommMessageDirection;
  message_type: string;
  body: string;
  template_name: string | null;
  template_category: string | null;
  status: CommMessageStatus;
  error_code: string | null;
  error_message: string | null;
  actor_type: 'contact' | 'human' | 'automation' | 'system';
  actor_user_id: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommEvent {
  id: string;
  organization_id: string;
  event_key: string;
  direction: 'inbound' | 'outbound' | 'internal';
  source: string;
  provider: CommProvider | null;
  event_type: string;
  status: 'pending' | 'processing' | 'processed' | 'failed' | 'cancelled';
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommAuditLog {
  id: string;
  organization_id: string;
  actor_user_id: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  status: 'success' | 'denied' | 'failed';
  details_json: Record<string, unknown>;
  created_at: string;
}

export interface AutomationEligibility {
  allowed: boolean;
  reasonCode: string | null;
  reasonMessage: string | null;
}

export interface UpdateCommSettingsPayload {
  timezone?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  max_automated_messages_per_contact_per_day?: number;
  human_takeover_default_pause_minutes?: number;
  allow_staff_takeover?: boolean;
  auto_resume_bot_after_pause?: boolean;
}

export type InternalBotRole = 'manager' | 'staff';

export interface InternalBotAuthorizedNumber {
  id: string;
  name: string;
  phoneE164: string;
  role: InternalBotRole;
  active: boolean;
  createdAt: string;
}

export interface BotInternalAccessConfig {
  enabled: boolean;
  allowSelfChatSlashCommands: boolean;
  authorizedNumbers: InternalBotAuthorizedNumber[];
  updatedAt: string;
}

export interface UpsertCommContactPayload {
  phone: string;
  name?: string;
  email?: string | null;
  source_product?: CommSourceProduct;
}

export interface MasterOfficialAccessOrgItem {
  organization_id: string;
  official_module_enabled: boolean;
  official_module_status: CommOfficialModuleStatus;
  official_module_updated_by: string | null;
  official_module_updated_at: string | null;
}

export interface MasterOfficialAccessOverview {
  organizations: MasterOfficialAccessOrgItem[];
  encryptionKeyConfigured: boolean;
  storage: StorageBackendStatus;
}

const SAFE_QR_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Validates that a backend-returned QR code is strictly a safe inline raster image data URL.
 * Rejects scripts, HTML, external URLs, or malformed values. Never fabricates a QR code.
 */
export function extractSafeQrDataUrl(
  result: ProviderActionResult | null | undefined
): string | null {
  const raw = result?.details?.qrBase64;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500_000) return null;
  if (!SAFE_QR_DATA_URL_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function extractPairingCodeFromResult(
  result: ProviderActionResult | null | undefined
): string | null {
  const raw = result?.details?.pairingCode;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed && trimmed.length <= 64 ? trimmed : null;
}

export function extractWebhookNoticeFromResult(
  result: ProviderActionResult | null | undefined
): string | null {
  const raw = result?.details?.webhookNotice;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export const DEFAULT_QR_TTL_MS = 55_000;

/**
 * Extracts bounded QR TTL in milliseconds from backend connect details.
 * Defaults to 55s (safe Baileys/Evolution QR lifecycle window) so expired QRs are never shown as valid.
 */
export function extractQrTtlMsFromResult(
  result: ProviderActionResult | null | undefined
): number {
  const rawSeconds = Number(result?.details?.qrTtlSeconds);
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
    return DEFAULT_QR_TTL_MS;
  }
  const clampedSeconds = Math.min(120, Math.max(15, Math.floor(rawSeconds)));
  return clampedSeconds * 1000;
}

/**
 * Extracts a clean, user-readable error structure from Axios/backend error responses
 * without ever fabricating codes or leaking raw stack traces.
 */
export function extractCommApiError(err: unknown, fallbackMessage: string): CommApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? 0;
    const data = err.response?.data as Record<string, unknown> | undefined;
    const nestedResult =
      data?.result && typeof data.result === 'object'
        ? (data.result as Record<string, unknown>)
        : undefined;
    const message =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : typeof data?.userMessage === 'string' && data.userMessage.trim()
          ? data.userMessage.trim()
          : typeof nestedResult?.userMessage === 'string' && nestedResult.userMessage.trim()
            ? nestedResult.userMessage.trim()
            : status === 0
              ? 'Não foi possível comunicar com o servidor. Verifique sua conexão e tente novamente.'
              : fallbackMessage;
    const code =
      typeof data?.code === 'string' && data.code.trim()
        ? data.code.trim()
        : typeof nestedResult?.code === 'string' && nestedResult.code.trim()
          ? nestedResult.code.trim()
          : status === 401
            ? 'COMM_AUTH_REQUIRED'
            : status === 403
              ? 'COMM_PERMISSION_DENIED'
              : status === 0
                ? 'NETWORK_ERROR'
                : 'COMM_REQUEST_FAILED';
    const details =
      data?.details && typeof data.details === 'object'
        ? (data.details as Record<string, unknown>)
        : nestedResult?.details && typeof nestedResult.details === 'object'
          ? (nestedResult.details as Record<string, unknown>)
          : undefined;
    return { status, code, message, details };
  }

  if (err instanceof Error && err.message.trim()) {
    const customCode =
      'code' in err && typeof (err as { code?: unknown }).code === 'string' && (err as { code: string }).code.trim()
        ? (err as { code: string }).code.trim()
        : 'CLIENT_ERROR';
    const customStatus =
      'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 0;
    return { status: customStatus, code: customCode, message: err.message.trim() };
  }

  return { status: 0, code: 'COMM_UNKNOWN_ERROR', message: fallbackMessage };
}

function createInvalidResponseError(message: string, code = 'COMM_INVALID_API_RESPONSE'): Error & { code: string; status: number } {
  const err = new Error(message) as Error & { code: string; status: number };
  err.code = code;
  err.status = 502;
  return err;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function assertPlainObjectResponse(data: unknown, contextLabel: string): Record<string, unknown> {
  if (!isPlainObject(data)) {
    throw createInvalidResponseError(
      `Resposta inesperada recebida do servidor ao ${contextLabel}. Atualize a página ou tente novamente.`
    );
  }
  return data;
}

export function assertArrayField<T>(data: unknown, field: string, contextLabel: string): T[] {
  const obj = assertPlainObjectResponse(data, contextLabel);
  if (!Array.isArray(obj[field])) {
    throw createInvalidResponseError(
      `Formato inválido na lista retornada ao ${contextLabel}. Atualize a página ou tente novamente.`
    );
  }
  return obj[field] as T[];
}

export function assertObjectField<T>(data: unknown, field: string, contextLabel: string): T {
  const obj = assertPlainObjectResponse(data, contextLabel);
  if (!isPlainObject(obj[field])) {
    throw createInvalidResponseError(
      `Dados incompletos retornados pelo servidor ao ${contextLabel}. Tente novamente.`
    );
  }
  return obj[field] as T;
}

/**
 * Type guard validating that an API response actually matches CommunicationOverview
 * (preventing runtime crashes if a proxy, stale server, or HTML fallback returns HTTP 200).
 */
export function isValidCommunicationOverview(data: unknown): data is CommunicationOverview {
  if (!isPlainObject(data)) {
    return false;
  }
  if (typeof data.organizationId !== 'string' || !data.organizationId.trim()) return false;
  if (typeof data.encryptionKeyConfigured !== 'boolean') return false;
  if (!Array.isArray(data.providers)) return false;
  if (!data.providers.every((item) => isPlainObject(item) && typeof item.provider === 'string')) {
    return false;
  }
  if (!Array.isArray(data.channels)) return false;
  if (!data.channels.every((ch) => isPlainObject(ch) && typeof ch.id === 'string' && typeof ch.provider === 'string')) {
    return false;
  }
  if (!isPlainObject(data.permissions)) {
    return false;
  }
  if (!isPlainObject(data.settings)) {
    return false;
  }
  if (!isPlainObject(data.storage)) {
    return false;
  }
  if (!Array.isArray(data.storage.tables)) return false;
  return true;
}

export function assertValidCommunicationOverview(data: unknown): CommunicationOverview {
  if (!isValidCommunicationOverview(data)) {
    throw createInvalidResponseError(
      'Resposta inesperada recebida do servidor ao carregar a Central de Comunicação. Atualize a página ou tente novamente.',
      'COMM_INVALID_OVERVIEW_RESPONSE'
    );
  }
  return data;
}

/**
 * Computes the honest visual state for a single existing channel.
 * Explicitly distinguishes an existing channel in "disconnected" state from "no_channel"
 * and surfaces real backend errors or pending configuration.
 */
export function resolveChannelDisplayState(
  channel: CommChannelPublicView,
  providerInfo?: ProviderOverviewItem | null
): { state: Exclude<ChannelDisplayState, 'no_channel'>; label: string } {
  if (channel.status === 'connected') {
    return { state: 'connected', label: 'Conectado' };
  }
  if (channel.status === 'connecting') {
    return { state: 'connecting', label: 'Aguardando leitura do QR Code' };
  }
  if (channel.status === 'suspended') {
    return { state: 'suspended', label: 'Suspenso' };
  }
  if (channel.status === 'error') {
    return { state: 'error', label: 'Erro retornado pelo backend' };
  }
  if (
    channel.last_error_code &&
    channel.last_error_code !== 'ADAPTER_INTEGRATION_PENDING' &&
    channel.last_error_code !== 'META_CONFIG_INCOMPLETE' &&
    channel.last_error_code !== 'META_NOT_CONFIGURED' &&
    channel.last_error_code !== 'LOCAL_STATE_DISCONNECTED'
  ) {
    return { state: 'error', label: 'Erro retornado pelo backend' };
  }
  if (channel.provider === 'meta_cloud' && !channel.meta_phone_number_id) {
    return { state: 'configuration_pending', label: 'Desconectado · Phone Number ID pendente' };
  }
  if (providerInfo && (!providerInfo.accessEnabled || !providerInfo.adapterConfigured)) {
    return { state: 'configuration_pending', label: 'Desconectado · Configuração pendente' };
  }
  return { state: 'disconnected', label: 'Desconectado' };
}

/**
 * Computes the honest summary state for a provider tab ("Evolution API" or "WhatsApp Oficial").
 * Never presents a missing channel ("no_channel") as if it were an existing disconnected channel.
 */
export function resolveProviderTabSummary(params: {
  provider: CommProvider;
  providerInfo: ProviderOverviewItem | null;
  channels: CommChannelPublicView[];
  storage?: StorageBackendStatus | null;
}): ProviderTabUiSummary {
  const { provider, providerInfo, channels, storage } = params;
  const safeChannels = Array.isArray(channels) ? channels : [];
  const providerChannels = safeChannels.filter((ch) => ch.provider === provider);
  const missingRequirements = Array.isArray(providerInfo?.missingRequirements)
    ? providerInfo.missingRequirements
    : [];
  const storageTables = Array.isArray(storage?.tables) ? storage.tables : [];
  const pendingTables = storageTables.filter((t) => !t.ready);
  const hasStoragePending = pendingTables.length > 0;

  if (providerChannels.some((ch) => ch.status === 'connected')) {
    return {
      state: 'connected',
      label: 'Conectado',
      description: 'Há pelo menos um canal confirmado como conectado pelo backend.',
      missingRequirements,
      hasStoragePending
    };
  }

  if (providerChannels.some((ch) => ch.status === 'connecting')) {
    return {
      state: 'connecting',
      label: 'Conectando',
      description: 'Existe um canal em processo de conexão reportado pelo backend.',
      missingRequirements,
      hasStoragePending
    };
  }

  if (providerChannels.some((ch) => ch.status === 'error')) {
    return {
      state: 'error',
      label: 'Erro',
      description: 'O backend reportou erro em um ou mais canais desta modalidade.',
      missingRequirements,
      hasStoragePending
    };
  }

  if (provider === 'meta_cloud' && providerInfo && !providerInfo.accessEnabled) {
    return {
      state: 'configuration_pending',
      label: 'Configuração pendente',
      description:
        'O módulo WhatsApp Oficial ainda não está habilitado para esta organização pelo administrador da plataforma.',
      missingRequirements,
      hasStoragePending
    };
  }

  if (providerChannels.length === 0) {
    if (hasStoragePending || (providerInfo && !providerInfo.adapterConfigured)) {
      return {
        state: 'configuration_pending',
        label: 'Configuração pendente',
        description:
          'Nenhum canal cadastrado nesta modalidade e há requisitos externos ou de banco pendentes no servidor.',
        missingRequirements,
        hasStoragePending
      };
    }
    return {
      state: 'no_channel',
      label: 'Nenhum canal cadastrado',
      description: 'Nenhum canal foi cadastrado para esta modalidade até o momento.',
      missingRequirements,
      hasStoragePending
    };
  }

  // At least one channel exists for this provider, none connected/connecting/error
  if (hasStoragePending || (providerInfo && !providerInfo.adapterConfigured)) {
    return {
      state: 'configuration_pending',
      label: 'Configuração pendente',
      description:
        'Canal cadastrado em estado desconectado; há configurações externas pendentes no servidor.',
      missingRequirements,
      hasStoragePending
    };
  }

  return {
    state: 'disconnected',
    label: 'Desconectado',
    description: 'Canal cadastrado no sistema, atualmente desconectado.',
    missingRequirements,
    hasStoragePending
  };
}

/**
 * Checks strictly against backend-returned settings and permissions whether creating
 * an official Meta Cloud channel is authorized. Frontend never bypasses backend enforcement.
 */
export function canCreateOfficialMetaChannel(
  overview: Pick<CommunicationOverview, 'settings' | 'permissions'> | null
): boolean {
  if (!overview) return false;
  return (
    overview.settings.official_module_enabled === true &&
    overview.settings.official_module_status === 'enabled' &&
    overview.permissions.canManageChannels === true
  );
}

/**
 * Formats an E.164 digits string (e.g. 5511999998888) for readable display.
 */
export function formatPhoneDisplay(phoneE164: string | null | undefined): string {
  const digits = String(phoneE164 || '').replace(/\D/g, '');
  if (!digits) return 'Não informado';
  if (digits.startsWith('55') && digits.length === 13) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.startsWith('55') && digits.length === 12) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return `+${digits}`;
}

export function formatDateTimePtBr(iso: string | null | undefined): string {
  if (!iso) return 'Nunca verificado';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Data inválida';
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function getProviderShortLabel(provider: CommProvider): string {
  return provider === 'evolution' ? 'WhatsApp (Evolution API)' : 'WhatsApp Oficial (Meta)';
}

/**
 * Thin API client strictly consuming Stage 1 backend endpoints.
 * NEVER sends organization_id — the backend derives the tenant strictly from the verified session.
 */
export const communicationApi = {
  async fetchOverview(): Promise<CommunicationOverview> {
    const { data } = await api.get<unknown>('/comm/overview');
    return assertValidCommunicationOverview(data);
  },

  async fetchShopName(): Promise<string> {
    const { data } = await api.get<{ name?: string }>('/admin/shop-info');
    return isPlainObject(data) && typeof data.name === 'string' ? data.name.trim() : '';
  },

  async createChannel(payload: CreateChannelPayload): Promise<CommChannelPublicView> {
    const { data } = await api.post<unknown>('/comm/channels', payload);
    return assertObjectField<CommChannelPublicView>(data, 'channel', 'cadastrar canal');
  },

  async getEvolutionTermsAcceptance(): Promise<EvolutionTermsAcceptanceStatus> {
    const { data } = await api.get<unknown>('/comm/evolution/terms-acceptance');
    return assertObjectField<EvolutionTermsAcceptanceStatus>(
      data,
      'terms',
      'consultar aceite dos termos de uso'
    );
  },

  async acceptEvolutionTerms(): Promise<EvolutionTermsAcceptanceStatus> {
    const { data } = await api.post<unknown>('/comm/evolution/terms-acceptance', {
      accepted: true
    });
    return assertObjectField<EvolutionTermsAcceptanceStatus>(
      data,
      'terms',
      'registrar aceite dos termos de uso'
    );
  },

  async acceptEvolutionRisk(channelId: string): Promise<CommChannelPublicView> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/accept-risk`,
      { accepted: true }
    );
    return assertObjectField<CommChannelPublicView>(data, 'channel', 'registrar aceite de risco');
  },

  async initiateConnection(
    channelId: string
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/connect`,
      {}
    );
    return {
      result: assertObjectField<ProviderActionResult>(data, 'result', 'iniciar conexão'),
      channel: assertObjectField<CommChannelPublicView>(data, 'channel', 'iniciar conexão')
    };
  },

  async reconnectChannel(
    channelId: string
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/reconnect`,
      {}
    );
    return {
      result: assertObjectField<ProviderActionResult>(data, 'result', 'reconectar canal'),
      channel: assertObjectField<CommChannelPublicView>(data, 'channel', 'reconectar canal')
    };
  },

  async diagnoseChannel(channelId: string): Promise<EvolutionChannelDiagnostics> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/diagnose`,
      {}
    );
    const diagnostics = assertObjectField<EvolutionChannelDiagnostics>(
      data,
      'diagnostics',
      'diagnosticar canal'
    );
    if (!Array.isArray(diagnostics.checks)) {
      throw createInvalidResponseError(
        'Diagnóstico retornado em formato inválido pelo servidor. Tente novamente.'
      );
    }
    return diagnostics;
  },

  async checkStatus(
    channelId: string
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { data } = await api.get<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/status`
    );
    return {
      result: assertObjectField<ProviderActionResult>(data, 'result', 'consultar status'),
      channel: assertObjectField<CommChannelPublicView>(data, 'channel', 'consultar status')
    };
  },

  async disconnectChannel(
    channelId: string
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/disconnect`,
      {}
    );
    return {
      result: assertObjectField<ProviderActionResult>(data, 'result', 'desconectar canal'),
      channel: assertObjectField<CommChannelPublicView>(data, 'channel', 'desconectar canal')
    };
  },

  async deleteChannel(
    channelId: string
  ): Promise<{ deleted: boolean; remoteResult?: ProviderActionResult }> {
    const { data } = await api.delete<unknown>(`/comm/channels/${encodeURIComponent(channelId)}`);
    const obj = assertPlainObjectResponse(data, 'remover canal');
    if (typeof obj.deleted !== 'boolean') {
      throw createInvalidResponseError('Resposta inesperada ao remover canal.');
    }
    return {
      deleted: obj.deleted,
      ...(isPlainObject(obj.remoteResult)
        ? { remoteResult: obj.remoteResult as unknown as ProviderActionResult }
        : {})
    };
  },

  async sendManualText(
    channelId: string,
    payload: SendManualTextPayload
  ): Promise<SendManualTextResponse> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/send-text`,
      payload
    );
    assertObjectField<ProviderActionResult>(data, 'result', 'enviar mensagem');
    assertObjectField(data, 'message', 'enviar mensagem');
    assertObjectField(data, 'conversation', 'enviar mensagem');
    return data as SendManualTextResponse;
  },

  async configureMetaChannel(
    channelId: string,
    payload: ConfigureMetaChannelPayload
  ): Promise<CommChannelPublicView> {
    const { data } = await api.patch<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/meta-config`,
      payload
    );
    return assertObjectField<CommChannelPublicView>(data, 'channel', 'configurar canal oficial');
  },

  async listMetaTemplates(channelId: string): Promise<ListMetaTemplatesResponse> {
    const { data } = await api.get<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/templates`
    );
    const obj = assertPlainObjectResponse(data, 'listar templates');
    if (typeof obj.ok !== 'boolean' || !Array.isArray(obj.templates)) {
      throw createInvalidResponseError('Resposta inválida ao listar templates aprovados.');
    }
    return data as ListMetaTemplatesResponse;
  },

  async sendManualTemplate(
    channelId: string,
    payload: SendManualTemplatePayload
  ): Promise<SendManualTextResponse> {
    const { data } = await api.post<unknown>(
      `/comm/channels/${encodeURIComponent(channelId)}/send-template`,
      payload
    );
    assertObjectField<ProviderActionResult>(data, 'result', 'enviar template');
    assertObjectField(data, 'message', 'enviar template');
    assertObjectField(data, 'conversation', 'enviar template');
    return data as SendManualTextResponse;
  },

  async updateSettings(payload: UpdateCommSettingsPayload): Promise<CommSettings> {
    const { data } = await api.put<unknown>('/comm/settings', payload);
    return assertObjectField<CommSettings>(data, 'settings', 'salvar configurações');
  },

  async getBotInternalAccess(): Promise<BotInternalAccessConfig> {
    const { data } = await api.get<unknown>('/comm/bot-internal-access');
    const cfg = assertObjectField<BotInternalAccessConfig>(
      data,
      'config',
      'carregar configurações do Modo Empresa do bot'
    );
    if (!Array.isArray(cfg.authorizedNumbers)) {
      throw createInvalidResponseError('Lista de números autorizados inválida.');
    }
    return cfg;
  },

  async updateBotInternalAccess(payload: {
    enabled: boolean;
    allowSelfChatSlashCommands: boolean;
    authorizedNumbers: InternalBotAuthorizedNumber[];
  }): Promise<BotInternalAccessConfig> {
    const { data } = await api.put<unknown>('/comm/bot-internal-access', payload);
    return assertObjectField<BotInternalAccessConfig>(
      data,
      'config',
      'salvar configurações do Modo Empresa do bot'
    );
  },

  async listContacts(limit = 150): Promise<CommContact[]> {
    const { data } = await api.get<unknown>('/comm/contacts', {
      params: { limit }
    });
    return assertArrayField<CommContact>(data, 'contacts', 'listar contatos');
  },

  async upsertContact(payload: UpsertCommContactPayload): Promise<CommContact> {
    const { data } = await api.post<unknown>('/comm/contacts', payload);
    return assertObjectField<CommContact>(data, 'contact', 'salvar contato');
  },

  async recordConsent(
    contactId: string,
    payload: { consent_source: string; remove_suppression?: boolean }
  ): Promise<CommContact> {
    const { data } = await api.post<unknown>(
      `/comm/contacts/${encodeURIComponent(contactId)}/consent`,
      payload
    );
    return assertObjectField<CommContact>(data, 'contact', 'registrar consentimento');
  },

  async recordContactOptOut(
    contactId: string,
    payload: { reason?: string; source?: string }
  ): Promise<{ contact: CommContact | null; suppression: CommSuppression }> {
    const { data } = await api.post<unknown>(
      `/comm/contacts/${encodeURIComponent(contactId)}/opt-out`,
      payload
    );
    const obj = assertPlainObjectResponse(data, 'registrar opt-out');
    const suppression = assertObjectField<CommSuppression>(
      obj,
      'suppression',
      'registrar opt-out'
    );
    return {
      contact: isPlainObject(obj.contact) ? (obj.contact as unknown as CommContact) : null,
      suppression
    };
  },

  async listSuppressions(limit = 200): Promise<CommSuppression[]> {
    const { data } = await api.get<unknown>('/comm/suppressions', {
      params: { limit }
    });
    return assertArrayField<CommSuppression>(data, 'suppressions', 'listar supressões');
  },

  async addSuppression(payload: {
    phone: string;
    reason?: string;
    source?: string;
  }): Promise<{ contact: CommContact | null; suppression: CommSuppression }> {
    const { data } = await api.post<unknown>('/comm/suppressions', payload);
    const obj = assertPlainObjectResponse(data, 'adicionar supressão');
    const suppression = assertObjectField<CommSuppression>(
      obj,
      'suppression',
      'adicionar supressão'
    );
    return {
      contact: isPlainObject(obj.contact) ? (obj.contact as unknown as CommContact) : null,
      suppression
    };
  },

  async removeSuppression(phone: string): Promise<boolean> {
    const { data } = await api.post<unknown>('/comm/suppressions/remove', { phone });
    const obj = assertPlainObjectResponse(data, 'remover supressão');
    if (typeof obj.removed !== 'boolean') {
      throw createInvalidResponseError('Resposta inválida ao remover supressão.');
    }
    return obj.removed;
  },

  async listConversations(limit = 100): Promise<CommConversation[]> {
    const { data } = await api.get<unknown>('/comm/conversations', {
      params: { limit }
    });
    return assertArrayField<CommConversation>(data, 'conversations', 'listar conversas');
  },

  async listMessages(conversationId: string, limit = 150): Promise<CommMessage[]> {
    const { data } = await api.get<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/messages`,
      { params: { limit } }
    );
    return assertArrayField<CommMessage>(data, 'messages', 'listar mensagens');
  },

  async takeOverConversation(
    conversationId: string,
    payload: { pause_minutes?: number; reason?: string }
  ): Promise<CommConversation> {
    const { data } = await api.post<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/takeover`,
      payload
    );
    return assertObjectField<CommConversation>(data, 'conversation', 'assumir conversa');
  },

  async releaseConversation(conversationId: string): Promise<CommConversation> {
    const { data } = await api.post<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/release`,
      {}
    );
    return assertObjectField<CommConversation>(data, 'conversation', 'devolver conversa ao bot');
  },

  async unlockConversationAi(
    conversationId: string
  ): Promise<{ conversation: CommConversation; suppressionRemoved: boolean }> {
    const { data } = await api.post<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/unlock-ai`,
      {}
    );
    const obj = assertPlainObjectResponse(data, 'desbloquear atendimento por IA');
    const conversation = assertObjectField<CommConversation>(
      obj,
      'conversation',
      'desbloquear atendimento por IA'
    );
    return {
      conversation,
      suppressionRemoved: Boolean(obj.suppressionRemoved)
    };
  },

  async closeConversation(conversationId: string): Promise<CommConversation> {
    const { data } = await api.post<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/close`,
      {}
    );
    return assertObjectField<CommConversation>(data, 'conversation', 'encerrar conversa');
  },

  async checkAutomationEligibility(conversationId: string): Promise<AutomationEligibility> {
    const { data } = await api.get<unknown>(
      `/comm/conversations/${encodeURIComponent(conversationId)}/automation-eligibility`
    );
    const obj = assertPlainObjectResponse(data, 'verificar elegibilidade de automação');
    if (typeof obj.allowed !== 'boolean') {
      throw createInvalidResponseError('Resposta inválida ao verificar elegibilidade de automação.');
    }
    return data as AutomationEligibility;
  },

  async listEvents(limit = 80): Promise<CommEvent[]> {
    const { data } = await api.get<unknown>('/comm/events', {
      params: { limit }
    });
    return assertArrayField<CommEvent>(data, 'events', 'listar eventos');
  },

  async listAuditLogs(limit = 80): Promise<CommAuditLog[]> {
    const { data } = await api.get<unknown>('/comm/audit-logs', {
      params: { limit }
    });
    return assertArrayField<CommAuditLog>(data, 'logs', 'listar auditoria');
  },

  async setOfficialModuleAccess(
    organizationId: string,
    payload: { enabled: boolean; status?: CommOfficialModuleStatus }
  ): Promise<CommSettings> {
    const { data } = await api.patch<unknown>(
      `/admin/master/comm/organizations/${encodeURIComponent(organizationId)}/official-access`,
      payload
    );
    return assertObjectField<CommSettings>(data, 'settings', 'atualizar acesso do módulo oficial');
  },

  async listMasterOfficialAccess(): Promise<MasterOfficialAccessOverview> {
    const { data } = await api.get<unknown>('/admin/master/comm/official-access');
    assertArrayField(data, 'organizations', 'listar acesso oficial');
    return data as MasterOfficialAccessOverview;
  },

  async getMasterCommMigrationSql(): Promise<{ files: string[]; sql: string }> {
    const { data } = await api.get<unknown>('/admin/master/comm/migration-sql');
    const obj = assertPlainObjectResponse(data, 'carregar SQL de migração');
    if (!Array.isArray(obj.files) || typeof obj.sql !== 'string') {
      throw createInvalidResponseError('Resposta inválida ao carregar script SQL.');
    }
    return data as { files: string[]; sql: string };
  }
};

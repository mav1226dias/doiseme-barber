import crypto from 'crypto';
import {
  CommDomainError,
  type CommActorType,
  type CommAuditLog,
  type CommAuditStatus,
  type CommChannelPublicView,
  type CommChannelRecord,
  type CommContact,
  type CommConversation,
  type CommEvent,
  type CommEventDirection,
  type CommEventStatus,
  type CommMessage,
  type CommMessageDirection,
  type CommMessageStatus,
  type CommOfficialModuleStatus,
  type CommProvider,
  type CommSettings,
  type CommSourceProduct,
  type CommSuppression,
  type EvolutionChannelDiagnostics,
  type ProviderActionResult
} from '../types.js';
import {
  assertPermission,
  resolveCommPermissions,
  type AuthenticatedCommActor,
  type CommPermissions
} from './permissions.js';
import {
  EVOLUTION_RISK_ACK_VERSION,
  PROVIDER_CATALOG,
  formatUserFriendlyCommError,
  normalizePhoneE164,
  toPublicChannelView
} from './providerCatalog.js';
import {
  encryptChannelSecret,
  hashWebhookSecret,
  isEncryptionKeyConfigured,
  verifyWebhookSecretHash
} from './crypto.js';
import { getProviderAdapter, listRegisteredProviders } from '../adapters/registry.js';
import {
  buildHubInstanceName,
  diagnoseEvolutionChannel,
  inspectEvolutionWebhook,
  isLegacyInstanceName,
  isValidEvolutionInstanceName,
  parseEvolutionWebhookPayload,
  resolvePublicWebhookBaseUrl,
  sanitizeEvolutionPayloadForStorage,
  verifyEvolutionLidMatchesOwnerPhone
} from '../adapters/evolutionAdapter.js';
import {
  fetchMetaApprovedTemplates,
  isValidMetaLanguageCode,
  isValidMetaNumericId,
  isValidMetaTemplateName,
  parseMetaWebhookPayload,
  validateAndBuildMetaTemplateComponents,
  verifyMetaWebhookChallenge,
  verifyMetaWebhookSignature,
  type MetaApprovedTemplateSummary
} from '../adapters/metaCloudAdapter.js';
import { commRepository, type StorageBackendStatus } from '../storage/commRepository.js';
import {
  evaluateBotAutomationPolicy,
  getStartOfLocalDayIso,
  processInboundBotReply,
  wasRecentlySentByBot
} from './botEngine.js';
import {
  getBotInternalAccessConfig,
  phonesMatchBrazilianFlexible,
  saveBotInternalAccessConfig,
  validateAndNormalizeInternalAccessInput,
  type BotInternalAccessConfig
} from './botInternalAccess.js';
import { readActiveInternalBookingSession } from './botInternalCommands.js';
import {
  dispatchDigitalMenuOrderPhaseNotification,
  type OrderPhaseDispatchResult
} from './botOrderNotifications.js';
import { masterProspectingService } from './masterProspectingService.js';
import {
  INACTIVE_DISPATCH_INTERVAL_MS,
  INACTIVE_PREPROGRAMMED_TEMPLATES,
  buildInactiveClientBookingMessage,
  cancelPendingInactiveReengagement,
  enqueueInactiveClientsReengagement,
  getInactiveReengagementQueueState,
  normalizeInactiveWhatsAppConfig,
  processNextDueInactiveDispatch,
  type EnqueueInactiveBatchResult,
  type InactiveClientCandidate,
  type InactivePreprogrammedTemplate,
  type InactiveQueueStateSummary,
  type InactiveWhatsAppConfig,
  type ProcessInactiveDispatchResult
} from './botInactiveReengagement.js';

export type {
  EnqueueInactiveBatchResult,
  InactiveClientCandidate,
  InactivePreprogrammedTemplate,
  InactiveQueueStateSummary,
  InactiveWhatsAppConfig,
  OrderPhaseDispatchResult,
  ProcessInactiveDispatchResult
};

export {
  INACTIVE_DISPATCH_INTERVAL_MS,
  INACTIVE_PREPROGRAMMED_TEMPLATES,
  buildInactiveClientBookingMessage,
  normalizeInactiveWhatsAppConfig
};

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const META_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

function isWithinMeta24hWindow(lastInboundAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const parsedMs = Date.parse(lastInboundAt);
  if (!Number.isFinite(parsedMs)) return false;
  const elapsedMs = nowMs - parsedMs;
  return elapsedMs >= -60_000 && elapsedMs < META_24H_WINDOW_MS;
}

function hasValidExplicitOptIn(contact: CommContact): boolean {
  return (
    contact.opt_in_status === 'opted_in' &&
    Boolean(contact.consent_at && String(contact.consent_at).trim()) &&
    Boolean(contact.consent_source && String(contact.consent_source).trim())
  );
}

function maxIsoTimestamp(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b || null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs >= aMs ? b : a;
}

const OUTBOUND_STATUS_RANK: Partial<Record<CommMessageStatus, number>> = {
  queued: 1,
  sent: 2,
  delivered: 3,
  read: 4
};

function canTransitionOutboundMessageStatus(
  current: CommMessageStatus,
  next: CommMessageStatus
): boolean {
  if (current === next) return false;
  if (next === 'failed') {
    return current === 'queued' || current === 'sent';
  }
  const currentRank = OUTBOUND_STATUS_RANK[current];
  const nextRank = OUTBOUND_STATUS_RANK[next];
  if (currentRank === undefined || nextRank === undefined) {
    return false;
  }
  return nextRank > currentRank;
}

function nowIso(): string {
  return new Date().toISOString();
}

function buildDefaultSettings(organizationId: string, timestamp = nowIso()): CommSettings {
  return {
    organization_id: organizationId,
    timezone: 'America/Sao_Paulo',
    quiet_hours_enabled: false,
    quiet_hours_start: '22:00',
    quiet_hours_end: '08:00',
    max_automated_messages_per_contact_per_day: 3,
    human_takeover_default_pause_minutes: 60,
    allow_staff_takeover: true,
    auto_resume_bot_after_pause: false,
    official_module_enabled: false,
    official_module_status: 'disabled',
    official_module_updated_by: null,
    official_module_updated_at: null,
    created_at: timestamp,
    updated_at: timestamp
  };
}

export interface AutomationEligibilityResult {
  allowed: boolean;
  reasonCode: string | null;
  reasonMessage: string | null;
}

/**
 * Pure domain policy determining whether an automated message is permitted for a conversation.
 * Prevents automations from talking over active human agents, contacting opted-out/suppressed users,
 * violating quiet hours, or exceeding daily automated message limits.
 */
export function evaluateAutomationEligibility(params: {
  conversation: CommConversation;
  contact: CommContact;
  suppression: CommSuppression | null;
  settings: CommSettings;
  now?: Date;
  automatedMessagesToday?: number;
  bypassQuietHoursAndDailyCap?: boolean;
}): AutomationEligibilityResult {
  return evaluateBotAutomationPolicy(params);
}

async function writeAudit(params: {
  organizationId: string;
  actor: AuthenticatedCommActor | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status?: CommAuditStatus;
  details?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  const record: CommAuditLog = {
    id: crypto.randomUUID(),
    organization_id: params.organizationId,
    actor_user_id: params.actor?.userId || null,
    actor_role: params.actor?.role || null,
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId || null,
    status: params.status || 'success',
    details_json: params.details || {},
    ip: params.ip || null,
    created_at: nowIso()
  };
  await commRepository.insertAuditLog(record);
}

async function assertPhoneExclusivity(params: {
  organizationId: string;
  provider: CommProvider;
  phoneE164: string | null;
  excludeChannelId?: string;
}): Promise<void> {
  if (!params.phoneE164) return;

  const sameOrgOtherProvider = await commRepository.findOrgChannelByPhoneOtherProvider(
    params.organizationId,
    params.phoneE164,
    params.provider,
    params.excludeChannelId
  );
  if (sameOrgOtherProvider) {
    const err = formatUserFriendlyCommError('CHANNEL_PHONE_CONFLICT');
    throw new CommDomainError(409, err.code, err.message, {
      conflictingProvider: sameOrgOtherProvider.provider,
      conflictingChannelId: sameOrgOtherProvider.id,
      scope: 'organization_cross_provider'
    });
  }

  const activeAnywhere = await commRepository.findActiveChannelByPhone(
    params.phoneE164,
    params.excludeChannelId
  );
  if (activeAnywhere) {
    const err = formatUserFriendlyCommError('CHANNEL_PHONE_CONFLICT');
    throw new CommDomainError(409, err.code, err.message, {
      scope: 'global_active_phone_exclusivity'
    });
  }
}

export interface ProviderOverviewItem {
  provider: CommProvider;
  catalog: (typeof PROVIDER_CATALOG)[CommProvider];
  adapterConfigured: boolean;
  missingRequirements: string[];
  accessEnabled: boolean;
  officialModuleStatus?: CommOfficialModuleStatus;
}

export const EVOLUTION_TERMS_VERSION = '2026-12-comm-evolution-terms-v1';
const EVOLUTION_TERMS_CONFIG_KEY = 'comm_evolution_terms_acceptance';

export interface EvolutionTermsAcceptanceStatus {
  accepted: boolean;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  acceptedByEmail: string | null;
  acceptedByRole: string | null;
  version: string;
}

interface StoredEvolutionTermsAcceptance extends EvolutionTermsAcceptanceStatus {
  acceptances?: Array<{
    userId: string;
    email: string;
    role: string;
    acceptedAt: string;
    version: string;
    ip: string | null;
  }>;
}

export interface CommunicationOverview {
  organizationId: string;
  permissions: CommPermissions;
  settings: CommSettings;
  encryptionKeyConfigured: boolean;
  storage: StorageBackendStatus;
  providers: ProviderOverviewItem[];
  channels: CommChannelPublicView[];
  evolutionTermsAcceptance: EvolutionTermsAcceptanceStatus;
  foundationNotice: string;
}

export interface UpdateCommSettingsInput {
  timezone?: string;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  max_automated_messages_per_contact_per_day?: number;
  human_takeover_default_pause_minutes?: number;
  allow_staff_takeover?: boolean;
  auto_resume_bot_after_pause?: boolean;
}

export interface CreateChannelInput {
  provider: CommProvider;
  display_name: string;
  phone?: string | null;
  external_instance_id?: string | null;
  meta_waba_id?: string | null;
  meta_phone_number_id?: string | null;
  credentials_json?: Record<string, unknown> | null;
  webhook_secret?: string | null;
}

export interface UpsertContactInput {
  phone: string;
  name?: string;
  email?: string | null;
  client_id?: string | null;
  source_product?: CommSourceProduct;
  metadata_json?: Record<string, unknown>;
}

export interface RecordMessageInput {
  conversationId: string;
  direction: CommMessageDirection;
  body: string;
  actorType?: CommActorType;
  messageType?: string;
  templateName?: string | null;
  templateCategory?: string | null;
  externalMessageId?: string | null;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
}

export interface IngestEventInput {
  eventKey: string;
  direction: CommEventDirection;
  source: string;
  provider?: CommProvider | null;
  eventType: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
}

export const communicationService = {
  async getOrInitSettings(organizationId: string): Promise<CommSettings> {
    const existing = await commRepository.getSettings(organizationId);
    if (existing) return existing;
    const defaults = buildDefaultSettings(organizationId);
    return commRepository.upsertSettings(defaults);
  },

  async getPermissionsForActor(actor: AuthenticatedCommActor): Promise<{
    settings: CommSettings;
    permissions: CommPermissions;
  }> {
    const settings = await this.getOrInitSettings(actor.organizationId);
    const permissions = resolveCommPermissions(actor.role, settings);
    return { settings, permissions };
  },

  async listProvidersMetadata(actor: AuthenticatedCommActor): Promise<ProviderOverviewItem[]> {
    const { settings } = await this.getPermissionsForActor(actor);
    const providers = listRegisteredProviders();
    const items: ProviderOverviewItem[] = [];

    for (const provider of providers) {
      const adapter = getProviderAdapter(provider);
      const readiness = await adapter.getReadiness();
      const isOfficial = provider === 'meta_cloud';
      items.push({
        provider,
        catalog: PROVIDER_CATALOG[provider],
        adapterConfigured: readiness.configured,
        missingRequirements: readiness.missingRequirements,
        accessEnabled: isOfficial ? settings.official_module_enabled : true,
        ...(isOfficial ? { officialModuleStatus: settings.official_module_status } : {})
      });
    }

    return items;
  },

  async getEvolutionTermsAcceptance(
    actor: AuthenticatedCommActor
  ): Promise<EvolutionTermsAcceptanceStatus> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');

    try {
      const stored = await commRepository.getShopConfigKey<StoredEvolutionTermsAcceptance>(
        actor.organizationId,
        EVOLUTION_TERMS_CONFIG_KEY
      );
      if (stored && stored.accepted === true && typeof stored.acceptedAt === 'string' && stored.acceptedAt) {
        return {
          accepted: true,
          acceptedAt: stored.acceptedAt,
          acceptedByUserId: stored.acceptedByUserId || null,
          acceptedByEmail: stored.acceptedByEmail || null,
          acceptedByRole: stored.acceptedByRole || null,
          version: stored.version || EVOLUTION_TERMS_VERSION
        };
      }
    } catch {
      // Fallback safely when shop_settings is unavailable in isolated test fixtures
    }

    return {
      accepted: false,
      acceptedAt: null,
      acceptedByUserId: null,
      acceptedByEmail: null,
      acceptedByRole: null,
      version: EVOLUTION_TERMS_VERSION
    };
  },

  async acceptEvolutionTerms(
    actor: AuthenticatedCommActor,
    accepted: boolean,
    ip?: string | null
  ): Promise<EvolutionTermsAcceptanceStatus> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');

    if (!accepted) {
      throw new CommDomainError(
        400,
        'EVOLUTION_TERMS_REQUIRED',
        'É necessário marcar que aceita os termos de uso antes de iniciar a ferramenta.'
      );
    }

    const timestamp = nowIso();
    let existingHistory: NonNullable<StoredEvolutionTermsAcceptance['acceptances']> = [];
    try {
      const existing = await commRepository.getShopConfigKey<StoredEvolutionTermsAcceptance>(
        actor.organizationId,
        EVOLUTION_TERMS_CONFIG_KEY
      );
      if (existing && Array.isArray(existing.acceptances)) {
        existingHistory = existing.acceptances.slice(-49);
      }
    } catch {
      existingHistory = [];
    }

    const record: StoredEvolutionTermsAcceptance = {
      accepted: true,
      acceptedAt: timestamp,
      acceptedByUserId: actor.userId,
      acceptedByEmail: actor.email,
      acceptedByRole: actor.role,
      version: EVOLUTION_TERMS_VERSION,
      acceptances: [
        ...existingHistory,
        {
          userId: actor.userId,
          email: actor.email,
          role: actor.role,
          acceptedAt: timestamp,
          version: EVOLUTION_TERMS_VERSION,
          ip: ip || null
        }
      ]
    };

    await commRepository.setShopConfigKey(
      actor.organizationId,
      EVOLUTION_TERMS_CONFIG_KEY,
      record
    );

    // Stamp any existing Evolution channels in this organization so users do not have to accept twice
    const existingChannels = await commRepository.listChannels(actor.organizationId);
    for (const channel of existingChannels) {
      if (channel.provider === 'evolution' && !channel.risk_ack_accepted_at) {
        await commRepository.upsertChannel({
          ...channel,
          risk_ack_accepted_at: timestamp,
          risk_ack_user_id: actor.userId,
          risk_ack_version: EVOLUTION_RISK_ACK_VERSION,
          updated_at: timestamp
        });
      }
    }

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.evolution_terms.accepted',
      resourceType: 'comm_evolution_terms',
      resourceId: actor.organizationId,
      details: {
        accepted: true,
        acceptedAt: timestamp,
        acceptedByEmail: actor.email,
        acceptedByRole: actor.role,
        version: EVOLUTION_TERMS_VERSION
      },
      ip
    });

    return {
      accepted: true,
      acceptedAt: timestamp,
      acceptedByUserId: actor.userId,
      acceptedByEmail: actor.email,
      acceptedByRole: actor.role,
      version: EVOLUTION_TERMS_VERSION
    };
  },

  async getOverview(actor: AuthenticatedCommActor): Promise<CommunicationOverview> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');

    const [channels, providers, storage, evolutionTermsAcceptance] = await Promise.all([
      commRepository.listChannels(actor.organizationId),
      this.listProvidersMetadata(actor),
      commRepository.getStorageStatus(),
      this.getEvolutionTermsAcceptance(actor)
    ]);

    return {
      organizationId: actor.organizationId,
      permissions,
      settings,
      encryptionKeyConfigured: isEncryptionKeyConfigured(),
      storage,
      providers,
      channels: channels.map(toPublicChannelView),
      evolutionTermsAcceptance,
      foundationNotice:
        'Central de Comunicação ativa para atendimento e envio de mensagens pelo WhatsApp.'
    };
  },

  async getStorageStatus(actor: AuthenticatedCommActor): Promise<StorageBackendStatus> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');
    return commRepository.getStorageStatus();
  },

  async updateSettings(
    actor: AuthenticatedCommActor,
    patch: UpdateCommSettingsInput,
    ip?: string | null
  ): Promise<CommSettings> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageSettings',
      'Apenas administradores da empresa podem alterar configurações da Central de Comunicação.'
    );

    const nextTimezone =
      patch.timezone !== undefined ? String(patch.timezone).trim() : settings.timezone;
    if (!nextTimezone || nextTimezone.length > 64) {
      throw new CommDomainError(400, 'INVALID_TIMEZONE', 'Fuso horário inválido.');
    }

    const quietStart =
      patch.quiet_hours_start !== undefined
        ? String(patch.quiet_hours_start).trim()
        : settings.quiet_hours_start;
    const quietEnd =
      patch.quiet_hours_end !== undefined
        ? String(patch.quiet_hours_end).trim()
        : settings.quiet_hours_end;

    if (!HH_MM_REGEX.test(quietStart) || !HH_MM_REGEX.test(quietEnd)) {
      throw new CommDomainError(
        400,
        'INVALID_QUIET_HOURS',
        'Horário de silêncio deve estar no formato HH:MM (ex.: 22:00).'
      );
    }

    const maxPerDay =
      patch.max_automated_messages_per_contact_per_day !== undefined
        ? Math.floor(Number(patch.max_automated_messages_per_contact_per_day))
        : settings.max_automated_messages_per_contact_per_day;
    if (!Number.isFinite(maxPerDay) || maxPerDay < 1 || maxPerDay > 20) {
      throw new CommDomainError(
        400,
        'INVALID_RATE_LIMIT',
        'O limite diário de automações por contato deve ficar entre 1 e 20 mensagens.'
      );
    }

    const pauseMinutes =
      patch.human_takeover_default_pause_minutes !== undefined
        ? Math.floor(Number(patch.human_takeover_default_pause_minutes))
        : settings.human_takeover_default_pause_minutes;
    if (!Number.isFinite(pauseMinutes) || pauseMinutes < 5 || pauseMinutes > 1440) {
      throw new CommDomainError(
        400,
        'INVALID_TAKEOVER_PAUSE',
        'A pausa padrão do Human Takeover deve ficar entre 5 e 1440 minutos.'
      );
    }

    // Security guarantee: official_module_enabled / official_module_status can NEVER be modified here
    const updated: CommSettings = {
      ...settings,
      timezone: nextTimezone,
      quiet_hours_enabled:
        patch.quiet_hours_enabled !== undefined
          ? Boolean(patch.quiet_hours_enabled)
          : settings.quiet_hours_enabled,
      quiet_hours_start: quietStart,
      quiet_hours_end: quietEnd,
      max_automated_messages_per_contact_per_day: maxPerDay,
      human_takeover_default_pause_minutes: pauseMinutes,
      allow_staff_takeover:
        patch.allow_staff_takeover !== undefined
          ? Boolean(patch.allow_staff_takeover)
          : settings.allow_staff_takeover,
      auto_resume_bot_after_pause:
        patch.auto_resume_bot_after_pause !== undefined
          ? Boolean(patch.auto_resume_bot_after_pause)
          : settings.auto_resume_bot_after_pause,
      updated_at: nowIso()
    };

    const saved = await commRepository.upsertSettings(updated);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.settings.updated',
      resourceType: 'comm_settings',
      resourceId: actor.organizationId,
      details: {
        quiet_hours_enabled: saved.quiet_hours_enabled,
        max_automated_messages_per_contact_per_day: saved.max_automated_messages_per_contact_per_day,
        human_takeover_default_pause_minutes: saved.human_takeover_default_pause_minutes,
        allow_staff_takeover: saved.allow_staff_takeover,
        auto_resume_bot_after_pause: saved.auto_resume_bot_after_pause
      },
      ip
    });

    return saved;
  },

  async getBotInternalAccess(actor: AuthenticatedCommActor): Promise<BotInternalAccessConfig> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageSettings',
      'Apenas administradores da empresa podem visualizar ou configurar o Modo Empresa do bot.'
    );
    return getBotInternalAccessConfig(actor.organizationId);
  },

  async updateBotInternalAccess(
    actor: AuthenticatedCommActor,
    input: unknown,
    ip?: string | null
  ): Promise<BotInternalAccessConfig> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageSettings',
      'Apenas administradores da empresa podem alterar a configuração do Modo Empresa do bot.'
    );

    const validated = validateAndNormalizeInternalAccessInput(input);
    if (!validated.ok || !validated.config) {
      throw new CommDomainError(
        400,
        'INVALID_INTERNAL_ACCESS_CONFIG',
        validated.message || 'Configuração do Modo Empresa inválida.'
      );
    }

    const saved = await saveBotInternalAccessConfig(actor.organizationId, validated.config);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.bot_internal_access.updated',
      resourceType: 'comm_settings',
      resourceId: actor.organizationId,
      details: {
        enabled: saved.enabled,
        allowSelfChatSlashCommands: saved.allowSelfChatSlashCommands,
        authorizedCount: saved.authorizedNumbers.length
      },
      ip
    });

    return saved;
  },

  /**
   * Master-only access control for the official Meta WhatsApp Cloud API module.
   * Stage 1 prepares access control ONLY (no billing, no Meta tariff tables).
   */
  async setOfficialModuleAccess(
    actor: AuthenticatedCommActor,
    targetOrganizationId: string,
    input: { enabled: boolean; status?: CommOfficialModuleStatus },
    ip?: string | null
  ): Promise<CommSettings> {
    const permissions = resolveCommPermissions(actor.role);
    assertPermission(
      permissions,
      'canManageOfficialModuleAccess',
      'Apenas o administrador master da plataforma pode habilitar ou suspender o acesso ao módulo oficial da Meta.'
    );

    const orgId = String(targetOrganizationId || '').trim();
    if (!orgId) {
      throw new CommDomainError(400, 'INVALID_ORGANIZATION_ID', 'Organização de destino inválida.');
    }

    const existing = await this.getOrInitSettings(orgId);
    const enabled = Boolean(input.enabled);
    const resolvedStatus: CommOfficialModuleStatus =
      input.status || (enabled ? 'enabled' : 'disabled');

    if (enabled && resolvedStatus !== 'enabled') {
      throw new CommDomainError(
        400,
        'INVALID_OFFICIAL_STATUS',
        'Quando habilitado, o status do módulo oficial deve ser "enabled".'
      );
    }
    if (!enabled && resolvedStatus === 'enabled') {
      throw new CommDomainError(
        400,
        'INVALID_OFFICIAL_STATUS',
        'Quando desabilitado, o status do módulo oficial deve ser "disabled" ou "suspended".'
      );
    }

    const timestamp = nowIso();
    const updated: CommSettings = {
      ...existing,
      official_module_enabled: enabled,
      official_module_status: resolvedStatus,
      official_module_updated_by: actor.userId,
      official_module_updated_at: timestamp,
      updated_at: timestamp
    };

    const saved = await commRepository.upsertSettings(updated);
    await writeAudit({
      organizationId: orgId,
      actor,
      action: 'comm.official_module.access_updated',
      resourceType: 'comm_settings',
      resourceId: orgId,
      details: {
        official_module_enabled: saved.official_module_enabled,
        official_module_status: saved.official_module_status
      },
      ip
    });

    return saved;
  },

  async listOfficialModuleAccess(actor: AuthenticatedCommActor): Promise<{
    organizations: Array<{
      organization_id: string;
      official_module_enabled: boolean;
      official_module_status: CommOfficialModuleStatus;
      official_module_updated_by: string | null;
      official_module_updated_at: string | null;
    }>;
    encryptionKeyConfigured: boolean;
    storage: StorageBackendStatus;
  }> {
    const permissions = resolveCommPermissions(actor.role);
    assertPermission(
      permissions,
      'canManageOfficialModuleAccess',
      'Apenas o administrador master da plataforma pode consultar a liberação do módulo oficial entre organizações.'
    );

    const storage = await commRepository.getStorageStatus();
    const settingsTableReady = storage.tables.some(
      (t) => t.table === 'comm_settings' && t.ready
    );

    if (!settingsTableReady) {
      return {
        organizations: [],
        encryptionKeyConfigured: isEncryptionKeyConfigured(),
        storage
      };
    }

    const rows = await commRepository.listAllSettings();
    return {
      organizations: rows.map((row) => ({
        organization_id: row.organization_id,
        official_module_enabled: Boolean(row.official_module_enabled),
        official_module_status: row.official_module_status,
        official_module_updated_by: row.official_module_updated_by,
        official_module_updated_at: row.official_module_updated_at
      })),
      encryptionKeyConfigured: isEncryptionKeyConfigured(),
      storage
    };
  },

  async listChannels(actor: AuthenticatedCommActor): Promise<CommChannelPublicView[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');
    const records = await commRepository.listChannels(actor.organizationId);
    return records.map(toPublicChannelView);
  },

  async createChannel(
    actor: AuthenticatedCommActor,
    input: CreateChannelInput,
    ip?: string | null
  ): Promise<CommChannelPublicView> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageChannels',
      'Apenas administradores podem cadastrar canais de comunicação.'
    );

    if (input.provider !== 'evolution' && input.provider !== 'meta_cloud') {
      throw new CommDomainError(400, 'INVALID_PROVIDER', 'Provedor de comunicação inválido.');
    }

    // Strict adapter metadata separation — never mix Evolution and Meta Cloud identifiers
    if (input.provider === 'evolution' && (input.meta_waba_id || input.meta_phone_number_id)) {
      throw new CommDomainError(
        400,
        'PROVIDER_METADATA_MISMATCH',
        'Um canal Evolution API não pode armazenar identificadores da API oficial da Meta.'
      );
    }
    if (input.provider === 'meta_cloud' && input.external_instance_id) {
      throw new CommDomainError(
        400,
        'PROVIDER_METADATA_MISMATCH',
        'Um canal da API oficial da Meta não pode armazenar identificadores de instância da Evolution API.'
      );
    }

    if (input.provider === 'meta_cloud' && !settings.official_module_enabled) {
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.channel.create_denied_official_disabled',
        resourceType: 'comm_channel',
        status: 'denied',
        details: { provider: 'meta_cloud' },
        ip
      });
      const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
      throw new CommDomainError(403, err.code, err.message);
    }

    const displayName = String(input.display_name || '').trim();
    if (!displayName || displayName.length > 120) {
      throw new CommDomainError(400, 'INVALID_DISPLAY_NAME', 'Informe um nome de exibição válido para o canal.');
    }

    let phoneE164: string | null = null;
    if (input.phone !== undefined && input.phone !== null && String(input.phone).trim() !== '') {
      phoneE164 = normalizePhoneE164(input.phone);
      if (!phoneE164) {
        throw new CommDomainError(
          400,
          'INVALID_PHONE',
          'Número de telefone inválido. Informe DDD + número (ex.: 11999998888 ou 5511999998888).'
        );
      }
    }

    await assertPhoneExclusivity({
      organizationId: actor.organizationId,
      provider: input.provider,
      phoneE164
    });

    const channelId = crypto.randomUUID();
    let resolvedExternalInstanceId: string | null = null;
    if (input.provider === 'evolution') {
      const requestedInstance = input.external_instance_id
        ? String(input.external_instance_id).trim()
        : '';
      if (requestedInstance) {
        if (isLegacyInstanceName(requestedInstance)) {
          throw new CommDomainError(
            400,
            'LEGACY_INSTANCE_COLLISION_FORBIDDEN',
            'O prefixo "doiseme_" é reservado ao módulo legado da Evolution API. Escolha outro identificador para evitar conflito com sessões existentes.'
          );
        }
        if (!isValidEvolutionInstanceName(requestedInstance)) {
          throw new CommDomainError(
            400,
            'INVALID_INSTANCE_NAME',
            'Identificador de instância inválido. Use 3 a 64 caracteres alfanuméricos, hífen ou underscore.'
          );
        }
        const conflictingInstance = await commRepository.findChannelByExternalInstanceId(requestedInstance);
        if (conflictingInstance) {
          throw new CommDomainError(
            409,
            'CHANNEL_INSTANCE_CONFLICT',
            'Este identificador de instância já está vinculado a outro canal.'
          );
        }
        resolvedExternalInstanceId = requestedInstance;
      } else {
        resolvedExternalInstanceId = buildHubInstanceName(actor.organizationId, channelId);
      }
    }

    let resolvedMetaWabaId: string | null = null;
    let resolvedMetaPhoneNumberId: string | null = null;
    if (input.provider === 'meta_cloud') {
      if (input.meta_waba_id && String(input.meta_waba_id).trim()) {
        const cleanWaba = String(input.meta_waba_id).trim();
        if (!isValidMetaNumericId(cleanWaba)) {
          throw new CommDomainError(
            400,
            'INVALID_META_WABA_ID',
            'WABA ID inválido. Informe apenas dígitos (identificador numérico da conta WhatsApp Business na Meta).'
          );
        }
        resolvedMetaWabaId = cleanWaba;
      }
      if (input.meta_phone_number_id && String(input.meta_phone_number_id).trim()) {
        const cleanPhoneNumberId = String(input.meta_phone_number_id).trim();
        if (!isValidMetaNumericId(cleanPhoneNumberId)) {
          throw new CommDomainError(
            400,
            'INVALID_META_PHONE_NUMBER_ID',
            'Phone Number ID inválido. Informe apenas dígitos (identificador numérico do número na Meta).'
          );
        }
        const conflictingMetaPhone =
          await commRepository.findChannelByMetaPhoneNumberId(cleanPhoneNumberId);
        if (conflictingMetaPhone) {
          throw new CommDomainError(
            409,
            'CHANNEL_META_PHONE_ID_CONFLICT',
            'Este Phone Number ID da Meta já está vinculado a outro canal.'
          );
        }
        resolvedMetaPhoneNumberId = cleanPhoneNumberId;
      }
    }

    let encryptedCredentials: string | null = null;
    if (input.credentials_json && Object.keys(input.credentials_json).length > 0) {
      if (input.provider === 'meta_cloud') {
        const rawAccessToken = String(
          input.credentials_json.accessToken || input.credentials_json.access_token || ''
        ).trim();
        if (rawAccessToken) {
          if (rawAccessToken.length < 20 || rawAccessToken.length > 4096) {
            throw new CommDomainError(
              400,
              'INVALID_META_ACCESS_TOKEN',
              'Token de acesso da Meta com tamanho inválido.'
            );
          }
          encryptedCredentials = encryptChannelSecret(JSON.stringify({ accessToken: rawAccessToken }));
        }
      } else {
        const forbiddenServerKeys = ['apiUrl', 'api_url', 'apiKey', 'api_key', 'url', 'key'];
        if (forbiddenServerKeys.some((k) => k in (input.credentials_json || {}))) {
          throw new CommDomainError(
            400,
            'EVOLUTION_BACKEND_ONLY_CONFIG',
            'URL e API Key da Evolution API devem ser configuradas exclusivamente nas variáveis de ambiente do backend.'
          );
        }
        encryptedCredentials = encryptChannelSecret(JSON.stringify(input.credentials_json));
      }
    }

    const webhookSecretHash =
      input.webhook_secret && String(input.webhook_secret).trim()
        ? hashWebhookSecret(String(input.webhook_secret).trim())
        : null;

    let inheritedAckAt: string | null = null;
    let inheritedAckUserId: string | null = null;
    let inheritedAckVersion: string | null = null;
    if (input.provider === 'evolution') {
      try {
        const storedTerms = await commRepository.getShopConfigKey<StoredEvolutionTermsAcceptance>(
          actor.organizationId,
          EVOLUTION_TERMS_CONFIG_KEY
        );
        if (storedTerms?.accepted && storedTerms.acceptedAt) {
          inheritedAckAt = storedTerms.acceptedAt;
          inheritedAckUserId = storedTerms.acceptedByUserId || actor.userId;
          inheritedAckVersion = EVOLUTION_RISK_ACK_VERSION;
        }
      } catch {
        // Keep null if shop_settings is unavailable
      }
    }

    const timestamp = nowIso();
    const record: CommChannelRecord = {
      id: channelId,
      organization_id: actor.organizationId,
      provider: input.provider,
      display_name: displayName,
      phone_e164: phoneE164,
      status: 'disconnected',
      last_error_code: null,
      last_error_message: null,
      last_checked_at: null,
      external_instance_id: resolvedExternalInstanceId,
      meta_waba_id: resolvedMetaWabaId,
      meta_phone_number_id: resolvedMetaPhoneNumberId,
      coexistence_eligible: null,
      credentials_encrypted: encryptedCredentials,
      webhook_secret_hash: webhookSecretHash,
      risk_ack_accepted_at: inheritedAckAt,
      risk_ack_user_id: inheritedAckUserId,
      risk_ack_version: inheritedAckVersion,
      created_at: timestamp,
      updated_at: timestamp
    };

    const saved = await commRepository.upsertChannel(record);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.created',
      resourceType: 'comm_channel',
      resourceId: saved.id,
      details: {
        provider: saved.provider,
        phone_e164: saved.phone_e164,
        has_credentials: Boolean(saved.credentials_encrypted)
      },
      ip
    });

    return toPublicChannelView(saved);
  },

  async acceptEvolutionRisk(
    actor: AuthenticatedCommActor,
    channelId: string,
    accepted: boolean,
    ip?: string | null
  ): Promise<CommChannelPublicView> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canAcceptRiskNotice',
      'Apenas administradores podem aceitar o aviso de risco da conexão não oficial.'
    );

    if (!accepted) {
      throw new CommDomainError(
        400,
        'EVOLUTION_RISK_ACK_REQUIRED',
        'É necessário confirmar explicitamente a leitura e aceitação do aviso de risco.'
      );
    }

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }
    if (channel.provider !== 'evolution') {
      throw new CommDomainError(
        400,
        'RISK_ACK_ONLY_FOR_EVOLUTION',
        'O aceite de risco de conexão não oficial aplica-se apenas a canais Evolution API.'
      );
    }

    const timestamp = nowIso();
    const saved = await commRepository.upsertChannel({
      ...channel,
      risk_ack_accepted_at: timestamp,
      risk_ack_user_id: actor.userId,
      risk_ack_version: EVOLUTION_RISK_ACK_VERSION,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.evolution_risk_accepted',
      resourceType: 'comm_channel',
      resourceId: saved.id,
      details: {
        risk_ack_version: EVOLUTION_RISK_ACK_VERSION
      },
      ip
    });

    return toPublicChannelView(saved);
  },

  /**
   * Administrative configuration / credential rotation for an official Meta WhatsApp Cloud API channel.
   * Encrypts access_token at rest (AES-256-GCM) and never exposes it back to clients or logs.
   */
  async configureMetaChannelCredentials(
    actor: AuthenticatedCommActor,
    channelId: string,
    input: {
      meta_waba_id?: string | null;
      meta_phone_number_id?: string | null;
      phone?: string | null;
      access_token?: string | null;
    },
    ip?: string | null
  ): Promise<CommChannelPublicView> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageChannels',
      'Apenas administradores podem configurar credenciais de canais da Central.'
    );
    if (!settings.official_module_enabled) {
      const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
      throw new CommDomainError(403, err.code, err.message);
    }

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }
    if (channel.provider !== 'meta_cloud') {
      throw new CommDomainError(
        400,
        'META_CONFIG_ONLY_FOR_META_CHANNEL',
        'A configuração da WhatsApp Cloud API aplica-se apenas a canais oficiais da Meta.'
      );
    }

    let nextWabaId = channel.meta_waba_id;
    if (input.meta_waba_id !== undefined) {
      const trimmed = String(input.meta_waba_id || '').trim();
      if (!trimmed) {
        nextWabaId = null;
      } else {
        if (!isValidMetaNumericId(trimmed)) {
          throw new CommDomainError(
            400,
            'INVALID_META_WABA_ID',
            'WABA ID inválido. Informe apenas dígitos.'
          );
        }
        nextWabaId = trimmed;
      }
    }

    let nextPhoneNumberId = channel.meta_phone_number_id;
    if (input.meta_phone_number_id !== undefined) {
      const trimmed = String(input.meta_phone_number_id || '').trim();
      if (!trimmed) {
        nextPhoneNumberId = null;
      } else {
        if (!isValidMetaNumericId(trimmed)) {
          throw new CommDomainError(
            400,
            'INVALID_META_PHONE_NUMBER_ID',
            'Phone Number ID inválido. Informe apenas dígitos.'
          );
        }
        const conflicting = await commRepository.findChannelByMetaPhoneNumberId(trimmed, channel.id);
        if (conflicting) {
          throw new CommDomainError(
            409,
            'CHANNEL_META_PHONE_ID_CONFLICT',
            'Este Phone Number ID da Meta já está vinculado a outro canal.'
          );
        }
        nextPhoneNumberId = trimmed;
      }
    }

    let nextPhone = channel.phone_e164;
    if (input.phone !== undefined) {
      const trimmed = String(input.phone || '').trim();
      if (!trimmed) {
        nextPhone = null;
      } else {
        const normalized = normalizePhoneE164(trimmed);
        if (!normalized) {
          throw new CommDomainError(400, 'INVALID_PHONE', 'Número de telefone inválido.');
        }
        await assertPhoneExclusivity({
          organizationId: actor.organizationId,
          provider: 'meta_cloud',
          phoneE164: normalized,
          excludeChannelId: channel.id
        });
        nextPhone = normalized;
      }
    }

    let nextEncryptedCredentials = channel.credentials_encrypted;
    let updatedAccessToken = false;
    if (typeof input.access_token === 'string' && input.access_token.trim().length > 0) {
      const cleanToken = input.access_token.trim();
      if (cleanToken.length < 20 || cleanToken.length > 4096) {
        throw new CommDomainError(
          400,
          'INVALID_META_ACCESS_TOKEN',
          'Token de acesso da Meta com tamanho inválido.'
        );
      }
      nextEncryptedCredentials = encryptChannelSecret(JSON.stringify({ accessToken: cleanToken }));
      updatedAccessToken = true;
    }

    const credentialsOrIdChanged =
      updatedAccessToken ||
      nextPhoneNumberId !== channel.meta_phone_number_id ||
      nextWabaId !== channel.meta_waba_id;

    const timestamp = nowIso();
    const saved = await commRepository.upsertChannel({
      ...channel,
      meta_waba_id: nextWabaId,
      meta_phone_number_id: nextPhoneNumberId,
      phone_e164: nextPhone,
      credentials_encrypted: nextEncryptedCredentials,
      // Any change to token, Phone Number ID, or WABA ID requires re-validation against Meta Graph API
      status: credentialsOrIdChanged ? 'disconnected' : channel.status,
      last_error_code: credentialsOrIdChanged ? null : channel.last_error_code,
      last_error_message: credentialsOrIdChanged ? null : channel.last_error_message,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.meta_config_updated',
      resourceType: 'comm_channel',
      resourceId: saved.id,
      details: {
        has_meta_waba_id: Boolean(saved.meta_waba_id),
        has_meta_phone_number_id: Boolean(saved.meta_phone_number_id),
        updated_access_token: updatedAccessToken,
        has_credentials: Boolean(saved.credentials_encrypted)
      },
      ip
    });

    return toPublicChannelView(saved);
  },

  async listMetaApprovedTemplates(
    actor: AuthenticatedCommActor,
    channelId: string
  ): Promise<{
    ok: boolean;
    code: string;
    userMessage: string;
    templates: MetaApprovedTemplateSummary[];
  }> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');
    if (!settings.official_module_enabled) {
      const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
      throw new CommDomainError(403, err.code, err.message);
    }

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }
    if (channel.provider !== 'meta_cloud') {
      throw new CommDomainError(
        400,
        'TEMPLATES_ONLY_FOR_META_CLOUD',
        'A consulta de templates aprovados aplica-se apenas a canais oficiais da WhatsApp Cloud API.'
      );
    }

    return fetchMetaApprovedTemplates(channel);
  },

  async initiateChannelConnection(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageChannels');

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    if (channel.provider === 'evolution' && !channel.risk_ack_accepted_at) {
      const err = formatUserFriendlyCommError('EVOLUTION_RISK_ACK_REQUIRED');
      throw new CommDomainError(400, err.code, err.message);
    }

    if (channel.provider === 'meta_cloud' && !settings.official_module_enabled) {
      const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
      throw new CommDomainError(403, err.code, err.message);
    }

    await assertPhoneExclusivity({
      organizationId: actor.organizationId,
      provider: channel.provider,
      phoneE164: channel.phone_e164,
      excludeChannelId: channel.id
    });

    let workingChannel = channel;
    if (workingChannel.provider === 'evolution' && !workingChannel.external_instance_id) {
      workingChannel = {
        ...workingChannel,
        external_instance_id: buildHubInstanceName(actor.organizationId, workingChannel.id)
      };
    }

    const adapter = getProviderAdapter(workingChannel.provider);
    const result = await adapter.initiateConnection(workingChannel);
    const timestamp = nowIso();

    const discoveredPhone =
      typeof result.details?.connectedPhone === 'string' && result.details.connectedPhone
        ? normalizePhoneE164(result.details.connectedPhone)
        : '';
    const effectivePhone = discoveredPhone || workingChannel.phone_e164;

    if (effectivePhone && effectivePhone !== workingChannel.phone_e164) {
      await assertPhoneExclusivity({
        organizationId: actor.organizationId,
        provider: workingChannel.provider,
        phoneE164: effectivePhone,
        excludeChannelId: workingChannel.id
      });
    }

    // Configure Evolution v2 authenticated webhook automatically when a public HTTPS URL is available
    let webhookSecretHash = workingChannel.webhook_secret_hash;
    let webhookConfigured = false;
    let webhookNotice: string | undefined;

    if (result.ok && workingChannel.provider === 'evolution' && adapter.configureWebhook) {
      const publicBase = resolvePublicWebhookBaseUrl();
      if (publicBase) {
        const rawWebhookSecret = crypto.randomBytes(32).toString('hex');
        const webhookUrl = `${publicBase}/api/comm/webhooks/evolution/${encodeURIComponent(workingChannel.id)}`;
        const whRes = await adapter.configureWebhook({
          channel: workingChannel,
          webhookUrl,
          webhookSecret: rawWebhookSecret
        });
        if (whRes.ok) {
          webhookSecretHash = hashWebhookSecret(rawWebhookSecret);
          webhookConfigured = true;
        } else {
          webhookNotice = `Conexão iniciada, mas a configuração automática de webhook falhou: ${whRes.userMessage}`;
        }
      } else {
        webhookNotice =
          'URL pública HTTPS não configurada (COMM_WEBHOOK_PUBLIC_URL / APP_URL). Recebimento automático de webhooks só funcionará após configurar URL pública HTTPS.';
      }
    }

    const updated = await commRepository.upsertChannel({
      ...workingChannel,
      phone_e164: effectivePhone || null,
      webhook_secret_hash: webhookSecretHash,
      status: result.status || workingChannel.status,
      last_error_code: result.ok ? null : result.code,
      last_error_message: result.ok ? null : result.userMessage,
      last_checked_at: timestamp,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.connect_requested',
      resourceType: 'comm_channel',
      resourceId: workingChannel.id,
      status: result.ok ? 'success' : 'failed',
      details: {
        provider: workingChannel.provider,
        resultCode: result.code,
        status: updated.status,
        webhookConfigured
      },
      ip
    });

    const responseResult: ProviderActionResult = {
      ...result,
      details: {
        ...(result.details || {}),
        webhookConfigured,
        ...(webhookNotice ? { webhookNotice } : {})
      }
    };

    return { result: responseResult, channel: toPublicChannelView(updated) };
  },

  async checkChannelStatus(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    const adapter = getProviderAdapter(channel.provider);
    const result = await adapter.checkConnectionStatus(channel);
    const timestamp = nowIso();

    const discoveredPhone =
      typeof result.details?.connectedPhone === 'string' && result.details.connectedPhone
        ? normalizePhoneE164(result.details.connectedPhone)
        : '';
    const effectivePhone = discoveredPhone || channel.phone_e164;

    if (effectivePhone && effectivePhone !== channel.phone_e164) {
      await assertPhoneExclusivity({
        organizationId: actor.organizationId,
        provider: channel.provider,
        phoneE164: effectivePhone,
        excludeChannelId: channel.id
      });
    }

    let webhookSecretHash = channel.webhook_secret_hash;
    let webhookSynced = false;
    if (
      channel.provider === 'evolution' &&
      result.ok &&
      (result.status === 'connected' || result.status === 'connecting') &&
      adapter.configureWebhook
    ) {
      const publicBase = resolvePublicWebhookBaseUrl();
      if (publicBase) {
        const whInspection = await inspectEvolutionWebhook(channel);
        if (whInspection.needsSync) {
          const rawWebhookSecret = crypto.randomBytes(32).toString('hex');
          const webhookUrl = `${publicBase}/api/comm/webhooks/evolution/${encodeURIComponent(channel.id)}`;
          const whRes = await adapter.configureWebhook({
            channel: {
              ...channel,
              phone_e164: effectivePhone || null,
              status: result.status || channel.status
            },
            webhookUrl,
            webhookSecret: rawWebhookSecret
          });
          if (whRes.ok) {
            webhookSecretHash = hashWebhookSecret(rawWebhookSecret);
            webhookSynced = true;
          }
        }
      }
    }

    const updated = await commRepository.upsertChannel({
      ...channel,
      phone_e164: effectivePhone || null,
      webhook_secret_hash: webhookSecretHash,
      status: result.status || channel.status,
      last_error_code: result.ok ? null : result.code,
      last_error_message: result.ok ? null : result.userMessage,
      last_checked_at: timestamp,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.status_checked',
      resourceType: 'comm_channel',
      resourceId: channel.id,
      status: result.ok ? 'success' : 'failed',
      details: {
        provider: channel.provider,
        resultCode: result.code,
        status: updated.status,
        ...(webhookSynced ? { webhookSynced: true } : {})
      },
      ip
    });

    const responseResult: ProviderActionResult = webhookSynced
      ? {
          ...result,
          details: {
            ...(result.details || {}),
            webhookConfigured: true
          }
        }
      : result;

    return { result: responseResult, channel: toPublicChannelView(updated) };
  },

  async diagnoseChannel(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ diagnostics: EvolutionChannelDiagnostics }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewOverview');

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    if (channel.provider !== 'evolution') {
      throw new CommDomainError(
        400,
        'DIAGNOSTICS_ONLY_FOR_EVOLUTION',
        'O diagnóstico avançado de instância está disponível apenas para canais Evolution API.'
      );
    }

    const diagnostics = await diagnoseEvolutionChannel(channel);
    const dedicatedToProspecting =
      await masterProspectingService.isOrganizationDedicatedToProspecting(actor.organizationId);
    if (dedicatedToProspecting) {
      diagnostics.checks.push({
        key: 'bot_routing',
        label: 'Roteamento do Bot de Agendamento',
        status: 'warning',
        code: 'ORG_DEDICATED_TO_B2B_PROSPECTING',
        message:
          'Esta organização está selecionada na Prospecção B2B (Luna) do Painel Master. Enquanto esse vínculo existir, o bot de agendamento fica suspenso neste canal.'
      });
      if (diagnostics.overallStatus === 'healthy') {
        diagnostics.overallStatus = 'degraded';
      }
      if (
        !diagnostics.recommendedAction ||
        diagnostics.recommendedAction.startsWith('Canal pronto')
      ) {
        diagnostics.recommendedAction =
          'Remova esta organização da Prospecção B2B (Painel Master) para voltar a responder o bot de agendamento neste chip.';
      }
    }

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.diagnosed',
      resourceType: 'comm_channel',
      resourceId: channel.id,
      status: diagnostics.overallStatus === 'error' ? 'failed' : 'success',
      details: {
        provider: channel.provider,
        overallStatus: diagnostics.overallStatus,
        liveState: diagnostics.liveState,
        webhookReady: diagnostics.webhookReady,
        ...(dedicatedToProspecting ? { dedicatedToProspecting: true } : {})
      },
      ip
    });

    return { diagnostics };
  },

  async reconnectChannel(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageChannels');

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    if (channel.provider !== 'evolution') {
      return this.initiateChannelConnection(actor, channelId, ip);
    }

    if (!channel.risk_ack_accepted_at) {
      const err = formatUserFriendlyCommError('EVOLUTION_RISK_ACK_REQUIRED');
      throw new CommDomainError(400, err.code, err.message);
    }

    let workingChannel = channel;
    if (!workingChannel.external_instance_id) {
      workingChannel = {
        ...workingChannel,
        external_instance_id: buildHubInstanceName(actor.organizationId, workingChannel.id)
      };
    }

    const adapter = getProviderAdapter('evolution');
    const result = adapter.reconnect
      ? await adapter.reconnect(workingChannel)
      : await adapter.initiateConnection(workingChannel);
    const timestamp = nowIso();

    const discoveredPhone =
      typeof result.details?.connectedPhone === 'string' && result.details.connectedPhone
        ? normalizePhoneE164(result.details.connectedPhone)
        : '';
    const effectivePhone = discoveredPhone || workingChannel.phone_e164;

    if (effectivePhone && effectivePhone !== workingChannel.phone_e164) {
      await assertPhoneExclusivity({
        organizationId: actor.organizationId,
        provider: 'evolution',
        phoneE164: effectivePhone,
        excludeChannelId: workingChannel.id
      });
    }

    let webhookSecretHash = workingChannel.webhook_secret_hash;
    let webhookConfigured = false;
    let webhookNotice: string | undefined;

    if (result.ok && adapter.configureWebhook) {
      const publicBase = resolvePublicWebhookBaseUrl();
      if (publicBase) {
        const rawWebhookSecret = crypto.randomBytes(32).toString('hex');
        const webhookUrl = `${publicBase}/api/comm/webhooks/evolution/${encodeURIComponent(workingChannel.id)}`;
        const whRes = await adapter.configureWebhook({
          channel: workingChannel,
          webhookUrl,
          webhookSecret: rawWebhookSecret
        });
        if (whRes.ok) {
          webhookSecretHash = hashWebhookSecret(rawWebhookSecret);
          webhookConfigured = true;
        } else {
          webhookNotice = `Reconexão executada, mas a sincronização do webhook falhou: ${whRes.userMessage}`;
        }
      } else {
        webhookNotice =
          'URL pública HTTPS não configurada (COMM_WEBHOOK_PUBLIC_URL / APP_URL). Webhook automático aguardando URL HTTPS pública.';
      }
    }

    const updated = await commRepository.upsertChannel({
      ...workingChannel,
      phone_e164: effectivePhone || null,
      webhook_secret_hash: webhookSecretHash,
      status: result.status || workingChannel.status,
      last_error_code: result.ok ? null : result.code,
      last_error_message: result.ok ? null : result.userMessage,
      last_checked_at: timestamp,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.reconnect_requested',
      resourceType: 'comm_channel',
      resourceId: workingChannel.id,
      status: result.ok ? 'success' : 'failed',
      details: {
        provider: 'evolution',
        resultCode: result.code,
        status: updated.status,
        webhookConfigured
      },
      ip
    });

    return {
      result: {
        ...result,
        details: {
          ...(result.details || {}),
          webhookConfigured,
          ...(webhookNotice ? { webhookNotice } : {})
        }
      },
      channel: toPublicChannelView(updated)
    };
  },

  async disconnectChannel(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ result: ProviderActionResult; channel: CommChannelPublicView }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageChannels');

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    const adapter = getProviderAdapter(channel.provider);
    const result = await adapter.disconnect(channel);
    const timestamp = nowIso();

    const updated = await commRepository.upsertChannel({
      ...channel,
      status: result.ok ? 'disconnected' : result.status || 'error',
      last_error_code: result.ok ? null : result.code,
      last_error_message: result.ok ? null : result.userMessage,
      last_checked_at: timestamp,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.disconnected',
      resourceType: 'comm_channel',
      resourceId: channel.id,
      status: result.ok ? 'success' : 'failed',
      details: {
        provider: channel.provider,
        resultCode: result.code
      },
      ip
    });

    return { result, channel: toPublicChannelView(updated) };
  },

  async deleteChannel(
    actor: AuthenticatedCommActor,
    channelId: string,
    ip?: string | null
  ): Promise<{ remoteResult?: ProviderActionResult }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageChannels');

    const existing = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!existing) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado.');
    }

    const adapter = getProviderAdapter(existing.provider);
    let remoteResult: ProviderActionResult | undefined;
    if (adapter.deleteInstance) {
      remoteResult = await adapter.deleteInstance(existing);
      if (!remoteResult.ok && remoteResult.code === 'LEGACY_INSTANCE_COLLISION_FORBIDDEN') {
        throw new CommDomainError(403, remoteResult.code, remoteResult.userMessage);
      }
    }

    await commRepository.deleteChannel(actor.organizationId, channelId);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.channel.deleted',
      resourceType: 'comm_channel',
      resourceId: channelId,
      status: remoteResult && !remoteResult.ok ? 'failed' : 'success',
      details: {
        provider: existing.provider,
        phone_e164: existing.phone_e164,
        remoteDeleteCode: remoteResult?.code || null
      },
      ip
    });

    return { ...(remoteResult ? { remoteResult } : {}) };
  },

  async listContacts(actor: AuthenticatedCommActor, limit = 100): Promise<CommContact[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');
    return commRepository.listContacts(actor.organizationId, limit);
  },

  async upsertContact(
    actor: AuthenticatedCommActor,
    input: UpsertContactInput,
    ip?: string | null
  ): Promise<CommContact> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageContacts');

    const phoneE164 = normalizePhoneE164(input.phone);
    if (!phoneE164) {
      throw new CommDomainError(400, 'INVALID_PHONE', 'Número de telefone inválido para o contato.');
    }

    const [existing, suppression] = await Promise.all([
      commRepository.getContactByPhone(actor.organizationId, phoneE164),
      commRepository.getSuppression(actor.organizationId, phoneE164)
    ]);

    const timestamp = nowIso();
    const isSuppressed = Boolean(suppression) || Boolean(existing?.suppressed);
    const record: CommContact = {
      id: existing?.id || crypto.randomUUID(),
      organization_id: actor.organizationId,
      phone_e164: phoneE164,
      name: String(input.name ?? existing?.name ?? '').trim().slice(0, 140),
      email:
        input.email !== undefined
          ? input.email
            ? String(input.email).trim().toLowerCase().slice(0, 180)
            : null
          : existing?.email || null,
      client_id: input.client_id !== undefined ? input.client_id : existing?.client_id || null,
      source_product: input.source_product || existing?.source_product || 'manual',
      opt_in_status: isSuppressed ? 'opted_out' : existing?.opt_in_status || 'unknown',
      consent_source: existing?.consent_source || null,
      consent_at: existing?.consent_at || null,
      opted_out_at: isSuppressed ? existing?.opted_out_at || suppression?.created_at || timestamp : existing?.opted_out_at || null,
      opt_out_reason: isSuppressed ? existing?.opt_out_reason || suppression?.reason || 'suppressed' : existing?.opt_out_reason || null,
      suppressed: isSuppressed,
      suppressed_at: isSuppressed ? existing?.suppressed_at || suppression?.created_at || timestamp : null,
      metadata_json: input.metadata_json ?? existing?.metadata_json ?? {},
      created_at: existing?.created_at || timestamp,
      updated_at: timestamp
    };

    const saved = await commRepository.upsertContact(record);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: existing ? 'comm.contact.updated' : 'comm.contact.created',
      resourceType: 'comm_contact',
      resourceId: saved.id,
      details: {
        phone_e164: saved.phone_e164,
        source_product: saved.source_product,
        suppressed: saved.suppressed
      },
      ip
    });

    return saved;
  },

  async recordConsent(
    actor: AuthenticatedCommActor,
    contactId: string,
    input: { consentSource: string; removeSuppression?: boolean },
    ip?: string | null
  ): Promise<CommContact> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageConsentAndOptOut');

    const contact = await commRepository.getContactById(actor.organizationId, contactId);
    if (!contact) {
      throw new CommDomainError(404, 'CONTACT_NOT_FOUND', 'Contato não encontrado.');
    }

    const consentSource = String(input.consentSource || '').trim();
    if (!consentSource || consentSource.length > 160) {
      throw new CommDomainError(400, 'INVALID_CONSENT_SOURCE', 'Informe a origem do consentimento.');
    }

    const suppression = await commRepository.getSuppression(actor.organizationId, contact.phone_e164);
    if (suppression && !input.removeSuppression) {
      throw new CommDomainError(
        409,
        'CONTACT_SUPPRESSED',
        'Este número está na lista de supressão. Confirme a remoção da supressão mediante novo consentimento explícito.'
      );
    }

    if (suppression && input.removeSuppression) {
      await commRepository.removeSuppression(actor.organizationId, contact.phone_e164);
    }

    const timestamp = nowIso();
    const saved = await commRepository.upsertContact({
      ...contact,
      opt_in_status: 'opted_in',
      consent_source: consentSource,
      consent_at: timestamp,
      opted_out_at: null,
      opt_out_reason: null,
      suppressed: false,
      suppressed_at: null,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.contact.consent_recorded',
      resourceType: 'comm_contact',
      resourceId: saved.id,
      details: {
        consent_source: consentSource,
        removed_suppression: Boolean(suppression && input.removeSuppression)
      },
      ip
    });

    return saved;
  },

  async recordOptOut(
    actor: AuthenticatedCommActor,
    input: { contactId?: string; phone?: string; reason?: string; source?: string },
    ip?: string | null
  ): Promise<{ suppression: CommSuppression; contact: CommContact | null }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageConsentAndOptOut');

    let contact: CommContact | null = null;
    if (input.contactId) {
      contact = await commRepository.getContactById(actor.organizationId, input.contactId);
      if (!contact) {
        throw new CommDomainError(404, 'CONTACT_NOT_FOUND', 'Contato não encontrado.');
      }
    }

    const phoneE164 = contact?.phone_e164 || normalizePhoneE164(input.phone);
    if (!phoneE164) {
      throw new CommDomainError(400, 'INVALID_PHONE', 'Informe um contato ou telefone válido para opt-out.');
    }

    if (!contact) {
      contact = await commRepository.getContactByPhone(actor.organizationId, phoneE164);
    }

    const timestamp = nowIso();
    const reason = String(input.reason || 'Solicitação de descadastro (opt-out)').trim().slice(0, 200);
    const source = String(input.source || 'admin_panel').trim().slice(0, 80);

    const suppression = await commRepository.upsertSuppression({
      id: crypto.randomUUID(),
      organization_id: actor.organizationId,
      phone_e164: phoneE164,
      reason,
      source,
      created_by_user_id: actor.userId,
      created_at: timestamp
    });

    let updatedContact: CommContact | null = null;
    if (contact) {
      updatedContact = await commRepository.upsertContact({
        ...contact,
        opt_in_status: 'opted_out',
        opted_out_at: timestamp,
        opt_out_reason: reason,
        suppressed: true,
        suppressed_at: timestamp,
        updated_at: timestamp
      });
    }

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.contact.opted_out',
      resourceType: 'comm_suppression',
      resourceId: suppression.id,
      details: {
        phone_e164: phoneE164,
        contact_id: updatedContact?.id || null,
        reason,
        source
      },
      ip
    });

    return { suppression, contact: updatedContact };
  },

  async listSuppressions(actor: AuthenticatedCommActor, limit = 200): Promise<CommSuppression[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');
    return commRepository.listSuppressions(actor.organizationId, limit);
  },

  async removeSuppression(
    actor: AuthenticatedCommActor,
    rawPhone: string,
    ip?: string | null
  ): Promise<boolean> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canManageConsentAndOptOut');

    const phoneE164 = normalizePhoneE164(rawPhone);
    if (!phoneE164) {
      throw new CommDomainError(400, 'INVALID_PHONE', 'Telefone inválido.');
    }

    const removed = await commRepository.removeSuppression(actor.organizationId, phoneE164);
    const contact = await commRepository.getContactByPhone(actor.organizationId, phoneE164);
    if (contact && contact.suppressed) {
      await commRepository.upsertContact({
        ...contact,
        suppressed: false,
        suppressed_at: null,
        opt_in_status: 'unknown',
        updated_at: nowIso()
      });
    }

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.suppression.removed',
      resourceType: 'comm_suppression',
      resourceId: phoneE164,
      details: { removed },
      ip
    });

    return removed;
  },

  async listConversations(actor: AuthenticatedCommActor, limit = 100): Promise<CommConversation[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');
    return commRepository.listConversations(actor.organizationId, limit);
  },

  async openOrGetConversation(
    actor: AuthenticatedCommActor,
    input: { channelId: string; contactId: string; sourceProduct?: CommSourceProduct },
    ip?: string | null
  ): Promise<CommConversation> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');

    const [channel, contact] = await Promise.all([
      commRepository.getChannelById(actor.organizationId, input.channelId),
      commRepository.getContactById(actor.organizationId, input.contactId)
    ]);

    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado nesta organização.');
    }
    if (!contact) {
      throw new CommDomainError(404, 'CONTACT_NOT_FOUND', 'Contato não encontrado nesta organização.');
    }

    const existing = await commRepository.findConversationByChannelAndContact(
      actor.organizationId,
      channel.id,
      contact.id
    );
    if (existing && existing.control_state !== 'CLOSED') {
      return existing;
    }

    const timestamp = nowIso();
    const record: CommConversation = {
      id: crypto.randomUUID(),
      organization_id: actor.organizationId,
      channel_id: channel.id,
      contact_id: contact.id,
      control_state: 'BOT_ACTIVE',
      assigned_user_id: null,
      human_paused_until: null,
      takeover_reason: null,
      source_product: input.sourceProduct || contact.source_product || 'manual',
      last_inbound_at: null,
      last_outbound_at: null,
      last_message_at: null,
      unread_count: 0,
      created_at: timestamp,
      updated_at: timestamp
    };

    const saved = await commRepository.upsertConversation(record);
    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.conversation.opened',
      resourceType: 'comm_conversation',
      resourceId: saved.id,
      details: {
        channel_id: channel.id,
        contact_id: contact.id,
        source_product: saved.source_product
      },
      ip
    });

    return saved;
  },

  async listMessages(
    actor: AuthenticatedCommActor,
    conversationId: string,
    limit = 100
  ): Promise<CommMessage[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }
    return commRepository.listMessages(actor.organizationId, conversationId, limit);
  },

  /**
   * Records a conversation message in the shared history WITHOUT performing real outbound sending.
   * Automated outbound attempts are strictly checked against Human Takeover, Closed state, and Opt-out/Suppression.
   */
  async recordMessage(
    actor: AuthenticatedCommActor,
    input: RecordMessageInput,
    ip?: string | null
  ): Promise<{
    created: boolean;
    message: CommMessage;
    eligibility?: AutomationEligibilityResult;
    deliveryExecuted: false;
  }> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');

    const conversation = await commRepository.getConversationById(
      actor.organizationId,
      input.conversationId
    );
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }

    const [channel, contact] = await Promise.all([
      commRepository.getChannelById(actor.organizationId, conversation.channel_id),
      commRepository.getContactById(actor.organizationId, conversation.contact_id)
    ]);
    if (!channel || !contact) {
      throw new CommDomainError(404, 'CONVERSATION_RELATIONS_MISSING', 'Canal ou contato da conversa não encontrado.');
    }

    const body = String(input.body || '').trim();
    if (!body || body.length > 4096) {
      throw new CommDomainError(400, 'INVALID_MESSAGE_BODY', 'O conteúdo da mensagem deve ter entre 1 e 4096 caracteres.');
    }

    const actorType: CommActorType =
      input.actorType || (input.direction === 'inbound' ? 'contact' : 'human');

    let status: CommMessageStatus = input.direction === 'inbound' ? 'received' : 'queued';
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let eligibility: AutomationEligibilityResult | undefined;

    if (input.direction === 'outbound' && actorType === 'automation') {
      const startOfDayIso = getStartOfLocalDayIso(settings.timezone);
      const [suppression, automatedMessagesToday] = await Promise.all([
        commRepository.getSuppression(actor.organizationId, contact.phone_e164),
        commRepository.countAutomatedOutboundMessagesSince(
          actor.organizationId,
          contact.id,
          startOfDayIso
        )
      ]);
      eligibility = evaluateAutomationEligibility({
        conversation,
        contact,
        suppression,
        settings,
        automatedMessagesToday
      });
      if (!eligibility.allowed) {
        status = 'blocked';
        errorCode = eligibility.reasonCode;
        errorMessage = eligibility.reasonMessage;
      }
    } else if (input.direction === 'outbound' && actorType === 'human') {
      const suppression = await commRepository.getSuppression(actor.organizationId, contact.phone_e164);
      if (suppression || contact.suppressed || contact.opt_in_status === 'opted_out') {
        const err = formatUserFriendlyCommError('CONTACT_OPTED_OUT');
        status = 'blocked';
        errorCode = err.code;
        errorMessage = err.message;
      }
    }

    const timestamp = nowIso();
    const record: CommMessage = {
      id: crypto.randomUUID(),
      organization_id: actor.organizationId,
      conversation_id: conversation.id,
      channel_id: channel.id,
      contact_id: contact.id,
      provider: channel.provider,
      external_message_id: input.externalMessageId ? String(input.externalMessageId).trim() : null,
      direction: input.direction,
      message_type: String(input.messageType || 'text').trim().slice(0, 40),
      body,
      template_name: input.templateName ? String(input.templateName).trim().slice(0, 120) : null,
      template_category: input.templateCategory ? String(input.templateCategory).trim().slice(0, 40) : null,
      status,
      error_code: errorCode,
      error_message: errorMessage,
      actor_type: actorType,
      actor_user_id: actorType === 'human' ? actor.userId : null,
      idempotency_key: input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 160) : null,
      metadata_json: {
        ...(input.metadata || {}),
        foundation_recording_only: true
      },
      created_at: timestamp,
      updated_at: timestamp
    };

    const { created, message } = await commRepository.insertMessageIdempotent(record);

    if (created) {
      await commRepository.upsertConversation({
        ...conversation,
        last_inbound_at:
          input.direction === 'inbound' ? timestamp : conversation.last_inbound_at,
        last_outbound_at:
          input.direction === 'outbound' && status !== 'blocked'
            ? timestamp
            : conversation.last_outbound_at,
        last_message_at: timestamp,
        unread_count:
          input.direction === 'inbound'
            ? conversation.unread_count + 1
            : conversation.unread_count,
        updated_at: timestamp
      });

      if (status === 'blocked') {
        await writeAudit({
          organizationId: actor.organizationId,
          actor,
          action: 'comm.message.blocked',
          resourceType: 'comm_message',
          resourceId: message.id,
          status: 'denied',
          details: {
            conversation_id: conversation.id,
            actor_type: actorType,
            error_code: errorCode
          },
          ip
        });
      }
    }

    return {
      created,
      message,
      ...(eligibility ? { eligibility } : {}),
      deliveryExecuted: false
    };
  },

  async takeOverConversation(
    actor: AuthenticatedCommActor,
    conversationId: string,
    input: { pauseMinutes?: number | null; reason?: string } = {},
    ip?: string | null
  ): Promise<CommConversation> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canHandleHumanTakeover',
      'Você não possui permissão para assumir atendimento humano nesta organização.'
    );

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }

    let pauseUntil: string | null = null;
    if (input.pauseMinutes !== undefined && input.pauseMinutes !== null) {
      const minutes = Math.floor(Number(input.pauseMinutes));
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
        throw new CommDomainError(400, 'INVALID_TAKEOVER_PAUSE', 'Tempo de pausa deve ficar entre 1 e 1440 minutos.');
      }
      pauseUntil = new Date(Date.now() + minutes * 60_000).toISOString();
    } else if (settings.auto_resume_bot_after_pause) {
      pauseUntil = new Date(
        Date.now() + settings.human_takeover_default_pause_minutes * 60_000
      ).toISOString();
    }

    const timestamp = nowIso();
    const updated = await commRepository.upsertConversation({
      ...conversation,
      control_state: 'HUMAN_ACTIVE',
      assigned_user_id: actor.userId,
      human_paused_until: pauseUntil,
      takeover_reason: input.reason ? String(input.reason).trim().slice(0, 200) : 'Atendimento humano assumido',
      unread_count: 0,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.conversation.human_takeover',
      resourceType: 'comm_conversation',
      resourceId: updated.id,
      details: {
        assigned_user_id: updated.assigned_user_id,
        human_paused_until: updated.human_paused_until,
        reason: updated.takeover_reason
      },
      ip
    });

    return updated;
  },

  async releaseConversationToBot(
    actor: AuthenticatedCommActor,
    conversationId: string,
    ip?: string | null
  ): Promise<CommConversation> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canHandleHumanTakeover',
      'Você não possui permissão para liberar a conversa para automação.'
    );

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }

    const contact = await commRepository.getContactById(actor.organizationId, conversation.contact_id);
    if (contact) {
      const suppression = await commRepository.getSuppression(actor.organizationId, contact.phone_e164);
      if (suppression || contact.suppressed || contact.opt_in_status === 'opted_out') {
        throw new CommDomainError(
          409,
          'CONTACT_OPTED_OUT',
          'Não é possível reativar automação para um contato em opt-out ou lista de supressão.'
        );
      }
    }

    const timestamp = nowIso();
    const updated = await commRepository.upsertConversation({
      ...conversation,
      control_state: 'BOT_ACTIVE',
      assigned_user_id: null,
      human_paused_until: null,
      takeover_reason: null,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.conversation.released_to_bot',
      resourceType: 'comm_conversation',
      resourceId: updated.id,
      ip
    });

    return updated;
  },

  async unlockConversationAi(
    actor: AuthenticatedCommActor,
    conversationId: string,
    ip?: string | null
  ): Promise<{ conversation: CommConversation; suppressionRemoved: boolean }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canHandleHumanTakeover',
      'Você não possui permissão para desbloquear o atendimento por IA.'
    );

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }

    const timestamp = nowIso();
    let suppressionRemoved = false;
    const contact = await commRepository.getContactById(actor.organizationId, conversation.contact_id);

    if (contact) {
      const suppression = await commRepository.getSuppression(actor.organizationId, contact.phone_e164);
      const isOptedOut = Boolean(
        suppression || contact.suppressed || contact.opt_in_status === 'opted_out'
      );
      if (isOptedOut) {
        assertPermission(
          permissions,
          'canManageConsentAndOptOut',
          'Você não possui permissão para remover bloqueios de opt-out/supressão deste contato.'
        );
        if (suppression) {
          suppressionRemoved = await commRepository.removeSuppression(
            actor.organizationId,
            contact.phone_e164
          );
        }
        await commRepository.upsertContact({
          ...contact,
          suppressed: false,
          suppressed_at: null,
          opt_in_status: 'unknown',
          opted_out_at: null,
          opt_out_reason: null,
          updated_at: timestamp
        });
      }
    }

    const updated = await commRepository.upsertConversation({
      ...conversation,
      control_state: 'BOT_ACTIVE',
      assigned_user_id: null,
      human_paused_until: null,
      takeover_reason: null,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.conversation.ai_unlocked',
      resourceType: 'comm_conversation',
      resourceId: updated.id,
      details: {
        suppression_removed: suppressionRemoved
      },
      ip
    });

    return { conversation: updated, suppressionRemoved };
  },

  async closeConversation(
    actor: AuthenticatedCommActor,
    conversationId: string,
    ip?: string | null
  ): Promise<CommConversation> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canHandleHumanTakeover');

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }

    const timestamp = nowIso();
    const updated = await commRepository.upsertConversation({
      ...conversation,
      control_state: 'CLOSED',
      human_paused_until: null,
      unread_count: 0,
      updated_at: timestamp
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.conversation.closed',
      resourceType: 'comm_conversation',
      resourceId: updated.id,
      ip
    });

    return updated;
  },

  async checkAutomationEligibility(
    actor: AuthenticatedCommActor,
    conversationId: string
  ): Promise<AutomationEligibilityResult> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewConversations');

    const conversation = await commRepository.getConversationById(actor.organizationId, conversationId);
    if (!conversation) {
      throw new CommDomainError(404, 'CONVERSATION_NOT_FOUND', 'Conversa não encontrada.');
    }
    const contact = await commRepository.getContactById(actor.organizationId, conversation.contact_id);
    if (!contact) {
      throw new CommDomainError(404, 'CONTACT_NOT_FOUND', 'Contato da conversa não encontrado.');
    }
    const startOfDayIso = getStartOfLocalDayIso(settings.timezone);
    const [suppression, automatedMessagesToday] = await Promise.all([
      commRepository.getSuppression(actor.organizationId, contact.phone_e164),
      commRepository.countAutomatedOutboundMessagesSince(
        actor.organizationId,
        contact.id,
        startOfDayIso
      )
    ]);

    return evaluateAutomationEligibility({
      conversation,
      contact,
      suppression,
      settings,
      automatedMessagesToday
    });
  },

  async listEvents(actor: AuthenticatedCommActor, limit = 100): Promise<CommEvent[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewEvents');
    return commRepository.listEvents(actor.organizationId, limit);
  },

  async ingestEvent(
    actor: AuthenticatedCommActor,
    input: IngestEventInput,
    ip?: string | null
  ): Promise<{ duplicate: boolean; event: CommEvent }> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewEvents');

    const eventKey = String(input.eventKey || '').trim();
    if (!eventKey || eventKey.length > 200) {
      throw new CommDomainError(400, 'INVALID_EVENT_KEY', 'eventKey obrigatório para garantir idempotência.');
    }

    const source = String(input.source || '').trim();
    const eventType = String(input.eventType || '').trim();
    if (!source || !eventType) {
      throw new CommDomainError(400, 'INVALID_EVENT_METADATA', 'source e eventType são obrigatórios.');
    }

    const maxAttempts =
      input.maxAttempts !== undefined
        ? Math.max(1, Math.min(10, Math.floor(Number(input.maxAttempts))))
        : 3;

    const timestamp = nowIso();
    const record: CommEvent = {
      id: crypto.randomUUID(),
      organization_id: actor.organizationId,
      event_key: eventKey,
      direction: input.direction,
      source: source.slice(0, 60),
      provider: input.provider || null,
      event_type: eventType.slice(0, 100),
      payload_json: input.payload || {},
      status: 'pending',
      attempts: 0,
      max_attempts: maxAttempts,
      next_retry_at: null,
      last_error: null,
      processed_at: null,
      created_at: timestamp,
      updated_at: timestamp
    };

    const { created, event } = await commRepository.recordEventIdempotent(record);

    if (created) {
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.event.ingested',
        resourceType: 'comm_event',
        resourceId: event.id,
        details: {
          event_key: event.event_key,
          direction: event.direction,
          source: event.source,
          event_type: event.event_type
        },
        ip
      });
    }

    return { duplicate: !created, event };
  },

  async recordEventAttempt(
    actor: AuthenticatedCommActor,
    eventId: string,
    input: { status: CommEventStatus; errorMessage?: string | null; nextRetryAt?: string | null },
    ip?: string | null
  ): Promise<CommEvent> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewEvents');

    const existing = await commRepository.getEventById(actor.organizationId, eventId);
    if (!existing) {
      throw new CommDomainError(404, 'EVENT_NOT_FOUND', 'Evento não encontrado.');
    }

    const timestamp = nowIso();
    const shouldIncrementAttempt =
      input.status === 'processing' || input.status === 'processed' || input.status === 'failed';
    const nextAttempts = shouldIncrementAttempt ? existing.attempts + 1 : existing.attempts;

    const updated = await commRepository.updateEventStatus(actor.organizationId, eventId, {
      status: input.status,
      attempts: nextAttempts,
      last_error: input.errorMessage !== undefined ? input.errorMessage : existing.last_error,
      next_retry_at: input.nextRetryAt !== undefined ? input.nextRetryAt : null,
      processed_at: input.status === 'processed' ? timestamp : existing.processed_at,
      updated_at: timestamp
    });

    if (!updated) {
      throw new CommDomainError(404, 'EVENT_NOT_FOUND', 'Evento não encontrado.');
    }

    if (input.status === 'failed' || input.status === 'cancelled') {
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: `comm.event.${input.status}`,
        resourceType: 'comm_event',
        resourceId: updated.id,
        status: input.status === 'failed' ? 'failed' : 'success',
        details: {
          attempts: updated.attempts,
          max_attempts: updated.max_attempts,
          last_error: updated.last_error
        },
        ip
      });
    }

    return updated;
  },

  async listAuditLogs(actor: AuthenticatedCommActor, limit = 100): Promise<CommAuditLog[]> {
    const { permissions } = await this.getPermissionsForActor(actor);
    assertPermission(permissions, 'canViewAuditLogs');
    return commRepository.listAuditLogs(actor.organizationId, limit);
  },

  /**
   * Safe manual individual text send for a connected Evolution API or Meta Cloud API channel.
   * Strictly single-recipient (no bulk/campaign loops), enforces tenant ownership,
   * provider access/risk rules, Meta 24h customer service window, opt-out/suppression list, and atomic idempotency.
   */
  async sendManualTextMessage(
    actor: AuthenticatedCommActor,
    channelId: string,
    input: { toPhone: string; body: string; idempotencyKey?: string | null },
    ip?: string | null
  ): Promise<{
    result: ProviderActionResult;
    message: CommMessage;
    conversation: CommConversation;
  }> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageChannels',
      'Apenas administradores podem realizar envio manual direto por um canal da Central.'
    );

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado nesta organização.');
    }
    if (channel.provider === 'evolution') {
      if (!channel.risk_ack_accepted_at) {
        const err = formatUserFriendlyCommError('EVOLUTION_RISK_ACK_REQUIRED');
        throw new CommDomainError(400, err.code, err.message);
      }
    } else if (channel.provider === 'meta_cloud') {
      if (!settings.official_module_enabled) {
        const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
        throw new CommDomainError(403, err.code, err.message);
      }
    } else {
      throw new CommDomainError(400, 'INVALID_PROVIDER', 'Provedor não suportado para envio manual.');
    }

    if (channel.status !== 'connected') {
      throw new CommDomainError(
        409,
        'CHANNEL_NOT_CONNECTED',
        channel.provider === 'meta_cloud'
          ? 'Valide e conecte o canal WhatsApp Cloud API antes de enviar mensagens.'
          : 'Conecte o canal Evolution API antes de enviar mensagens.'
      );
    }

    const toPhoneE164 = normalizePhoneE164(input.toPhone);
    if (!toPhoneE164) {
      throw new CommDomainError(400, 'INVALID_PHONE', 'Número de destino inválido.');
    }

    const body = String(input.body || '').trim();
    if (!body || body.length > 4096) {
      throw new CommDomainError(
        400,
        'INVALID_MESSAGE_BODY',
        'A mensagem deve ter entre 1 e 4096 caracteres.'
      );
    }

    const [existingContact, suppression] = await Promise.all([
      commRepository.getContactByPhone(actor.organizationId, toPhoneE164),
      commRepository.getSuppression(actor.organizationId, toPhoneE164)
    ]);

    const timestamp = nowIso();
    const isSuppressed = Boolean(suppression) || Boolean(existingContact?.suppressed);
    const contact: CommContact = existingContact
      ? existingContact
      : await commRepository.upsertContact({
          id: crypto.randomUUID(),
          organization_id: actor.organizationId,
          phone_e164: toPhoneE164,
          name: '',
          email: null,
          client_id: null,
          source_product: 'manual',
          opt_in_status: isSuppressed ? 'opted_out' : 'unknown',
          consent_source: null,
          consent_at: null,
          opted_out_at: isSuppressed ? suppression?.created_at || timestamp : null,
          opt_out_reason: isSuppressed ? suppression?.reason || 'suppressed' : null,
          suppressed: isSuppressed,
          suppressed_at: isSuppressed ? suppression?.created_at || timestamp : null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp
        });

    let conversation = await commRepository.findConversationByChannelAndContact(
      actor.organizationId,
      channel.id,
      contact.id
    );
    if (!conversation || conversation.control_state === 'CLOSED') {
      conversation = await commRepository.upsertConversation({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        channel_id: channel.id,
        contact_id: contact.id,
        control_state: 'HUMAN_ACTIVE',
        assigned_user_id: actor.userId,
        human_paused_until: null,
        takeover_reason: 'Envio manual iniciado por atendente',
        source_product: 'manual',
        last_inbound_at: null,
        last_outbound_at: null,
        last_message_at: null,
        unread_count: 0,
        created_at: timestamp,
        updated_at: timestamp
      });
    }

    const idempotencyKey =
      input.idempotencyKey && String(input.idempotencyKey).trim()
        ? String(input.idempotencyKey).trim().slice(0, 160)
        : `manual:${channel.id}:${crypto.randomUUID()}`;

    if (suppression || contact.suppressed || contact.opt_in_status === 'opted_out') {
      const err = formatUserFriendlyCommError('CONTACT_OPTED_OUT');
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: 'text',
        body,
        template_name: null,
        template_category: null,
        status: 'blocked',
        error_code: err.code,
        error_message: err.message,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: { manual_send: true },
        created_at: timestamp,
        updated_at: timestamp
      });
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.message.manual_send_blocked',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: { error_code: err.code, contact_id: contact.id, provider: channel.provider },
        ip
      });
      throw new CommDomainError(409, err.code, err.message);
    }

    // Official Meta Cloud API enforces a 24-hour customer service window for free-form text messages
    if (channel.provider === 'meta_cloud' && !isWithinMeta24hWindow(conversation.last_inbound_at)) {
      const err = formatUserFriendlyCommError('META_OUTSIDE_24H_WINDOW');
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: 'text',
        body,
        template_name: null,
        template_category: null,
        status: 'blocked',
        error_code: err.code,
        error_message: err.message,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: { manual_send: true, reason: 'outside_24h_window' },
        created_at: timestamp,
        updated_at: timestamp
      });
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.message.manual_send_blocked',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: {
          error_code: err.code,
          contact_id: contact.id,
          provider: channel.provider,
          last_inbound_at: conversation.last_inbound_at
        },
        ip
      });
      throw new CommDomainError(409, err.code, err.message);
    }

    const reservedAt = nowIso();
    const { created: reservationCreated, message: reservedMessage } =
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: channel.provider,
        external_message_id: null,
        direction: 'outbound',
        message_type: 'text',
        body,
        template_name: null,
        template_category: null,
        status: 'queued',
        error_code: null,
        error_message: null,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: { manual_send: true, dispatch_state: 'in_flight' },
        created_at: reservedAt,
        updated_at: reservedAt
      });

    if (!reservationCreated) {
      const existingDispatchState = String(
        (reservedMessage.metadata_json as Record<string, unknown> | null)?.dispatch_state || ''
      );
      if (reservedMessage.status === 'queued' || existingDispatchState === 'in_flight') {
        return {
          result: {
            ok: false,
            code: 'MESSAGE_DISPATCH_IN_PROGRESS',
            userMessage:
              'Esta mensagem já está em processamento para esta chave de idempotência. Aguarde a conclusão para evitar envio duplicado.',
            details: {
              messageId: reservedMessage.id,
              status: reservedMessage.status
            }
          },
          message: reservedMessage,
          conversation
        };
      }
      if (
        existingDispatchState === 'timeout_uncertain' ||
        reservedMessage.error_code === 'EVOLUTION_TIMEOUT' ||
        reservedMessage.error_code === 'META_TIMEOUT'
      ) {
        return {
          result: {
            ok: false,
            code: 'MESSAGE_TIMEOUT_UNCERTAIN',
            userMessage:
              channel.provider === 'meta_cloud'
                ? 'O envio anterior sofreu timeout na Meta Cloud API e a entrega é incerta. Não reenviamos automaticamente para evitar duplicidade.'
                : 'O envio anterior sofreu timeout na Evolution API e a entrega no WhatsApp é incerta. Não reenviamos automaticamente para evitar duplicidade.',
            details: {
              messageId: reservedMessage.id,
              status: reservedMessage.status
            }
          },
          message: reservedMessage,
          conversation
        };
      }
      const alreadyDelivered =
        reservedMessage.status === 'sent' ||
        reservedMessage.status === 'delivered' ||
        reservedMessage.status === 'read';
      return {
        result: {
          ok: alreadyDelivered,
          code: 'MESSAGE_ALREADY_SENT_IDEMPOTENT',
          userMessage: alreadyDelivered
            ? 'Mensagem já processada anteriormente para esta chave de idempotência.'
            : 'Esta chave de idempotência já foi utilizada em uma tentativa anterior sem sucesso. Utilize uma nova chave para tentar novamente.',
          details: {
            externalMessageId: reservedMessage.external_message_id,
            status: reservedMessage.status
          }
        },
        message: reservedMessage,
        conversation
      };
    }

    const adapter = getProviderAdapter(channel.provider);
    let sendRes: ProviderActionResult;
    try {
      sendRes = await adapter.sendText({
        channel,
        toPhoneE164,
        body,
        idempotencyKey
      });
    } catch (adapterErr: any) {
      sendRes = {
        ok: false,
        code:
          channel.provider === 'meta_cloud'
            ? 'META_UNEXPECTED_SEND_ERROR'
            : 'EVOLUTION_UNEXPECTED_SEND_ERROR',
        userMessage:
          channel.provider === 'meta_cloud'
            ? 'Falha inesperada ao acionar a WhatsApp Cloud API da Meta para envio de mensagem.'
            : 'Falha inesperada ao acionar o provedor Evolution API para envio de mensagem.',
        details: {
          errorName: String(adapterErr?.name || 'Error').slice(0, 64)
        }
      };
    }

    const sentAt = nowIso();
    const externalMessageId =
      typeof sendRes.details?.externalMessageId === 'string'
        ? sendRes.details.externalMessageId
        : null;
    const isTimeoutUncertain =
      !sendRes.ok && (sendRes.code === 'EVOLUTION_TIMEOUT' || sendRes.code === 'META_TIMEOUT');
    const finalDispatchState = sendRes.ok
      ? 'sent'
      : isTimeoutUncertain
        ? 'timeout_uncertain'
        : 'failed';

    const updatedMessage = await commRepository.updateMessage(actor.organizationId, reservedMessage.id, {
      external_message_id: externalMessageId,
      status: sendRes.ok ? 'sent' : 'failed',
      error_code: sendRes.ok ? null : sendRes.code,
      error_message: sendRes.ok ? null : sendRes.userMessage,
      metadata_json: {
        manual_send: true,
        dispatch_state: finalDispatchState
      },
      updated_at: sentAt
    });
    const message = updatedMessage || reservedMessage;

    const latestConv =
      (await commRepository.getConversationById(actor.organizationId, conversation.id)) || conversation;
    const updatedConv = await commRepository.upsertConversation({
      ...latestConv,
      last_outbound_at: sendRes.ok
        ? maxIsoTimestamp(latestConv.last_outbound_at, sentAt)
        : latestConv.last_outbound_at,
      last_message_at: sendRes.ok
        ? maxIsoTimestamp(latestConv.last_message_at, sentAt)
        : latestConv.last_message_at || sentAt,
      updated_at: sentAt
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.message.manual_sent',
      resourceType: 'comm_message',
      resourceId: message.id,
      status: sendRes.ok ? 'success' : 'failed',
      details: {
        channel_id: channel.id,
        conversation_id: updatedConv.id,
        provider: channel.provider,
        resultCode: sendRes.code,
        dispatchState: finalDispatchState
      },
      ip
    });

    return { result: sendRes, message, conversation: updatedConv };
  },

  /**
   * Safe manual single-recipient approved template send for a connected Meta WhatsApp Cloud API channel.
   * Enforces opt-out/suppression, explicit opt-in consent outside 24h window or for MARKETING templates,
   * and atomic pre-send idempotency. Never performs bulk sends or campaigns.
   */
  async sendManualTemplateMessage(
    actor: AuthenticatedCommActor,
    channelId: string,
    input: {
      toPhone: string;
      templateName: string;
      languageCode: string;
      templateCategory?: string | null;
      bodyParameters?: string[];
      idempotencyKey?: string | null;
    },
    ip?: string | null
  ): Promise<{
    result: ProviderActionResult;
    message: CommMessage;
    conversation: CommConversation;
  }> {
    const { settings, permissions } = await this.getPermissionsForActor(actor);
    assertPermission(
      permissions,
      'canManageChannels',
      'Apenas administradores podem enviar templates manuais por um canal oficial.'
    );
    if (!settings.official_module_enabled) {
      const err = formatUserFriendlyCommError('OFFICIAL_MODULE_NOT_ENABLED');
      throw new CommDomainError(403, err.code, err.message);
    }

    const channel = await commRepository.getChannelById(actor.organizationId, channelId);
    if (!channel) {
      throw new CommDomainError(404, 'CHANNEL_NOT_FOUND', 'Canal não encontrado nesta organização.');
    }
    if (channel.provider !== 'meta_cloud') {
      throw new CommDomainError(
        400,
        'TEMPLATES_ONLY_FOR_META_CLOUD',
        'O envio de templates aprovados aplica-se apenas a canais oficiais da WhatsApp Cloud API.'
      );
    }
    if (channel.status !== 'connected') {
      throw new CommDomainError(
        409,
        'CHANNEL_NOT_CONNECTED',
        'Valide e conecte o canal WhatsApp Cloud API antes de enviar templates.'
      );
    }

    const toPhoneE164 = normalizePhoneE164(input.toPhone);
    if (!toPhoneE164) {
      throw new CommDomainError(400, 'INVALID_PHONE', 'Número de destino inválido.');
    }

    const templateName = String(input.templateName || '').trim();
    if (!isValidMetaTemplateName(templateName)) {
      throw new CommDomainError(
        400,
        'META_INVALID_TEMPLATE_NAME',
        'Nome de template inválido. Utilize apenas letras minúsculas, números e underscore.'
      );
    }

    const languageCode = String(input.languageCode || '').trim();
    if (!isValidMetaLanguageCode(languageCode)) {
      throw new CommDomainError(
        400,
        'META_INVALID_LANGUAGE_CODE',
        'Código de idioma do template inválido (ex.: pt_BR ou en_US).'
      );
    }

    if (!isValidMetaNumericId(channel.meta_waba_id)) {
      throw new CommDomainError(
        400,
        'META_WABA_ID_REQUIRED',
        'Configure o WABA ID numérico da conta WhatsApp Business no canal antes de enviar templates aprovados.'
      );
    }

    const rawBodyParams = Array.isArray(input.bodyParameters) ? input.bodyParameters : [];
    if (rawBodyParams.length > 20) {
      throw new CommDomainError(
        400,
        'INVALID_TEMPLATE_PARAMETERS',
        'Número máximo de parâmetros de corpo excedido (máx. 20).'
      );
    }
    const cleanBodyParams: string[] = [];
    for (const p of rawBodyParams) {
      const text = String(p ?? '').trim();
      if (!text || text.length > 1024) {
        throw new CommDomainError(
          400,
          'INVALID_TEMPLATE_PARAMETERS',
          'Cada parâmetro de texto do template deve ter entre 1 e 1024 caracteres.'
        );
      }
      cleanBodyParams.push(text);
    }

    // Verify template name, language, APPROVED status, authoritative category, and parameters against Meta WABA
    const templateLookup = await fetchMetaApprovedTemplates(channel, { nameFilter: templateName });
    if (!templateLookup.ok) {
      throw new CommDomainError(
        502,
        templateLookup.code || 'META_HTTP_ERROR',
        templateLookup.userMessage || 'Não foi possível validar o template na Meta Graph API.'
      );
    }
    const approvedTemplate = templateLookup.templates.find(
      (t) =>
        t.name === templateName &&
        t.language === languageCode &&
        String(t.status || '').toUpperCase() === 'APPROVED'
    );
    if (!approvedTemplate) {
      const err = formatUserFriendlyCommError('META_TEMPLATE_NOT_APPROVED');
      throw new CommDomainError(
        400,
        err.code,
        `O template "${templateName}" no idioma "${languageCode}" não foi encontrado com status APPROVED nesta conta WABA.`
      );
    }

    const authoritativeCategory = String(approvedTemplate.category || 'UTILITY').trim().toUpperCase();
    const normalizedCategory =
      authoritativeCategory === 'MARKETING' ||
      authoritativeCategory === 'AUTHENTICATION' ||
      authoritativeCategory === 'UTILITY'
        ? authoritativeCategory
        : 'UTILITY';

    if (input.templateCategory && String(input.templateCategory).trim()) {
      const requestedCategory = String(input.templateCategory).trim().toUpperCase();
      if (requestedCategory !== normalizedCategory) {
        const err = formatUserFriendlyCommError('META_TEMPLATE_CATEGORY_MISMATCH');
        throw new CommDomainError(
          400,
          err.code,
          `A categoria informada (${requestedCategory}) não corresponde à categoria real aprovada pela Meta (${normalizedCategory}) para o template "${templateName}".`
        );
      }
    }

    const validatedComponents = validateAndBuildMetaTemplateComponents(
      approvedTemplate,
      cleanBodyParams
    );
    if (!validatedComponents.ok) {
      throw new CommDomainError(
        400,
        validatedComponents.code || 'INVALID_TEMPLATE_PARAMETERS',
        validatedComponents.message || 'Parâmetros de template inválidos.'
      );
    }
    const components = validatedComponents.components;

    const [existingContact, suppression] = await Promise.all([
      commRepository.getContactByPhone(actor.organizationId, toPhoneE164),
      commRepository.getSuppression(actor.organizationId, toPhoneE164)
    ]);

    const timestamp = nowIso();
    const isSuppressed = Boolean(suppression) || Boolean(existingContact?.suppressed);
    const contact: CommContact = existingContact
      ? existingContact
      : await commRepository.upsertContact({
          id: crypto.randomUUID(),
          organization_id: actor.organizationId,
          phone_e164: toPhoneE164,
          name: '',
          email: null,
          client_id: null,
          source_product: 'manual',
          opt_in_status: isSuppressed ? 'opted_out' : 'unknown',
          consent_source: null,
          consent_at: null,
          opted_out_at: isSuppressed ? suppression?.created_at || timestamp : null,
          opt_out_reason: isSuppressed ? suppression?.reason || 'suppressed' : null,
          suppressed: isSuppressed,
          suppressed_at: isSuppressed ? suppression?.created_at || timestamp : null,
          metadata_json: {},
          created_at: timestamp,
          updated_at: timestamp
        });

    let conversation = await commRepository.findConversationByChannelAndContact(
      actor.organizationId,
      channel.id,
      contact.id
    );
    if (!conversation || conversation.control_state === 'CLOSED') {
      conversation = await commRepository.upsertConversation({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        channel_id: channel.id,
        contact_id: contact.id,
        control_state: 'HUMAN_ACTIVE',
        assigned_user_id: actor.userId,
        human_paused_until: null,
        takeover_reason: 'Envio manual de template iniciado por atendente',
        source_product: 'manual',
        last_inbound_at: null,
        last_outbound_at: null,
        last_message_at: null,
        unread_count: 0,
        created_at: timestamp,
        updated_at: timestamp
      });
    }

    const idempotencyKey =
      input.idempotencyKey && String(input.idempotencyKey).trim()
        ? String(input.idempotencyKey).trim().slice(0, 160)
        : `template:${channel.id}:${crypto.randomUUID()}`;

    const summaryBody = `[Template ${templateName} (${languageCode})]${
      cleanBodyParams.length > 0 ? `: ${cleanBodyParams.join(' | ')}` : ''
    }`.slice(0, 4096);

    if (suppression || contact.suppressed || contact.opt_in_status === 'opted_out') {
      const err = formatUserFriendlyCommError('CONTACT_OPTED_OUT');
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: 'meta_cloud',
        external_message_id: null,
        direction: 'outbound',
        message_type: 'template',
        body: summaryBody,
        template_name: templateName,
        template_category: normalizedCategory,
        status: 'blocked',
        error_code: err.code,
        error_message: err.message,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: { manual_send: true, template_language: languageCode },
        created_at: timestamp,
        updated_at: timestamp
      });
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.message.template_send_blocked',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: { error_code: err.code, contact_id: contact.id, template_name: templateName },
        ip
      });
      throw new CommDomainError(409, err.code, err.message);
    }

    // Enforce explicit recorded opt-in consent for ALL template dispatches.
    // A user-initiated inbound message opens the 24h free-form reply window (sendManualTextMessage),
    // but NEVER implies consent (opt-in) to receive business-initiated template messages.
    const hasActive24hWindow = isWithinMeta24hWindow(conversation.last_inbound_at);
    if (!hasValidExplicitOptIn(contact)) {
      const err = formatUserFriendlyCommError('CONTACT_CONSENT_REQUIRED');
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: 'meta_cloud',
        external_message_id: null,
        direction: 'outbound',
        message_type: 'template',
        body: summaryBody,
        template_name: templateName,
        template_category: normalizedCategory,
        status: 'blocked',
        error_code: err.code,
        error_message: err.message,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: {
          manual_send: true,
          template_language: languageCode,
          reason: 'missing_explicit_opt_in_consent'
        },
        created_at: timestamp,
        updated_at: timestamp
      });
      await writeAudit({
        organizationId: actor.organizationId,
        actor,
        action: 'comm.message.template_send_blocked',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: {
          error_code: err.code,
          contact_id: contact.id,
          template_name: templateName,
          template_category: normalizedCategory,
          has_active_24h_window: hasActive24hWindow
        },
        ip
      });
      throw new CommDomainError(409, err.code, err.message);
    }

    const reservedAt = nowIso();
    const { created: reservationCreated, message: reservedMessage } =
      await commRepository.insertMessageIdempotent({
        id: crypto.randomUUID(),
        organization_id: actor.organizationId,
        conversation_id: conversation.id,
        channel_id: channel.id,
        contact_id: contact.id,
        provider: 'meta_cloud',
        external_message_id: null,
        direction: 'outbound',
        message_type: 'template',
        body: summaryBody,
        template_name: templateName,
        template_category: normalizedCategory,
        status: 'queued',
        error_code: null,
        error_message: null,
        actor_type: 'human',
        actor_user_id: actor.userId,
        idempotency_key: idempotencyKey,
        metadata_json: {
          manual_send: true,
          template_language: languageCode,
          dispatch_state: 'in_flight'
        },
        created_at: reservedAt,
        updated_at: reservedAt
      });

    if (!reservationCreated) {
      const existingDispatchState = String(
        (reservedMessage.metadata_json as Record<string, unknown> | null)?.dispatch_state || ''
      );
      if (reservedMessage.status === 'queued' || existingDispatchState === 'in_flight') {
        return {
          result: {
            ok: false,
            code: 'MESSAGE_DISPATCH_IN_PROGRESS',
            userMessage:
              'Este template já está em processamento para esta chave de idempotência. Aguarde a conclusão para evitar envio duplicado.',
            details: {
              messageId: reservedMessage.id,
              status: reservedMessage.status
            }
          },
          message: reservedMessage,
          conversation
        };
      }
      if (
        existingDispatchState === 'timeout_uncertain' ||
        reservedMessage.error_code === 'META_TIMEOUT'
      ) {
        return {
          result: {
            ok: false,
            code: 'MESSAGE_TIMEOUT_UNCERTAIN',
            userMessage:
              'O envio anterior do template sofreu timeout na Meta Cloud API e a entrega é incerta. Não reenviamos automaticamente para evitar duplicidade.',
            details: {
              messageId: reservedMessage.id,
              status: reservedMessage.status
            }
          },
          message: reservedMessage,
          conversation
        };
      }
      const alreadyDelivered =
        reservedMessage.status === 'sent' ||
        reservedMessage.status === 'delivered' ||
        reservedMessage.status === 'read';
      return {
        result: {
          ok: alreadyDelivered,
          code: 'MESSAGE_ALREADY_SENT_IDEMPOTENT',
          userMessage: alreadyDelivered
            ? 'Template já processado anteriormente para esta chave de idempotência.'
            : 'Esta chave de idempotência já foi utilizada em uma tentativa anterior sem sucesso. Utilize uma nova chave para tentar novamente.',
          details: {
            externalMessageId: reservedMessage.external_message_id,
            status: reservedMessage.status
          }
        },
        message: reservedMessage,
        conversation
      };
    }

    const adapter = getProviderAdapter('meta_cloud');
    let sendRes: ProviderActionResult;
    try {
      sendRes = await adapter.sendTemplate({
        channel,
        toPhoneE164,
        templateName,
        languageCode,
        components,
        idempotencyKey
      });
    } catch (adapterErr: any) {
      sendRes = {
        ok: false,
        code: 'META_UNEXPECTED_SEND_ERROR',
        userMessage: 'Falha inesperada ao acionar a WhatsApp Cloud API da Meta para envio de template.',
        details: {
          errorName: String(adapterErr?.name || 'Error').slice(0, 64)
        }
      };
    }

    const sentAt = nowIso();
    const externalMessageId =
      typeof sendRes.details?.externalMessageId === 'string'
        ? sendRes.details.externalMessageId
        : null;
    const isTimeoutUncertain = !sendRes.ok && sendRes.code === 'META_TIMEOUT';
    const finalDispatchState = sendRes.ok
      ? 'sent'
      : isTimeoutUncertain
        ? 'timeout_uncertain'
        : 'failed';

    const updatedMessage = await commRepository.updateMessage(actor.organizationId, reservedMessage.id, {
      external_message_id: externalMessageId,
      status: sendRes.ok ? 'sent' : 'failed',
      error_code: sendRes.ok ? null : sendRes.code,
      error_message: sendRes.ok ? null : sendRes.userMessage,
      metadata_json: {
        manual_send: true,
        template_language: languageCode,
        dispatch_state: finalDispatchState
      },
      updated_at: sentAt
    });
    const message = updatedMessage || reservedMessage;

    const latestConv =
      (await commRepository.getConversationById(actor.organizationId, conversation.id)) || conversation;
    const updatedConv = await commRepository.upsertConversation({
      ...latestConv,
      last_outbound_at: sendRes.ok
        ? maxIsoTimestamp(latestConv.last_outbound_at, sentAt)
        : latestConv.last_outbound_at,
      last_message_at: sendRes.ok
        ? maxIsoTimestamp(latestConv.last_message_at, sentAt)
        : latestConv.last_message_at || sentAt,
      updated_at: sentAt
    });

    await writeAudit({
      organizationId: actor.organizationId,
      actor,
      action: 'comm.message.template_sent',
      resourceType: 'comm_message',
      resourceId: message.id,
      status: sendRes.ok ? 'success' : 'failed',
      details: {
        channel_id: channel.id,
        conversation_id: updatedConv.id,
        provider: 'meta_cloud',
        template_name: templateName,
        template_category: normalizedCategory,
        language_code: languageCode,
        resultCode: sendRes.code,
        dispatchState: finalDispatchState
      },
      ip
    });

    return { result: sendRes, message, conversation: updatedConv };
  },

  /**
   * Processes authenticated incoming Evolution API v2 webhooks into comm_events,
   * comm_channels, comm_contacts, comm_conversations, and comm_messages with strict
   * fail-closed secret verification, instance binding, idempotency, retry recovery, and out-of-order guards.
   */
  async processEvolutionWebhook(params: {
    channelId: string;
    incomingSecret: string;
    payload: Record<string, unknown>;
    ip?: string | null;
  }): Promise<{
    accepted: boolean;
    duplicate: boolean;
    ignored?: boolean;
    botReplied?: boolean;
    eventId?: string;
    eventType?: string;
  }> {
    const channelId = String(params.channelId || '').trim();
    if (!channelId) {
      throw new CommDomainError(400, 'COMM_WEBHOOK_INVALID_CHANNEL', 'Canal inválido.');
    }

    const channel = await commRepository.getChannelByIdInternal(channelId);
    if (!channel || channel.provider !== 'evolution' || !channel.webhook_secret_hash) {
      throw new CommDomainError(401, 'COMM_WEBHOOK_UNAUTHORIZED', 'Webhook não autorizado.');
    }

    const secretValid = verifyWebhookSecretHash(params.incomingSecret, channel.webhook_secret_hash);
    if (!secretValid) {
      await writeAudit({
        organizationId: channel.organization_id,
        actor: null,
        action: 'comm.webhook.evolution.rejected_secret',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: { provider: 'evolution' },
        ip: params.ip
      });
      throw new CommDomainError(401, 'COMM_WEBHOOK_UNAUTHORIZED', 'Assinatura/segredo do webhook inválido.');
    }

    const parsed = parseEvolutionWebhookPayload(channel.id, params.payload || {});

    // Prevent cross-instance event injection AND require explicit instance match on actionable events
    const requiresInstanceMatch =
      parsed.kind === 'connection_update' || parsed.kind === 'message_upsert';
    const hasInstanceMismatch =
      Boolean(channel.external_instance_id) &&
      (parsed.instanceName
        ? parsed.instanceName !== channel.external_instance_id
        : requiresInstanceMatch);

    if (hasInstanceMismatch) {
      await writeAudit({
        organizationId: channel.organization_id,
        actor: null,
        action: 'comm.webhook.evolution.instance_mismatch',
        resourceType: 'comm_channel',
        resourceId: channel.id,
        status: 'denied',
        details: {
          expectedInstance: channel.external_instance_id,
          receivedInstance: parsed.instanceName || null
        },
        ip: params.ip
      });
      throw new CommDomainError(
        403,
        'COMM_WEBHOOK_INSTANCE_MISMATCH',
        'Instância ausente ou incompatível com o canal autenticado.'
      );
    }

    const timestamp = nowIso();
    const sanitizedPayload = sanitizeEvolutionPayloadForStorage(params.payload);

    const { created, event } = await commRepository.recordEventIdempotent({
      id: crypto.randomUUID(),
      organization_id: channel.organization_id,
      event_key: parsed.eventKey,
      direction: 'inbound',
      source: 'evolution_webhook',
      provider: 'evolution',
      event_type: parsed.eventType,
      payload_json: sanitizedPayload,
      status: 'processing',
      attempts: 1,
      max_attempts: 3,
      next_retry_at: null,
      last_error: null,
      processed_at: null,
      created_at: timestamp,
      updated_at: timestamp
    });

    if (!created) {
      if (event.status === 'failed' && event.attempts < event.max_attempts) {
        await commRepository.updateEventStatus(channel.organization_id, event.id, {
          status: 'processing',
          attempts: event.attempts + 1,
          last_error: null,
          updated_at: timestamp
        });
      } else {
        return {
          accepted: true,
          duplicate: true,
          eventId: event.id,
          eventType: parsed.eventType
        };
      }
    }

    const nowMs = Date.now();
    const maxAllowedFutureMs = nowMs + 5 * 60 * 1000;

    try {
      if (parsed.kind === 'connection_update') {
        // Guard against stale out-of-order state events AND future timestamp skew poisoning
        const rawEventMs = parsed.occurredAt ? Date.parse(parsed.occurredAt) : NaN;
        const isFutureSkewed = Number.isFinite(rawEventMs) && rawEventMs > maxAllowedFutureMs;
        const effectiveEventMs = isFutureSkewed ? nowMs : rawEventMs;
        const effectiveCheckedAt =
          !isFutureSkewed && parsed.occurredAt ? parsed.occurredAt : timestamp;
        const lastCheckMs = channel.last_checked_at ? Date.parse(channel.last_checked_at) : NaN;
        const isStale =
          Number.isFinite(effectiveEventMs) &&
          Number.isFinite(lastCheckMs) &&
          effectiveEventMs < lastCheckMs;

        if (!isStale) {
          await commRepository.upsertChannel({
            ...channel,
            status: parsed.status,
            last_error_code: parsed.status === 'connected' ? null : channel.last_error_code,
            last_error_message: parsed.status === 'connected' ? null : channel.last_error_message,
            last_checked_at: effectiveCheckedAt,
            updated_at: timestamp
          });
          await writeAudit({
            organizationId: channel.organization_id,
            actor: null,
            action: 'comm.webhook.evolution.connection_updated',
            resourceType: 'comm_channel',
            resourceId: channel.id,
            details: {
              rawState: parsed.rawState,
              mappedStatus: parsed.status,
              statusReason: parsed.statusReason,
              timestampClamped: isFutureSkewed
            },
            ip: params.ip
          });
        }

        await commRepository.updateEventStatus(channel.organization_id, event.id, {
          status: 'processed',
          processed_at: nowIso(),
          updated_at: nowIso()
        });
        return {
          accepted: true,
          duplicate: false,
          ignored: isStale,
          eventId: event.id,
          eventType: parsed.eventType
        };
      }

      if (parsed.kind === 'message_upsert') {
        if (parsed.isGroupOrBroadcast || !parsed.phoneE164 || !parsed.body) {
          await commRepository.updateEventStatus(channel.organization_id, event.id, {
            status: 'processed',
            processed_at: nowIso(),
            updated_at: nowIso()
          });
          return {
            accepted: true,
            duplicate: false,
            ignored: true,
            eventId: event.id,
            eventType: parsed.eventType
          };
        }

        const [existingContact, suppression] = await Promise.all([
          commRepository.getContactByPhone(channel.organization_id, parsed.phoneE164),
          commRepository.getSuppression(channel.organization_id, parsed.phoneE164)
        ]);

        const isSuppressed = Boolean(suppression) || Boolean(existingContact?.suppressed);
        const contact = await commRepository.upsertContact({
          id: existingContact?.id || crypto.randomUUID(),
          organization_id: channel.organization_id,
          phone_e164: parsed.phoneE164,
          name: existingContact?.name || parsed.pushName || '',
          email: existingContact?.email || null,
          client_id: existingContact?.client_id || null,
          source_product: existingContact?.source_product || 'inbound',
          opt_in_status: isSuppressed ? 'opted_out' : existingContact?.opt_in_status || 'unknown',
          consent_source: existingContact?.consent_source || null,
          consent_at: existingContact?.consent_at || null,
          opted_out_at: isSuppressed ? existingContact?.opted_out_at || suppression?.created_at || timestamp : existingContact?.opted_out_at || null,
          opt_out_reason: isSuppressed ? existingContact?.opt_out_reason || suppression?.reason || 'suppressed' : existingContact?.opt_out_reason || null,
          suppressed: isSuppressed,
          suppressed_at: isSuppressed ? existingContact?.suppressed_at || suppression?.created_at || timestamp : null,
          metadata_json: existingContact?.metadata_json || {},
          created_at: existingContact?.created_at || timestamp,
          updated_at: timestamp
        });

        let conversation = await commRepository.findConversationByChannelAndContact(
          channel.organization_id,
          channel.id,
          contact.id
        );
        if (!conversation || conversation.control_state === 'CLOSED') {
          conversation = await commRepository.upsertConversation({
            id: crypto.randomUUID(),
            organization_id: channel.organization_id,
            channel_id: channel.id,
            contact_id: contact.id,
            control_state: 'BOT_ACTIVE',
            assigned_user_id: null,
            human_paused_until: null,
            takeover_reason: null,
            source_product: 'inbound',
            last_inbound_at: null,
            last_outbound_at: null,
            last_message_at: null,
            unread_count: 0,
            created_at: timestamp,
            updated_at: timestamp
          });
        }

        const rawMsgMs = parsed.occurredAt ? Date.parse(parsed.occurredAt) : NaN;
        const msgTime =
          Number.isFinite(rawMsgMs) && rawMsgMs <= maxAllowedFutureMs
            ? parsed.occurredAt!
            : timestamp;
        const direction = parsed.fromMe ? 'outbound' : 'inbound';

        const existingByExtId =
          parsed.fromMe && parsed.externalMessageId
            ? await commRepository.findMessageByExternalId(
                channel.organization_id,
                parsed.externalMessageId
              )
            : null;
        const dbAutomationEchoMatch =
          Boolean(parsed.fromMe) &&
          existingByExtId?.actor_type !== 'automation' &&
          !wasRecentlySentByBot(channel.id, parsed.body)
            ? await commRepository.hasRecentAutomationOutboundBody(
                channel.organization_id,
                conversation.id,
                parsed.body
              )
            : false;
        const isAutomationEcho =
          Boolean(parsed.fromMe) &&
          (existingByExtId?.actor_type === 'automation' ||
            wasRecentlySentByBot(channel.id, parsed.body) ||
            dbAutomationEchoMatch);

        let msgCreated = false;
        let persistedInboundMsg: CommMessage | null = existingByExtId;
        if (!isAutomationEcho) {
          const inserted = await commRepository.insertMessageIdempotent({
            id: crypto.randomUUID(),
            organization_id: channel.organization_id,
            conversation_id: conversation.id,
            channel_id: channel.id,
            contact_id: contact.id,
            provider: 'evolution',
            external_message_id: parsed.externalMessageId,
            direction,
            message_type: parsed.messageType,
            body: parsed.body,
            template_name: null,
            template_category: null,
            status: direction === 'inbound' ? 'received' : 'sent',
            error_code: null,
            error_message: null,
            actor_type: direction === 'inbound' ? 'contact' : 'human',
            actor_user_id: null,
            idempotency_key: `evo:${channel.id}:msg:${parsed.externalMessageId}`,
            metadata_json: {
              remote_jid: parsed.remoteJid,
              source: 'evolution_webhook'
            },
            created_at: msgTime,
            updated_at: timestamp
          });
          msgCreated = inserted.created;
          persistedInboundMsg = inserted.message;
        }

        if (msgCreated) {
          conversation = await commRepository.upsertConversation({
            ...conversation,
            last_inbound_at:
              direction === 'inbound' ? msgTime : conversation.last_inbound_at,
            last_outbound_at:
              direction === 'outbound' ? msgTime : conversation.last_outbound_at,
            last_message_at: msgTime,
            unread_count:
              direction === 'inbound'
                ? conversation.unread_count + 1
                : conversation.unread_count,
            updated_at: timestamp
          });
        }

        await commRepository.updateEventStatus(channel.organization_id, event.id, {
          status: 'processed',
          processed_at: nowIso(),
          updated_at: nowIso()
        });

        let effectiveChannel = channel;
        const discoveredOwnerPhone =
          !channel.phone_e164 && parsed.instanceOwnerPhoneE164
            ? normalizePhoneE164(parsed.instanceOwnerPhoneE164)
            : null;
        const shouldAutoConnect =
          msgCreated &&
          ((direction === 'inbound' && channel.status !== 'connected') ||
            (parsed.fromMe && channel.status === 'connecting'));

        if (shouldAutoConnect || discoveredOwnerPhone) {
          effectiveChannel = await commRepository.upsertChannel({
            ...channel,
            phone_e164: channel.phone_e164 || discoveredOwnerPhone || null,
            status: shouldAutoConnect ? 'connected' : channel.status,
            last_error_code: shouldAutoConnect ? null : channel.last_error_code,
            last_error_message: shouldAutoConnect ? null : channel.last_error_message,
            last_checked_at: shouldAutoConnect ? timestamp : channel.last_checked_at,
            updated_at: timestamp
          });
          if (shouldAutoConnect) {
            await writeAudit({
              organizationId: channel.organization_id,
              actor: null,
              action: 'comm.webhook.evolution.auto_connected',
              resourceType: 'comm_channel',
              resourceId: channel.id,
              details: {
                previousStatus: channel.status,
                newStatus: 'connected',
                reason: direction === 'inbound' ? 'inbound_message_received' : 'outbound_from_me_received'
              },
              ip: params.ip
            });
          }
        }

        let botReplied = false;
        if (msgCreated && direction === 'inbound' && persistedInboundMsg) {
          const b2bOutcome = await masterProspectingService.handleInboundMessageIfActive({
            channel: effectiveChannel,
            contact,
            conversation,
            inboundMessage: persistedInboundMsg,
            ip: params.ip
          });
          if (b2bOutcome.handled) {
            botReplied = b2bOutcome.replied;
          } else if (
            !(await masterProspectingService.isOrganizationDedicatedToProspecting(
              channel.organization_id
            ))
          ) {
            const orgSettings = await commRepository.getSettings(channel.organization_id);
            const botOutcome = await processInboundBotReply({
              channel: effectiveChannel,
              contact,
              conversation,
              inboundMessage: persistedInboundMsg,
              settings: orgSettings,
              ip: params.ip
            });
            botReplied = botOutcome.replied;
          }
        } else if (
          msgCreated &&
          direction === 'outbound' &&
          parsed.fromMe &&
          !isAutomationEcho &&
          persistedInboundMsg
        ) {
          const effectiveChannelPhone = normalizePhoneE164(
            String(effectiveChannel.phone_e164 || parsed.instanceOwnerPhoneE164 || '')
          );
          const trimmedBody = parsed.body.trim();
          const activeInternalSession = readActiveInternalBookingSession(
            contact,
            conversation.id
          );
          const looksLikeInternalTrigger =
            trimmedBody.startsWith('/') || Boolean(activeInternalSession);

          let isSelfChatMessage =
            Boolean(effectiveChannelPhone) &&
            phonesMatchBrazilianFlexible(effectiveChannelPhone, parsed.phoneE164);

          let resolvedContact = contact;
          const rawLidJid =
            typeof parsed.rawRemoteJid === 'string' && parsed.rawRemoteJid.endsWith('@lid')
              ? parsed.rawRemoteJid
              : parsed.remoteJid.endsWith('@lid')
                ? parsed.remoteJid
                : '';

          if (!isSelfChatMessage && rawLidJid) {
            const contactMeta =
              contact.metadata_json && typeof contact.metadata_json === 'object'
                ? (contact.metadata_json as Record<string, unknown>)
                : null;
            if (
              (parsed.ownerLid && parsed.ownerLid === rawLidJid) ||
              contactMeta?.is_self_chat_lid === true
            ) {
              isSelfChatMessage = true;
            } else if (effectiveChannelPhone && looksLikeInternalTrigger) {
              const lidMatched = await verifyEvolutionLidMatchesOwnerPhone({
                channel: effectiveChannel,
                lidJid: rawLidJid,
                ownerPhoneE164: effectiveChannelPhone
              });
              if (lidMatched) {
                isSelfChatMessage = true;
                resolvedContact = await commRepository.upsertContact({
                  ...contact,
                  metadata_json: {
                    ...(contactMeta || {}),
                    is_self_chat_lid: true
                  },
                  updated_at: nowIso()
                });
              }
            }
          }

          if (isSelfChatMessage) {
            const dedicatedToProspecting =
              await masterProspectingService.isOrganizationDedicatedToProspecting(
                channel.organization_id
              );
            if (!dedicatedToProspecting) {
              const internalConfig = await getBotInternalAccessConfig(channel.organization_id);
              if (internalConfig.enabled && internalConfig.allowSelfChatSlashCommands) {
                if (looksLikeInternalTrigger) {
                  const orgSettings = await commRepository.getSettings(channel.organization_id);
                  const botOutcome = await processInboundBotReply({
                    channel: effectiveChannel,
                    contact: resolvedContact,
                    conversation,
                    inboundMessage: persistedInboundMsg,
                    settings: orgSettings,
                    ip: params.ip,
                    internalAccessOverride: {
                      mode: 'self_chat',
                      role: 'manager',
                      callerName: 'Canal da Empresa'
                    }
                  });
                  botReplied = botOutcome.replied;
                }
              } else if (trimmedBody.startsWith('/')) {
                await writeAudit({
                  organizationId: channel.organization_id,
                  actor: null,
                  action: 'comm.bot.internal_slash_ignored',
                  resourceType: 'comm_conversation',
                  resourceId: conversation.id,
                  status: 'denied',
                  details: {
                    channel_id: channel.id,
                    reason_code: !internalConfig.enabled
                      ? 'INTERNAL_MODE_DISABLED'
                      : 'SELF_CHAT_DISABLED'
                  },
                  ip: params.ip
                });
              }
            }
          } else if (trimmedBody.startsWith('/')) {
            await writeAudit({
              organizationId: channel.organization_id,
              actor: null,
              action: 'comm.bot.internal_slash_ignored',
              resourceType: 'comm_conversation',
              resourceId: conversation.id,
              status: 'denied',
              details: {
                channel_id: channel.id,
                reason_code: effectiveChannelPhone
                  ? 'SELF_CHAT_JID_MISMATCH'
                  : 'CHANNEL_PHONE_NOT_KNOWN',
                has_raw_lid: Boolean(rawLidJid)
              },
              ip: params.ip
            });
          }
        }

        return {
          accepted: true,
          duplicate: false,
          botReplied,
          eventId: event.id,
          eventType: parsed.eventType
        };
      }

      // qrcode.updated or other non-actionable events are marked processed with QR scrubbed
      await commRepository.updateEventStatus(channel.organization_id, event.id, {
        status: 'processed',
        processed_at: nowIso(),
        updated_at: nowIso()
      });
      return {
        accepted: true,
        duplicate: false,
        ignored: parsed.kind === 'ignored',
        eventId: event.id,
        eventType: parsed.eventType
      };
    } catch (err: any) {
      await commRepository.updateEventStatus(channel.organization_id, event.id, {
        status: 'failed',
        last_error: String(err?.message || 'Erro ao processar webhook Evolution').slice(0, 400),
        updated_at: nowIso()
      });
      throw err;
    }
  },

  /**
   * Verifies Meta's official GET webhook handshake using META_WEBHOOK_VERIFY_TOKEN.
   */
  verifyMetaWebhookHandshake(params: {
    mode?: string | null;
    verifyToken?: string | null;
    challenge?: string | null;
  }): { ok: boolean; statusCode: number; challenge?: string; code?: string; message?: string } {
    return verifyMetaWebhookChallenge({
      mode: params.mode,
      verifyToken: params.verifyToken,
      challenge: params.challenge,
      expectedVerifyToken: process.env.META_WEBHOOK_VERIFY_TOKEN
    });
  },

  /**
   * Processes authenticated incoming Meta WhatsApp Cloud API webhooks.
   * Enforces fail-closed HMAC-SHA256 verification against exact raw request bytes (`META_APP_SECRET`),
   * maps `metadata.phone_number_id` strictly to a registered `meta_cloud` channel (tenant isolation),
   * persists events idempotently, ingests inbound messages (updating `last_inbound_at` for 24h window),
   * and applies outbound delivery status updates with monotonic out-of-order protection.
   */
  async processMetaWebhook(params: {
    rawBody: Buffer | string | null | undefined;
    signatureHeader: string | null | undefined;
    payload: Record<string, unknown>;
    ip?: string | null;
  }): Promise<{
    accepted: boolean;
    ignored?: boolean;
    processedCount: number;
    duplicateCount: number;
    ignoredCount: number;
  }> {
    const appSecret = String(process.env.META_APP_SECRET || '').trim();
    if (!appSecret) {
      throw new CommDomainError(
        503,
        'META_APP_SECRET_NOT_CONFIGURED',
        'META_APP_SECRET não configurado no servidor. Webhook Meta bloqueado em modo fail-closed.'
      );
    }

    const signatureValid = verifyMetaWebhookSignature({
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      appSecret
    });
    if (!signatureValid) {
      throw new CommDomainError(
        401,
        'META_WEBHOOK_INVALID_SIGNATURE',
        'Assinatura X-Hub-Signature-256 inválida ou ausente.'
      );
    }

    const parsed = parseMetaWebhookPayload(params.payload || {});
    if (!parsed.validObject) {
      return {
        accepted: true,
        ignored: true,
        processedCount: 0,
        duplicateCount: 0,
        ignoredCount: 1
      };
    }

    let processedCount = 0;
    let duplicateCount = 0;
    let ignoredCount = 0;

    const nowMs = Date.now();
    const maxAllowedFutureMs = nowMs + 5 * 60 * 1000;

    for (const item of parsed.items) {
      const channel = await commRepository.findChannelByMetaPhoneNumberId(item.phoneNumberId);
      if (!channel || channel.provider !== 'meta_cloud') {
        ignoredCount += 1;
        continue;
      }

      const orgSettings = await commRepository.getSettings(channel.organization_id);
      if (!orgSettings || !orgSettings.official_module_enabled) {
        ignoredCount += 1;
        continue;
      }

      if (channel.meta_waba_id && (!item.wabaId || channel.meta_waba_id !== item.wabaId)) {
        await writeAudit({
          organizationId: channel.organization_id,
          actor: null,
          action: 'comm.webhook.meta.waba_mismatch',
          resourceType: 'comm_channel',
          resourceId: channel.id,
          status: 'denied',
          details: {
            expected_waba_id: channel.meta_waba_id,
            received_waba_id: item.wabaId || null,
            phone_number_id: item.phoneNumberId
          },
          ip: params.ip
        });
        ignoredCount += 1;
        continue;
      }

      const timestamp = nowIso();
      const { created, event } = await commRepository.recordEventIdempotent({
        id: crypto.randomUUID(),
        organization_id: channel.organization_id,
        event_key: item.eventKey,
        direction: 'inbound',
        source: 'meta_webhook',
        provider: 'meta_cloud',
        event_type: item.kind === 'message' ? 'messages.inbound' : 'messages.status',
        payload_json: item.rawItem,
        status: 'processing',
        attempts: 1,
        max_attempts: 3,
        next_retry_at: null,
        last_error: null,
        processed_at: null,
        created_at: timestamp,
        updated_at: timestamp
      });

      if (!created) {
        if (event.status === 'failed' && event.attempts < event.max_attempts) {
          await commRepository.updateEventStatus(channel.organization_id, event.id, {
            status: 'processing',
            attempts: event.attempts + 1,
            last_error: null,
            updated_at: timestamp
          });
        } else {
          duplicateCount += 1;
          continue;
        }
      }

      try {
        if (item.kind === 'message') {
          const [existingContact, suppression] = await Promise.all([
            commRepository.getContactByPhone(channel.organization_id, item.fromPhoneE164),
            commRepository.getSuppression(channel.organization_id, item.fromPhoneE164)
          ]);

          const isSuppressed = Boolean(suppression) || Boolean(existingContact?.suppressed);
          const contact = await commRepository.upsertContact({
            id: existingContact?.id || crypto.randomUUID(),
            organization_id: channel.organization_id,
            phone_e164: item.fromPhoneE164,
            name: existingContact?.name || item.profileName || '',
            email: existingContact?.email || null,
            client_id: existingContact?.client_id || null,
            source_product: existingContact?.source_product || 'inbound',
            opt_in_status: isSuppressed ? 'opted_out' : existingContact?.opt_in_status || 'unknown',
            consent_source: existingContact?.consent_source || null,
            consent_at: existingContact?.consent_at || null,
            opted_out_at: isSuppressed
              ? existingContact?.opted_out_at || suppression?.created_at || timestamp
              : existingContact?.opted_out_at || null,
            opt_out_reason: isSuppressed
              ? existingContact?.opt_out_reason || suppression?.reason || 'suppressed'
              : existingContact?.opt_out_reason || null,
            suppressed: isSuppressed,
            suppressed_at: isSuppressed
              ? existingContact?.suppressed_at || suppression?.created_at || timestamp
              : null,
            metadata_json: existingContact?.metadata_json || {},
            created_at: existingContact?.created_at || timestamp,
            updated_at: timestamp
          });

          let conversation = await commRepository.findConversationByChannelAndContact(
            channel.organization_id,
            channel.id,
            contact.id
          );
          if (!conversation || conversation.control_state === 'CLOSED') {
            conversation = await commRepository.upsertConversation({
              id: crypto.randomUUID(),
              organization_id: channel.organization_id,
              channel_id: channel.id,
              contact_id: contact.id,
              control_state: 'BOT_ACTIVE',
              assigned_user_id: null,
              human_paused_until: null,
              takeover_reason: null,
              source_product: 'inbound',
              last_inbound_at: null,
              last_outbound_at: null,
              last_message_at: null,
              unread_count: 0,
              created_at: timestamp,
              updated_at: timestamp
            });
          }

          const rawMsgMs = item.occurredAt ? Date.parse(item.occurredAt) : NaN;
          const msgTime =
            Number.isFinite(rawMsgMs) && rawMsgMs <= maxAllowedFutureMs
              ? item.occurredAt!
              : timestamp;

          const { created: msgCreated, message: persistedInboundMsg } =
            await commRepository.insertMessageIdempotent({
              id: crypto.randomUUID(),
              organization_id: channel.organization_id,
              conversation_id: conversation.id,
              channel_id: channel.id,
              contact_id: contact.id,
              provider: 'meta_cloud',
              external_message_id: item.externalMessageId,
              direction: 'inbound',
              message_type: item.messageType,
              body: item.body,
              template_name: null,
              template_category: null,
              status: 'received',
              error_code: null,
              error_message: null,
              actor_type: 'contact',
              actor_user_id: null,
              idempotency_key: item.eventKey,
              metadata_json: {
                source: 'meta_webhook',
                phone_number_id: item.phoneNumberId
              },
              created_at: msgTime,
              updated_at: timestamp
            });

          if (msgCreated) {
            const existingInboundMs = conversation.last_inbound_at
              ? Date.parse(conversation.last_inbound_at)
              : NaN;
            const incomingMs = Date.parse(msgTime);
            const nextLastInbound =
              !Number.isFinite(existingInboundMs) || incomingMs >= existingInboundMs
                ? msgTime
                : conversation.last_inbound_at;

            const nextLastMessageAt = maxIsoTimestamp(conversation.last_message_at, msgTime) || msgTime;

            conversation = await commRepository.upsertConversation({
              ...conversation,
              last_inbound_at: nextLastInbound,
              last_message_at: nextLastMessageAt,
              unread_count: conversation.unread_count + 1,
              updated_at: timestamp
            });
          }

          await commRepository.updateEventStatus(channel.organization_id, event.id, {
            status: 'processed',
            processed_at: nowIso(),
            updated_at: nowIso()
          });

          if (msgCreated) {
            const b2bOutcome = await masterProspectingService.handleInboundMessageIfActive({
              channel,
              contact,
              conversation,
              inboundMessage: persistedInboundMsg,
              ip: params.ip
            });
            if (
              !b2bOutcome.handled &&
              !(await masterProspectingService.isOrganizationDedicatedToProspecting(
                channel.organization_id
              ))
            ) {
              await processInboundBotReply({
                channel,
                contact,
                conversation,
                inboundMessage: persistedInboundMsg,
                settings: orgSettings,
                ip: params.ip
              });
            }
          }

          processedCount += 1;
        } else if (item.kind === 'status') {
          const existingMessage = await commRepository.findMessageByExternalId(
            channel.organization_id,
            item.externalMessageId
          );
          if (
            existingMessage &&
            existingMessage.channel_id === channel.id &&
            existingMessage.provider === 'meta_cloud' &&
            existingMessage.direction === 'outbound'
          ) {
            if (canTransitionOutboundMessageStatus(existingMessage.status, item.status)) {
              const statusAt =
                item.occurredAt && Date.parse(item.occurredAt) <= maxAllowedFutureMs
                  ? item.occurredAt
                  : timestamp;
              await commRepository.updateMessage(channel.organization_id, existingMessage.id, {
                status: item.status,
                error_code:
                  item.status === 'failed'
                    ? item.errorCode || 'META_DELIVERY_FAILED'
                    : existingMessage.error_code,
                error_message:
                  item.status === 'failed'
                    ? item.errorMessage || 'A Meta reportou falha na entrega da mensagem.'
                    : existingMessage.error_message,
                metadata_json: {
                  ...(existingMessage.metadata_json || {}),
                  last_meta_status: item.rawStatus,
                  last_meta_status_at: statusAt
                },
                updated_at: timestamp
              });

              if (item.status === 'failed') {
                await writeAudit({
                  organizationId: channel.organization_id,
                  actor: null,
                  action: 'comm.webhook.meta.delivery_failed',
                  resourceType: 'comm_message',
                  resourceId: existingMessage.id,
                  status: 'failed',
                  details: {
                    channel_id: channel.id,
                    external_message_id: item.externalMessageId,
                    error_code: item.errorCode || 'META_DELIVERY_FAILED',
                    error_message: item.errorMessage || null
                  },
                  ip: params.ip
                });
              }
            }
          }

          await commRepository.updateEventStatus(channel.organization_id, event.id, {
            status: 'processed',
            processed_at: nowIso(),
            updated_at: nowIso()
          });
          processedCount += 1;
        }
      } catch (err: any) {
        await commRepository.updateEventStatus(channel.organization_id, event.id, {
          status: 'failed',
          last_error: String(err?.message || 'Erro ao processar webhook Meta').slice(0, 400),
          updated_at: nowIso()
        });
        throw err;
      }
    }

    return {
      accepted: true,
      processedCount,
      duplicateCount,
      ignoredCount
    };
  },

  dispatchDigitalMenuOrderNotification: dispatchDigitalMenuOrderPhaseNotification,
  enqueueInactiveClientsReengagement,
  processNextDueInactiveDispatch,
  getInactiveReengagementQueueState,
  cancelPendingInactiveReengagement
};

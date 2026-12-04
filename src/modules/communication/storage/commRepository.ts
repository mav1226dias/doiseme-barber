import {
  supabaseAdmin,
  isBackendSupabaseConfigured,
  getBackendSupabaseStatus,
  SupabaseConfigError
} from '../../../db/supabaseAdmin.js';
import {
  isExplicitLocalDevMode,
  isStrictStagingOrProductionRuntime
} from '../../../config/envConfig.js';
import {
  CommDomainError,
  type CommAuditLog,
  type CommChannelRecord,
  type CommContact,
  type CommConversation,
  type CommEvent,
  type CommMessage,
  type CommSettings,
  type CommSuppression
} from '../types.js';
import { commSqliteDevStore, isProductionOrVercelRuntime } from './commSqliteDevStore.js';

export const COMM_TABLES = [
  'comm_settings',
  'comm_channels',
  'comm_contacts',
  'comm_suppressions',
  'comm_conversations',
  'comm_messages',
  'comm_events',
  'comm_audit_logs'
] as const;

const warnedDevFallback = new Set<string>();

function isTableMissing(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function isSupabaseConfigMissing(error: any): boolean {
  if (!error) return false;
  return String(error.code || '') === 'SUPABASE_CONFIG_MISSING';
}

function isUniqueViolation(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === '23505' || msg.includes('duplicate key') || msg.includes('unique constraint');
}

function useForcedLocalDev(): boolean {
  return isExplicitLocalDevMode(process.env);
}

function handleSupabaseErrorOrDevFallback<T>(
  table: string,
  error: any,
  devFallback: () => T
): T {
  if (isSupabaseConfigMissing(error)) {
    throw new CommDomainError(
      503,
      'SUPABASE_CONFIG_MISSING',
      String(
        error.message ||
          'Configuração administrativa do Supabase ausente no backend (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).'
      )
    );
  }
  if (isTableMissing(error)) {
    if (isStrictStagingOrProductionRuntime(process.env) || !useForcedLocalDev()) {
      throw new CommDomainError(
        503,
        'COMM_MIGRATION_REQUIRED',
        `A tabela "${table}" ainda não existe no Supabase. Execute supabase_communication_migration.sql no SQL Editor antes de usar a Central de Comunicação.`
      );
    }
    if (!warnedDevFallback.has(table)) {
      warnedDevFallback.add(table);
      console.warn(
        `[COMM_DEV_FALLBACK] Tabela "${table}" não encontrada no Supabase em modo local explícito. Usando armazenamento de desenvolvimento local.`
      );
    }
    return devFallback();
  }
  throw error;
}

export interface StorageBackendStatus {
  mode: 'supabase' | 'local_dev';
  isProductionOrVercel: boolean;
  hasServiceRoleKey: boolean;
  tables: Array<{ table: string; ready: boolean; error?: string }>;
}

/**
 * Production storage layer for the Communication Hub.
 * - Staging / Production / Vercel: strictly Supabase (never uses local/ephemeral SQLite).
 * - Local development: Supabase by default; local SQLite is active ONLY when COMM_STORAGE_MODE=local_dev
 *   is explicitly enabled outside staging/production/Vercel.
 */
export const commRepository = {
  async getStorageStatus(): Promise<StorageBackendStatus> {
    const strict = isProductionOrVercelRuntime();
    const configured = isBackendSupabaseConfigured();

    if (useForcedLocalDev()) {
      return {
        mode: 'local_dev',
        isProductionOrVercel: false,
        hasServiceRoleKey: configured,
        tables: COMM_TABLES.map((table) => ({ table, ready: true }))
      };
    }

    if (!configured) {
      const configErr = new SupabaseConfigError(getBackendSupabaseStatus());
      return {
        mode: 'supabase',
        isProductionOrVercel: strict,
        hasServiceRoleKey: false,
        tables: COMM_TABLES.map((table) => ({
          table,
          ready: false,
          error: `${configErr.code}: ${configErr.message}`
        }))
      };
    }

    const tables: Array<{ table: string; ready: boolean; error?: string }> = [];
    for (const table of COMM_TABLES) {
      const { error } = await supabaseAdmin.from(table).select('*').limit(1);
      let sanitizedError: string | undefined;
      if (error) {
        if (isSupabaseConfigMissing(error)) {
          sanitizedError =
            'SUPABASE_CONFIG_MISSING: Configuração administrativa do Supabase ausente no backend.';
        } else if (isTableMissing(error)) {
          sanitizedError =
            'COMM_MIGRATION_REQUIRED: Tabela pendente de migração no Supabase.';
        } else {
          sanitizedError = `${String((error as any).code || 'DB_ERROR')}: Falha ao verificar disponibilidade da tabela.`;
        }
      }
      tables.push({
        table,
        ready: !error,
        error: sanitizedError
      });
    }

    return {
      mode: 'supabase',
      isProductionOrVercel: strict,
      hasServiceRoleKey: configured,
      tables
    };
  },

  async getSettings(organizationId: string): Promise<CommSettings | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getSettings(organizationId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_settings')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_settings', error, () =>
        commSqliteDevStore.getSettings(organizationId)
      );
    }
    return (data as CommSettings) || null;
  },

  async listAllSettings(): Promise<CommSettings[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listAllSettings();
    }
    const { data, error } = await supabaseAdmin
      .from('comm_settings')
      .select('*')
      .order('updated_at', { ascending: false });

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_settings', error, () =>
        commSqliteDevStore.listAllSettings()
      );
    }
    return (data || []) as CommSettings[];
  },

  async upsertSettings(record: CommSettings): Promise<CommSettings> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.upsertSettings(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_settings')
      .upsert(record, { onConflict: 'organization_id' })
      .select('*')
      .single();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_settings', error, () =>
        commSqliteDevStore.upsertSettings(record)
      );
    }
    return (data as CommSettings) || record;
  },

  async listChannels(organizationId: string): Promise<CommChannelRecord[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listChannels(organizationId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false });

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.listChannels(organizationId)
      );
    }
    return (data || []) as CommChannelRecord[];
  },

  async getChannelById(organizationId: string, channelId: string): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getChannelById(organizationId, channelId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', channelId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.getChannelById(organizationId, channelId)
      );
    }
    return (data as CommChannelRecord) || null;
  },

  /** Internal lookup for authenticated incoming webhooks (caller MUST verify webhook_secret_hash). */
  async getChannelByIdInternal(channelId: string): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getChannelByIdInternal(channelId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('id', channelId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.getChannelByIdInternal(channelId)
      );
    }
    return (data as CommChannelRecord) || null;
  },

  async findChannelByExternalInstanceId(
    externalInstanceId: string,
    excludeChannelId?: string
  ): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findChannelByExternalInstanceId(externalInstanceId, excludeChannelId);
    }
    let query = supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('external_instance_id', externalInstanceId);
    if (excludeChannelId) {
      query = query.neq('id', excludeChannelId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.findChannelByExternalInstanceId(externalInstanceId, excludeChannelId)
      );
    }
    return (data as CommChannelRecord) || null;
  },

  async findChannelByMetaPhoneNumberId(
    metaPhoneNumberId: string,
    excludeChannelId?: string
  ): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findChannelByMetaPhoneNumberId(metaPhoneNumberId, excludeChannelId);
    }
    let query = supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('meta_phone_number_id', metaPhoneNumberId);
    if (excludeChannelId) {
      query = query.neq('id', excludeChannelId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.findChannelByMetaPhoneNumberId(metaPhoneNumberId, excludeChannelId)
      );
    }
    return (data as CommChannelRecord) || null;
  },

  async findActiveChannelByPhone(
    phoneE164: string,
    excludeChannelId?: string
  ): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findActiveChannelByPhone(phoneE164, excludeChannelId);
    }
    let query = supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('phone_e164', phoneE164)
      .in('status', ['connecting', 'connected']);
    if (excludeChannelId) {
      query = query.neq('id', excludeChannelId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.findActiveChannelByPhone(phoneE164, excludeChannelId)
      );
    }
    return (data as CommChannelRecord) || null;
  },

  async findOrgChannelByPhoneOtherProvider(
    organizationId: string,
    phoneE164: string,
    provider: string,
    excludeChannelId?: string
  ): Promise<CommChannelRecord | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findOrgChannelByPhoneOtherProvider(
        organizationId,
        phoneE164,
        provider,
        excludeChannelId
      );
    }
    let query = supabaseAdmin
      .from('comm_channels')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('phone_e164', phoneE164)
      .neq('provider', provider);
    if (excludeChannelId) {
      query = query.neq('id', excludeChannelId);
    }
    const { data, error } = await query.limit(1).maybeSingle();
    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.findOrgChannelByPhoneOtherProvider(
          organizationId,
          phoneE164,
          provider,
          excludeChannelId
        )
      );
    }
    return (data as CommChannelRecord) || null;
  },

  async upsertChannel(record: CommChannelRecord): Promise<CommChannelRecord> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.upsertChannel(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_channels')
      .upsert(record, { onConflict: 'id' })
      .select('*')
      .single();

    if (error) {
      if (isUniqueViolation(error)) {
        const errText = `${error.message || ''} ${error.details || ''}`.toLowerCase();
        if (errText.includes('meta_phone_number_id')) {
          throw new CommDomainError(
            409,
            'CHANNEL_META_PHONE_ID_CONFLICT',
            'Este Phone Number ID da Meta já está vinculado a outro canal.'
          );
        }
        if (errText.includes('external_instance_id')) {
          throw new CommDomainError(
            409,
            'CHANNEL_INSTANCE_CONFLICT',
            'Este identificador de instância já está vinculado a outro canal.'
          );
        }
        throw new CommDomainError(
          409,
          'CHANNEL_PHONE_CONFLICT',
          'Este número já está em uso em outro canal ou modalidade. Cada número pode operar em apenas um adaptador por vez.'
        );
      }
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.upsertChannel(record)
      );
    }
    return (data as CommChannelRecord) || record;
  },

  async deleteChannel(organizationId: string, channelId: string): Promise<boolean> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.deleteChannel(organizationId, channelId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_channels')
      .delete()
      .eq('organization_id', organizationId)
      .eq('id', channelId)
      .select('id');

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_channels', error, () =>
        commSqliteDevStore.deleteChannel(organizationId, channelId)
      );
    }
    return Array.isArray(data) && data.length > 0;
  },

  async listContacts(organizationId: string, limit = 100): Promise<CommContact[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listContacts(organizationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_contacts')
      .select('*')
      .eq('organization_id', organizationId)
      .order('updated_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_contacts', error, () =>
        commSqliteDevStore.listContacts(organizationId, safeLimit)
      );
    }
    return (data || []) as CommContact[];
  },

  async getContactById(organizationId: string, contactId: string): Promise<CommContact | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getContactById(organizationId, contactId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_contacts')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', contactId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_contacts', error, () =>
        commSqliteDevStore.getContactById(organizationId, contactId)
      );
    }
    return (data as CommContact) || null;
  },

  async getContactByPhone(organizationId: string, phoneE164: string): Promise<CommContact | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getContactByPhone(organizationId, phoneE164);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_contacts')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('phone_e164', phoneE164)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_contacts', error, () =>
        commSqliteDevStore.getContactByPhone(organizationId, phoneE164)
      );
    }
    return (data as CommContact) || null;
  },

  async upsertContact(record: CommContact): Promise<CommContact> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.upsertContact(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_contacts')
      .upsert(record, { onConflict: 'organization_id,phone_e164' })
      .select('*')
      .single();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_contacts', error, () =>
        commSqliteDevStore.upsertContact(record)
      );
    }
    return (data as CommContact) || record;
  },

  async getSuppression(organizationId: string, phoneE164: string): Promise<CommSuppression | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getSuppression(organizationId, phoneE164);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_suppressions')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('phone_e164', phoneE164)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_suppressions', error, () =>
        commSqliteDevStore.getSuppression(organizationId, phoneE164)
      );
    }
    return (data as CommSuppression) || null;
  },

  async listSuppressions(organizationId: string, limit = 200): Promise<CommSuppression[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listSuppressions(organizationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_suppressions')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_suppressions', error, () =>
        commSqliteDevStore.listSuppressions(organizationId, safeLimit)
      );
    }
    return (data || []) as CommSuppression[];
  },

  async upsertSuppression(record: CommSuppression): Promise<CommSuppression> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.upsertSuppression(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_suppressions')
      .upsert(record, { onConflict: 'organization_id,phone_e164' })
      .select('*')
      .single();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_suppressions', error, () =>
        commSqliteDevStore.upsertSuppression(record)
      );
    }
    return (data as CommSuppression) || record;
  },

  async removeSuppression(organizationId: string, phoneE164: string): Promise<boolean> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.removeSuppression(organizationId, phoneE164);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_suppressions')
      .delete()
      .eq('organization_id', organizationId)
      .eq('phone_e164', phoneE164)
      .select('id');

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_suppressions', error, () =>
        commSqliteDevStore.removeSuppression(organizationId, phoneE164)
      );
    }
    return Array.isArray(data) && data.length > 0;
  },

  async listConversations(organizationId: string, limit = 100): Promise<CommConversation[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listConversations(organizationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_conversations')
      .select('*')
      .eq('organization_id', organizationId)
      .order('updated_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_conversations', error, () =>
        commSqliteDevStore.listConversations(organizationId, safeLimit)
      );
    }
    return (data || []) as CommConversation[];
  },

  async getConversationById(
    organizationId: string,
    conversationId: string
  ): Promise<CommConversation | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getConversationById(organizationId, conversationId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_conversations')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', conversationId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_conversations', error, () =>
        commSqliteDevStore.getConversationById(organizationId, conversationId)
      );
    }
    return (data as CommConversation) || null;
  },

  async findConversationByChannelAndContact(
    organizationId: string,
    channelId: string,
    contactId: string
  ): Promise<CommConversation | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findConversationByChannelAndContact(
        organizationId,
        channelId,
        contactId
      );
    }
    const { data, error } = await supabaseAdmin
      .from('comm_conversations')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('channel_id', channelId)
      .eq('contact_id', contactId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_conversations', error, () =>
        commSqliteDevStore.findConversationByChannelAndContact(organizationId, channelId, contactId)
      );
    }
    return (data as CommConversation) || null;
  },

  async upsertConversation(record: CommConversation): Promise<CommConversation> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.upsertConversation(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_conversations')
      .upsert(record, { onConflict: 'id' })
      .select('*')
      .single();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_conversations', error, () =>
        commSqliteDevStore.upsertConversation(record)
      );
    }
    return (data as CommConversation) || record;
  },

  async listMessages(
    organizationId: string,
    conversationId: string,
    limit = 100
  ): Promise<CommMessage[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listMessages(organizationId, conversationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.listMessages(organizationId, conversationId, safeLimit)
      );
    }
    return ((data || []) as CommMessage[]).reverse();
  },

  async findMessageByIdempotencyKey(
    organizationId: string,
    idempotencyKey: string
  ): Promise<CommMessage | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findMessageByIdempotencyKey(organizationId, idempotencyKey);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.findMessageByIdempotencyKey(organizationId, idempotencyKey)
      );
    }
    return (data as CommMessage) || null;
  },

  async findMessageByExternalId(
    organizationId: string,
    externalMessageId: string
  ): Promise<CommMessage | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.findMessageByExternalId(organizationId, externalMessageId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('external_message_id', externalMessageId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.findMessageByExternalId(organizationId, externalMessageId)
      );
    }
    return (data as CommMessage) || null;
  },

  async insertMessageIdempotent(
    record: CommMessage
  ): Promise<{ created: boolean; message: CommMessage }> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.insertMessageIdempotent(record);
    }
    if (record.idempotency_key) {
      const { data: existing, error: lookupErr } = await supabaseAdmin
        .from('comm_messages')
        .select('*')
        .eq('organization_id', record.organization_id)
        .eq('idempotency_key', record.idempotency_key)
        .maybeSingle();

      if (lookupErr) {
        return handleSupabaseErrorOrDevFallback('comm_messages', lookupErr, () =>
          commSqliteDevStore.insertMessageIdempotent(record)
        );
      }
      if (existing) {
        return { created: false, message: existing as CommMessage };
      }
    }

    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .insert(record)
      .select('*')
      .single();

    if (error) {
      if (isUniqueViolation(error) && record.idempotency_key) {
        const { data: existing } = await supabaseAdmin
          .from('comm_messages')
          .select('*')
          .eq('organization_id', record.organization_id)
          .eq('idempotency_key', record.idempotency_key)
          .maybeSingle();
        if (existing) {
          return { created: false, message: existing as CommMessage };
        }
      }
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.insertMessageIdempotent(record)
      );
    }
    return { created: true, message: (data as CommMessage) || record };
  },

  async updateMessage(
    organizationId: string,
    messageId: string,
    updates: Partial<
      Pick<
        CommMessage,
        'status' | 'external_message_id' | 'error_code' | 'error_message' | 'metadata_json' | 'updated_at'
      >
    >
  ): Promise<CommMessage | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.updateMessage(organizationId, messageId, updates);
    }
    const payload = {
      ...updates,
      updated_at: updates.updated_at || new Date().toISOString()
    };
    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .update(payload)
      .eq('organization_id', organizationId)
      .eq('id', messageId)
      .select('*')
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.updateMessage(organizationId, messageId, updates)
      );
    }
    return (data as CommMessage) || null;
  },

  countAutomatedOutboundMessagesSince: async (
    organizationId: string,
    contactId: string,
    sinceIso: string
  ): Promise<number> => {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.countAutomatedOutboundMessagesSince(
        organizationId,
        contactId,
        sinceIso
      );
    }
    const { count, error } = await supabaseAdmin
      .from('comm_messages')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('contact_id', contactId)
      .eq('direction', 'outbound')
      .eq('actor_type', 'automation')
      .in('status', ['queued', 'sent', 'delivered', 'read'])
      .gte('created_at', sinceIso);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.countAutomatedOutboundMessagesSince(
          organizationId,
          contactId,
          sinceIso
        )
      );
    }
    return Number(count || 0);
  },

  async hasRecentAutomationOutboundBody(
    organizationId: string,
    conversationId: string,
    body: string,
    windowMs = 120_000
  ): Promise<boolean> {
    const cleanBody = String(body || '').trim();
    if (!cleanBody) return false;
    if (useForcedLocalDev()) {
      return commSqliteDevStore.hasRecentAutomationOutboundBody(
        organizationId,
        conversationId,
        cleanBody,
        windowMs
      );
    }
    const sinceIso = new Date(Date.now() - Math.max(5_000, windowMs)).toISOString();
    const { data, error } = await supabaseAdmin
      .from('comm_messages')
      .select('body')
      .eq('organization_id', organizationId)
      .eq('conversation_id', conversationId)
      .eq('direction', 'outbound')
      .eq('actor_type', 'automation')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_messages', error, () =>
        commSqliteDevStore.hasRecentAutomationOutboundBody(
          organizationId,
          conversationId,
          cleanBody,
          windowMs
        )
      );
    }
    return (data || []).some((row: any) => String(row?.body || '').trim() === cleanBody);
  },

  async recordEventIdempotent(record: CommEvent): Promise<{ created: boolean; event: CommEvent }> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.recordEventIdempotent(record);
    }
    const { data: existing, error: lookupErr } = await supabaseAdmin
      .from('comm_events')
      .select('*')
      .eq('organization_id', record.organization_id)
      .eq('event_key', record.event_key)
      .maybeSingle();

    if (lookupErr) {
      return handleSupabaseErrorOrDevFallback('comm_events', lookupErr, () =>
        commSqliteDevStore.recordEventIdempotent(record)
      );
    }
    if (existing) {
      return { created: false, event: existing as CommEvent };
    }

    const { data, error } = await supabaseAdmin
      .from('comm_events')
      .insert(record)
      .select('*')
      .single();

    if (error) {
      if (isUniqueViolation(error)) {
        const { data: raceExisting } = await supabaseAdmin
          .from('comm_events')
          .select('*')
          .eq('organization_id', record.organization_id)
          .eq('event_key', record.event_key)
          .maybeSingle();
        if (raceExisting) {
          return { created: false, event: raceExisting as CommEvent };
        }
      }
      return handleSupabaseErrorOrDevFallback('comm_events', error, () =>
        commSqliteDevStore.recordEventIdempotent(record)
      );
    }
    return { created: true, event: (data as CommEvent) || record };
  },

  async getEventById(organizationId: string, eventId: string): Promise<CommEvent | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getEventById(organizationId, eventId);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_events')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('id', eventId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_events', error, () =>
        commSqliteDevStore.getEventById(organizationId, eventId)
      );
    }
    return (data as CommEvent) || null;
  },

  async updateEventStatus(
    organizationId: string,
    eventId: string,
    updates: Partial<
      Pick<CommEvent, 'status' | 'attempts' | 'next_retry_at' | 'last_error' | 'processed_at' | 'updated_at'>
    >
  ): Promise<CommEvent | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.updateEventStatus(organizationId, eventId, updates);
    }
    const payload = {
      ...updates,
      updated_at: updates.updated_at || new Date().toISOString()
    };
    const { data, error } = await supabaseAdmin
      .from('comm_events')
      .update(payload)
      .eq('organization_id', organizationId)
      .eq('id', eventId)
      .select('*')
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_events', error, () =>
        commSqliteDevStore.updateEventStatus(organizationId, eventId, updates)
      );
    }
    return (data as CommEvent) || null;
  },

  async listEvents(organizationId: string, limit = 100): Promise<CommEvent[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listEvents(organizationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_events')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_events', error, () =>
        commSqliteDevStore.listEvents(organizationId, safeLimit)
      );
    }
    return (data || []) as CommEvent[];
  },

  async insertAuditLog(record: CommAuditLog): Promise<CommAuditLog> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.insertAuditLog(record);
    }
    const { data, error } = await supabaseAdmin
      .from('comm_audit_logs')
      .insert(record)
      .select('*')
      .single();

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_audit_logs', error, () =>
        commSqliteDevStore.insertAuditLog(record)
      );
    }
    return (data as CommAuditLog) || record;
  },

  async listAuditLogs(organizationId: string, limit = 100): Promise<CommAuditLog[]> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.listAuditLogs(organizationId, limit);
    }
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const { data, error } = await supabaseAdmin
      .from('comm_audit_logs')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      return handleSupabaseErrorOrDevFallback('comm_audit_logs', error, () =>
        commSqliteDevStore.listAuditLogs(organizationId, safeLimit)
      );
    }
    return (data || []) as CommAuditLog[];
  },

  async getShopConfigKey<T = Record<string, unknown>>(
    organizationId: string,
    configKey: string
  ): Promise<T | null> {
    if (useForcedLocalDev()) {
      return commSqliteDevStore.getOrgKvConfig<T>(organizationId, configKey);
    }
    if (!isBackendSupabaseConfigured()) {
      throw new SupabaseConfigError(getBackendSupabaseStatus());
    }
    const { data, error } = await supabaseAdmin
      .from('shop_settings')
      .select('config')
      .eq('barbershop_id', organizationId)
      .maybeSingle();

    if (error) {
      return handleSupabaseErrorOrDevFallback('shop_settings', error, () =>
        commSqliteDevStore.getOrgKvConfig<T>(organizationId, configKey)
      );
    }
    if (!data || !data.config) return null;
    let parsed: Record<string, unknown> | null = null;
    if (typeof data.config === 'string') {
      try {
        const raw = JSON.parse(data.config);
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    } else if (typeof data.config === 'object' && !Array.isArray(data.config)) {
      parsed = data.config as Record<string, unknown>;
    }
    if (!parsed || !(configKey in parsed)) return null;
    return (parsed[configKey] as T) ?? null;
  },

  async setShopConfigKey(
    organizationId: string,
    configKey: string,
    value: unknown
  ): Promise<void> {
    if (useForcedLocalDev()) {
      commSqliteDevStore.setOrgKvConfig(organizationId, configKey, value);
      return;
    }
    if (!isBackendSupabaseConfigured()) {
      throw new SupabaseConfigError(getBackendSupabaseStatus());
    }
    const { data: existingRow, error: lookupErr } = await supabaseAdmin
      .from('shop_settings')
      .select('id, config')
      .eq('barbershop_id', organizationId)
      .maybeSingle();

    if (lookupErr) {
      handleSupabaseErrorOrDevFallback('shop_settings', lookupErr, () => {
        commSqliteDevStore.setOrgKvConfig(organizationId, configKey, value);
        return null;
      });
      return;
    }

    let baseConfig: Record<string, unknown> = {};
    if (existingRow?.config) {
      if (typeof existingRow.config === 'string') {
        try {
          const parsed = JSON.parse(existingRow.config);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            baseConfig = { ...(parsed as Record<string, unknown>) };
          }
        } catch {
          baseConfig = {};
        }
      } else if (typeof existingRow.config === 'object' && !Array.isArray(existingRow.config)) {
        baseConfig = { ...(existingRow.config as Record<string, unknown>) };
      }
    }

    const nextConfig = {
      ...baseConfig,
      [configKey]: value
    };
    const serialized = JSON.stringify(nextConfig);
    const now = new Date().toISOString();

    if (existingRow?.id) {
      const { error: updateErr } = await supabaseAdmin
        .from('shop_settings')
        .update({ config: serialized, updated_at: now })
        .eq('barbershop_id', organizationId);
      if (updateErr) throw updateErr;
      return;
    }

    const { error: insertErr } = await supabaseAdmin
      .from('shop_settings')
      .insert({
        id: crypto.randomUUID(),
        barbershop_id: organizationId,
        config: serialized,
        updated_at: now
      });
    if (insertErr) throw insertErr;
  }
};

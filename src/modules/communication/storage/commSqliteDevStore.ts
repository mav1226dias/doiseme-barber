import path from 'path';
import fs from 'fs';
import { createRequire } from 'node:module';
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

import { isStrictStagingOrProductionRuntime } from '../../../config/envConfig.js';

export function isProductionOrVercelRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return isStrictStagingOrProductionRuntime(env);
}

let sqliteDb: any = null;
let initializedPath: string | null = null;
let testOverridePath: string | null = null;

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function getLocalDevDb(customDbPath?: string): any {
  if (isProductionOrVercelRuntime()) {
    throw new CommDomainError(
      503,
      'COMM_SUPABASE_REQUIRED_IN_PRODUCTION',
      'Em staging/produção/Vercel a Central de Comunicação exige exclusivamente Supabase (SQLite local é permitido apenas quando ativado explicitamente em ambiente local).'
    );
  }

  const targetPath =
    customDbPath ||
    testOverridePath ||
    process.env.COMM_LOCAL_DEV_DB_PATH ||
    path.resolve(process.cwd(), 'data', 'comm_dev.db');

  if (sqliteDb && initializedPath === targetPath) {
    return sqliteDb;
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  const require = createRequire(import.meta.url);
  const sqlitePkg = ['better', 'sqlite3'].join('-');
  const Database = require(sqlitePkg);
  const db = new Database(targetPath);

  if (targetPath !== ':memory:') {
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      // Ignore chmod on non-POSIX filesystems
    }
    db.pragma('journal_mode = WAL');
  }
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS comm_settings (
      organization_id TEXT PRIMARY KEY,
      timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
      quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
      quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
      quiet_hours_end TEXT NOT NULL DEFAULT '08:00',
      max_automated_messages_per_contact_per_day INTEGER NOT NULL DEFAULT 3,
      human_takeover_default_pause_minutes INTEGER NOT NULL DEFAULT 60,
      allow_staff_takeover INTEGER NOT NULL DEFAULT 1,
      auto_resume_bot_after_pause INTEGER NOT NULL DEFAULT 0,
      official_module_enabled INTEGER NOT NULL DEFAULT 0,
      official_module_status TEXT NOT NULL DEFAULT 'disabled',
      official_module_updated_by TEXT,
      official_module_updated_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comm_channels (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      provider TEXT NOT NULL CHECK (provider IN ('evolution', 'meta_cloud')),
      display_name TEXT NOT NULL,
      phone_e164 TEXT,
      status TEXT NOT NULL DEFAULT 'disconnected'
        CHECK (status IN ('disconnected', 'connecting', 'connected', 'error', 'suspended')),
      last_error_code TEXT,
      last_error_message TEXT,
      last_checked_at TEXT,
      external_instance_id TEXT,
      meta_waba_id TEXT,
      meta_phone_number_id TEXT,
      coexistence_eligible INTEGER,
      credentials_encrypted TEXT,
      webhook_secret_hash TEXT,
      risk_ack_accepted_at TEXT,
      risk_ack_user_id TEXT,
      risk_ack_version TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comm_channels_org
    ON comm_channels (organization_id, created_at DESC);

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_active_phone_e164
    ON comm_channels (phone_e164)
    WHERE phone_e164 IS NOT NULL
      AND phone_e164 <> ''
      AND status IN ('connecting', 'connected');

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_org_phone_provider
    ON comm_channels (organization_id, phone_e164, provider)
    WHERE phone_e164 IS NOT NULL
      AND phone_e164 <> '';

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_meta_phone_number_id
    ON comm_channels (meta_phone_number_id)
    WHERE meta_phone_number_id IS NOT NULL
      AND meta_phone_number_id <> '';

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_external_instance_id
    ON comm_channels (external_instance_id)
    WHERE external_instance_id IS NOT NULL
      AND external_instance_id <> '';

    CREATE TABLE IF NOT EXISTS comm_contacts (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      phone_e164 TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      email TEXT,
      client_id TEXT,
      source_product TEXT NOT NULL DEFAULT 'manual',
      opt_in_status TEXT NOT NULL DEFAULT 'unknown',
      consent_source TEXT,
      consent_at TEXT,
      opted_out_at TEXT,
      opt_out_reason TEXT,
      suppressed INTEGER NOT NULL DEFAULT 0,
      suppressed_at TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_contacts_org_phone
    ON comm_contacts (organization_id, phone_e164);

    CREATE TABLE IF NOT EXISTS comm_suppressions (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      phone_e164 TEXT NOT NULL,
      reason TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      created_by_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_suppressions_org_phone
    ON comm_suppressions (organization_id, phone_e164);

    CREATE TABLE IF NOT EXISTS comm_conversations (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      control_state TEXT NOT NULL DEFAULT 'BOT_ACTIVE',
      assigned_user_id TEXT,
      human_paused_until TEXT,
      takeover_reason TEXT,
      source_product TEXT NOT NULL DEFAULT 'manual',
      last_inbound_at TEXT,
      last_outbound_at TEXT,
      last_message_at TEXT,
      unread_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comm_conversations_org_last
    ON comm_conversations (organization_id, last_message_at DESC);

    CREATE TABLE IF NOT EXISTS comm_messages (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_message_id TEXT,
      direction TEXT NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'text',
      body TEXT NOT NULL DEFAULT '',
      template_name TEXT,
      template_category TEXT,
      status TEXT NOT NULL DEFAULT 'queued',
      error_code TEXT,
      error_message TEXT,
      actor_type TEXT NOT NULL DEFAULT 'system',
      actor_user_id TEXT,
      idempotency_key TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_messages_idempotency
    ON comm_messages (organization_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL AND idempotency_key <> '';

    CREATE INDEX IF NOT EXISTS idx_comm_messages_org_external_id
    ON comm_messages (organization_id, external_message_id)
    WHERE external_message_id IS NOT NULL AND external_message_id <> '';

    CREATE TABLE IF NOT EXISTS comm_events (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      event_key TEXT NOT NULL,
      direction TEXT NOT NULL,
      source TEXT NOT NULL,
      provider TEXT,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      next_retry_at TEXT,
      last_error TEXT,
      processed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_events_org_key
    ON comm_events (organization_id, event_key);

    CREATE TABLE IF NOT EXISTS comm_audit_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL,
      actor_user_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      status TEXT NOT NULL DEFAULT 'success',
      details_json TEXT NOT NULL DEFAULT '{}',
      ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comm_audit_logs_org_created
    ON comm_audit_logs (organization_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS comm_org_kv_configs (
      organization_id TEXT NOT NULL,
      config_key TEXT NOT NULL,
      config_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (organization_id, config_key)
    );
  `);

  sqliteDb = db;
  initializedPath = targetPath;
  return sqliteDb;
}

function mapSettings(row: any): CommSettings {
  return {
    organization_id: String(row.organization_id),
    timezone: String(row.timezone || 'America/Sao_Paulo'),
    quiet_hours_enabled: Boolean(row.quiet_hours_enabled),
    quiet_hours_start: String(row.quiet_hours_start || '22:00'),
    quiet_hours_end: String(row.quiet_hours_end || '08:00'),
    max_automated_messages_per_contact_per_day: Number(row.max_automated_messages_per_contact_per_day ?? 3),
    human_takeover_default_pause_minutes: Number(row.human_takeover_default_pause_minutes ?? 60),
    allow_staff_takeover: Boolean(row.allow_staff_takeover),
    auto_resume_bot_after_pause: Boolean(row.auto_resume_bot_after_pause),
    official_module_enabled: Boolean(row.official_module_enabled),
    official_module_status: (row.official_module_status || 'disabled') as CommSettings['official_module_status'],
    official_module_updated_by: row.official_module_updated_by || null,
    official_module_updated_at: row.official_module_updated_at || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapChannel(row: any): CommChannelRecord {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    provider: row.provider,
    display_name: String(row.display_name || ''),
    phone_e164: row.phone_e164 || null,
    status: row.status,
    last_error_code: row.last_error_code || null,
    last_error_message: row.last_error_message || null,
    last_checked_at: row.last_checked_at || null,
    external_instance_id: row.external_instance_id || null,
    meta_waba_id: row.meta_waba_id || null,
    meta_phone_number_id: row.meta_phone_number_id || null,
    coexistence_eligible:
      row.coexistence_eligible === null || row.coexistence_eligible === undefined
        ? null
        : Boolean(row.coexistence_eligible),
    credentials_encrypted: row.credentials_encrypted || null,
    webhook_secret_hash: row.webhook_secret_hash || null,
    risk_ack_accepted_at: row.risk_ack_accepted_at || null,
    risk_ack_user_id: row.risk_ack_user_id || null,
    risk_ack_version: row.risk_ack_version || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapContact(row: any): CommContact {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    phone_e164: String(row.phone_e164),
    name: String(row.name || ''),
    email: row.email || null,
    client_id: row.client_id || null,
    source_product: row.source_product || 'manual',
    opt_in_status: row.opt_in_status || 'unknown',
    consent_source: row.consent_source || null,
    consent_at: row.consent_at || null,
    opted_out_at: row.opted_out_at || null,
    opt_out_reason: row.opt_out_reason || null,
    suppressed: Boolean(row.suppressed),
    suppressed_at: row.suppressed_at || null,
    metadata_json: parseJsonSafe<Record<string, unknown>>(row.metadata_json, {}),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapSuppression(row: any): CommSuppression {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    phone_e164: String(row.phone_e164),
    reason: String(row.reason || ''),
    source: String(row.source || 'manual'),
    created_by_user_id: row.created_by_user_id || null,
    created_at: String(row.created_at)
  };
}

function mapConversation(row: any): CommConversation {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    channel_id: String(row.channel_id),
    contact_id: String(row.contact_id),
    control_state: row.control_state || 'BOT_ACTIVE',
    assigned_user_id: row.assigned_user_id || null,
    human_paused_until: row.human_paused_until || null,
    takeover_reason: row.takeover_reason || null,
    source_product: row.source_product || 'manual',
    last_inbound_at: row.last_inbound_at || null,
    last_outbound_at: row.last_outbound_at || null,
    last_message_at: row.last_message_at || null,
    unread_count: Number(row.unread_count || 0),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapMessage(row: any): CommMessage {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    conversation_id: String(row.conversation_id),
    channel_id: String(row.channel_id),
    contact_id: String(row.contact_id),
    provider: row.provider,
    external_message_id: row.external_message_id || null,
    direction: row.direction,
    message_type: String(row.message_type || 'text'),
    body: String(row.body || ''),
    template_name: row.template_name || null,
    template_category: row.template_category || null,
    status: row.status,
    error_code: row.error_code || null,
    error_message: row.error_message || null,
    actor_type: row.actor_type || 'system',
    actor_user_id: row.actor_user_id || null,
    idempotency_key: row.idempotency_key || null,
    metadata_json: parseJsonSafe<Record<string, unknown>>(row.metadata_json, {}),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapEvent(row: any): CommEvent {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    event_key: String(row.event_key),
    direction: row.direction,
    source: String(row.source),
    provider: row.provider || null,
    event_type: String(row.event_type),
    payload_json: parseJsonSafe<Record<string, unknown>>(row.payload_json, {}),
    status: row.status,
    attempts: Number(row.attempts || 0),
    max_attempts: Number(row.max_attempts || 3),
    next_retry_at: row.next_retry_at || null,
    last_error: row.last_error || null,
    processed_at: row.processed_at || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at)
  };
}

function mapAuditLog(row: any): CommAuditLog {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    actor_user_id: row.actor_user_id || null,
    actor_role: row.actor_role || null,
    action: String(row.action),
    resource_type: String(row.resource_type),
    resource_id: row.resource_id || null,
    status: row.status || 'success',
    details_json: parseJsonSafe<Record<string, unknown>>(row.details_json, {}),
    ip: row.ip || null,
    created_at: String(row.created_at)
  };
}

export const commSqliteDevStore = {
  resetForTests(customDbPath = ':memory:'): void {
    if (sqliteDb) {
      try {
        sqliteDb.close();
      } catch {
        // ignore close errors
      }
      sqliteDb = null;
      initializedPath = null;
    }
    testOverridePath = customDbPath;
    getLocalDevDb(customDbPath);
  },

  deleteOrganizationData(organizationId: string): void {
    const db = getLocalDevDb();
    const tables = [
      'comm_audit_logs',
      'comm_events',
      'comm_messages',
      'comm_conversations',
      'comm_suppressions',
      'comm_contacts',
      'comm_channels',
      'comm_settings'
    ];
    for (const table of tables) {
      db.prepare(`DELETE FROM ${table} WHERE organization_id = ?`).run(organizationId);
    }
  },

  getSettings(organizationId: string): CommSettings | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_settings WHERE organization_id = ? LIMIT 1`)
      .get(organizationId);
    return row ? mapSettings(row) : null;
  },

  listAllSettings(): CommSettings[] {
    const db = getLocalDevDb();
    const rows = db
      .prepare(`SELECT * FROM comm_settings ORDER BY updated_at DESC`)
      .all();
    return rows.map(mapSettings);
  },

  upsertSettings(record: CommSettings): CommSettings {
    const db = getLocalDevDb();
    db.prepare(`
      INSERT INTO comm_settings (
        organization_id, timezone, quiet_hours_enabled, quiet_hours_start, quiet_hours_end,
        max_automated_messages_per_contact_per_day, human_takeover_default_pause_minutes,
        allow_staff_takeover, auto_resume_bot_after_pause,
        official_module_enabled, official_module_status, official_module_updated_by,
        official_module_updated_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id) DO UPDATE SET
        timezone = excluded.timezone,
        quiet_hours_enabled = excluded.quiet_hours_enabled,
        quiet_hours_start = excluded.quiet_hours_start,
        quiet_hours_end = excluded.quiet_hours_end,
        max_automated_messages_per_contact_per_day = excluded.max_automated_messages_per_contact_per_day,
        human_takeover_default_pause_minutes = excluded.human_takeover_default_pause_minutes,
        allow_staff_takeover = excluded.allow_staff_takeover,
        auto_resume_bot_after_pause = excluded.auto_resume_bot_after_pause,
        official_module_enabled = excluded.official_module_enabled,
        official_module_status = excluded.official_module_status,
        official_module_updated_by = excluded.official_module_updated_by,
        official_module_updated_at = excluded.official_module_updated_at,
        updated_at = excluded.updated_at
    `).run(
      record.organization_id,
      record.timezone,
      record.quiet_hours_enabled ? 1 : 0,
      record.quiet_hours_start,
      record.quiet_hours_end,
      record.max_automated_messages_per_contact_per_day,
      record.human_takeover_default_pause_minutes,
      record.allow_staff_takeover ? 1 : 0,
      record.auto_resume_bot_after_pause ? 1 : 0,
      record.official_module_enabled ? 1 : 0,
      record.official_module_status,
      record.official_module_updated_by,
      record.official_module_updated_at,
      record.created_at,
      record.updated_at
    );
    return record;
  },

  listChannels(organizationId: string): CommChannelRecord[] {
    const db = getLocalDevDb();
    const rows = db
      .prepare(`SELECT * FROM comm_channels WHERE organization_id = ? ORDER BY created_at DESC`)
      .all(organizationId);
    return rows.map(mapChannel);
  },

  getChannelById(organizationId: string, channelId: string): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_channels WHERE organization_id = ? AND id = ? LIMIT 1`)
      .get(organizationId, channelId);
    return row ? mapChannel(row) : null;
  },

  /** Internal lookup for authenticated incoming webhooks (caller MUST verify webhook_secret_hash). */
  getChannelByIdInternal(channelId: string): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_channels WHERE id = ? LIMIT 1`)
      .get(channelId);
    return row ? mapChannel(row) : null;
  },

  findChannelByExternalInstanceId(
    externalInstanceId: string,
    excludeChannelId?: string
  ): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = excludeChannelId
      ? db
          .prepare(
            `SELECT * FROM comm_channels WHERE external_instance_id = ? AND id <> ? LIMIT 1`
          )
          .get(externalInstanceId, excludeChannelId)
      : db
          .prepare(`SELECT * FROM comm_channels WHERE external_instance_id = ? LIMIT 1`)
          .get(externalInstanceId);
    return row ? mapChannel(row) : null;
  },

  findChannelByMetaPhoneNumberId(
    metaPhoneNumberId: string,
    excludeChannelId?: string
  ): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = excludeChannelId
      ? db
          .prepare(
            `SELECT * FROM comm_channels WHERE meta_phone_number_id = ? AND id <> ? LIMIT 1`
          )
          .get(metaPhoneNumberId, excludeChannelId)
      : db
          .prepare(`SELECT * FROM comm_channels WHERE meta_phone_number_id = ? LIMIT 1`)
          .get(metaPhoneNumberId);
    return row ? mapChannel(row) : null;
  },

  findActiveChannelByPhone(phoneE164: string, excludeChannelId?: string): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = excludeChannelId
      ? db
          .prepare(
            `SELECT * FROM comm_channels
             WHERE phone_e164 = ? AND status IN ('connecting', 'connected') AND id <> ?
             LIMIT 1`
          )
          .get(phoneE164, excludeChannelId)
      : db
          .prepare(
            `SELECT * FROM comm_channels
             WHERE phone_e164 = ? AND status IN ('connecting', 'connected')
             LIMIT 1`
          )
          .get(phoneE164);
    return row ? mapChannel(row) : null;
  },

  findOrgChannelByPhoneOtherProvider(
    organizationId: string,
    phoneE164: string,
    provider: string,
    excludeChannelId?: string
  ): CommChannelRecord | null {
    const db = getLocalDevDb();
    const row = excludeChannelId
      ? db
          .prepare(
            `SELECT * FROM comm_channels
             WHERE organization_id = ? AND phone_e164 = ? AND provider <> ? AND id <> ?
             LIMIT 1`
          )
          .get(organizationId, phoneE164, provider, excludeChannelId)
      : db
          .prepare(
            `SELECT * FROM comm_channels
             WHERE organization_id = ? AND phone_e164 = ? AND provider <> ?
             LIMIT 1`
          )
          .get(organizationId, phoneE164, provider);
    return row ? mapChannel(row) : null;
  },

  upsertChannel(record: CommChannelRecord): CommChannelRecord {
    const db = getLocalDevDb();
    try {
      db.prepare(`
        INSERT INTO comm_channels (
          id, organization_id, provider, display_name, phone_e164, status,
          last_error_code, last_error_message, last_checked_at,
          external_instance_id, meta_waba_id, meta_phone_number_id, coexistence_eligible,
          credentials_encrypted, webhook_secret_hash,
          risk_ack_accepted_at, risk_ack_user_id, risk_ack_version,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          display_name = excluded.display_name,
          phone_e164 = excluded.phone_e164,
          status = excluded.status,
          last_error_code = excluded.last_error_code,
          last_error_message = excluded.last_error_message,
          last_checked_at = excluded.last_checked_at,
          external_instance_id = excluded.external_instance_id,
          meta_waba_id = excluded.meta_waba_id,
          meta_phone_number_id = excluded.meta_phone_number_id,
          coexistence_eligible = excluded.coexistence_eligible,
          credentials_encrypted = excluded.credentials_encrypted,
          webhook_secret_hash = excluded.webhook_secret_hash,
          risk_ack_accepted_at = excluded.risk_ack_accepted_at,
          risk_ack_user_id = excluded.risk_ack_user_id,
          risk_ack_version = excluded.risk_ack_version,
          updated_at = excluded.updated_at
      `).run(
        record.id,
        record.organization_id,
        record.provider,
        record.display_name,
        record.phone_e164,
        record.status,
        record.last_error_code,
        record.last_error_message,
        record.last_checked_at,
        record.external_instance_id,
        record.meta_waba_id,
        record.meta_phone_number_id,
        record.coexistence_eligible === null ? null : record.coexistence_eligible ? 1 : 0,
        record.credentials_encrypted,
        record.webhook_secret_hash,
        record.risk_ack_accepted_at,
        record.risk_ack_user_id,
        record.risk_ack_version,
        record.created_at,
        record.updated_at
      );
      return record;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (String(err?.code || '').includes('SQLITE_CONSTRAINT_UNIQUE') || msg.includes('UNIQUE')) {
        if (msg.toLowerCase().includes('meta_phone_number_id')) {
          throw new CommDomainError(
            409,
            'CHANNEL_META_PHONE_ID_CONFLICT',
            'Este Phone Number ID da Meta já está vinculado a outro canal.'
          );
        }
        if (msg.toLowerCase().includes('external_instance_id')) {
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
      throw err;
    }
  },

  deleteChannel(organizationId: string, channelId: string): boolean {
    const db = getLocalDevDb();
    const res = db
      .prepare(`DELETE FROM comm_channels WHERE organization_id = ? AND id = ?`)
      .run(organizationId, channelId);
    return Number(res.changes || 0) > 0;
  },

  listContacts(organizationId: string, limit = 100): CommContact[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = db
      .prepare(`SELECT * FROM comm_contacts WHERE organization_id = ? ORDER BY updated_at DESC LIMIT ?`)
      .all(organizationId, safeLimit);
    return rows.map(mapContact);
  },

  getContactById(organizationId: string, contactId: string): CommContact | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_contacts WHERE organization_id = ? AND id = ? LIMIT 1`)
      .get(organizationId, contactId);
    return row ? mapContact(row) : null;
  },

  getContactByPhone(organizationId: string, phoneE164: string): CommContact | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_contacts WHERE organization_id = ? AND phone_e164 = ? LIMIT 1`)
      .get(organizationId, phoneE164);
    return row ? mapContact(row) : null;
  },

  upsertContact(record: CommContact): CommContact {
    const db = getLocalDevDb();
    db.prepare(`
      INSERT INTO comm_contacts (
        id, organization_id, phone_e164, name, email, client_id, source_product,
        opt_in_status, consent_source, consent_at, opted_out_at, opt_out_reason,
        suppressed, suppressed_at, metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id, phone_e164) DO UPDATE SET
        name = excluded.name,
        email = excluded.email,
        client_id = excluded.client_id,
        source_product = excluded.source_product,
        opt_in_status = excluded.opt_in_status,
        consent_source = excluded.consent_source,
        consent_at = excluded.consent_at,
        opted_out_at = excluded.opted_out_at,
        opt_out_reason = excluded.opt_out_reason,
        suppressed = excluded.suppressed,
        suppressed_at = excluded.suppressed_at,
        metadata_json = excluded.metadata_json,
        updated_at = excluded.updated_at
    `).run(
      record.id,
      record.organization_id,
      record.phone_e164,
      record.name,
      record.email,
      record.client_id,
      record.source_product,
      record.opt_in_status,
      record.consent_source,
      record.consent_at,
      record.opted_out_at,
      record.opt_out_reason,
      record.suppressed ? 1 : 0,
      record.suppressed_at,
      JSON.stringify(record.metadata_json || {}),
      record.created_at,
      record.updated_at
    );
    return this.getContactByPhone(record.organization_id, record.phone_e164) || record;
  },

  getSuppression(organizationId: string, phoneE164: string): CommSuppression | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_suppressions WHERE organization_id = ? AND phone_e164 = ? LIMIT 1`)
      .get(organizationId, phoneE164);
    return row ? mapSuppression(row) : null;
  },

  listSuppressions(organizationId: string, limit = 200): CommSuppression[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = db
      .prepare(`SELECT * FROM comm_suppressions WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(organizationId, safeLimit);
    return rows.map(mapSuppression);
  },

  upsertSuppression(record: CommSuppression): CommSuppression {
    const db = getLocalDevDb();
    db.prepare(`
      INSERT INTO comm_suppressions (id, organization_id, phone_e164, reason, source, created_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(organization_id, phone_e164) DO UPDATE SET
        reason = excluded.reason,
        source = excluded.source,
        created_by_user_id = excluded.created_by_user_id
    `).run(
      record.id,
      record.organization_id,
      record.phone_e164,
      record.reason,
      record.source,
      record.created_by_user_id,
      record.created_at
    );
    return this.getSuppression(record.organization_id, record.phone_e164) || record;
  },

  removeSuppression(organizationId: string, phoneE164: string): boolean {
    const db = getLocalDevDb();
    const res = db
      .prepare(`DELETE FROM comm_suppressions WHERE organization_id = ? AND phone_e164 = ?`)
      .run(organizationId, phoneE164);
    return Number(res.changes || 0) > 0;
  },

  listConversations(organizationId: string, limit = 100): CommConversation[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const rows = db
      .prepare(
        `SELECT * FROM comm_conversations
         WHERE organization_id = ?
         ORDER BY COALESCE(last_message_at, updated_at) DESC
         LIMIT ?`
      )
      .all(organizationId, safeLimit);
    return rows.map(mapConversation);
  },

  getConversationById(organizationId: string, conversationId: string): CommConversation | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_conversations WHERE organization_id = ? AND id = ? LIMIT 1`)
      .get(organizationId, conversationId);
    return row ? mapConversation(row) : null;
  },

  findConversationByChannelAndContact(
    organizationId: string,
    channelId: string,
    contactId: string
  ): CommConversation | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(
        `SELECT * FROM comm_conversations
         WHERE organization_id = ? AND channel_id = ? AND contact_id = ?
         ORDER BY updated_at DESC LIMIT 1`
      )
      .get(organizationId, channelId, contactId);
    return row ? mapConversation(row) : null;
  },

  upsertConversation(record: CommConversation): CommConversation {
    const db = getLocalDevDb();
    db.prepare(`
      INSERT INTO comm_conversations (
        id, organization_id, channel_id, contact_id, control_state,
        assigned_user_id, human_paused_until, takeover_reason, source_product,
        last_inbound_at, last_outbound_at, last_message_at, unread_count,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        control_state = excluded.control_state,
        assigned_user_id = excluded.assigned_user_id,
        human_paused_until = excluded.human_paused_until,
        takeover_reason = excluded.takeover_reason,
        source_product = excluded.source_product,
        last_inbound_at = excluded.last_inbound_at,
        last_outbound_at = excluded.last_outbound_at,
        last_message_at = excluded.last_message_at,
        unread_count = excluded.unread_count,
        updated_at = excluded.updated_at
    `).run(
      record.id,
      record.organization_id,
      record.channel_id,
      record.contact_id,
      record.control_state,
      record.assigned_user_id,
      record.human_paused_until,
      record.takeover_reason,
      record.source_product,
      record.last_inbound_at,
      record.last_outbound_at,
      record.last_message_at,
      record.unread_count,
      record.created_at,
      record.updated_at
    );
    return record;
  },

  listMessages(organizationId: string, conversationId: string, limit = 100): CommMessage[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const rows = db
      .prepare(
        `SELECT * FROM comm_messages
         WHERE organization_id = ? AND conversation_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(organizationId, conversationId, safeLimit);
    return rows.map(mapMessage).reverse();
  },

  findMessageByIdempotencyKey(organizationId: string, idempotencyKey: string): CommMessage | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(
        `SELECT * FROM comm_messages WHERE organization_id = ? AND idempotency_key = ? LIMIT 1`
      )
      .get(organizationId, idempotencyKey);
    return row ? mapMessage(row) : null;
  },

  findMessageByExternalId(organizationId: string, externalMessageId: string): CommMessage | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(
        `SELECT * FROM comm_messages
         WHERE organization_id = ? AND external_message_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(organizationId, externalMessageId);
    return row ? mapMessage(row) : null;
  },

  insertMessageIdempotent(record: CommMessage): { created: boolean; message: CommMessage } {
    const db = getLocalDevDb();
    if (record.idempotency_key) {
      const existing = db
        .prepare(
          `SELECT * FROM comm_messages WHERE organization_id = ? AND idempotency_key = ? LIMIT 1`
        )
        .get(record.organization_id, record.idempotency_key);
      if (existing) {
        return { created: false, message: mapMessage(existing) };
      }
    }
    try {
      db.prepare(`
        INSERT INTO comm_messages (
          id, organization_id, conversation_id, channel_id, contact_id, provider,
          external_message_id, direction, message_type, body, template_name,
          template_category, status, error_code, error_message, actor_type,
          actor_user_id, idempotency_key, metadata_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.id,
        record.organization_id,
        record.conversation_id,
        record.channel_id,
        record.contact_id,
        record.provider,
        record.external_message_id,
        record.direction,
        record.message_type,
        record.body,
        record.template_name,
        record.template_category,
        record.status,
        record.error_code,
        record.error_message,
        record.actor_type,
        record.actor_user_id,
        record.idempotency_key,
        JSON.stringify(record.metadata_json || {}),
        record.created_at,
        record.updated_at
      );
      return { created: true, message: record };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (record.idempotency_key && (msg.includes('UNIQUE') || err?.code === 'SQLITE_CONSTRAINT_UNIQUE')) {
        const existing = db
          .prepare(
            `SELECT * FROM comm_messages WHERE organization_id = ? AND idempotency_key = ? LIMIT 1`
          )
          .get(record.organization_id, record.idempotency_key);
        if (existing) {
          return { created: false, message: mapMessage(existing) };
        }
      }
      throw err;
    }
  },

  updateMessage(
    organizationId: string,
    messageId: string,
    updates: Partial<
      Pick<
        CommMessage,
        'status' | 'external_message_id' | 'error_code' | 'error_message' | 'metadata_json' | 'updated_at'
      >
    >
  ): CommMessage | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_messages WHERE organization_id = ? AND id = ? LIMIT 1`)
      .get(organizationId, messageId);
    if (!row) return null;
    const existing = mapMessage(row);
    const next: CommMessage = {
      ...existing,
      ...updates,
      updated_at: updates.updated_at || new Date().toISOString()
    };
    db.prepare(`
      UPDATE comm_messages
      SET status = ?, external_message_id = ?, error_code = ?, error_message = ?, metadata_json = ?, updated_at = ?
      WHERE organization_id = ? AND id = ?
    `).run(
      next.status,
      next.external_message_id,
      next.error_code,
      next.error_message,
      JSON.stringify(next.metadata_json || {}),
      next.updated_at,
      organizationId,
      messageId
    );
    return next;
  },

  countAutomatedOutboundMessagesSince(
    organizationId: string,
    contactId: string,
    sinceIso: string
  ): number {
    const db = getLocalDevDb();
    const row = db
      .prepare(
        `SELECT COUNT(*) AS total FROM comm_messages
         WHERE organization_id = ?
           AND contact_id = ?
           AND direction = 'outbound'
           AND actor_type = 'automation'
           AND status IN ('queued', 'sent', 'delivered', 'read')
           AND created_at >= ?`
      )
      .get(organizationId, contactId, sinceIso) as { total?: number } | undefined;
    return Number(row?.total || 0);
  },

  hasRecentAutomationOutboundBody(
    organizationId: string,
    conversationId: string,
    body: string,
    windowMs = 120_000
  ): boolean {
    const cleanBody = String(body || '').trim();
    if (!cleanBody) return false;
    const sinceIso = new Date(Date.now() - Math.max(5_000, windowMs)).toISOString();
    const db = getLocalDevDb();
    const rows = db
      .prepare(
        `SELECT body FROM comm_messages
         WHERE organization_id = ?
           AND conversation_id = ?
           AND direction = 'outbound'
           AND actor_type = 'automation'
           AND created_at >= ?
         ORDER BY created_at DESC
         LIMIT 20`
      )
      .all(organizationId, conversationId, sinceIso) as Array<{ body?: string }>;
    return rows.some((r) => String(r?.body || '').trim() === cleanBody);
  },

  recordEventIdempotent(record: CommEvent): { created: boolean; event: CommEvent } {
    const db = getLocalDevDb();
    const existing = db
      .prepare(`SELECT * FROM comm_events WHERE organization_id = ? AND event_key = ? LIMIT 1`)
      .get(record.organization_id, record.event_key);
    if (existing) {
      return { created: false, event: mapEvent(existing) };
    }
    try {
      db.prepare(`
        INSERT INTO comm_events (
          id, organization_id, event_key, direction, source, provider, event_type,
          payload_json, status, attempts, max_attempts, next_retry_at, last_error,
          processed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.id,
        record.organization_id,
        record.event_key,
        record.direction,
        record.source,
        record.provider,
        record.event_type,
        JSON.stringify(record.payload_json || {}),
        record.status,
        record.attempts,
        record.max_attempts,
        record.next_retry_at,
        record.last_error,
        record.processed_at,
        record.created_at,
        record.updated_at
      );
      return { created: true, event: record };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('UNIQUE') || err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        const raceExisting = db
          .prepare(`SELECT * FROM comm_events WHERE organization_id = ? AND event_key = ? LIMIT 1`)
          .get(record.organization_id, record.event_key);
        if (raceExisting) {
          return { created: false, event: mapEvent(raceExisting) };
        }
      }
      throw err;
    }
  },

  getEventById(organizationId: string, eventId: string): CommEvent | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT * FROM comm_events WHERE organization_id = ? AND id = ? LIMIT 1`)
      .get(organizationId, eventId);
    return row ? mapEvent(row) : null;
  },

  updateEventStatus(
    organizationId: string,
    eventId: string,
    updates: Partial<Pick<CommEvent, 'status' | 'attempts' | 'next_retry_at' | 'last_error' | 'processed_at' | 'updated_at'>>
  ): CommEvent | null {
    const existing = this.getEventById(organizationId, eventId);
    if (!existing) return null;
    const next: CommEvent = {
      ...existing,
      ...updates,
      updated_at: updates.updated_at || new Date().toISOString()
    };
    const db = getLocalDevDb();
    db.prepare(`
      UPDATE comm_events
      SET status = ?, attempts = ?, next_retry_at = ?, last_error = ?, processed_at = ?, updated_at = ?
      WHERE organization_id = ? AND id = ?
    `).run(
      next.status,
      next.attempts,
      next.next_retry_at,
      next.last_error,
      next.processed_at,
      next.updated_at,
      organizationId,
      eventId
    );
    return next;
  },

  listEvents(organizationId: string, limit = 100): CommEvent[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const rows = db
      .prepare(`SELECT * FROM comm_events WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(organizationId, safeLimit);
    return rows.map(mapEvent);
  },

  insertAuditLog(record: CommAuditLog): CommAuditLog {
    const db = getLocalDevDb();
    db.prepare(`
      INSERT INTO comm_audit_logs (
        id, organization_id, actor_user_id, actor_role, action,
        resource_type, resource_id, status, details_json, ip, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.organization_id,
      record.actor_user_id,
      record.actor_role,
      record.action,
      record.resource_type,
      record.resource_id,
      record.status,
      JSON.stringify(record.details_json || {}),
      record.ip,
      record.created_at
    );
    return record;
  },

  listAuditLogs(organizationId: string, limit = 100): CommAuditLog[] {
    const db = getLocalDevDb();
    const safeLimit = Math.max(1, Math.min(300, Math.floor(limit)));
    const rows = db
      .prepare(`SELECT * FROM comm_audit_logs WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(organizationId, safeLimit);
    return rows.map(mapAuditLog);
  },

  getOrgKvConfig<T = Record<string, unknown>>(organizationId: string, configKey: string): T | null {
    const db = getLocalDevDb();
    const row = db
      .prepare(`SELECT config_json FROM comm_org_kv_configs WHERE organization_id = ? AND config_key = ?`)
      .get(organizationId, configKey);
    if (!row || !row.config_json) return null;
    return parseJsonSafe<T | null>(row.config_json, null);
  },

  setOrgKvConfig(organizationId: string, configKey: string, value: unknown): void {
    const db = getLocalDevDb();
    const now = new Date().toISOString();
    const serialized = JSON.stringify(value ?? null);
    db.prepare(`
      INSERT INTO comm_org_kv_configs (organization_id, config_key, config_json, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (organization_id, config_key)
      DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at
    `).run(organizationId, configKey, serialized, now);
  }
};

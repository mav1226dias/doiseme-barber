-- =============================================================================
-- CENTRAL DE COMUNICAÇÃO — MIGRAÇÃO ADITIVA (ETAPA 1: FUNDAÇÃO COMPARTILHADA)
-- Execute no SQL Editor do Supabase.
-- Seguro para reexecução (IF NOT EXISTS). Não altera nem remove tabelas legadas
-- (whatsapp_integrations e whatsapp_logs permanecem preservadas).
-- =============================================================================

-- 1. Configurações da Central de Comunicação por Organização (barbershops.id)
CREATE TABLE IF NOT EXISTS comm_settings (
  organization_id TEXT PRIMARY KEY REFERENCES barbershops(id) ON DELETE CASCADE,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
  quiet_hours_end TEXT NOT NULL DEFAULT '08:00',
  max_automated_messages_per_contact_per_day INTEGER NOT NULL DEFAULT 3,
  human_takeover_default_pause_minutes INTEGER NOT NULL DEFAULT 60,
  allow_staff_takeover BOOLEAN NOT NULL DEFAULT TRUE,
  auto_resume_bot_after_pause BOOLEAN NOT NULL DEFAULT FALSE,
  -- Controle de acesso do módulo oficial (sem faturamento nem valores de tarifa nesta etapa)
  official_module_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  official_module_status TEXT NOT NULL DEFAULT 'disabled'
    CHECK (official_module_status IN ('disabled', 'enabled', 'suspended')),
  official_module_updated_by TEXT,
  official_module_updated_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. Canais de Conexão (Adaptadores separados: evolution | meta_cloud)
CREATE TABLE IF NOT EXISTS comm_channels (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('evolution', 'meta_cloud')),
  display_name TEXT NOT NULL,
  phone_e164 TEXT,
  status TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (status IN ('disconnected', 'connecting', 'connected', 'error', 'suspended')),
  last_error_code TEXT,
  last_error_message TEXT,
  last_checked_at TEXT,
  -- Campos específicos do adaptador (nunca misturados entre provedores)
  external_instance_id TEXT,
  meta_waba_id TEXT,
  meta_phone_number_id TEXT,
  coexistence_eligible BOOLEAN,
  -- Segredos armazenados exclusivamente criptografados/hash no backend
  credentials_encrypted TEXT,
  webhook_secret_hash TEXT,
  -- Registro de aceite explícito de risco para conexão não oficial (Evolution API)
  risk_ack_accepted_at TEXT,
  risk_ack_user_id TEXT,
  risk_ack_version TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comm_channels_org
ON comm_channels (organization_id, created_at DESC);

-- Proteção em banco contra conectar o mesmo número simultaneamente em dois provedores/canais
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_active_phone_e164
ON comm_channels (phone_e164)
WHERE phone_e164 IS NOT NULL
  AND phone_e164 <> ''
  AND status IN ('connecting', 'connected');

-- Evita duplicação do mesmo número na mesma modalidade dentro da organização
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_org_phone_provider
ON comm_channels (organization_id, phone_e164, provider)
WHERE phone_e164 IS NOT NULL
  AND phone_e164 <> '';

-- Unicidade global de external_instance_id (Evolution API) para isolamento entre organizações
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_external_instance_id
ON comm_channels (external_instance_id)
WHERE external_instance_id IS NOT NULL
  AND external_instance_id <> '';

-- 3. Contatos Unificados + Consentimento e Opt-out
CREATE TABLE IF NOT EXISTS comm_contacts (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT,
  client_id TEXT,
  source_product TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_product IN ('appointments', 'delivery', 'store', 'manual', 'inbound')),
  opt_in_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (opt_in_status IN ('unknown', 'opted_in', 'opted_out')),
  consent_source TEXT,
  consent_at TEXT,
  opted_out_at TEXT,
  opt_out_reason TEXT,
  suppressed BOOLEAN NOT NULL DEFAULT FALSE,
  suppressed_at TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_contacts_org_phone
ON comm_contacts (organization_id, phone_e164);

CREATE INDEX IF NOT EXISTS idx_comm_contacts_org_updated
ON comm_contacts (organization_id, updated_at DESC);

-- 4. Lista de Supressão (Opt-out / Bloqueio imediato por número, mesmo sem contato prévio)
CREATE TABLE IF NOT EXISTS comm_suppressions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_by_user_id TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_suppressions_org_phone
ON comm_suppressions (organization_id, phone_e164);

-- 5. Conversas + Estado de Human Takeover
CREATE TABLE IF NOT EXISTS comm_conversations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES comm_channels(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES comm_contacts(id) ON DELETE CASCADE,
  control_state TEXT NOT NULL DEFAULT 'BOT_ACTIVE'
    CHECK (control_state IN ('BOT_ACTIVE', 'HUMAN_ACTIVE', 'CLOSED')),
  assigned_user_id TEXT,
  human_paused_until TEXT,
  takeover_reason TEXT,
  source_product TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_product IN ('appointments', 'delivery', 'store', 'manual', 'inbound')),
  last_inbound_at TEXT,
  last_outbound_at TEXT,
  last_message_at TEXT,
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comm_conversations_org_last
ON comm_conversations (organization_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_comm_conversations_lookup
ON comm_conversations (organization_id, channel_id, contact_id);

-- 6. Histórico Unificado de Mensagens (sem envio real na Etapa 1)
CREATE TABLE IF NOT EXISTS comm_messages (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES comm_conversations(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL REFERENCES comm_channels(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES comm_contacts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('evolution', 'meta_cloud')),
  external_message_id TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  message_type TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL DEFAULT '',
  template_name TEXT,
  template_category TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('received', 'queued', 'sent', 'delivered', 'read', 'failed', 'blocked')),
  error_code TEXT,
  error_message TEXT,
  actor_type TEXT NOT NULL DEFAULT 'system'
    CHECK (actor_type IN ('contact', 'human', 'automation', 'system')),
  actor_user_id TEXT,
  idempotency_key TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comm_messages_conv
ON comm_messages (organization_id, conversation_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_messages_idempotency
ON comm_messages (organization_id, idempotency_key)
WHERE idempotency_key IS NOT NULL AND idempotency_key <> '';

-- 7. Registro Idempotente de Eventos Recebidos e Enviados (com tentativas e falhas)
CREATE TABLE IF NOT EXISTS comm_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound', 'internal')),
  source TEXT NOT NULL,
  provider TEXT CHECK (provider IS NULL OR provider IN ('evolution', 'meta_cloud')),
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'processed', 'failed', 'cancelled')),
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

CREATE INDEX IF NOT EXISTS idx_comm_events_org_status
ON comm_events (organization_id, status, created_at DESC);

-- 8. Logs de Auditoria da Central de Comunicação
CREATE TABLE IF NOT EXISTS comm_audit_logs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES barbershops(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'denied', 'failed')),
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comm_audit_logs_org_created
ON comm_audit_logs (organization_id, created_at DESC);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) — Acesso direto bloqueado para anon/authenticated;
-- leitura e escrita permitidas apenas pelo backend autenticado (service_role).
-- =============================================================================
ALTER TABLE comm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE comm_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comm_settings_service_role_only" ON comm_settings;
CREATE POLICY "comm_settings_service_role_only" ON comm_settings
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_channels_service_role_only" ON comm_channels;
CREATE POLICY "comm_channels_service_role_only" ON comm_channels
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_contacts_service_role_only" ON comm_contacts;
CREATE POLICY "comm_contacts_service_role_only" ON comm_contacts
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_suppressions_service_role_only" ON comm_suppressions;
CREATE POLICY "comm_suppressions_service_role_only" ON comm_suppressions
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_conversations_service_role_only" ON comm_conversations;
CREATE POLICY "comm_conversations_service_role_only" ON comm_conversations
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_messages_service_role_only" ON comm_messages;
CREATE POLICY "comm_messages_service_role_only" ON comm_messages
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_events_service_role_only" ON comm_events;
CREATE POLICY "comm_events_service_role_only" ON comm_events
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "comm_audit_logs_service_role_only" ON comm_audit_logs;
CREATE POLICY "comm_audit_logs_service_role_only" ON comm_audit_logs
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- =============================================================================
-- ROLLBACK SEGURO (somente executar manualmente se desejar reverter a Etapa 1;
-- não afeta nenhuma tabela existente do sistema nem whatsapp_integrations/logs):
--
-- DROP TABLE IF EXISTS comm_audit_logs;
-- DROP TABLE IF EXISTS comm_events;
-- DROP TABLE IF EXISTS comm_messages;
-- DROP TABLE IF EXISTS comm_conversations;
-- DROP TABLE IF EXISTS comm_suppressions;
-- DROP TABLE IF EXISTS comm_contacts;
-- DROP TABLE IF EXISTS comm_channels;
-- DROP TABLE IF EXISTS comm_settings;
-- =============================================================================

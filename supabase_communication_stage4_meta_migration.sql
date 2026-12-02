-- =============================================================================
-- CENTRAL DE COMUNICAÇÃO — MIGRAÇÃO ADITIVA (ETAPA 4: WHATSAPP CLOUD API META)
-- Execute no SQL Editor do Supabase APÓS supabase_communication_migration.sql.
-- 100% aditiva e retrocompatível (IF NOT EXISTS). Não altera tabelas legadas.
-- =============================================================================

-- 1. Unicidade global do Phone Number ID da Meta para roteamento seguro de webhooks
--    sem risco de colisão ou vazamento entre organizações (multi-tenant).
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_meta_phone_number_id
ON comm_channels (meta_phone_number_id)
WHERE meta_phone_number_id IS NOT NULL
  AND meta_phone_number_id <> '';

-- 2. Índice por (organization_id, external_message_id) em comm_messages para
--    atualização eficiente e isolada de status de entrega (sent/delivered/read/failed)
--    recebidos via webhook oficial da Meta.
CREATE INDEX IF NOT EXISTS idx_comm_messages_org_external_id
ON comm_messages (organization_id, external_message_id)
WHERE external_message_id IS NOT NULL
  AND external_message_id <> '';

-- 3. Unicidade global de external_instance_id (Evolution API) para garantir isolamento
--    mesmo em bancos que executaram a versão anterior de supabase_communication_migration.sql.
CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_external_instance_id
ON comm_channels (external_instance_id)
WHERE external_instance_id IS NOT NULL
  AND external_instance_id <> '';

-- =============================================================================
-- ROLLBACK SEGURO (somente se desejar remover estes índices):
--
-- DROP INDEX IF EXISTS uq_comm_channels_external_instance_id;
-- DROP INDEX IF EXISTS idx_comm_messages_org_external_id;
-- DROP INDEX IF EXISTS uq_comm_channels_meta_phone_number_id;
-- =============================================================================

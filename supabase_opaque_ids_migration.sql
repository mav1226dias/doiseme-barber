-- ============================================================================
-- MIGRAÇÃO ADITIVA E SEGURA: IDENTIFICADORES OPACOS PERSISTENTES (opaque_id)
-- ============================================================================
-- IMPORTANTE:
-- 1. NÃO apaga nem recria tabelas ou dados de produção.
-- 2. NÃO altera chaves primárias (id) nem chaves estrangeiras existentes,
--    preservando integralmente slugs públicos (/b/:slug), instâncias
--    legadas da Evolution API (doiseme_*) e integrações em andamento.
-- 3. Adiciona coluna `opaque_id` criptograficamente aleatória, opaca e
--    única para uso futuro gradual em rotas internas/sensíveis.
-- 4. NÃO execute este script automaticamente sem validação prévia em staging.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1) Estabelecimentos (barbershops)
ALTER TABLE public.barbershops
  ADD COLUMN IF NOT EXISTS opaque_id text;

UPDATE public.barbershops
SET opaque_id = 'shp_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
WHERE opaque_id IS NULL OR opaque_id = '';

ALTER TABLE public.barbershops
  ALTER COLUMN opaque_id SET NOT NULL,
  ALTER COLUMN opaque_id SET DEFAULT ('shp_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_barbershops_opaque_id
  ON public.barbershops (opaque_id);

-- 2) Usuários (users)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS opaque_id text;

UPDATE public.users
SET opaque_id = 'usr_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
WHERE opaque_id IS NULL OR opaque_id = '';

ALTER TABLE public.users
  ALTER COLUMN opaque_id SET NOT NULL,
  ALTER COLUMN opaque_id SET DEFAULT ('usr_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_opaque_id
  ON public.users (opaque_id);

-- 3) Clientes (clients)
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS opaque_id text;

UPDATE public.clients
SET opaque_id = 'cli_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
WHERE opaque_id IS NULL OR opaque_id = '';

ALTER TABLE public.clients
  ALTER COLUMN opaque_id SET NOT NULL,
  ALTER COLUMN opaque_id SET DEFAULT ('cli_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_opaque_id
  ON public.clients (opaque_id);

-- 4) Agendamentos (appointments)
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS opaque_id text;

UPDATE public.appointments
SET opaque_id = 'apt_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
WHERE opaque_id IS NULL OR opaque_id = '';

ALTER TABLE public.appointments
  ALTER COLUMN opaque_id SET NOT NULL,
  ALTER COLUMN opaque_id SET DEFAULT ('apt_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_opaque_id
  ON public.appointments (opaque_id);

-- 5) Pedidos da Loja Virtual e Cardápio Digital (tabelas de nicho, caso existam)
DO $$
BEGIN
  IF to_regclass('public.digital_menu_orders') IS NOT NULL THEN
    ALTER TABLE public.digital_menu_orders ADD COLUMN IF NOT EXISTS opaque_id text;
    UPDATE public.digital_menu_orders
      SET opaque_id = 'dmo_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
      WHERE opaque_id IS NULL OR opaque_id = '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_digital_menu_orders_opaque_id
      ON public.digital_menu_orders (opaque_id);
  END IF;

  IF to_regclass('public.virtual_store_orders') IS NOT NULL THEN
    ALTER TABLE public.virtual_store_orders ADD COLUMN IF NOT EXISTS opaque_id text;
    UPDATE public.virtual_store_orders
      SET opaque_id = 'vso_' || replace(replace(encode(gen_random_bytes(16), 'base64'), '+', '-'), '/', '_')
      WHERE opaque_id IS NULL OR opaque_id = '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_virtual_store_orders_opaque_id
      ON public.virtual_store_orders (opaque_id);
  END IF;
END $$;

-- Nota sobre RLS:
-- As políticas RLS existentes baseadas em `barbershop_id` / `organization_id`
-- permanecem inalteradas e continuam protegendo todos os registros,
-- independentemente de consultas por `id` ou `opaque_id`.

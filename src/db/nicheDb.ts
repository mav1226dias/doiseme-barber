import path from 'path';
import fs from 'fs';
import { createRequire } from 'node:module';
import type { DigitalMenuOrder } from '../lib/digitalMenu.js';
import type { VirtualStoreOrder } from '../lib/virtualStore.js';

const isVercelRuntime = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const dataDir = isVercelRuntime
  ? path.join('/tmp', 'doiseme-data')
  : path.resolve(process.cwd(), 'data');

const noopStatement = {
  all: () => [],
  get: () => undefined,
  run: () => ({ changes: 0 })
};

const noopDb = {
  pragma: () => {},
  exec: () => {},
  prepare: () => noopStatement
};

let db: any = noopDb;

if (!isVercelRuntime) {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }

    const uploadsDir = path.join(dataDir, 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true, mode: 0o750 });
    }

    const require = createRequire(import.meta.url);
    const sqlitePkg = ['better', 'sqlite3'].join('-');
    const Database = require(sqlitePkg);
    const dbPath = path.join(dataDir, 'niche_records.db');
    db = new Database(dbPath);
    try {
      fs.chmodSync(dbPath, 0o600);
    } catch {
      // Ignore chmod errors on non-POSIX filesystems
    }
    // Enable WAL mode for high concurrency
    db.pragma('journal_mode = WAL');
  } catch (err) {
    console.warn('[NICHE_DB_INIT_WARN] Using no-op fallback SQLite:', (err as any)?.message || err);
    db = noopDb;
  }
}

// Initialize tables
db.exec(`
  -- Psychology & General Notes
  CREATE TABLE IF NOT EXISTS client_clinical_notes (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    author_name TEXT,
    session_date TEXT NOT NULL,
    session_time TEXT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    patient_mood TEXT,
    therapeutic_goals TEXT,
    techniques_used TEXT,
    is_private INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_clinical_notes_client 
  ON client_clinical_notes (barbershop_id, client_id, session_date DESC);

  CREATE TABLE IF NOT EXISTS patient_anamnesis (
    client_id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    chief_complaint TEXT,
    history_of_problem TEXT,
    family_medical_history TEXT,
    current_medications TEXT,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL
  );

  -- Aesthetics & Beauty Specialized Tables
  CREATE TABLE IF NOT EXISTS aesthetics_anamnesis (
    client_id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    skin_phototype TEXT,
    skin_type TEXT,
    allergies TEXT,
    contraindications TEXT,
    main_complaints TEXT,
    home_care_routine TEXT,
    treatment_plan TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS aesthetics_photos (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    procedure_name TEXT NOT NULL,
    date TEXT NOT NULL,
    before_photo_url TEXT,
    after_photo_url TEXT,
    notes TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_aesthetics_photos_client
  ON aesthetics_photos (barbershop_id, client_id, date DESC);

  CREATE TABLE IF NOT EXISTS aesthetics_touchups (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    procedure_name TEXT NOT NULL,
    performed_date TEXT NOT NULL,
    return_due_date TEXT NOT NULL,
    interval_days INTEGER DEFAULT 15,
    status TEXT DEFAULT 'pending', -- pending, contacted, completed
    notes TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_aesthetics_touchups_client
  ON aesthetics_touchups (barbershop_id, client_id, return_due_date ASC);

  -- Pet Shop & Banho e Tosa
  CREATE TABLE IF NOT EXISTS client_pets (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    pet_name TEXT NOT NULL,
    species TEXT NOT NULL DEFAULT 'Cão',
    breed TEXT,
    size TEXT,
    coat_type TEXT,
    birth_year TEXT,
    temperament TEXT,
    allergies_medical TEXT,
    special_instructions TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_client_pets_client
  ON client_pets (barbershop_id, client_id);

  -- Oficina & Estética Automotiva
  CREATE TABLE IF NOT EXISTS client_vehicles (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    plate TEXT NOT NULL,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    year TEXT,
    color TEXT,
    current_km INTEGER,
    next_oil_change_km INTEGER,
    fuel_level TEXT,
    pre_existing_damages TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_client_vehicles_client
  ON client_vehicles (barbershop_id, client_id);

  -- Barbearia & Salão (Coloração, Fade, Lâminas)
  CREATE TABLE IF NOT EXISTS client_style_preferences (
    client_id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    hair_cut_style TEXT,
    beard_style TEXT,
    blade_sizes TEXT,
    hair_color_formula TEXT,
    shampoo_preference TEXT,
    aftershave_allergies TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL
  );

  -- Personal Trainer & Pilates & Nutrição (Avaliação física, medidas, prescrição)
  CREATE TABLE IF NOT EXISTS client_fitness_assessments (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    assessment_date TEXT NOT NULL,
    weight_kg REAL,
    height_cm REAL,
    body_fat_pct REAL,
    muscle_mass_kg REAL,
    chest_cm REAL,
    waist_cm REAL,
    abdomen_cm REAL,
    hips_cm REAL,
    arms_cm REAL,
    thighs_cm REAL,
    physical_restrictions TEXT,
    training_goal TEXT,
    workout_prescription TEXT,
    notes TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_fitness_assessments_client
  ON client_fitness_assessments (barbershop_id, client_id, assessment_date DESC);

  -- Tattoo & Piercing (Biossegurança, lote de agulhas, pigmentos, cicatrização)
  CREATE TABLE IF NOT EXISTS client_tattoo_records (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    title TEXT NOT NULL,
    placement TEXT NOT NULL,
    style TEXT,
    needle_batch TEXT,
    ink_batch TEXT,
    session_date TEXT NOT NULL,
    healing_stage TEXT DEFAULT 'Recente',
    consent_signed INTEGER DEFAULT 1,
    aftercare_instructions TEXT,
    notes TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tattoo_records_client
  ON client_tattoo_records (barbershop_id, client_id, session_date DESC);

  -- Entity Photos for Professionals (Barbers) and Services / Procedures
  CREATE TABLE IF NOT EXISTS entity_photos (
    entity_id TEXT PRIMARY KEY,
    barbershop_id TEXT,
    entity_type TEXT NOT NULL, -- 'barber' or 'service'
    photo_url TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_entity_photos_type
  ON entity_photos (entity_type, barbershop_id);

  -- Barber / Professional Metadata (e.g. commission percentage, etc.)
  CREATE TABLE IF NOT EXISTS barber_metadata (
    barber_id TEXT PRIMARY KEY,
    barbershop_id TEXT,
    commission_percentage REAL DEFAULT 50,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_barber_meta_shop
  ON barber_metadata (barbershop_id);

  -- Password Reset Tokens
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_password_reset_hash
  ON password_reset_tokens (token_hash);

  -- Platform Settings (e.g. support_whatsapp, mp_access_token, saas_plans)
  CREATE TABLE IF NOT EXISTS platform_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- SaaS Subscription Payments (Mercado Pago / PIX)
  CREATE TABLE IF NOT EXISTS saas_payments (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    amount REAL NOT NULL,
    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    payment_method TEXT NOT NULL DEFAULT 'mercadopago',
    external_reference TEXT NOT NULL,
    mp_preference_id TEXT,
    mp_payment_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    days_added INTEGER NOT NULL DEFAULT 30,
    paid_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_saas_payments_shop
  ON saas_payments (barbershop_id, created_at DESC);

  -- Projetos Criativos, Marcenaria, Arquitetura, Fotografia & Audiovisual
  CREATE TABLE IF NOT EXISTS client_creative_projects (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    segment_type TEXT NOT NULL,
    project_title TEXT NOT NULL,
    category_or_style TEXT,
    location_or_room TEXT,
    dimensions_or_scope TEXT,
    materials_or_specs TEXT,
    status TEXT DEFAULT 'Briefing / Orçamento',
    delivery_date TEXT,
    deliverable_link TEXT,
    estimated_value REAL,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_creative_projects_client
  ON client_creative_projects (barbershop_id, client_id, created_at DESC);

  -- Observações / Briefing de Agendamentos (fallback resiliente para appointments.notes)
  CREATE TABLE IF NOT EXISTS appointment_notes (
    appointment_id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    notes TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_appointment_notes_shop
  ON appointment_notes (barbershop_id);

  -- Vinculo de Login Individual por Profissional (Parte 5 Multi-Usuários)
  CREATE TABLE IF NOT EXISTS barber_accounts (
    barber_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    barbershop_id TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_barber_accounts_user
  ON barber_accounts (user_id);

  CREATE INDEX IF NOT EXISTS idx_barber_accounts_shop
  ON barber_accounts (barbershop_id);

  -- Automação de WhatsApp por Loja (Parte 6 - Evolution API)
  CREATE TABLE IF NOT EXISTS whatsapp_integrations (
    barbershop_id TEXT PRIMARY KEY,
    instance_name TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'evolution',
    connection_status TEXT NOT NULL DEFAULT 'disconnected',
    connected_phone TEXT,
    auto_confirm_enabled INTEGER DEFAULT 0,
    reminder_24h_enabled INTEGER DEFAULT 0,
    reminder_2h_enabled INTEGER DEFAULT 0,
    auto_cancel_enabled INTEGER DEFAULT 0,
    template_confirm TEXT NOT NULL,
    template_reminder_24h TEXT NOT NULL,
    template_reminder_2h TEXT NOT NULL,
    template_cancel TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS whatsapp_logs (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    appointment_id TEXT,
    event_type TEXT NOT NULL,
    recipient_phone TEXT NOT NULL,
    recipient_name TEXT,
    message_text TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT,
    provider_message_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_shop
  ON whatsapp_logs (barbershop_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_whatsapp_logs_appt_event
  ON whatsapp_logs (appointment_id, event_type, status);

  -- Auditoria e Monitoramento de Eventos Suspeitos
  CREATE TABLE IF NOT EXISTS security_logs (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    ip TEXT,
    method TEXT,
    path TEXT,
    user_id TEXT,
    user_email TEXT,
    barbershop_id TEXT,
    details TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_security_logs_created
  ON security_logs (created_at DESC);

  -- Programa de Afiliados & Comissões Recorrentes
  CREATE TABLE IF NOT EXISTS affiliates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    phone_whatsapp TEXT,
    pix_key TEXT,
    code TEXT NOT NULL,
    commission_rate REAL NOT NULL DEFAULT 0.25,
    niche TEXT,
    notes TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliates_code
  ON affiliates (code);

  CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliates_email
  ON affiliates (email);

  CREATE TABLE IF NOT EXISTS affiliate_referrals (
    shop_id TEXT PRIMARY KEY,
    affiliate_id TEXT NOT NULL,
    affiliate_code TEXT NOT NULL,
    referred_email TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_affiliate_referrals_aff
  ON affiliate_referrals (affiliate_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS affiliate_commissions (
    id TEXT PRIMARY KEY,
    affiliate_id TEXT NOT NULL,
    shop_id TEXT NOT NULL,
    payment_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    gross_amount REAL NOT NULL,
    commission_rate REAL NOT NULL,
    commission_amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    available_at TEXT NOT NULL,
    paid_at TEXT,
    payout_reference TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_commissions_payment
  ON affiliate_commissions (payment_id);

  CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_aff
  ON affiliate_commissions (affiliate_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_status
  ON affiliate_commissions (status, available_at);

  -- Pedidos Completos do Cardápio Digital (Anota AI / WhatsApp)
  CREATE TABLE IF NOT EXISTS digital_menu_orders (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    tracking_token TEXT,
    customer_name TEXT NOT NULL,
    customer_phone TEXT,
    fulfillment_type TEXT NOT NULL DEFAULT 'delivery',
    delivery_address TEXT,
    payment_method TEXT NOT NULL DEFAULT 'pix',
    change_for REAL,
    notes TEXT,
    source TEXT NOT NULL DEFAULT 'cardapio',
    status TEXT NOT NULL DEFAULT 'pending',
    status_history TEXT DEFAULT '{}',
    estimated_delivery_time TEXT,
    estimated_delivery_start TEXT,
    estimated_delivery_end TEXT,
    items TEXT NOT NULL DEFAULT '[]',
    items_count INTEGER NOT NULL DEFAULT 0,
    subtotal REAL NOT NULL DEFAULT 0,
    delivery_fee REAL NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_digital_menu_orders_shop
  ON digital_menu_orders (barbershop_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_digital_menu_orders_number
  ON digital_menu_orders (barbershop_id, order_number);

  -- Pedidos Completos da Loja Virtual
  CREATE TABLE IF NOT EXISTS virtual_store_orders (
    id TEXT PRIMARY KEY,
    barbershop_id TEXT NOT NULL,
    order_number TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT,
    customer_notes TEXT,
    payment_method TEXT NOT NULL DEFAULT 'whatsapp',
    source TEXT NOT NULL DEFAULT 'vitrine',
    status TEXT NOT NULL DEFAULT 'pending',
    items TEXT NOT NULL DEFAULT '[]',
    items_count INTEGER NOT NULL DEFAULT 0,
    total_amount REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_virtual_store_orders_shop
  ON virtual_store_orders (barbershop_id, created_at DESC);
`);

export function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function mapRowToDigitalMenuOrder(row: any): DigitalMenuOrder {
  const deliveryAddress = parseJsonField<DigitalMenuOrder['deliveryAddress']>(row.delivery_address, null);
  const statusHistory = parseJsonField<DigitalMenuOrder['statusHistory']>(row.status_history, {});
  const items = parseJsonField<DigitalMenuOrder['items']>(row.items, []);
  return {
    id: String(row.id || ''),
    orderNumber: String(row.order_number || ''),
    trackingToken: String(row.tracking_token || ''),
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    fulfillmentType: row.fulfillment_type === 'pickup' ? 'pickup' : 'delivery',
    deliveryAddress: deliveryAddress && typeof deliveryAddress === 'object' ? deliveryAddress : null,
    paymentMethod: (row.payment_method || 'pix') as DigitalMenuOrder['paymentMethod'],
    changeFor:
      row.change_for !== null && row.change_for !== undefined && Number.isFinite(Number(row.change_for))
        ? Number(row.change_for)
        : null,
    notes: String(row.notes || ''),
    source: row.source === 'manual' ? 'manual' : 'cardapio',
    status: (row.status || 'pending') as DigitalMenuOrder['status'],
    statusHistory: statusHistory && typeof statusHistory === 'object' ? statusHistory : {},
    estimatedDeliveryTime: String(row.estimated_delivery_time || ''),
    estimatedDeliveryStart: row.estimated_delivery_start ? String(row.estimated_delivery_start) : null,
    estimatedDeliveryEnd: row.estimated_delivery_end ? String(row.estimated_delivery_end) : null,
    items: Array.isArray(items) ? items : [],
    itemsCount: Math.max(0, Math.floor(Number(row.items_count) || 0)),
    subtotal: Number(Number(row.subtotal || 0).toFixed(2)),
    deliveryFee: Number(Number(row.delivery_fee || 0).toFixed(2)),
    totalAmount: Number(Number(row.total_amount || 0).toFixed(2)),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString())
  };
}

export function digitalMenuOrderToRow(barbershopId: string, order: DigitalMenuOrder, stringifyJson = false) {
  return {
    id: order.id,
    barbershop_id: barbershopId,
    order_number: order.orderNumber,
    tracking_token: order.trackingToken || null,
    customer_name: order.customerName,
    customer_phone: order.customerPhone || '',
    fulfillment_type: order.fulfillmentType || 'delivery',
    delivery_address: stringifyJson
      ? (order.deliveryAddress ? JSON.stringify(order.deliveryAddress) : null)
      : (order.deliveryAddress || null),
    payment_method: order.paymentMethod || 'pix',
    change_for:
      order.changeFor !== null && order.changeFor !== undefined && Number.isFinite(Number(order.changeFor))
        ? Number(order.changeFor)
        : null,
    notes: order.notes || '',
    source: order.source || 'cardapio',
    status: order.status || 'pending',
    status_history: stringifyJson
      ? JSON.stringify(order.statusHistory || {})
      : (order.statusHistory || {}),
    estimated_delivery_time: order.estimatedDeliveryTime || '',
    estimated_delivery_start: order.estimatedDeliveryStart || null,
    estimated_delivery_end: order.estimatedDeliveryEnd || null,
    items: stringifyJson
      ? JSON.stringify(Array.isArray(order.items) ? order.items : [])
      : (Array.isArray(order.items) ? order.items : []),
    items_count: Math.max(0, Math.floor(Number(order.itemsCount) || 0)),
    subtotal: Number(Number(order.subtotal || 0).toFixed(2)),
    delivery_fee: Number(Number(order.deliveryFee || 0).toFixed(2)),
    total_amount: Number(Number(order.totalAmount || 0).toFixed(2)),
    created_at: order.createdAt || new Date().toISOString(),
    updated_at: order.updatedAt || new Date().toISOString()
  };
}

export function mapRowToVirtualStoreOrder(row: any): VirtualStoreOrder {
  const items = parseJsonField<VirtualStoreOrder['items']>(row.items, []);
  return {
    id: String(row.id || ''),
    orderNumber: String(row.order_number || ''),
    customerName: String(row.customer_name || ''),
    customerPhone: String(row.customer_phone || ''),
    customerNotes: String(row.customer_notes || ''),
    paymentMethod: (row.payment_method || 'whatsapp') as VirtualStoreOrder['paymentMethod'],
    source: row.source === 'manual' ? 'manual' : 'vitrine',
    status: (row.status || 'pending') as VirtualStoreOrder['status'],
    items: Array.isArray(items) ? items : [],
    itemsCount: Math.max(0, Math.floor(Number(row.items_count) || 0)),
    totalAmount: Number(Number(row.total_amount || 0).toFixed(2)),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString())
  };
}

export function virtualStoreOrderToRow(barbershopId: string, order: VirtualStoreOrder, stringifyJson = false) {
  return {
    id: order.id,
    barbershop_id: barbershopId,
    order_number: order.orderNumber,
    customer_name: order.customerName,
    customer_phone: order.customerPhone || '',
    customer_notes: order.customerNotes || '',
    payment_method: order.paymentMethod || 'whatsapp',
    source: order.source || 'vitrine',
    status: order.status || 'pending',
    items: stringifyJson
      ? JSON.stringify(Array.isArray(order.items) ? order.items : [])
      : (Array.isArray(order.items) ? order.items : []),
    items_count: Math.max(0, Math.floor(Number(order.itemsCount) || 0)),
    total_amount: Number(Number(order.totalAmount || 0).toFixed(2)),
    created_at: order.createdAt || new Date().toISOString(),
    updated_at: order.updatedAt || new Date().toISOString()
  };
}

export interface ClinicalNote {
  id: string;
  barbershop_id: string;
  client_id: string;
  author_name?: string;
  session_date: string;
  session_time?: string;
  title: string;
  content: string;
  patient_mood?: string;
  therapeutic_goals?: string;
  techniques_used?: string;
  is_private?: number;
  created_at: string;
  updated_at: string;
}

export interface PatientAnamnesis {
  client_id: string;
  barbershop_id: string;
  chief_complaint?: string;
  history_of_problem?: string;
  family_medical_history?: string;
  current_medications?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  notes?: string;
  updated_at: string;
}

export interface AestheticsAnamnesis {
  client_id: string;
  barbershop_id: string;
  skin_phototype?: string;
  skin_type?: string;
  allergies?: string;
  contraindications?: string;
  main_complaints?: string;
  home_care_routine?: string;
  treatment_plan?: string;
  notes?: string;
  updated_at: string;
}

export interface AestheticsPhoto {
  id: string;
  barbershop_id: string;
  client_id: string;
  procedure_name: string;
  date: string;
  before_photo_url?: string;
  after_photo_url?: string;
  notes?: string;
  created_at: string;
}

export interface AestheticsTouchup {
  id: string;
  barbershop_id: string;
  client_id: string;
  procedure_name: string;
  performed_date: string;
  return_due_date: string;
  interval_days?: number;
  status: 'pending' | 'contacted' | 'completed';
  notes?: string;
  created_at: string;
}

export interface ClientPet {
  id: string;
  barbershop_id: string;
  client_id: string;
  pet_name: string;
  species: string;
  breed?: string;
  size?: string;
  coat_type?: string;
  birth_year?: string;
  temperament?: string;
  allergies_medical?: string;
  special_instructions?: string;
  created_at: string;
  updated_at: string;
}

export interface ClientVehicle {
  id: string;
  barbershop_id: string;
  client_id: string;
  plate: string;
  brand: string;
  model: string;
  year?: string;
  color?: string;
  current_km?: number;
  next_oil_change_km?: number;
  fuel_level?: string;
  pre_existing_damages?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface ClientStylePreference {
  client_id: string;
  barbershop_id: string;
  hair_cut_style?: string;
  beard_style?: string;
  blade_sizes?: string;
  hair_color_formula?: string;
  shampoo_preference?: string;
  aftershave_allergies?: string;
  notes?: string;
  updated_at: string;
}

export interface ClientFitnessAssessment {
  id: string;
  barbershop_id: string;
  client_id: string;
  assessment_date: string;
  weight_kg?: number;
  height_cm?: number;
  body_fat_pct?: number;
  muscle_mass_kg?: number;
  chest_cm?: number;
  waist_cm?: number;
  abdomen_cm?: number;
  hips_cm?: number;
  arms_cm?: number;
  thighs_cm?: number;
  physical_restrictions?: string;
  training_goal?: string;
  workout_prescription?: string;
  notes?: string;
  created_at: string;
}

export interface ClientTattooRecord {
  id: string;
  barbershop_id: string;
  client_id: string;
  title: string;
  placement: string;
  style?: string;
  needle_batch?: string;
  ink_batch?: string;
  session_date: string;
  healing_stage?: string;
  consent_signed?: number;
  aftercare_instructions?: string;
  notes?: string;
  created_at: string;
}

export interface ClientCreativeProject {
  id: string;
  barbershop_id: string;
  client_id: string;
  segment_type: string;
  project_title: string;
  category_or_style?: string;
  location_or_room?: string;
  dimensions_or_scope?: string;
  materials_or_specs?: string;
  status?: string;
  delivery_date?: string;
  deliverable_link?: string;
  estimated_value?: number;
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface AffiliateRecord {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  phone_whatsapp?: string | null;
  pix_key?: string | null;
  code: string;
  commission_rate: number;
  niche?: string | null;
  notes?: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface AffiliateReferralRecord {
  shop_id: string;
  affiliate_id: string;
  affiliate_code: string;
  referred_email?: string | null;
  created_at: string;
}

export interface AffiliateCommissionRecord {
  id: string;
  affiliate_id: string;
  shop_id: string;
  payment_id: string;
  plan_id: string;
  plan_name: string;
  gross_amount: number;
  commission_rate: number;
  commission_amount: number;
  status: 'pending' | 'available' | 'paid' | 'reversed';
  available_at: string;
  paid_at?: string | null;
  payout_reference?: string | null;
  created_at: string;
  updated_at: string;
}

export const nicheDb = {
  // --- CLINICAL NOTES ---
  getNotesByClient(barbershopId: string, clientId: string): ClinicalNote[] {
    const stmt = db.prepare(`
      SELECT * FROM client_clinical_notes 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY session_date DESC, created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as ClinicalNote[];
  },

  createNote(note: Omit<ClinicalNote, 'created_at' | 'updated_at'>): ClinicalNote {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_clinical_notes (
        id, barbershop_id, client_id, author_name, session_date, session_time,
        title, content, patient_mood, therapeutic_goals, techniques_used,
        is_private, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      note.id,
      note.barbershop_id,
      note.client_id,
      note.author_name || null,
      note.session_date,
      note.session_time || null,
      note.title,
      note.content,
      note.patient_mood || null,
      note.therapeutic_goals || null,
      note.techniques_used || null,
      note.is_private ?? 1,
      now,
      now
    );

    return {
      ...note,
      created_at: now,
      updated_at: now
    };
  },

  updateNote(
    id: string,
    barbershopId: string,
    data: Partial<Omit<ClinicalNote, 'id' | 'barbershop_id' | 'client_id' | 'created_at' | 'updated_at'>>
  ): boolean {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      UPDATE client_clinical_notes SET
        title = COALESCE(?, title),
        content = COALESCE(?, content),
        session_date = COALESCE(?, session_date),
        session_time = COALESCE(?, session_time),
        patient_mood = COALESCE(?, patient_mood),
        therapeutic_goals = COALESCE(?, therapeutic_goals),
        techniques_used = COALESCE(?, techniques_used),
        is_private = COALESCE(?, is_private),
        updated_at = ?
      WHERE id = ? AND barbershop_id = ?
    `);

    const res = stmt.run(
      data.title ?? null,
      data.content ?? null,
      data.session_date ?? null,
      data.session_time ?? null,
      data.patient_mood ?? null,
      data.therapeutic_goals ?? null,
      data.techniques_used ?? null,
      data.is_private ?? null,
      now,
      id,
      barbershopId
    );

    return res.changes > 0;
  },

  deleteNote(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM client_clinical_notes 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- PSYCHOLOGY ANAMNESIS ---
  getAnamnesis(barbershopId: string, clientId: string): PatientAnamnesis | null {
    const stmt = db.prepare(`
      SELECT * FROM patient_anamnesis 
      WHERE barbershop_id = ? AND client_id = ?
    `);
    const row = stmt.get(barbershopId, clientId);
    return (row as PatientAnamnesis) || null;
  },

  upsertAnamnesis(data: Omit<PatientAnamnesis, 'updated_at'>): PatientAnamnesis {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO patient_anamnesis (
        client_id, barbershop_id, chief_complaint, history_of_problem,
        family_medical_history, current_medications, emergency_contact_name,
        emergency_contact_phone, notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(client_id) DO UPDATE SET
        chief_complaint = excluded.chief_complaint,
        history_of_problem = excluded.history_of_problem,
        family_medical_history = excluded.family_medical_history,
        current_medications = excluded.current_medications,
        emergency_contact_name = excluded.emergency_contact_name,
        emergency_contact_phone = excluded.emergency_contact_phone,
        notes = excluded.notes,
        updated_at = excluded.updated_at
    `);

    stmt.run(
      data.client_id,
      data.barbershop_id,
      data.chief_complaint || null,
      data.history_of_problem || null,
      data.family_medical_history || null,
      data.current_medications || null,
      data.emergency_contact_name || null,
      data.emergency_contact_phone || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      updated_at: now
    };
  },

  // --- AESTHETICS ANAMNESIS ---
  getAestheticsAnamnesis(barbershopId: string, clientId: string): AestheticsAnamnesis | null {
    const stmt = db.prepare(`
      SELECT * FROM aesthetics_anamnesis 
      WHERE barbershop_id = ? AND client_id = ?
    `);
    const row = stmt.get(barbershopId, clientId);
    return (row as AestheticsAnamnesis) || null;
  },

  upsertAestheticsAnamnesis(data: Omit<AestheticsAnamnesis, 'updated_at'>): AestheticsAnamnesis {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO aesthetics_anamnesis (
        client_id, barbershop_id, skin_phototype, skin_type, allergies,
        contraindications, main_complaints, home_care_routine, treatment_plan,
        notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(client_id) DO UPDATE SET
        skin_phototype = excluded.skin_phototype,
        skin_type = excluded.skin_type,
        allergies = excluded.allergies,
        contraindications = excluded.contraindications,
        main_complaints = excluded.main_complaints,
        home_care_routine = excluded.home_care_routine,
        treatment_plan = excluded.treatment_plan,
        notes = excluded.notes,
        updated_at = excluded.updated_at
    `);

    stmt.run(
      data.client_id,
      data.barbershop_id,
      data.skin_phototype || null,
      data.skin_type || null,
      data.allergies || null,
      data.contraindications || null,
      data.main_complaints || null,
      data.home_care_routine || null,
      data.treatment_plan || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      updated_at: now
    };
  },

  // --- AESTHETICS PHOTOS (BEFORE & AFTER) ---
  getAestheticsPhotos(barbershopId: string, clientId: string): AestheticsPhoto[] {
    const stmt = db.prepare(`
      SELECT * FROM aesthetics_photos 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY date DESC, created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as AestheticsPhoto[];
  },

  addAestheticsPhoto(data: Omit<AestheticsPhoto, 'created_at'>): AestheticsPhoto {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO aesthetics_photos (
        id, barbershop_id, client_id, procedure_name, date,
        before_photo_url, after_photo_url, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.procedure_name,
      data.date,
      data.before_photo_url || null,
      data.after_photo_url || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      created_at: now
    };
  },

  deleteAestheticsPhoto(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM aesthetics_photos 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- AESTHETICS TOUCHUP & RETURN CYCLES ---
  getAestheticsTouchups(barbershopId: string, clientId?: string): AestheticsTouchup[] {
    let sql = `
      SELECT * FROM aesthetics_touchups 
      WHERE barbershop_id = ?
    `;
    const params: any[] = [barbershopId];

    if (clientId) {
      sql += ` AND client_id = ?`;
      params.push(clientId);
    }

    sql += ` ORDER BY return_due_date ASC`;
    const stmt = db.prepare(sql);
    return stmt.all(...params) as AestheticsTouchup[];
  },

  createAestheticsTouchup(data: Omit<AestheticsTouchup, 'created_at'>): AestheticsTouchup {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO aesthetics_touchups (
        id, barbershop_id, client_id, procedure_name, performed_date,
        return_due_date, interval_days, status, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.procedure_name,
      data.performed_date,
      data.return_due_date,
      data.interval_days || 15,
      data.status || 'pending',
      data.notes || null,
      now
    );

    return {
      ...data,
      created_at: now
    };
  },

  updateAestheticsTouchupStatus(id: string, barbershopId: string, status: 'pending' | 'contacted' | 'completed'): boolean {
    const stmt = db.prepare(`
      UPDATE aesthetics_touchups 
      SET status = ? 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(status, id, barbershopId);
    return res.changes > 0;
  },

  deleteAestheticsTouchup(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM aesthetics_touchups 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- PET SHOP & BANHO E TOSA ---
  getPets(barbershopId: string, clientId: string): ClientPet[] {
    const stmt = db.prepare(`
      SELECT * FROM client_pets 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY pet_name ASC
    `);
    return stmt.all(barbershopId, clientId) as ClientPet[];
  },

  createPet(data: Omit<ClientPet, 'created_at' | 'updated_at'>): ClientPet {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_pets (
        id, barbershop_id, client_id, pet_name, species, breed, size,
        coat_type, birth_year, temperament, allergies_medical, special_instructions,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.pet_name,
      data.species || 'Cão',
      data.breed || null,
      data.size || null,
      data.coat_type || null,
      data.birth_year || null,
      data.temperament || null,
      data.allergies_medical || null,
      data.special_instructions || null,
      now,
      now
    );

    return {
      ...data,
      created_at: now,
      updated_at: now
    };
  },

  deletePet(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM client_pets 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- OFICINA & ESTÉTICA AUTOMOTIVA ---
  getVehicles(barbershopId: string, clientId: string): ClientVehicle[] {
    const stmt = db.prepare(`
      SELECT * FROM client_vehicles 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as ClientVehicle[];
  },

  createVehicle(data: Omit<ClientVehicle, 'created_at' | 'updated_at'>): ClientVehicle {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_vehicles (
        id, barbershop_id, client_id, plate, brand, model, year, color,
        current_km, next_oil_change_km, fuel_level, pre_existing_damages,
        notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.plate.toUpperCase(),
      data.brand,
      data.model,
      data.year || null,
      data.color || null,
      data.current_km ?? null,
      data.next_oil_change_km ?? null,
      data.fuel_level || null,
      data.pre_existing_damages || null,
      data.notes || null,
      now,
      now
    );

    return {
      ...data,
      created_at: now,
      updated_at: now
    };
  },

  deleteVehicle(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM client_vehicles 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- BARBEARIA & SALÃO (PREFERÊNCIAS & COLORAÇÃO) ---
  getStylePreferences(barbershopId: string, clientId: string): ClientStylePreference | null {
    const stmt = db.prepare(`
      SELECT * FROM client_style_preferences 
      WHERE barbershop_id = ? AND client_id = ?
    `);
    const row = stmt.get(barbershopId, clientId);
    return (row as ClientStylePreference) || null;
  },

  upsertStylePreferences(data: Omit<ClientStylePreference, 'updated_at'>): ClientStylePreference {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_style_preferences (
        client_id, barbershop_id, hair_cut_style, beard_style,
        blade_sizes, hair_color_formula, shampoo_preference,
        aftershave_allergies, notes, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(client_id) DO UPDATE SET
        hair_cut_style = excluded.hair_cut_style,
        beard_style = excluded.beard_style,
        blade_sizes = excluded.blade_sizes,
        hair_color_formula = excluded.hair_color_formula,
        shampoo_preference = excluded.shampoo_preference,
        aftershave_allergies = excluded.aftershave_allergies,
        notes = excluded.notes,
        updated_at = excluded.updated_at
    `);

    stmt.run(
      data.client_id,
      data.barbershop_id,
      data.hair_cut_style || null,
      data.beard_style || null,
      data.blade_sizes || null,
      data.hair_color_formula || null,
      data.shampoo_preference || null,
      data.aftershave_allergies || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      updated_at: now
    };
  },

  // --- PERSONAL TRAINER & PILATES (ANTROPOMETRIA & TREINOS) ---
  getFitnessAssessments(barbershopId: string, clientId: string): ClientFitnessAssessment[] {
    const stmt = db.prepare(`
      SELECT * FROM client_fitness_assessments 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY assessment_date DESC, created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as ClientFitnessAssessment[];
  },

  createFitnessAssessment(data: Omit<ClientFitnessAssessment, 'created_at'>): ClientFitnessAssessment {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_fitness_assessments (
        id, barbershop_id, client_id, assessment_date, weight_kg, height_cm,
        body_fat_pct, muscle_mass_kg, chest_cm, waist_cm, abdomen_cm,
        hips_cm, arms_cm, thighs_cm, physical_restrictions, training_goal,
        workout_prescription, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.assessment_date,
      data.weight_kg ?? null,
      data.height_cm ?? null,
      data.body_fat_pct ?? null,
      data.muscle_mass_kg ?? null,
      data.chest_cm ?? null,
      data.waist_cm ?? null,
      data.abdomen_cm ?? null,
      data.hips_cm ?? null,
      data.arms_cm ?? null,
      data.thighs_cm ?? null,
      data.physical_restrictions || null,
      data.training_goal || null,
      data.workout_prescription || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      created_at: now
    };
  },

  deleteFitnessAssessment(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM client_fitness_assessments 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- TATTOO & PIERCING (BIOSSEGURANÇA & CUIDADOS) ---
  getTattooRecords(barbershopId: string, clientId: string): ClientTattooRecord[] {
    const stmt = db.prepare(`
      SELECT * FROM client_tattoo_records 
      WHERE barbershop_id = ? AND client_id = ? 
      ORDER BY session_date DESC, created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as ClientTattooRecord[];
  },

  createTattooRecord(data: Omit<ClientTattooRecord, 'created_at'>): ClientTattooRecord {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_tattoo_records (
        id, barbershop_id, client_id, title, placement, style,
        needle_batch, ink_batch, session_date, healing_stage,
        consent_signed, aftercare_instructions, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.title,
      data.placement,
      data.style || null,
      data.needle_batch || null,
      data.ink_batch || null,
      data.session_date,
      data.healing_stage || 'Recente',
      data.consent_signed ?? 1,
      data.aftercare_instructions || null,
      data.notes || null,
      now
    );

    return {
      ...data,
      created_at: now
    };
  },

  deleteTattooRecord(id: string, barbershopId: string): boolean {
    const stmt = db.prepare(`
      DELETE FROM client_tattoo_records 
      WHERE id = ? AND barbershop_id = ?
    `);
    const res = stmt.run(id, barbershopId);
    return res.changes > 0;
  },

  // --- PROJETOS CRIATIVOS (MARCENARIA, ARQUITETURA, FOTOGRAFIA, AUDIOVISUAL) ---
  getCreativeProjects(barbershopId: string, clientId: string): ClientCreativeProject[] {
    const stmt = db.prepare(`
      SELECT * FROM client_creative_projects
      WHERE barbershop_id = ? AND client_id = ?
      ORDER BY created_at DESC
    `);
    return stmt.all(barbershopId, clientId) as ClientCreativeProject[];
  },

  createCreativeProject(data: Omit<ClientCreativeProject, 'created_at' | 'updated_at'>): ClientCreativeProject {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO client_creative_projects (
        id, barbershop_id, client_id, segment_type, project_title,
        category_or_style, location_or_room, dimensions_or_scope,
        materials_or_specs, status, delivery_date, deliverable_link,
        estimated_value, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      data.id,
      data.barbershop_id,
      data.client_id,
      data.segment_type,
      data.project_title,
      data.category_or_style || null,
      data.location_or_room || null,
      data.dimensions_or_scope || null,
      data.materials_or_specs || null,
      data.status || 'Briefing / Orçamento',
      data.delivery_date || null,
      data.deliverable_link || null,
      data.estimated_value ?? null,
      data.notes || null,
      now,
      now
    );

    return {
      ...data,
      status: data.status || 'Briefing / Orçamento',
      created_at: now,
      updated_at: now
    };
  },

  updateCreativeProjectStatus(id: string, barbershopId: string, status: string): boolean {
    const now = new Date().toISOString();
    const res = db.prepare(`
      UPDATE client_creative_projects
      SET status = ?, updated_at = ?
      WHERE id = ? AND barbershop_id = ?
    `).run(status, now, id, barbershopId);
    return res.changes > 0;
  },

  deleteCreativeProject(id: string, barbershopId: string): boolean {
    const res = db.prepare(`
      DELETE FROM client_creative_projects
      WHERE id = ? AND barbershop_id = ?
    `).run(id, barbershopId);
    return res.changes > 0;
  },

  // --- APPOINTMENT NOTES ---
  upsertAppointmentNote(appointmentId: string, barbershopId: string, notes: string): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO appointment_notes (appointment_id, barbershop_id, notes, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(appointment_id) DO UPDATE SET
        notes = excluded.notes,
        updated_at = excluded.updated_at
    `).run(appointmentId, barbershopId, notes, now);
  },

  getAppointmentNotesMap(appointmentIds: string[]): Record<string, string> {
    if (!appointmentIds.length) return {};
    const placeholders = appointmentIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT appointment_id, notes FROM appointment_notes WHERE appointment_id IN (${placeholders})`).all(...appointmentIds) as any[];
    const map: Record<string, string> = {};
    rows.forEach((r) => {
      if (r.notes) map[r.appointment_id] = r.notes;
    });
    return map;
  },

  // --- ENTITY PHOTOS (PROFESSIONALS & SERVICES/PROCEDURES) ---
  upsertEntityPhoto(entityId: string, barbershopId: string, entityType: 'barber' | 'service', photoUrl: string | null): void {
    const now = new Date().toISOString();
    if (!photoUrl) {
      db.prepare(`DELETE FROM entity_photos WHERE entity_id = ?`).run(entityId);
      return;
    }
    const stmt = db.prepare(`
      INSERT INTO entity_photos (entity_id, barbershop_id, entity_type, photo_url, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(entity_id) DO UPDATE SET
        photo_url = excluded.photo_url,
        barbershop_id = excluded.barbershop_id,
        updated_at = excluded.updated_at
    `);
    stmt.run(entityId, barbershopId, entityType, photoUrl, now);
  },

  getEntityPhoto(entityId: string): string | null {
    const row = db.prepare(`SELECT photo_url FROM entity_photos WHERE entity_id = ?`).get(entityId) as any;
    return row ? row.photo_url : null;
  },

  getEntityPhotosMap(entityIds: string[]): Record<string, string> {
    if (!entityIds.length) return {};
    const placeholders = entityIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT entity_id, photo_url FROM entity_photos WHERE entity_id IN (${placeholders})`).all(...entityIds) as any[];
    const map: Record<string, string> = {};
    rows.forEach(r => {
      map[r.entity_id] = r.photo_url;
    });
    return map;
  },

  deleteEntityPhoto(entityId: string): boolean {
    const res = db.prepare(`DELETE FROM entity_photos WHERE entity_id = ?`).run(entityId);
    return res.changes > 0;
  },

  // --- BARBER METADATA (COMMISSION & EXTRA FIELDS) ---
  upsertBarberMetadata(barberId: string, barbershopId: string, commissionPercentage: number): void {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO barber_metadata (barber_id, barbershop_id, commission_percentage, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(barber_id) DO UPDATE SET
        commission_percentage = excluded.commission_percentage,
        barbershop_id = excluded.barbershop_id,
        updated_at = excluded.updated_at
    `);
    stmt.run(barberId, barbershopId, commissionPercentage, now);
  },

  getBarbersMetadataMap(barberIds: string[]): Record<string, { commission_percentage: number }> {
    if (!barberIds.length) return {};
    const placeholders = barberIds.map(() => '?').join(',');
    const rows = db.prepare(`SELECT barber_id, commission_percentage FROM barber_metadata WHERE barber_id IN (${placeholders})`).all(...barberIds) as any[];
    const map: Record<string, { commission_percentage: number }> = {};
    rows.forEach(r => {
      map[r.barber_id] = { commission_percentage: r.commission_percentage };
    });
    return map;
  },

  // --- BARBER ACCOUNTS (INDIVIDUAL PROFESSIONAL LOGIN LINK) ---
  upsertBarberAccount(data: {
    barber_id: string;
    user_id: string;
    barbershop_id: string;
    email: string;
  }): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO barber_accounts (barber_id, user_id, barbershop_id, email, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(barber_id) DO UPDATE SET
        user_id = excluded.user_id,
        barbershop_id = excluded.barbershop_id,
        email = excluded.email,
        updated_at = excluded.updated_at
    `).run(data.barber_id, data.user_id, data.barbershop_id, data.email, now, now);
  },

  getBarberAccountByUserId(userId: string): { barber_id: string; user_id: string; barbershop_id: string; email: string } | null {
    const row = db.prepare(`SELECT barber_id, user_id, barbershop_id, email FROM barber_accounts WHERE user_id = ? LIMIT 1`).get(userId) as any;
    return row || null;
  },

  getBarberAccountByBarberId(barberId: string): { barber_id: string; user_id: string; barbershop_id: string; email: string } | null {
    const row = db.prepare(`SELECT barber_id, user_id, barbershop_id, email FROM barber_accounts WHERE barber_id = ? LIMIT 1`).get(barberId) as any;
    return row || null;
  },

  getBarberAccountsByShop(barbershopId: string): Record<string, { user_id: string; email: string }> {
    const rows = db.prepare(`SELECT barber_id, user_id, email FROM barber_accounts WHERE barbershop_id = ?`).all(barbershopId) as any[];
    const map: Record<string, { user_id: string; email: string }> = {};
    rows.forEach((r) => {
      map[r.barber_id] = { user_id: r.user_id, email: r.email };
    });
    return map;
  },

  deleteBarberAccount(barberId: string): void {
    db.prepare(`DELETE FROM barber_accounts WHERE barber_id = ?`).run(barberId);
  },

  // --- PASSWORD RESET TOKENS ---
  invalidateUserResetTokens(userId: string): void {
    const now = new Date().toISOString();
    db.prepare(`UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL`).run(now, userId);
  },

  createPasswordResetToken(data: {
    id: string;
    user_id: string;
    email: string;
    token_hash: string;
    expires_at: string;
    created_at: string;
  }): void {
    db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, email, token_hash, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?)
    `).run(data.id, data.user_id, data.email, data.token_hash, data.expires_at, data.created_at);
  },

  getPasswordResetTokenByHash(tokenHash: string): {
    id: string;
    user_id: string;
    email: string;
    token_hash: string;
    expires_at: string;
    used_at: string | null;
    created_at: string;
  } | null {
    const row = db.prepare(`SELECT * FROM password_reset_tokens WHERE token_hash = ? LIMIT 1`).get(tokenHash) as any;
    return row || null;
  },

  markPasswordResetTokenUsed(id: string): void {
    const now = new Date().toISOString();
    db.prepare(`UPDATE password_reset_tokens SET used_at = ? WHERE id = ?`).run(now, id);
  },

  // --- PLATFORM SETTINGS ---
  getPlatformSetting(key: string): string | null {
    const row = db.prepare(`SELECT value FROM platform_settings WHERE key = ? LIMIT 1`).get(key) as any;
    return row?.value ?? null;
  },

  setPlatformSetting(key: string, value: string): void {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO platform_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `).run(key, value, now);
  },

  // --- SAAS PAYMENTS ---
  createSaasPayment(data: {
    id: string;
    barbershop_id: string;
    plan_id: string;
    plan_name: string;
    amount: number;
    billing_cycle: string;
    payment_method: string;
    external_reference: string;
    mp_preference_id?: string | null;
    mp_payment_id?: string | null;
    status: string;
    days_added: number;
    paid_at?: string | null;
    created_at: string;
    updated_at: string;
  }): void {
    db.prepare(`
      INSERT INTO saas_payments (
        id, barbershop_id, plan_id, plan_name, amount, billing_cycle, payment_method,
        external_reference, mp_preference_id, mp_payment_id, status, days_added, paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      data.id, data.barbershop_id, data.plan_id, data.plan_name, data.amount,
      data.billing_cycle, data.payment_method, data.external_reference,
      data.mp_preference_id || null, data.mp_payment_id || null,
      data.status, data.days_added, data.paid_at || null, data.created_at, data.updated_at
    );
  },

  updateSaasPayment(id: string, updates: Record<string, any>): void {
    const allowed = ['mp_preference_id', 'mp_payment_id', 'status', 'paid_at', 'payment_method', 'updated_at'];
    const entries = Object.entries(updates).filter(([k]) => allowed.includes(k));
    if (!entries.length) return;
    const sets = entries.map(([k]) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE saas_payments SET ${sets} WHERE id = ?`).run(...entries.map(([, v]) => v), id);
  },

  getSaasPaymentById(id: string): any | null {
    return (db.prepare(`SELECT * FROM saas_payments WHERE id = ? LIMIT 1`).get(id) as any) || null;
  },

  getSaasPaymentsByShop(barbershopId: string): any[] {
    return db.prepare(`SELECT * FROM saas_payments WHERE barbershop_id = ? ORDER BY created_at DESC LIMIT 30`).all(barbershopId) as any[];
  },

  getAllSaasPayments(): any[] {
    return db.prepare(`SELECT * FROM saas_payments ORDER BY created_at DESC LIMIT 2000`).all() as any[];
  },

  deleteClientsData(barbershopId: string, clientIds: string[]): void {
    const cleanIds = Array.from(new Set(clientIds.map(id => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return;
    const placeholders = cleanIds.map(() => '?').join(',');
    const clientTables = new Set([
      'client_clinical_notes',
      'patient_anamnesis',
      'aesthetics_anamnesis',
      'aesthetics_photos',
      'aesthetics_touchups',
      'client_pets',
      'client_vehicles',
      'client_style_preferences',
      'client_fitness_assessments',
      'client_tattoo_records',
      'client_creative_projects'
    ]);
    for (const table of clientTables) {
      if (!/^[a-z_]+$/.test(table)) continue;
      try {
        db.prepare(`DELETE FROM ${table} WHERE barbershop_id = ? AND client_id IN (${placeholders})`).run(
          barbershopId,
          ...cleanIds
        );
      } catch {
        // Ignore if table has no rows or schema differs
      }
    }
  },

  deleteShopData(barbershopId: string, userIds: string[] = []): void {
    const shopTables = new Set([
      'client_clinical_notes',
      'patient_anamnesis',
      'aesthetics_anamnesis',
      'aesthetics_photos',
      'aesthetics_touchups',
      'client_pets',
      'client_vehicles',
      'client_style_preferences',
      'client_fitness_assessments',
      'client_tattoo_records',
      'client_creative_projects',
      'appointment_notes',
      'entity_photos',
      'barber_metadata',
      'barber_accounts',
      'saas_payments',
      'whatsapp_integrations',
      'whatsapp_logs',
      'digital_menu_orders',
      'virtual_store_orders'
    ]);
    for (const table of shopTables) {
      if (!/^[a-z_]+$/.test(table)) continue;
      try {
        db.prepare(`DELETE FROM ${table} WHERE barbershop_id = ?`).run(barbershopId);
      } catch {
        // Ignore non-critical cleanup errors
      }
    }

    const cleanUserIds = Array.from(new Set(userIds.map(id => String(id || '').trim()).filter(Boolean)));
    if (cleanUserIds.length > 0) {
      try {
        const placeholders = cleanUserIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM password_reset_tokens WHERE user_id IN (${placeholders})`).run(...cleanUserIds);
      } catch {
        // Ignore non-critical cleanup errors
      }
    }

    try {
      db.prepare(`DELETE FROM affiliate_referrals WHERE shop_id = ?`).run(barbershopId);
      db.prepare(`DELETE FROM affiliate_commissions WHERE shop_id = ? AND status != 'paid'`).run(barbershopId);
    } catch {
      // Ignore non-critical cleanup errors
    }
  },

  // --- WHATSAPP INTEGRATIONS & LOGS (PART 6) ---
  getWhatsAppIntegration(barbershopId: string): any | null {
    return (
      db.prepare(`SELECT * FROM whatsapp_integrations WHERE barbershop_id = ? LIMIT 1`).get(barbershopId) as any
    ) || null;
  },

  getAllActiveWhatsAppReminderIntegrations(): any[] {
    return db
      .prepare(
        `SELECT * FROM whatsapp_integrations WHERE connection_status = 'connected' AND (reminder_24h_enabled = 1 OR reminder_2h_enabled = 1)`
      )
      .all() as any[];
  },

  upsertWhatsAppIntegration(data: {
    barbershop_id: string;
    instance_name: string;
    provider?: string;
    connection_status?: string;
    connected_phone?: string | null;
    auto_confirm_enabled?: number;
    reminder_24h_enabled?: number;
    reminder_2h_enabled?: number;
    auto_cancel_enabled?: number;
    template_confirm: string;
    template_reminder_24h: string;
    template_reminder_2h: string;
    template_cancel: string;
    created_at?: string;
    updated_at?: string;
  }): any {
    const now = new Date().toISOString();
    const existing = this.getWhatsAppIntegration(data.barbershop_id);
    const payload = {
      barbershop_id: data.barbershop_id,
      instance_name: data.instance_name || existing?.instance_name || `doiseme_${data.barbershop_id.slice(0, 8)}`,
      provider: data.provider || existing?.provider || 'evolution',
      connection_status: data.connection_status ?? existing?.connection_status ?? 'disconnected',
      connected_phone: data.connected_phone !== undefined ? data.connected_phone : (existing?.connected_phone ?? null),
      auto_confirm_enabled: data.auto_confirm_enabled ?? existing?.auto_confirm_enabled ?? 0,
      reminder_24h_enabled: data.reminder_24h_enabled ?? existing?.reminder_24h_enabled ?? 0,
      reminder_2h_enabled: data.reminder_2h_enabled ?? existing?.reminder_2h_enabled ?? 0,
      auto_cancel_enabled: data.auto_cancel_enabled ?? existing?.auto_cancel_enabled ?? 0,
      template_confirm: data.template_confirm,
      template_reminder_24h: data.template_reminder_24h,
      template_reminder_2h: data.template_reminder_2h,
      template_cancel: data.template_cancel,
      created_at: existing?.created_at || data.created_at || now,
      updated_at: data.updated_at || now
    };

    db.prepare(`
      INSERT INTO whatsapp_integrations (
        barbershop_id, instance_name, provider, connection_status, connected_phone,
        auto_confirm_enabled, reminder_24h_enabled, reminder_2h_enabled, auto_cancel_enabled,
        template_confirm, template_reminder_24h, template_reminder_2h, template_cancel,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(barbershop_id) DO UPDATE SET
        instance_name = excluded.instance_name,
        provider = excluded.provider,
        connection_status = excluded.connection_status,
        connected_phone = excluded.connected_phone,
        auto_confirm_enabled = excluded.auto_confirm_enabled,
        reminder_24h_enabled = excluded.reminder_24h_enabled,
        reminder_2h_enabled = excluded.reminder_2h_enabled,
        auto_cancel_enabled = excluded.auto_cancel_enabled,
        template_confirm = excluded.template_confirm,
        template_reminder_24h = excluded.template_reminder_24h,
        template_reminder_2h = excluded.template_reminder_2h,
        template_cancel = excluded.template_cancel,
        updated_at = excluded.updated_at
    `).run(
      payload.barbershop_id,
      payload.instance_name,
      payload.provider,
      payload.connection_status,
      payload.connected_phone,
      payload.auto_confirm_enabled,
      payload.reminder_24h_enabled,
      payload.reminder_2h_enabled,
      payload.auto_cancel_enabled,
      payload.template_confirm,
      payload.template_reminder_24h,
      payload.template_reminder_2h,
      payload.template_cancel,
      payload.created_at,
      payload.updated_at
    );

    return payload;
  },

  updateWhatsAppConnection(barbershopId: string, connectionStatus: string, connectedPhone?: string | null): void {
    const now = new Date().toISOString();
    if (connectedPhone !== undefined) {
      db.prepare(
        `UPDATE whatsapp_integrations SET connection_status = ?, connected_phone = ?, updated_at = ? WHERE barbershop_id = ?`
      ).run(connectionStatus, connectedPhone, now, barbershopId);
    } else {
      db.prepare(
        `UPDATE whatsapp_integrations SET connection_status = ?, updated_at = ? WHERE barbershop_id = ?`
      ).run(connectionStatus, now, barbershopId);
    }
  },

  createWhatsAppLog(log: {
    id: string;
    barbershop_id: string;
    appointment_id?: string | null;
    event_type: string;
    recipient_phone: string;
    recipient_name?: string | null;
    message_text: string;
    status: string;
    error_message?: string | null;
    provider_message_id?: string | null;
    created_at?: string;
  }): void {
    const now = log.created_at || new Date().toISOString();
    db.prepare(`
      INSERT INTO whatsapp_logs (
        id, barbershop_id, appointment_id, event_type, recipient_phone, recipient_name,
        message_text, status, error_message, provider_message_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      log.id,
      log.barbershop_id,
      log.appointment_id || null,
      log.event_type,
      log.recipient_phone,
      log.recipient_name || null,
      log.message_text,
      log.status,
      log.error_message || null,
      log.provider_message_id || null,
      now
    );
  },

  getWhatsAppLogsByShop(barbershopId: string, limit = 30): any[] {
    return db
      .prepare(`SELECT * FROM whatsapp_logs WHERE barbershop_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(barbershopId, limit) as any[];
  },

  hasSentWhatsAppEvent(appointmentId: string, eventType: string): boolean {
    const row = db
      .prepare(
        `SELECT id FROM whatsapp_logs WHERE appointment_id = ? AND event_type = ? AND status = 'sent' LIMIT 1`
      )
      .get(appointmentId, eventType) as any;
    return Boolean(row);
  },

  createSecurityLog(entry: {
    id: string;
    event_type: string;
    severity: string;
    ip?: string | null;
    method?: string | null;
    path?: string | null;
    user_id?: string | null;
    user_email?: string | null;
    barbershop_id?: string | null;
    details?: string | null;
    created_at?: string;
  }): void {
    const now = entry.created_at || new Date().toISOString();
    try {
      db.prepare(`
        INSERT INTO security_logs (
          id, event_type, severity, ip, method, path, user_id, user_email, barbershop_id, details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        entry.id,
        entry.event_type,
        entry.severity,
        entry.ip || null,
        entry.method || null,
        entry.path || null,
        entry.user_id || null,
        entry.user_email || null,
        entry.barbershop_id || null,
        entry.details || null,
        now
      );
    } catch {
      // Never crash caller on log failure
    }
  },

  getRecentSecurityLogs(limit = 100): any[] {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
    return db
      .prepare(`SELECT * FROM security_logs ORDER BY created_at DESC LIMIT ?`)
      .all(safeLimit) as any[];
  },

  // --- AFFILIATES & RECURRING COMMISSIONS ---
  createAffiliate(data: Omit<AffiliateRecord, 'created_at' | 'updated_at'>): AffiliateRecord {
    const now = new Date().toISOString();
    const record: AffiliateRecord = {
      ...data,
      email: String(data.email).trim().toLowerCase(),
      code: String(data.code).trim().toLowerCase(),
      phone_whatsapp: data.phone_whatsapp || null,
      pix_key: data.pix_key || null,
      niche: data.niche || null,
      notes: data.notes || null,
      active: data.active ?? 1,
      created_at: now,
      updated_at: now
    };
    db.prepare(`
      INSERT INTO affiliates (
        id, name, email, password_hash, phone_whatsapp, pix_key, code,
        commission_rate, niche, notes, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.name,
      record.email,
      record.password_hash,
      record.phone_whatsapp,
      record.pix_key,
      record.code,
      record.commission_rate,
      record.niche,
      record.notes,
      record.active,
      record.created_at,
      record.updated_at
    );
    return record;
  },

  getAffiliateById(id: string): AffiliateRecord | null {
    return (db.prepare(`SELECT * FROM affiliates WHERE id = ? LIMIT 1`).get(id) as AffiliateRecord) || null;
  },

  getAffiliateByCode(code: string): AffiliateRecord | null {
    const clean = String(code || '').trim().toLowerCase();
    if (!clean) return null;
    return (db.prepare(`SELECT * FROM affiliates WHERE code = ? LIMIT 1`).get(clean) as AffiliateRecord) || null;
  },

  getAffiliateByEmail(email: string): AffiliateRecord | null {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    return (db.prepare(`SELECT * FROM affiliates WHERE email = ? LIMIT 1`).get(clean) as AffiliateRecord) || null;
  },

  listAffiliates(): AffiliateRecord[] {
    return db.prepare(`SELECT * FROM affiliates ORDER BY created_at DESC`).all() as AffiliateRecord[];
  },

  updateAffiliate(
    id: string,
    updates: Partial<Omit<AffiliateRecord, 'id' | 'created_at'>>
  ): AffiliateRecord | null {
    const allowed = [
      'name',
      'email',
      'password_hash',
      'phone_whatsapp',
      'pix_key',
      'code',
      'commission_rate',
      'niche',
      'notes',
      'active'
    ];
    const normalized: Record<string, any> = {};
    for (const [k, v] of Object.entries(updates)) {
      if (!allowed.includes(k) || v === undefined) continue;
      if (k === 'email' || k === 'code') {
        normalized[k] = String(v).trim().toLowerCase();
      } else {
        normalized[k] = v;
      }
    }
    normalized.updated_at = updates.updated_at || new Date().toISOString();
    const entries = Object.entries(normalized);
    if (entries.length === 0) return this.getAffiliateById(id);
    const sets = entries.map(([k]) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE affiliates SET ${sets} WHERE id = ?`).run(...entries.map(([, v]) => v), id);
    return this.getAffiliateById(id);
  },

  deleteAffiliate(id: string): boolean {
    const res = db.prepare(`DELETE FROM affiliates WHERE id = ?`).run(id);
    db.prepare(`DELETE FROM affiliate_referrals WHERE affiliate_id = ?`).run(id);
    db.prepare(`DELETE FROM affiliate_commissions WHERE affiliate_id = ? AND status != 'paid'`).run(id);
    return res.changes > 0;
  },

  createReferralAttribution(data: Omit<AffiliateReferralRecord, 'created_at'> & { created_at?: string }): AffiliateReferralRecord {
    const existing = this.getReferralByShopId(data.shop_id);
    if (existing) return existing;
    const now = data.created_at || new Date().toISOString();
    const record: AffiliateReferralRecord = {
      shop_id: data.shop_id,
      affiliate_id: data.affiliate_id,
      affiliate_code: String(data.affiliate_code).trim().toLowerCase(),
      referred_email: data.referred_email || null,
      created_at: now
    };
    db.prepare(`
      INSERT OR IGNORE INTO affiliate_referrals (shop_id, affiliate_id, affiliate_code, referred_email, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(record.shop_id, record.affiliate_id, record.affiliate_code, record.referred_email, record.created_at);
    return this.getReferralByShopId(data.shop_id) || record;
  },

  getReferralByShopId(shopId: string): AffiliateReferralRecord | null {
    return (db.prepare(`SELECT * FROM affiliate_referrals WHERE shop_id = ? LIMIT 1`).get(shopId) as AffiliateReferralRecord) || null;
  },

  listReferralsByAffiliateId(affiliateId: string): AffiliateReferralRecord[] {
    return db
      .prepare(`SELECT * FROM affiliate_referrals WHERE affiliate_id = ? ORDER BY created_at DESC`)
      .all(affiliateId) as AffiliateReferralRecord[];
  },

  listAllReferrals(): AffiliateReferralRecord[] {
    return db.prepare(`SELECT * FROM affiliate_referrals ORDER BY created_at DESC`).all() as AffiliateReferralRecord[];
  },

  createAffiliateCommissionIdempotent(
    data: Omit<AffiliateCommissionRecord, 'created_at' | 'updated_at'> & { created_at?: string; updated_at?: string }
  ): { created: boolean; commission: AffiliateCommissionRecord } {
    const existing = db
      .prepare(`SELECT * FROM affiliate_commissions WHERE payment_id = ? LIMIT 1`)
      .get(data.payment_id) as AffiliateCommissionRecord | undefined;
    if (existing) {
      return { created: false, commission: existing };
    }
    const now = new Date().toISOString();
    const record: AffiliateCommissionRecord = {
      ...data,
      paid_at: data.paid_at || null,
      payout_reference: data.payout_reference || null,
      created_at: data.created_at || now,
      updated_at: data.updated_at || now
    };
    db.prepare(`
      INSERT OR IGNORE INTO affiliate_commissions (
        id, affiliate_id, shop_id, payment_id, plan_id, plan_name,
        gross_amount, commission_rate, commission_amount, status,
        available_at, paid_at, payout_reference, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.affiliate_id,
      record.shop_id,
      record.payment_id,
      record.plan_id,
      record.plan_name,
      record.gross_amount,
      record.commission_rate,
      record.commission_amount,
      record.status,
      record.available_at,
      record.paid_at,
      record.payout_reference,
      record.created_at,
      record.updated_at
    );
    const saved = db
      .prepare(`SELECT * FROM affiliate_commissions WHERE payment_id = ? LIMIT 1`)
      .get(data.payment_id) as AffiliateCommissionRecord;
    return { created: true, commission: saved || record };
  },

  promoteMaturedCommissions(nowIso = new Date().toISOString()): number {
    const res = db
      .prepare(`
        UPDATE affiliate_commissions
        SET status = 'available', updated_at = ?
        WHERE status = 'pending' AND available_at <= ?
      `)
      .run(nowIso, nowIso);
    return Number(res.changes || 0);
  },

  listAffiliateCommissions(affiliateId?: string, limit = 500): AffiliateCommissionRecord[] {
    const safeLimit = Math.max(1, Math.min(2000, Math.floor(Number(limit) || 500)));
    if (affiliateId) {
      return db
        .prepare(`SELECT * FROM affiliate_commissions WHERE affiliate_id = ? ORDER BY created_at DESC LIMIT ?`)
        .all(affiliateId, safeLimit) as AffiliateCommissionRecord[];
    }
    return db
      .prepare(`SELECT * FROM affiliate_commissions ORDER BY created_at DESC LIMIT ?`)
      .all(safeLimit) as AffiliateCommissionRecord[];
  },

  markAffiliateCommissionsPaid(
    affiliateId: string,
    options?: { includePending?: boolean; payoutReference?: string | null }
  ): { count: number; totalAmount: number } {
    const now = new Date().toISOString();
    const statuses = options?.includePending ? ['available', 'pending'] : ['available'];
    const placeholders = statuses.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT id, commission_amount FROM affiliate_commissions WHERE affiliate_id = ? AND status IN (${placeholders})`
      )
      .all(affiliateId, ...statuses) as Array<{ id: string; commission_amount: number }>;

    if (!rows.length) {
      return { count: 0, totalAmount: 0 };
    }

    const totalAmount = Number(
      rows.reduce((sum, r) => sum + (Number(r.commission_amount) || 0), 0).toFixed(2)
    );
    const ref = options?.payoutReference || null;

    db.prepare(
      `UPDATE affiliate_commissions
       SET status = 'paid', paid_at = ?, payout_reference = ?, updated_at = ?
       WHERE affiliate_id = ? AND status IN (${placeholders})`
    ).run(now, ref, now, affiliateId, ...statuses);

    return { count: rows.length, totalAmount };
  },

  getAllForMigration(): Record<string, any[]> {
    const tables = [
      'client_clinical_notes',
      'patient_anamnesis',
      'aesthetics_anamnesis',
      'aesthetics_photos',
      'aesthetics_touchups',
      'client_pets',
      'client_vehicles',
      'client_style_preferences',
      'client_fitness_assessments',
      'client_tattoo_records',
      'client_creative_projects',
      'appointment_notes',
      'entity_photos',
      'barber_metadata',
      'barber_accounts',
      'password_reset_tokens',
      'platform_settings',
      'saas_payments',
      'whatsapp_integrations',
      'whatsapp_logs',
      'security_logs',
      'affiliates',
      'affiliate_referrals',
      'affiliate_commissions',
      'digital_menu_orders',
      'virtual_store_orders'
    ];
    const result: Record<string, any[]> = {};
    for (const table of tables) {
      if (!/^[a-z_]+$/.test(table)) continue;
      try {
        result[table] = db.prepare(`SELECT * FROM ${table}`).all();
      } catch {
        result[table] = [];
      }
    }
    return result;
  },

  // --- DIGITAL MENU ORDERS (CARDÁPIO DIGITAL) ---
  upsertDigitalMenuOrder(barbershopId: string, order: DigitalMenuOrder): DigitalMenuOrder {
    const row = digitalMenuOrderToRow(barbershopId, order, true);
    db.prepare(`
      INSERT INTO digital_menu_orders (
        id, barbershop_id, order_number, tracking_token, customer_name, customer_phone,
        fulfillment_type, delivery_address, payment_method, change_for, notes, source,
        status, status_history, estimated_delivery_time, estimated_delivery_start,
        estimated_delivery_end, items, items_count, subtotal, delivery_fee,
        total_amount, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        order_number = excluded.order_number,
        tracking_token = excluded.tracking_token,
        customer_name = excluded.customer_name,
        customer_phone = excluded.customer_phone,
        fulfillment_type = excluded.fulfillment_type,
        delivery_address = excluded.delivery_address,
        payment_method = excluded.payment_method,
        change_for = excluded.change_for,
        notes = excluded.notes,
        source = excluded.source,
        status = excluded.status,
        status_history = excluded.status_history,
        estimated_delivery_time = excluded.estimated_delivery_time,
        estimated_delivery_start = excluded.estimated_delivery_start,
        estimated_delivery_end = excluded.estimated_delivery_end,
        items = excluded.items,
        items_count = excluded.items_count,
        subtotal = excluded.subtotal,
        delivery_fee = excluded.delivery_fee,
        total_amount = excluded.total_amount,
        updated_at = excluded.updated_at
    `).run(
      row.id,
      row.barbershop_id,
      row.order_number,
      row.tracking_token,
      row.customer_name,
      row.customer_phone,
      row.fulfillment_type,
      row.delivery_address,
      row.payment_method,
      row.change_for,
      row.notes,
      row.source,
      row.status,
      row.status_history,
      row.estimated_delivery_time,
      row.estimated_delivery_start,
      row.estimated_delivery_end,
      row.items,
      row.items_count,
      row.subtotal,
      row.delivery_fee,
      row.total_amount,
      row.created_at,
      row.updated_at
    );
    return order;
  },

  getDigitalMenuOrdersByShop(barbershopId: string): DigitalMenuOrder[] {
    const rows = db
      .prepare(`SELECT * FROM digital_menu_orders WHERE barbershop_id = ? ORDER BY created_at DESC`)
      .all(barbershopId) as any[];
    return rows.map(mapRowToDigitalMenuOrder);
  },

  getDigitalMenuOrderByNumberOrId(barbershopId: string, orderNumberOrId: string): DigitalMenuOrder | null {
    const raw = String(orderNumberOrId || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase();
    const row = db
      .prepare(
        `SELECT * FROM digital_menu_orders
         WHERE barbershop_id = ? AND (UPPER(order_number) = ? OR id = ?)
         LIMIT 1`
      )
      .get(barbershopId, upper, raw) as any;
    return row ? mapRowToDigitalMenuOrder(row) : null;
  },

  deleteDigitalMenuOrder(barbershopId: string, orderId: string): boolean {
    const res = db
      .prepare(`DELETE FROM digital_menu_orders WHERE barbershop_id = ? AND id = ?`)
      .run(barbershopId, orderId);
    return Number(res.changes || 0) > 0;
  },

  // --- VIRTUAL STORE ORDERS (LOJA VIRTUAL) ---
  upsertVirtualStoreOrder(barbershopId: string, order: VirtualStoreOrder): VirtualStoreOrder {
    const row = virtualStoreOrderToRow(barbershopId, order, true);
    db.prepare(`
      INSERT INTO virtual_store_orders (
        id, barbershop_id, order_number, customer_name, customer_phone,
        customer_notes, payment_method, source, status, items,
        items_count, total_amount, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        order_number = excluded.order_number,
        customer_name = excluded.customer_name,
        customer_phone = excluded.customer_phone,
        customer_notes = excluded.customer_notes,
        payment_method = excluded.payment_method,
        source = excluded.source,
        status = excluded.status,
        items = excluded.items,
        items_count = excluded.items_count,
        total_amount = excluded.total_amount,
        updated_at = excluded.updated_at
    `).run(
      row.id,
      row.barbershop_id,
      row.order_number,
      row.customer_name,
      row.customer_phone,
      row.customer_notes,
      row.payment_method,
      row.source,
      row.status,
      row.items,
      row.items_count,
      row.total_amount,
      row.created_at,
      row.updated_at
    );
    return order;
  },

  getVirtualStoreOrdersByShop(barbershopId: string): VirtualStoreOrder[] {
    const rows = db
      .prepare(`SELECT * FROM virtual_store_orders WHERE barbershop_id = ? ORDER BY created_at DESC`)
      .all(barbershopId) as any[];
    return rows.map(mapRowToVirtualStoreOrder);
  },

  deleteVirtualStoreOrder(barbershopId: string, orderId: string): boolean {
    const res = db
      .prepare(`DELETE FROM virtual_store_orders WHERE barbershop_id = ? AND id = ?`)
      .run(barbershopId, orderId);
    return Number(res.changes || 0) > 0;
  }
};

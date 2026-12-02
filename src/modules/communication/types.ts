export type CommProvider = 'evolution' | 'meta_cloud';

export type CommChannelStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'suspended';

export type CommOfficialModuleStatus = 'disabled' | 'enabled' | 'suspended';

export type CommSourceProduct =
  | 'appointments'
  | 'delivery'
  | 'store'
  | 'manual'
  | 'inbound';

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

export type CommActorType = 'contact' | 'human' | 'automation' | 'system';

export type CommEventDirection = 'inbound' | 'outbound' | 'internal';

export type CommEventStatus =
  | 'pending'
  | 'processing'
  | 'processed'
  | 'failed'
  | 'cancelled';

export type CommAuditStatus = 'success' | 'denied' | 'failed';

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

export interface CommChannelRecord {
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
  credentials_encrypted: string | null;
  webhook_secret_hash: string | null;
  risk_ack_accepted_at: string | null;
  risk_ack_user_id: string | null;
  risk_ack_version: string | null;
  created_at: string;
  updated_at: string;
}

/** Safe client-facing projection — never exposes encrypted credentials or webhook hashes */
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
  metadata_json: Record<string, unknown>;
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
  actor_type: CommActorType;
  actor_user_id: string | null;
  idempotency_key: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface CommEvent {
  id: string;
  organization_id: string;
  event_key: string;
  direction: CommEventDirection;
  source: string;
  provider: CommProvider | null;
  event_type: string;
  payload_json: Record<string, unknown>;
  status: CommEventStatus;
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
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
  status: CommAuditStatus;
  details_json: Record<string, unknown>;
  ip: string | null;
  created_at: string;
}

export interface ProviderActionResult {
  ok: boolean;
  code: string;
  userMessage: string;
  status?: CommChannelStatus;
  details?: Record<string, unknown>;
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

/**
 * Shared adapter contract for Evolution API (unofficial) and Meta WhatsApp Cloud API (official).
 * Keeps the communication core completely decoupled from any specific WhatsApp provider.
 */
export interface CommunicationProviderAdapter {
  readonly provider: CommProvider;
  readonly isOfficial: boolean;
  getReadiness(): Promise<{
    configured: boolean;
    missingRequirements: string[];
  }>;
  initiateConnection(channel: CommChannelRecord): Promise<ProviderActionResult>;
  reconnect?(channel: CommChannelRecord): Promise<ProviderActionResult>;
  diagnose?(channel: CommChannelRecord): Promise<EvolutionChannelDiagnostics>;
  checkConnectionStatus(channel: CommChannelRecord): Promise<ProviderActionResult>;
  disconnect(channel: CommChannelRecord): Promise<ProviderActionResult>;
  deleteInstance?(channel: CommChannelRecord): Promise<ProviderActionResult>;
  configureWebhook?(params: {
    channel: CommChannelRecord;
    webhookUrl: string;
    webhookSecret: string;
  }): Promise<ProviderActionResult>;
  sendText(params: {
    channel: CommChannelRecord;
    toPhoneE164: string;
    body: string;
    idempotencyKey: string;
    remoteJid?: string | null;
  }): Promise<ProviderActionResult>;
  sendTemplate(params: {
    channel: CommChannelRecord;
    toPhoneE164: string;
    templateName: string;
    languageCode: string;
    components?: unknown[];
    idempotencyKey: string;
  }): Promise<ProviderActionResult>;
}

export class CommDomainError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(statusCode: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'CommDomainError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

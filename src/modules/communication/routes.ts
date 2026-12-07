import fs from 'fs';
import path from 'path';
import express, { type Request, type Response, type NextFunction } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { CommDomainError } from './types.js';
import { resolveVerifiedActor, type AuthenticatedCommActor } from './core/permissions.js';
import { communicationService } from './core/communicationService.js';
import { masterProspectingService } from './core/masterProspectingService.js';

export interface CommunicationRouterDeps {
  authenticateToken: (req: Request, res: Response, next: NextFunction) => void;
  requireMaster: (req: Request, res: Response, next: NextFunction) => void;
  recordSecurityEvent?: (event: string, req: Request, details?: Record<string, unknown>) => void;
}

const updateSettingsSchema = z.object({
  timezone: z.string().min(2).max(64).optional(),
  quiet_hours_enabled: z.boolean().optional(),
  quiet_hours_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  quiet_hours_end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  max_automated_messages_per_contact_per_day: z.number().int().min(1).max(20).optional(),
  human_takeover_default_pause_minutes: z.number().int().min(5).max(1440).optional(),
  allow_staff_takeover: z.boolean().optional(),
  auto_resume_bot_after_pause: z.boolean().optional()
});

const updateBotInternalAccessSchema = z.object({
  enabled: z.boolean(),
  allowSelfChatSlashCommands: z.boolean(),
  authorizedNumbers: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        name: z.string().trim().max(80),
        phoneE164: z.string().trim().min(8).max(32),
        role: z.enum(['manager', 'staff']),
        active: z.boolean().optional(),
        createdAt: z.string().optional()
      })
    )
    .max(50)
});

const createChannelSchema = z.object({
  provider: z.enum(['evolution', 'meta_cloud']),
  display_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(32).nullable().optional(),
  external_instance_id: z.string().trim().max(120).nullable().optional(),
  meta_waba_id: z.string().trim().max(120).nullable().optional(),
  meta_phone_number_id: z.string().trim().max(120).nullable().optional(),
  credentials_json: z.record(z.string(), z.unknown()).nullable().optional(),
  webhook_secret: z.string().trim().min(8).max(256).nullable().optional()
});

const acceptRiskSchema = z.object({
  accepted: z.boolean()
});

const upsertContactSchema = z.object({
  phone: z.string().trim().min(10).max(32),
  name: z.string().trim().max(140).optional(),
  email: z.string().email().max(180).nullable().optional(),
  client_id: z.string().trim().max(120).nullable().optional(),
  source_product: z.enum(['appointments', 'delivery', 'store', 'manual', 'inbound']).optional(),
  metadata_json: z.record(z.string(), z.unknown()).optional()
});

const recordConsentSchema = z.object({
  consent_source: z.string().trim().min(2).max(160),
  remove_suppression: z.boolean().optional()
});

const optOutSchema = z.object({
  phone: z.string().trim().min(10).max(32).optional(),
  reason: z.string().trim().max(200).optional(),
  source: z.string().trim().max(80).optional()
});

const removeSuppressionSchema = z.object({
  phone: z.string().trim().min(8).max(32)
});

const openConversationSchema = z.object({
  channel_id: z.string().trim().min(1).max(120),
  contact_id: z.string().trim().min(1).max(120),
  source_product: z.enum(['appointments', 'delivery', 'store', 'manual', 'inbound']).optional()
});

const recordMessageSchema = z.object({
  direction: z.enum(['inbound', 'outbound']),
  body: z.string().trim().min(1).max(4096),
  actor_type: z.enum(['contact', 'human', 'automation', 'system']).optional(),
  message_type: z.string().trim().min(1).max(40).optional(),
  template_name: z.string().trim().max(120).nullable().optional(),
  template_category: z.string().trim().max(40).nullable().optional(),
  external_message_id: z.string().trim().max(160).nullable().optional(),
  idempotency_key: z.string().trim().max(160).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

const takeoverSchema = z.object({
  pause_minutes: z.number().int().min(1).max(1440).nullable().optional(),
  reason: z.string().trim().max(200).optional()
});

const ingestEventSchema = z.object({
  event_key: z.string().trim().min(1).max(200),
  direction: z.enum(['inbound', 'outbound', 'internal']),
  source: z.string().trim().min(1).max(60),
  provider: z.enum(['evolution', 'meta_cloud']).nullable().optional(),
  event_type: z.string().trim().min(1).max(100),
  payload: z.record(z.string(), z.unknown()).optional(),
  max_attempts: z.number().int().min(1).max(10).optional()
});

const updateEventStatusSchema = z.object({
  status: z.enum(['pending', 'processing', 'processed', 'failed', 'cancelled']),
  error_message: z.string().trim().max(500).nullable().optional(),
  next_retry_at: z.string().datetime().nullable().optional()
});

const officialAccessSchema = z.object({
  enabled: z.boolean(),
  status: z.enum(['disabled', 'enabled', 'suspended']).optional()
});

const sendManualTextSchema = z.object({
  to_phone: z.string().trim().min(10).max(32),
  body: z.string().trim().min(1).max(4096),
  idempotency_key: z.string().trim().max(160).nullable().optional()
});

const configureMetaChannelSchema = z.object({
  meta_waba_id: z.string().trim().max(64).nullable().optional(),
  meta_phone_number_id: z.string().trim().max(64).nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  access_token: z.string().trim().max(4096).nullable().optional()
});

const sendManualTemplateSchema = z.object({
  to_phone: z.string().trim().min(10).max(32),
  template_name: z.string().trim().min(1).max(512),
  language_code: z.string().trim().min(2).max(16),
  template_category: z.enum(['UTILITY', 'MARKETING', 'AUTHENTICATION']).optional(),
  body_parameters: z.array(z.string().trim().min(1).max(1024)).max(20).optional(),
  idempotency_key: z.string().trim().max(160).nullable().optional()
});

const firstApproachVariationSchema = z.object({
  index: z.number().int().min(1).max(5),
  key: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  template: z.string().trim().min(10).max(1200),
  enabled: z.boolean()
});

const masterProspectingConfigSchema = z.object({
  enabled: z.boolean().optional(),
  organizationId: z.string().trim().max(80).optional(),
  preferredProvider: z.enum(['auto', 'meta_cloud', 'evolution']).optional(),
  metaTemplateName: z.string().trim().max(512).optional(),
  metaTemplateLanguage: z.string().trim().min(2).max(16).optional(),
  metaTemplateCategory: z.enum(['UTILITY', 'MARKETING', 'AUTHENTICATION']).optional(),
  metaTemplateBodyParams: z.array(z.string().trim().max(200)).max(20).optional(),
  metaTemplatePreviewText: z.string().trim().max(1600).optional(),
  metaOwnerAlertTemplateName: z.string().trim().max(512).optional(),
  ownerAlertWhatsapp: z.string().trim().max(32).optional(),
  offerUrl: z.string().trim().max(300).optional(),
  trialDays: z.number().int().min(1).max(60).optional(),
  dailyOutreachLimit: z.number().int().min(1).max(10000).optional(),
  minDelayMinutes: z.number().int().min(1).max(60).optional(),
  randomIntervalMinSeconds: z.number().int().min(10).max(900).optional(),
  randomIntervalMaxSeconds: z.number().int().min(10).max(1800).optional(),
  randomIntervalMinMinutes: z.number().int().min(1).max(15).optional(),
  randomIntervalMaxMinutes: z.number().int().min(1).max(30).optional(),
  businessHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  businessHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  timezone: z.string().trim().min(2).max(60).optional(),
  maxAiTurnsPerLead: z.number().int().min(0).max(999).optional(),
  engageAllInboundOnChannel: z.boolean().optional(),
  approachSelectionMode: z.enum(['rotative', 'random']).optional(),
  firstApproachVariations: z.array(firstApproachVariationSchema).min(1).max(5).optional(),
  firstApproachTemplate: z.string().trim().min(5).max(1200).optional(),
  useCustomSingleTemplate: z.boolean().optional(),
  salesPlaybookPrompt: z.string().trim().min(10).max(4000).optional()
});

const prospectLeadItemSchema = z.object({
  businessName: z.string().trim().max(100),
  businessType: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(32),
  city: z.string().trim().max(80).optional(),
  neighborhood: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional()
});

const ingestProspectLeadsSchema = z.object({
  source: z.enum(['manus', 'manual', 'csv']).optional(),
  leads: z.array(prospectLeadItemSchema).min(1).max(100)
});

const updateProspectLeadStatusSchema = z.object({
  status: z.enum([
    'queued',
    'contacted',
    'talking',
    'sale_accepted',
    'hot_handoff',
    'converted',
    'opted_out',
    'closed'
  ])
});

const testProspectAiSchema = z.object({
  businessName: z.string().trim().max(100).optional(),
  businessType: z.string().trim().max(40).optional(),
  city: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(300).optional(),
  decisionMakerStatus: z.enum(['unknown', 'gatekeeper', 'decision_maker']).optional(),
  message: z.string().trim().min(1).max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(['assistant', 'user']),
        text: z.string().trim().max(1200)
      })
    )
    .max(500)
    .optional()
});

function getClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function parseLimit(raw: unknown, fallback = 100, max = 300): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.floor(n));
}

function getActorOrThrow(req: Request, deps: CommunicationRouterDeps): AuthenticatedCommActor {
  const suppliedOrgId =
    (req.body && typeof req.body === 'object' ? (req.body as any).organization_id : undefined) ??
    (req.query ? (req.query as any).organization_id : undefined);

  try {
    return resolveVerifiedActor((req as any).user, suppliedOrgId);
  } catch (err) {
    if (err instanceof CommDomainError && err.code === 'COMM_CROSS_TENANT_DENIED') {
      deps.recordSecurityEvent?.('COMM_CROSS_TENANT_ATTEMPT', req, {
        suppliedOrgId: String(suppliedOrgId || ''),
        verifiedOrgId: String((req as any).user?.barbershopId || '')
      });
    }
    throw err;
  }
}

function sendCommError(res: Response, err: unknown): void {
  if (err instanceof CommDomainError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {})
    });
    return;
  }

  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'Dados inválidos na requisição.',
      code: 'COMM_VALIDATION_ERROR',
      details: {
        issues: err.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message
        }))
      }
    });
    return;
  }

  console.error('[COMM_ROUTE_ERROR]', err);
  res.status(500).json({
    error: 'Erro interno na Central de Comunicação.',
    code: 'COMM_INTERNAL_ERROR'
  });
}

export function createCommunicationRouter(deps: CommunicationRouterDeps): express.Router {
  const router = express.Router();

  const commRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Muitas requisições para a Central de Comunicação. Tente novamente em instantes.',
      code: 'COMM_RATE_LIMITED'
    }
  });

  const webhookGlobalIpRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Limite global de eventos de webhook por origem excedido.',
      code: 'COMM_WEBHOOK_RATE_LIMITED'
    }
  });

  const webhookPerChannelRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ipKey = ipKeyGenerator(req.ip || 'unknown');
      const channelKey = String(req.params.channelId || 'unknown').slice(0, 80);
      return `${ipKey}:${channelKey}`;
    },
    message: {
      error: 'Limite de eventos de webhook excedido para este canal.',
      code: 'COMM_WEBHOOK_RATE_LIMITED'
    }
  });

  const MAX_WEBHOOK_PAYLOAD_BYTES = 512 * 1024;

  // Public incoming Evolution API v2 webhook — fail-closed via per-channel x-comm-webhook-secret + instance check
  // Supports optional /:eventSlug suffix when Evolution API has webhookByEvents=true (e.g. /messages-upsert)
  router.post(
    ['/comm/webhooks/evolution/:channelId', '/comm/webhooks/evolution/:channelId/:eventSlug'],
    webhookGlobalIpRateLimiter,
    webhookPerChannelRateLimiter,
    async (req, res) => {
      try {
        const contentLength = Number(req.headers['content-length'] || 0);
        if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_PAYLOAD_BYTES) {
          throw new CommDomainError(
            413,
            'COMM_WEBHOOK_PAYLOAD_TOO_LARGE',
            'Payload do webhook excede o limite máximo permitido.'
          );
        }

        if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
          throw new CommDomainError(
            400,
            'COMM_WEBHOOK_INVALID_PAYLOAD',
            'Payload de webhook inválido: esperado objeto JSON.'
          );
        }

        const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
        if (serializedSize > MAX_WEBHOOK_PAYLOAD_BYTES) {
          throw new CommDomainError(
            413,
            'COMM_WEBHOOK_PAYLOAD_TOO_LARGE',
            'Payload do webhook excede o limite máximo permitido.'
          );
        }

        const rawHeaderSecret = req.headers['x-comm-webhook-secret'];
        const headerSecret = Array.isArray(rawHeaderSecret)
          ? rawHeaderSecret[0]
          : rawHeaderSecret;
        const authHeader = req.headers.authorization;
        let incomingSecret = typeof headerSecret === 'string' ? headerSecret.trim() : '';
        if (!incomingSecret && typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
          incomingSecret = authHeader.slice(7).trim();
        }

        const output = await communicationService.processEvolutionWebhook({
          channelId: String(req.params.channelId || ''),
          incomingSecret,
          payload: req.body as Record<string, unknown>,
          ip: getClientIp(req)
        });
        res.status(200).json(output);
      } catch (err) {
        if (
          err instanceof CommDomainError &&
          (err.code === 'COMM_WEBHOOK_UNAUTHORIZED' || err.code === 'COMM_WEBHOOK_INSTANCE_MISMATCH')
        ) {
          deps.recordSecurityEvent?.(err.code, req, {
            channelId: String(req.params.channelId || '')
          });
        }
        sendCommError(res, err);
      }
    }
  );

  // Official Meta WhatsApp Cloud API Webhook Handshake (GET) — constant-time verify_token check
  router.get('/comm/webhooks/meta', webhookGlobalIpRateLimiter, (req, res) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
    const verifyToken =
      typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
    const challenge =
      typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

    const result = communicationService.verifyMetaWebhookHandshake({
      mode,
      verifyToken,
      challenge
    });

    if (!result.ok || !result.challenge) {
      res.status(result.statusCode).json({
        error: result.message || 'Falha na verificação do webhook Meta.',
        code: result.code || 'META_WEBHOOK_CHALLENGE_REJECTED'
      });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).type('text/plain').send(result.challenge);
  });

  // Official Meta WhatsApp Cloud API Webhook Events (POST) — fail-closed X-Hub-Signature-256 HMAC verification
  router.post('/comm/webhooks/meta', webhookGlobalIpRateLimiter, async (req, res) => {
    try {
      const contentLength = Number(req.headers['content-length'] || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_PAYLOAD_BYTES) {
        throw new CommDomainError(
          413,
          'COMM_WEBHOOK_PAYLOAD_TOO_LARGE',
          'Payload do webhook excede o limite máximo permitido.'
        );
      }

      const rawBody = (req as any).rawBody as Buffer | undefined;
      if (rawBody && rawBody.byteLength > MAX_WEBHOOK_PAYLOAD_BYTES) {
        throw new CommDomainError(
          413,
          'COMM_WEBHOOK_PAYLOAD_TOO_LARGE',
          'Payload do webhook excede o limite máximo permitido.'
        );
      }

      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        throw new CommDomainError(
          400,
          'COMM_WEBHOOK_INVALID_PAYLOAD',
          'Payload de webhook inválido: esperado objeto JSON.'
        );
      }

      const sigHeader = req.headers['x-hub-signature-256'];
      const signatureHeader = typeof sigHeader === 'string' ? sigHeader : '';

      const output = await communicationService.processMetaWebhook({
        rawBody: rawBody || null,
        signatureHeader,
        payload: req.body as Record<string, unknown>,
        ip: getClientIp(req)
      });

      res.status(200).json(output);
    } catch (err) {
      if (err instanceof CommDomainError && err.code === 'META_WEBHOOK_INVALID_SIGNATURE') {
        deps.recordSecurityEvent?.('META_WEBHOOK_INVALID_SIGNATURE', req, {
          hasSignatureHeader: Boolean(req.headers['x-hub-signature-256'])
        });
      }
      sendCommError(res, err);
    }
  });

  // External Manus / Prospecting Lead Ingestion Webhook (authenticated via SHA-256 rotated token)
  router.post(
    '/comm/webhooks/b2b-prospecting/ingest',
    webhookGlobalIpRateLimiter,
    async (req, res) => {
      try {
        const rawHeader = req.headers['x-prospecting-token'];
        const authHeader = req.headers.authorization;
        let incomingToken =
          typeof rawHeader === 'string'
            ? rawHeader.trim()
            : Array.isArray(rawHeader) && typeof rawHeader[0] === 'string'
              ? rawHeader[0].trim()
              : '';
        if (!incomingToken && typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
          incomingToken = authHeader.slice(7).trim();
        }

        const tokenValid = await masterProspectingService.verifyIngestToken(incomingToken);
        if (!tokenValid) {
          deps.recordSecurityEvent?.('B2B_PROSPECTING_INGEST_UNAUTHORIZED', req);
          throw new CommDomainError(
            401,
            'PROSPECTING_TOKEN_INVALID',
            'Token de ingestão de leads inválido ou ausente.'
          );
        }

        const rawBody = req.body && typeof req.body === 'object' ? req.body : {};
        const normalizedPayload = Array.isArray((rawBody as any).leads)
          ? rawBody
          : { leads: [rawBody] };
        const parsed = ingestProspectLeadsSchema.parse(normalizedPayload);
        const result = await masterProspectingService.ingestLeads(parsed.leads, 'manus');
        res.status(200).json({
          accepted: true,
          addedCount: result.addedCount,
          duplicateCount: result.duplicateCount,
          invalidCount: result.invalidCount
        });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.use('/comm', commRateLimiter, deps.authenticateToken);

  router.get('/comm/overview', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const overview = await communicationService.getOverview(actor);
      res.json(overview);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/providers', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const providers = await communicationService.listProvidersMetadata(actor);
      res.json({ providers });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/storage-status', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const storage = await communicationService.getStorageStatus(actor);
      res.json(storage);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/settings', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const { settings, permissions } = await communicationService.getPermissionsForActor(actor);
      res.json({ settings, permissions });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.put('/comm/settings', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = updateSettingsSchema.parse(req.body || {});
      const settings = await communicationService.updateSettings(actor, parsed, getClientIp(req));
      res.json({ settings });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/bot-internal-access', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const config = await communicationService.getBotInternalAccess(actor);
      res.json({ config });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.put('/comm/bot-internal-access', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = updateBotInternalAccessSchema.parse(req.body || {});
      const config = await communicationService.updateBotInternalAccess(
        actor,
        parsed,
        getClientIp(req)
      );
      res.json({ config });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Channels
  router.get('/comm/channels', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const channels = await communicationService.listChannels(actor);
      res.json({ channels });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = createChannelSchema.parse(req.body || {});
      if (
        parsed.provider === 'evolution' &&
        parsed.credentials_json &&
        Object.keys(parsed.credentials_json).length > 0
      ) {
        throw new CommDomainError(
          400,
          'EVOLUTION_BACKEND_ONLY_CONFIG',
          'URL e API Key da Evolution API devem ser configuradas exclusivamente no backend.'
        );
      }
      const channel = await communicationService.createChannel(actor, parsed, getClientIp(req));
      res.status(201).json({ channel });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/evolution/terms-acceptance', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const terms = await communicationService.getEvolutionTermsAcceptance(actor);
      res.json({ terms });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/evolution/terms-acceptance', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = acceptRiskSchema.parse(req.body || {});
      const terms = await communicationService.acceptEvolutionTerms(
        actor,
        parsed.accepted,
        getClientIp(req)
      );
      res.json({ terms });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/accept-risk', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = acceptRiskSchema.parse(req.body || {});
      const channel = await communicationService.acceptEvolutionRisk(
        actor,
        String(req.params.id || ''),
        parsed.accepted,
        getClientIp(req)
      );
      res.json({ channel });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/connect', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.initiateChannelConnection(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/reconnect', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.reconnectChannel(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/diagnose', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.diagnoseChannel(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/channels/:id/status', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.checkChannelStatus(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/disconnect', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.disconnectChannel(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.delete('/comm/channels/:id', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.deleteChannel(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json({ deleted: true, ...(output.remoteResult ? { remoteResult: output.remoteResult } : {}) });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/send-text', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = sendManualTextSchema.parse(req.body || {});
      const output = await communicationService.sendManualTextMessage(
        actor,
        String(req.params.id || ''),
        {
          toPhone: parsed.to_phone,
          body: parsed.body,
          idempotencyKey: parsed.idempotency_key
        },
        getClientIp(req)
      );
      const statusCode = output.result.ok
        ? 200
        : output.result.code === 'MESSAGE_DISPATCH_IN_PROGRESS' ||
            output.result.code === 'MESSAGE_TIMEOUT_UNCERTAIN' ||
            output.result.code === 'MESSAGE_ALREADY_SENT_IDEMPOTENT'
          ? 409
          : 502;
      res.status(statusCode).json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.patch('/comm/channels/:id/meta-config', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = configureMetaChannelSchema.parse(req.body || {});
      const channel = await communicationService.configureMetaChannelCredentials(
        actor,
        String(req.params.id || ''),
        parsed,
        getClientIp(req)
      );
      res.json({ channel });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/channels/:id/templates', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const output = await communicationService.listMetaApprovedTemplates(
        actor,
        String(req.params.id || '')
      );
      res.status(output.ok ? 200 : 502).json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/channels/:id/send-template', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = sendManualTemplateSchema.parse(req.body || {});
      const output = await communicationService.sendManualTemplateMessage(
        actor,
        String(req.params.id || ''),
        {
          toPhone: parsed.to_phone,
          templateName: parsed.template_name,
          languageCode: parsed.language_code,
          templateCategory: parsed.template_category,
          bodyParameters: parsed.body_parameters,
          idempotencyKey: parsed.idempotency_key
        },
        getClientIp(req)
      );
      const statusCode = output.result.ok
        ? 200
        : output.result.code === 'MESSAGE_DISPATCH_IN_PROGRESS' ||
            output.result.code === 'MESSAGE_TIMEOUT_UNCERTAIN' ||
            output.result.code === 'MESSAGE_ALREADY_SENT_IDEMPOTENT'
          ? 409
          : 502;
      res.status(statusCode).json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Contacts, Consent, Opt-out & Suppression List
  router.get('/comm/contacts', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const contacts = await communicationService.listContacts(actor, parseLimit(req.query.limit, 100, 500));
      res.json({ contacts });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/contacts', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = upsertContactSchema.parse(req.body || {});
      const contact = await communicationService.upsertContact(actor, parsed, getClientIp(req));
      res.status(201).json({ contact });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/contacts/:id/consent', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = recordConsentSchema.parse(req.body || {});
      const contact = await communicationService.recordConsent(
        actor,
        String(req.params.id || ''),
        {
          consentSource: parsed.consent_source,
          removeSuppression: parsed.remove_suppression
        },
        getClientIp(req)
      );
      res.json({ contact });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/contacts/:id/opt-out', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = optOutSchema.parse(req.body || {});
      const result = await communicationService.recordOptOut(
        actor,
        {
          contactId: String(req.params.id || ''),
          reason: parsed.reason,
          source: parsed.source
        },
        getClientIp(req)
      );
      res.json(result);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/suppressions', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const suppressions = await communicationService.listSuppressions(
        actor,
        parseLimit(req.query.limit, 200, 500)
      );
      res.json({ suppressions });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/suppressions', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = optOutSchema.parse(req.body || {});
      const result = await communicationService.recordOptOut(
        actor,
        {
          phone: parsed.phone,
          reason: parsed.reason,
          source: parsed.source || 'suppression_list'
        },
        getClientIp(req)
      );
      res.status(201).json(result);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/suppressions/remove', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = removeSuppressionSchema.parse(req.body || {});
      const removed = await communicationService.removeSuppression(
        actor,
        parsed.phone,
        getClientIp(req)
      );
      res.json({ removed });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Legacy path preserved for backwards compatibility; prefer POST /comm/suppressions/remove
  router.delete('/comm/suppressions/:phone', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const removed = await communicationService.removeSuppression(
        actor,
        String(req.params.phone || ''),
        getClientIp(req)
      );
      res.json({ removed });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Conversations, Message History & Human Takeover
  router.get('/comm/conversations', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const conversations = await communicationService.listConversations(
        actor,
        parseLimit(req.query.limit, 100, 300)
      );
      res.json({ conversations });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = openConversationSchema.parse(req.body || {});
      const conversation = await communicationService.openOrGetConversation(
        actor,
        {
          channelId: parsed.channel_id,
          contactId: parsed.contact_id,
          sourceProduct: parsed.source_product
        },
        getClientIp(req)
      );
      res.status(201).json({ conversation });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/conversations/:id/messages', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const messages = await communicationService.listMessages(
        actor,
        String(req.params.id || ''),
        parseLimit(req.query.limit, 100, 500)
      );
      res.json({ messages });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations/:id/messages', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = recordMessageSchema.parse(req.body || {});
      const result = await communicationService.recordMessage(
        actor,
        {
          conversationId: String(req.params.id || ''),
          direction: parsed.direction,
          body: parsed.body,
          actorType: parsed.actor_type,
          messageType: parsed.message_type,
          templateName: parsed.template_name,
          templateCategory: parsed.template_category,
          externalMessageId: parsed.external_message_id,
          idempotencyKey: parsed.idempotency_key,
          metadata: parsed.metadata
        },
        getClientIp(req)
      );
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations/:id/takeover', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = takeoverSchema.parse(req.body || {});
      const conversation = await communicationService.takeOverConversation(
        actor,
        String(req.params.id || ''),
        { pauseMinutes: parsed.pause_minutes, reason: parsed.reason },
        getClientIp(req)
      );
      res.json({ conversation });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations/:id/release', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const conversation = await communicationService.releaseConversationToBot(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json({ conversation });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations/:id/unlock-ai', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const result = await communicationService.unlockConversationAi(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json(result);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/conversations/:id/close', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const conversation = await communicationService.closeConversation(
        actor,
        String(req.params.id || ''),
        getClientIp(req)
      );
      res.json({ conversation });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.get('/comm/conversations/:id/automation-eligibility', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const eligibility = await communicationService.checkAutomationEligibility(
        actor,
        String(req.params.id || '')
      );
      res.json(eligibility);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Idempotent Events & Processing Attempts
  router.get('/comm/events', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const events = await communicationService.listEvents(actor, parseLimit(req.query.limit, 100, 300));
      res.json({ events });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.post('/comm/events', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = ingestEventSchema.parse(req.body || {});
      const output = await communicationService.ingestEvent(
        actor,
        {
          eventKey: parsed.event_key,
          direction: parsed.direction,
          source: parsed.source,
          provider: parsed.provider,
          eventType: parsed.event_type,
          payload: parsed.payload,
          maxAttempts: parsed.max_attempts
        },
        getClientIp(req)
      );
      res.status(output.duplicate ? 200 : 201).json(output);
    } catch (err) {
      sendCommError(res, err);
    }
  });

  router.patch('/comm/events/:id/status', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const parsed = updateEventStatusSchema.parse(req.body || {});
      const event = await communicationService.recordEventAttempt(
        actor,
        String(req.params.id || ''),
        {
          status: parsed.status,
          errorMessage: parsed.error_message,
          nextRetryAt: parsed.next_retry_at
        },
        getClientIp(req)
      );
      res.json({ event });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Audit logs
  router.get('/comm/audit-logs', async (req, res) => {
    try {
      const actor = getActorOrThrow(req, deps);
      const logs = await communicationService.listAuditLogs(actor, parseLimit(req.query.limit, 100, 300));
      res.json({ logs });
    } catch (err) {
      sendCommError(res, err);
    }
  });

  // Master-only official Meta module access overview & control
  router.get(
    '/admin/master/comm/official-access',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const actor = resolveVerifiedActor((req as any).user);
        const overview = await communicationService.listOfficialModuleAccess(actor);
        res.json(overview);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.patch(
    '/admin/master/comm/organizations/:organizationId/official-access',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const actor = resolveVerifiedActor((req as any).user);
        const parsed = officialAccessSchema.parse(req.body || {});
        const settings = await communicationService.setOfficialModuleAccess(
          actor,
          String(req.params.organizationId || ''),
          parsed,
          getClientIp(req)
        );
        res.json({ settings });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  // Master-only read-only endpoint returning additive, idempotent SQL migrations for the existing Supabase DB
  router.get(
    '/admin/master/comm/migration-sql',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (_req, res) => {
      try {
        const files = [
          'supabase_communication_migration.sql',
          'supabase_communication_stage4_meta_migration.sql'
        ];
        const parts: string[] = [];
        const includedFiles: string[] = [];

        for (const filename of files) {
          const fullPath = path.join(process.cwd(), filename);
          if (fs.existsSync(fullPath)) {
            parts.push(fs.readFileSync(fullPath, 'utf-8').trim());
            includedFiles.push(filename);
          }
        }

        if (parts.length === 0) {
          throw new CommDomainError(
            404,
            'COMM_MIGRATION_FILES_NOT_FOUND',
            'Arquivos SQL de migração da Central de Comunicação não encontrados no servidor.'
          );
        }

        res.json({
          files: includedFiles,
          sql: parts.join('\n\n-- =============================================================================\n\n')
        });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  // Master-only B2B Commercial Prospecting AI & Lead Queue
  router.get(
    '/admin/master/prospecting/state',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (_req, res) => {
      try {
        const state = await masterProspectingService.getPublicState();
        res.json(state);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.put(
    '/admin/master/prospecting/config',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const parsed = masterProspectingConfigSchema.parse(req.body || {});
        const config = await masterProspectingService.updateConfig(parsed);
        res.json({ config });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.get(
    '/admin/master/prospecting/meta-templates',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (_req, res) => {
      try {
        const result = await masterProspectingService.listMetaTemplatesForProspecting();
        res.json(result);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/ingest-token/rotate',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (_req, res) => {
      try {
        const result = await masterProspectingService.rotateIngestToken();
        res.json(result);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/leads',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const parsed = ingestProspectLeadsSchema.parse(req.body || {});
        const result = await masterProspectingService.ingestLeads(
          parsed.leads,
          parsed.source || 'manual'
        );
        res.status(201).json(result);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.patch(
    '/admin/master/prospecting/leads/:leadId/status',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const parsed = updateProspectLeadStatusSchema.parse(req.body || {});
        const lead = await masterProspectingService.updateLeadStatus(
          String(req.params.leadId || ''),
          parsed.status
        );
        res.json({ lead });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/leads/:leadId/unlock-ai',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const lead = await masterProspectingService.unlockLeadAi(
          String(req.params.leadId || ''),
          getClientIp(req)
        );
        res.json({ lead });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.delete(
    '/admin/master/prospecting/leads/:leadId',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        await masterProspectingService.deleteLead(String(req.params.leadId || ''));
        res.json({ success: true });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/dispatch-next',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const leadId = typeof req.body?.leadId === 'string' ? req.body.leadId : null;
        const bypassCadenceCheck = Boolean(req.body?.bypassCadenceCheck);
        const outcome = await masterProspectingService.dispatchNextOutreach({
          leadId,
          bypassCadenceCheck
        });
        res.json(outcome);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/auto-tick',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (_req, res) => {
      try {
        const outcome = await masterProspectingService.runScheduledOutreachTick();
        res.json(outcome);
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  router.post(
    '/admin/master/prospecting/test-ai',
    commRateLimiter,
    deps.authenticateToken,
    deps.requireMaster,
    async (req, res) => {
      try {
        const parsed = testProspectAiSchema.parse(req.body || {});
        const decision = await masterProspectingService.testSalesAgentSimulation(parsed);
        res.json({ decision });
      } catch (err) {
        sendCommError(res, err);
      }
    }
  );

  return router;
}

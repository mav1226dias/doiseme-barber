import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import nodeCrypto from 'crypto';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import QRCode from 'qrcode';

import {
  supabaseAdmin as supabase,
  isBackendSupabaseConfigured,
  getBackendSupabaseStatus
} from './src/db/supabaseAdmin.js';
import {
  isMachineWebhookPath,
  isPlaceholderValue,
  isStrictStagingOrProductionRuntime,
  sanitizeUrlForLog,
  validateRuntimeConfiguration
} from './src/config/envConfig.js';
import { cloudNicheDb } from './src/db/cloudNicheDb.js';
import { canAssignDeliverySegment, getSegment, isDeliverySegment } from './src/lib/segments.js';
import {
  applyOnboardingPatch,
  computeOnboardingSnapshot,
  mergeSettingsPreservingMetadata,
  resolveReturnDays
} from './src/lib/onboarding.js';
import {
  VIRTUAL_STORE_ENABLED_SHOPS_KEY,
  VIRTUAL_STORE_PUBLIC_ROLLOUT_KEY,
  adjustStoreProductStock,
  canAccessVirtualStorePanel,
  computeStoreDashboardMetrics,
  createStoreOrder,
  deleteStoreCategory,
  deleteStoreOrder,
  deleteStoreProduct,
  filterStoreOrders,
  getPublicStoreSummary,
  getPublicStorefrontPayload,
  getVirtualStoreFromConfig,
  parseVirtualStoreEnabledShops,
  parseVirtualStoreRolloutFlag,
  updateStoreOrderStatus,
  updateVirtualStoreLayout,
  upsertStoreCategory,
  upsertStoreProduct,
  type StoreOrderDateFilter,
  type VirtualStoreOrder,
  type VirtualStoreOrderStatus
} from './src/lib/virtualStore.js';
import { buildDemoVirtualStoreConfig } from './src/lib/virtualStoreDemo.js';
import {
  DIGITAL_MENU_ENABLED_SHOPS_KEY,
  DIGITAL_MENU_PUBLIC_ROLLOUT_KEY,
  canAccessDigitalMenuPanel,
  computeDigitalMenuDashboardMetrics,
  createDigitalMenuOrder,
  deleteDigitalMenuOrder,
  deleteMenuCategory,
  deleteMenuItem,
  filterDigitalMenuOrders,
  getDigitalMenuFromConfig,
  getPublicDigitalMenuPayload,
  getPublicDigitalMenuSummary,
  getPublicTrackedOrderPayload,
  parseDigitalMenuEnabledShops,
  parseDigitalMenuRolloutFlag,
  updateDigitalMenuLayout,
  updateDigitalMenuOrderStatus,
  upsertMenuCategory,
  upsertMenuItem,
  type DigitalMenuDateFilter,
  type DigitalMenuOrder,
  type DigitalMenuOrderStatus
} from './src/lib/digitalMenu.js';
import { buildDemoDigitalMenuConfig, DIGITAL_MENU_DEMO_VERSION } from './src/lib/digitalMenuDemo.js';
import {
  DEFAULT_BEAUTY_NICHE,
  DEFAULT_MUSE_TRAINING_PHONE,
  DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT,
  MAX_SUB_AFFILIATE_COMMISSION_PERCENT,
  MIN_SUB_AFFILIATE_COMMISSION_PERCENT,
  buildAffiliateSlotInstanceName,
  buildMuseLiveReport,
  clampSubAffiliateCommission,
  generateLunaCoachingReply,
  generateLunaInfluencerTurn,
  generateSecureAffiliatePassword,
  getAffiliateEvoConfigKey,
  getAffiliateEvoLogsKey,
  normalizeAffiliateWhatsAppSlot,
  parseAffiliateSlashCommand,
  phonesMatchBr,
  resolvePublicAffiliateOrigin,
  slugifyAffiliateCode,
  validateSubAffiliateCommission,
  type AffiliateCoachingConfig,
  type AffiliateWhatsAppSlot,
  type LunaTrainingNote,
  type MuseReportSnapshot,
  type ProposedSubAffiliateData,
  type SubAffiliateLinkRecord
} from './src/modules/affiliates/museAffiliateService.js';
import {
  isValidShowcaseSegment,
  seedShowcaseCommunicationHub,
  seedShowcaseNicheOperationalData
} from './src/lib/showcaseProfileSeed.js';
import { createCommunicationRouter } from './src/modules/communication/routes.js';
import {
  communicationService,
  INACTIVE_DISPATCH_INTERVAL_MS,
  INACTIVE_PREPROGRAMMED_TEMPLATES,
  buildInactiveClientBookingMessage,
  normalizeInactiveWhatsAppConfig
} from './src/modules/communication/core/communicationService.js';
import { masterProspectingService } from './src/modules/communication/core/masterProspectingService.js';
import {
  EVOLUTION_KEEPALIVE_DEFAULT_COOLDOWN_MS,
  EVOLUTION_KEEPALIVE_INTERVAL_MS,
  createEvolutionKeepaliveRunner
} from './src/services/evolutionKeepaliveService.js';
import {
  resolvePublicWebhookBaseUrl,
  setRuntimePlatformEvolutionConfig
} from './src/modules/communication/adapters/evolutionAdapter.js';
import {
  AffiliateCodeSchema,
  AffiliateLoginSchema,
  AffiliateProfileUpdateSchema,
  ApplyAffiliateCouponSchema,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_UPLOAD_BYTES,
  BillingCheckoutSchema,
  BillingLinkIntentSchema,
  CreateAffiliateSchema,
  CreateExpenseSchema,
  CreatePackageSchema,
  CreatePublicAppointmentSchema,
  CreatePublicSlugAppointmentSchema,
  CreateServiceSchema,
  LoginSchema,
  PackageSearchSchema,
  RegisterSchema,
  UpdateAffiliateSchema,
  UpdateServiceSchema,
  detectImageMagicType,
  sanitizePlainText,
  sanitizeSafeUrl,
  validatePasswordStrength
} from './src/lib/validation.js';
import { maskEmailForLog } from './src/lib/opaqueIds.js';
import {
  DEFAULT_WHATSAPP_TEMPLATES,
  buildInstanceName,
  formatBrDate,
  normalizeWhatsAppNumber,
  renderWhatsAppTemplate,
  resolveEvolutionConfig,
  resolveCronSecret,
  testEvolutionServer,
  connectEvolutionInstance,
  getEvolutionConnectionState,
  logoutEvolutionInstance,
  sendEvolutionTextMessage,
  fetchEvolutionChats,
  fetchEvolutionChatMessages
} from './src/services/evolutionService.js';
import {
  generateProspectSalesTurn,
  hasServerGeminiApiKey,
  mapGeminiSdkError
} from './src/modules/communication/core/masterProspectingAi.js';

const IS_PRODUCTION = isStrictStagingOrProductionRuntime();

const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

const startupEnvReport = validateRuntimeConfiguration(process.env);
if (!startupEnvReport.ok) {
  const issueSummary = startupEnvReport.issues
    .map((item) => `${item.variable} [${item.code}]`)
    .join(', ');
  const prefix = startupEnvReport.isStrictRuntime ? '[ENV_CONFIG_ERROR]' : '[ENV_CONFIG_WARN]';
  const logger = startupEnvReport.isStrictRuntime ? console.error : console.warn;
  logger(
    `${prefix} Configuração de ambiente incompleta (${startupEnvReport.runtimeLabel}): ${issueSummary}`
  );
}

function resolveJwtSecret(): { secret: string; configuredInEnv: boolean } {
  const rawSecret = process.env.JWT_SECRET?.trim() || '';
  const envSecret = rawSecret.replace(/^["'](.+)["']$/, '$1').trim();
  const minLength = IS_PRODUCTION ? 32 : 16;
  if (envSecret && envSecret.length >= minLength && !isPlaceholderValue(envSecret)) {
    return { secret: envSecret, configuredInEnv: true };
  }

  if (IS_PRODUCTION) {
    console.error(
      '[SECURITY_CRITICAL] JWT_SECRET ausente, placeholder ou abaixo do padrão mínimo de segurança em staging/produção! Configure JWT_SECRET nas variáveis de ambiente imediatamente.'
    );
    // Ephemeral CSPRNG secret — never uses a static predictable string in source code
    return { secret: nodeCrypto.randomBytes(48).toString('hex'), configuredInEnv: false };
  }

  // Local dev fallback: persist an ephemeral CSPRNG key in /tmp so restarts don't invalidate active dev sessions
  const devSecretFile = '/tmp/.doiseme-dev-jwt-secret';
  try {
    if (fs.existsSync(devSecretFile)) {
      const existing = fs.readFileSync(devSecretFile, 'utf8').trim();
      if (existing.length >= 32) {
        return { secret: existing, configuredInEnv: false };
      }
    }
    const generated = nodeCrypto.randomBytes(48).toString('hex');
    fs.writeFileSync(devSecretFile, generated, { mode: 0o600 });
    console.warn('[SECURITY] JWT_SECRET ausente em dev. Chave aleatória temporária gerada em /tmp.');
    return { secret: generated, configuredInEnv: false };
  } catch {
    return { secret: nodeCrypto.randomBytes(48).toString('hex'), configuredInEnv: false };
  }
}

const { secret: JWT_SECRET, configuredInEnv: hasJwtSecretEnv } = resolveJwtSecret();

const SESSION_COOKIE_NAME = 'doiseme_session';
const AUTHORIZED_MASTER_EMAILS = [
  'marcusdoiseme@doiseme.com',
  'marcusdias2014mv@gmail.com',
  'admin@doiseme.com'
];

const app = express();
app.set('trust proxy', 1);

const uploadsBaseDir = isVercel
  ? path.join('/tmp', 'doiseme-data', 'uploads')
  : path.join(process.cwd(), 'data', 'uploads');

let startupSyncPromise: Promise<void> | null = null;

export async function ensureStartupSync() {
  if (startupSyncPromise) return startupSyncPromise;
  startupSyncPromise = (async () => {
    const supabaseStatus = getBackendSupabaseStatus(process.env);
    if (!supabaseStatus.configured) {
      const details = [
        supabaseStatus.missing.length > 0 ? `ausentes: ${supabaseStatus.missing.join(', ')}` : '',
        supabaseStatus.issues.length > 0 ? `inválidas: ${supabaseStatus.issues.join('; ')}` : ''
      ]
        .filter(Boolean)
        .join(' | ');
      console.warn(
        `[DB_INIT_CHECK] Sincronização inicial ignorada: Supabase administrativo não configurado (${details || 'configuração incompleta'}).`
      );
      return;
    }

    try {
      const { data: test, error: testError } = await supabase
        .from('barbershops')
        .select('id, name')
        .limit(1);

      if (testError) {
        console.warn('[DB_INIT_CHECK] Initial check note:', testError.message);
      } else {
        console.log('[DB_INIT_CHECK] Supabase connected successfully. Found shop:', test?.[0]?.name || 'none');
      }
    } catch (err: any) {
      console.warn('[DB_INIT_CHECK] Note during startup check:', err.message);
    }

    try {
      console.log('[STARTUP] Ensuring root shop & syncing Master users...');
      const { data: rootShop } = await supabase
        .from('barbershops')
        .select('id')
        .eq('id', 'shop-1')
        .maybeSingle();

      if (!rootShop) {
        const { error: rootShopErr } = await supabase.from('barbershops').insert({
          id: 'shop-1',
          name: 'Doiseme System',
          slug: 'doiseme',
          segment: 'barbershop',
          is_blocked: false
        });
        if (rootShopErr) {
          console.warn('[STARTUP] Could not create root shop-1:', rootShopErr.message);
        } else {
          console.log('[STARTUP] Root shop-1 created.');
        }
      }

      const masterBootstrapPass = process.env.MASTER_BOOTSTRAP_PASSWORD?.trim();
      const masterUsers = [
        { email: 'marcusdoiseme@doiseme.com', name: 'Marcus Doiseme' },
        { email: 'admin@doiseme.com', name: 'Admin Doiseme' },
        { email: 'marcusdias2014mv@gmail.com', name: 'Marcus Dias' }
      ];

      for (const u of masterUsers) {
        const { data: existingUser, error: checkErr } = await supabase
          .from('users')
          .select('id')
          .ilike('email', u.email)
          .maybeSingle();

        if (checkErr) {
          if (checkErr.message?.includes('fetch failed') || (checkErr as any).message?.includes('ENOTFOUND')) {
            console.error('\n[CRITICAL ERROR] 🚨 SUPABASE PROJECT PAUSED OR UNREACHABLE 🚨');
            console.error('The application cannot connect to Supabase (ENOTFOUND).');
            console.error('This usually happens when your Supabase Free Tier project is paused due to inactivity.');
            console.error('Please log in to your Supabase dashboard and restore your project.');
            break;
          }
          console.error(`[STARTUP] Error checking master user ${u.email}:`, checkErr);
          continue;
        }

        if (existingUser) {
          const { error } = await supabase.from('users').update({ role: 'master' }).eq('id', existingUser.id);
          if (!error) console.log(`[STARTUP] Verified master role for ${u.email}.`);
        } else if (masterBootstrapPass || !IS_PRODUCTION) {
          const initialPass = masterBootstrapPass || nodeCrypto.randomBytes(18).toString('base64url');
          console.log(`[STARTUP] Bootstrapping master user: ${u.email}`);
          const passwordHash = await bcrypt.hash(initialPass, 12);
          const { error } = await supabase.from('users').insert({
            id: crypto.randomUUID(),
            barbershop_id: 'shop-1',
            name: u.name,
            email: u.email,
            password_hash: passwordHash,
            role: 'master'
          });
          if (error) console.error(`[STARTUP] Failed to create ${u.email}:`, error);
        }
      }

      // Seed initial Mercado Pago App Payment Link if mp_payment_links not yet saved
      try {
        const existingLinksRaw = await cloudNicheDb.getPlatformSetting('mp_payment_links');
        if (!existingLinksRaw) {
          await cloudNicheDb.setPlatformSetting(
            'mp_payment_links',
            JSON.stringify({ essencial: 'https://mpago.la/2GNFS1S' })
          );
          console.log('[STARTUP] Seeded default Essencial Mercado Pago link.');
        }
      } catch (linkSeedErr) {
        console.warn('[STARTUP_MP_LINK_SEED_WARN]', linkSeedErr);
      }

      // Sync Master-panel Evolution API credentials (Supabase platform_settings) into the Communication Hub adapter
      // so the WhatsApp booking bot always uses the same active VPS configured in the Master panel.
      try {
        const resolvedEvo = await resolveEvolutionConfig();
        setRuntimePlatformEvolutionConfig(
          resolvedEvo.source === 'database'
            ? { apiUrl: resolvedEvo.apiUrl, apiKey: resolvedEvo.apiKey }
            : null
        );
      } catch (evoSyncErr) {
        console.warn('[STARTUP_EVO_CRED_SYNC_WARN]', evoSyncErr);
      }
    } catch (e: any) {
      if (e?.message?.includes('fetch failed') || e?.message?.includes('ENOTFOUND')) {
        console.error('\n[CRITICAL ERROR] 🚨 SUPABASE PROJECT PAUSED OR UNREACHABLE 🚨');
        console.error('The application cannot connect to Supabase (ENOTFOUND).');
        console.error(`Host configurado: ${sanitizeUrlForLog(process.env.SUPABASE_URL)}\n`);
      } else {
        console.error('[STARTUP_SYNC_FAILED]', e?.code || e?.message || 'Erro na sincronização inicial');
      }
    }
  })();
  return startupSyncPromise;
}

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  const getClientIp = (req: any): string => {
    const xff = req.headers?.['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  };

  const recordSecurityEvent = (
    req: any,
    params: {
      eventType: string;
      severity: 'low' | 'medium' | 'high' | 'critical';
      details?: string;
      userEmail?: string;
    }
  ) => {
    const ip = getClientIp(req);
    const email = params.userEmail || req.user?.email || null;
    if (params.severity === 'high' || params.severity === 'critical') {
      console.warn(
        `[SECURITY_AUDIT:${params.severity.toUpperCase()}] ${params.eventType} | ip=${ip} | ${req.method} ${req.originalUrl || req.path}${email ? ` | user=${email}` : ''}${params.details ? ` | ${params.details}` : ''}`
      );
    }
    void cloudNicheDb.createSecurityLog({
      id: crypto.randomUUID(),
      event_type: params.eventType,
      severity: params.severity,
      ip,
      method: req.method,
      path: String(req.originalUrl || req.path || '').slice(0, 200),
      user_id: req.user?.id ? String(req.user.id) : null,
      user_email: email ? String(email).slice(0, 150) : null,
      barbershop_id: req.user?.barbershopId ? String(req.user.barbershopId) : null,
      details: params.details ? String(params.details).slice(0, 500) : null
    });
  };

  const safeErrorResponse = (err: any, fallbackMessage: string) => {
    if (IS_PRODUCTION) {
      return { error: fallbackMessage };
    }
    return {
      error: fallbackMessage,
      ...(err?.message ? { details: err.message } : {})
    };
  };

  // Origin Allowlist for CORS & CSRF
  const buildStaticAllowedOrigins = (): Set<string> => {
    const set = new Set<string>();
    const addUrlOrigin = (raw?: string) => {
      if (!raw) return;
      const trimmed = raw.trim().replace(/^["']|["']$/g, '');
      if (!trimmed || trimmed === 'MY_APP_URL') return;
      try {
        set.add(new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`).origin);
      } catch {
        // ignore invalid URL
      }
    };
    addUrlOrigin(process.env.APP_URL);
    addUrlOrigin(process.env.VERCEL_URL);
    addUrlOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
    if (process.env.TRUSTED_ORIGINS) {
      process.env.TRUSTED_ORIGINS.split(',').forEach((item) => addUrlOrigin(item));
    }
    if (!IS_PRODUCTION) {
      set.add('http://localhost:3000');
      set.add('http://127.0.0.1:3000');
      set.add(`http://localhost:${PORT}`);
    }
    return set;
  };

  const staticAllowedOrigins = buildStaticAllowedOrigins();

  const isAllowedOrigin = (originHeader: string | undefined, req?: any): boolean => {
    if (!originHeader) return true; // Non-browser / same-origin tool / webhook calls without Origin
    try {
      const parsed = new URL(originHeader);
      if (staticAllowedOrigins.has(parsed.origin)) return true;

      // Match same host dynamically
      const reqHost = req?.get?.('host');
      if (reqHost && parsed.host === reqHost) return true;

      // Allow Google AI Studio preview frames & Vercel deployment previews over HTTPS
      if (parsed.protocol === 'https:') {
        if (
          parsed.hostname === 'aistudio.google.com' ||
          parsed.hostname.endsWith('.run.app') ||
          parsed.hostname.endsWith('.vercel.app')
        ) {
          return true;
        }
      }
      if (!IS_PRODUCTION && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const parseCookies = (cookieHeader?: string): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader || typeof cookieHeader !== 'string') return out;
    cookieHeader.split(';').forEach((part) => {
      const idx = part.indexOf('=');
      if (idx <= 0) return;
      const key = part.slice(0, idx).trim();
      const val = part.slice(idx + 1).trim();
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    });
    return out;
  };

  const isSecureRequest = (req: any): boolean => {
    const proto = String(req.headers?.['x-forwarded-proto'] || req.protocol || '').split(',')[0].trim().toLowerCase();
    return req.secure || proto === 'https';
  };

  const setSessionCookie = (res: any, req: any, token: string, maxAgeMs = 7 * 24 * 60 * 60 * 1000) => {
    const secure = isSecureRequest(req) || IS_PRODUCTION;
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/api',
      maxAge: maxAgeMs
    });
  };

  const clearSessionCookie = (res: any, req: any) => {
    const secure = isSecureRequest(req) || IS_PRODUCTION;
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure,
      sameSite: secure ? 'none' : 'lax',
      path: '/api'
    });
  };

  app.disable('x-powered-by');

  // 1. Block direct HTTP exposure of sensitive files (.env, SQLite DBs, SQL scripts, source files)
  app.use((req, res, next) => {
    const p = (req.path || '').toLowerCase();
    if (
      /(\/\.env|\/\.git|\.db($|-)|\.sql$|^\/data(\/|$)|\/package(-lock)?\.json$|\/tsconfig\.json$|\/server\.ts$|\/vercel\.json$)/i.test(
        p
      )
    ) {
      recordSecurityEvent(req, {
        eventType: 'EXPOSED_FILE_PROBE',
        severity: 'high',
        details: `Tentativa de acesso direto a arquivo protegido: ${req.path}`
      });
      return res.status(404).json({ error: 'Recurso não encontrado' });
    }
    next();
  });

  // 2. Enforce HTTPS in production behind reverse proxy (Vercel / Cloud Run / Nginx)
  app.use((req, res, next) => {
    if (!IS_PRODUCTION || process.env.ALLOW_INSECURE_HTTP === 'true') {
      return next();
    }
    const host = String(req.get('host') || '');
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      return next();
    }
    const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    if (xfProto === 'http') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        return res.redirect(301, `https://${host}${req.originalUrl}`);
      }
      return res.status(403).json({ error: 'HTTPS é obrigatório em produção.' });
    }
    next();
  });

  // 3. Comprehensive Security Headers (Helmet + strict CSP + HSTS + Referrer + Permissions-Policy)
  // Em desenvolvimento (!IS_PRODUCTION), Nginx do Preview gerencia frame-ancestors sem conflito de CSP/COOP/HSTS duplo.
  app.use(
    helmet({
      contentSecurityPolicy: IS_PRODUCTION
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", "'unsafe-inline'"],
              styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
              fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
              imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
              connectSrc: [
                "'self'",
                'https://*.supabase.co',
                'wss://*.supabase.co',
                'https://api.mercadopago.com'
              ],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
              frameAncestors: [
                "'self'",
                'https://aistudio.google.com',
                'https://*.google.com',
                'https://*.googleusercontent.com',
                'https://*.run.app'
              ],
              upgradeInsecureRequests: []
            }
          }
        : false,
      strictTransportSecurity: IS_PRODUCTION
        ? {
            maxAge: 31536000,
            includeSubDomains: true,
            preload: true
          }
        : false,
      crossOriginOpenerPolicy: IS_PRODUCTION ? { policy: 'same-origin' } : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: false // Managed strictly via CSP frame-ancestors so AI Studio iframe remains functional
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
    next();
  });

  // 4. Restricted CORS Middleware
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin, req)) {
      recordSecurityEvent(req, {
        eventType: 'CORS_BLOCKED',
        severity: 'medium',
        details: `Origem CORS não autorizada: ${origin}`
      });
      return res.status(403).json({ error: 'Origem não permitida pela política de CORS.' });
    }
    next();
  });

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      if (!origin || isAllowedOrigin(origin, req)) {
        callback(null, {
          origin: origin || true,
          credentials: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Requested-With']
        });
      } else {
        callback(new Error('Origin not allowed by CORS'));
      }
    })
  );

  // Route-scoped larger JSON payload parser ONLY for image upload endpoint
  app.use('/api/admin/upload', express.json({ limit: '10mb' }));
  // Tight default payload limits elsewhere (capture exact rawBody ONLY for Meta webhook HMAC verification)
  app.use(
    express.json({
      limit: '2mb',
      verify: (req: any, _res, buf) => {
        const rawTarget =
          typeof req.originalUrl === 'string' && req.originalUrl
            ? req.originalUrl
            : typeof req.url === 'string'
              ? req.url
              : '';
        if (rawTarget) {
          const pathname = rawTarget.split('?')[0];
          if (pathname === '/api/comm/webhooks/meta' || pathname === '/api/comm/webhooks/meta/') {
            if (buf.byteLength > 512 * 1024) {
              const err: any = new Error('Payload do webhook Meta excede o limite máximo permitido.');
              err.status = 413;
              err.statusCode = 413;
              err.type = 'entity.too.large';
              throw err;
            }
            req.rawBody = Buffer.from(buf);
          }
        }
      }
    })
  );
  app.use(express.urlencoded({ limit: '2mb', extended: true }));

  // Handle body-parser errors on /api routes cleanly as JSON (prevents Express default HTML stack leakage)
  app.use((err: any, req: any, res: any, next: any) => {
    if (!err || typeof req.originalUrl !== 'string' || !req.originalUrl.startsWith('/api')) {
      return next(err);
    }
    if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
      return res.status(413).json({
        error: 'Payload excede o limite máximo permitido.',
        code: 'COMM_WEBHOOK_PAYLOAD_TOO_LARGE'
      });
    }
    if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err)) {
      return res.status(400).json({
        error: 'JSON inválido no corpo da requisição.',
        code: 'COMM_WEBHOOK_INVALID_PAYLOAD'
      });
    }
    return next(err);
  });

  app.use(
    '/uploads',
    express.static(uploadsBaseDir, {
      maxAge: '1d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    })
  );

  // API Routes
  const api = express.Router();

  // Global Rate Limiter for browser/client /api routes (machine-to-machine webhooks use dedicated limiters)
  // NOTE: Uses express-rate-limit default MemoryStore (per-instance, non-distributed in serverless/multi-instance).
  const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    skip: (req) => isMachineWebhookPath(req.path),
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_GLOBAL',
        severity: 'medium',
        details: 'Limite global de requisições excedido'
      });
      res.status(429).json({ error: 'Muitas requisições deste endereço IP. Aguarde alguns minutos.' });
    }
  });
  api.use(globalApiLimiter);

  const mercadoPagoWebhookLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_WEBHOOK_MP',
        severity: 'medium',
        details: 'Limite de requisições do webhook Mercado Pago excedido'
      });
      res.status(429).json({ error: 'Limite de eventos do webhook excedido.' });
    }
  });

  const keepaliveCronLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_KEEPALIVE_CRON',
        severity: 'medium',
        details: 'Limite de requisições na rota de keepalive excedido'
      });
      res.status(429).json({ error: 'Muitas requisições na rotina de keepalive.' });
    }
  });

  // CSRF Protection on state-changing API routes
  api.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      return next();
    }
    // Machine-to-machine webhooks / cron use their own signature / secret validation
    if (
      req.path === '/webhooks/mercadopago' ||
      req.path === '/comm/webhooks/meta' ||
      req.path === '/comm/webhooks/meta/' ||
      req.path.startsWith('/comm/webhooks/evolution/') ||
      req.path.startsWith('/cron/')
    ) {
      return next();
    }

    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const authHeader = req.headers.authorization;
    const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
    const cookies = parseCookies(req.headers.cookie);
    const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);

    if (origin && !isAllowedOrigin(origin, req)) {
      recordSecurityEvent(req, {
        eventType: 'CSRF_BLOCKED',
        severity: 'high',
        details: `Origin inválido em mutação: ${origin}`
      });
      return res.status(403).json({ error: 'Requisição bloqueada pela proteção CSRF.' });
    }

    if (!origin && referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!isAllowedOrigin(refOrigin, req)) {
          recordSecurityEvent(req, {
            eventType: 'CSRF_BLOCKED',
            severity: 'high',
            details: `Referer inválido em mutação: ${refOrigin}`
          });
          return res.status(403).json({ error: 'Origem da requisição não autorizada (CSRF).' });
        }
      } catch {
        return res.status(403).json({ error: 'Cabeçalho Referer inválido.' });
      }
    }

    // If authenticating exclusively via HttpOnly cookie without Bearer token, require valid Origin/Referer or custom X-Requested-With header
    if (hasSessionCookie && !hasBearer) {
      const hasCustomHeader = Boolean(req.headers['x-requested-with'] || req.headers['x-csrf-token']);
      if (!origin && !referer && !hasCustomHeader) {
        recordSecurityEvent(req, {
          eventType: 'CSRF_MISSING_PROOF',
          severity: 'high',
          details: 'Mutação com cookie de sessão sem Origin/Referer ou cabeçalho customizado'
        });
        return res.status(403).json({ error: 'Validação CSRF necessária para esta operação.' });
      }
    }

    next();
  });

  if (!IS_PRODUCTION) {
    api.use((req, _res, next) => {
      console.log(`[API_REQ] ${req.method} ${req.path}`);
      next();
    });
  }
  const DEFAULT_SETTINGS = {
    monday: { isClosed: true, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    tuesday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    wednesday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    thursday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    friday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    saturday: { isClosed: false, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' },
    sunday: { isClosed: true, open: '09:00', close: '18:00', hasLunchBreak: false, lunchOpen: '12:00', lunchClose: '13:00' }
  };

  const getRawShopConfig = async (shopId: string): Promise<Record<string, any>> => {
    try {
      const { data, error } = await supabase
        .from('shop_settings')
        .select('config')
        .eq('barbershop_id', shopId)
        .maybeSingle();

      if (error || !data || !data.config) return {};
      if (typeof data.config === 'string') {
        try {
          const parsed = JSON.parse(data.config);
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
          return {};
        }
      }
      return typeof data.config === 'object' ? { ...data.config } : {};
    } catch (e) {
      console.error('Error fetching raw shop config:', e);
      return {};
    }
  };

  const saveRawShopConfig = async (shopId: string, nextConfig: Record<string, any>): Promise<void> => {
    const serialized = JSON.stringify(nextConfig);
    const now = new Date().toISOString();

    const { data: existingRow, error: lookupErr } = await supabase
      .from('shop_settings')
      .select('id')
      .eq('barbershop_id', shopId)
      .maybeSingle();

    if (lookupErr) throw lookupErr;

    if (existingRow?.id) {
      const { error: updateErr } = await supabase
        .from('shop_settings')
        .update({ config: serialized, updated_at: now })
        .eq('barbershop_id', shopId);
      if (updateErr) throw updateErr;
      return;
    }

    const { error: insertErr } = await supabase
      .from('shop_settings')
      .insert({
        id: crypto.randomUUID(),
        barbershop_id: shopId,
        config: serialized,
        updated_at: now
      });
    if (insertErr) throw insertErr;
  };

  const mergeOrdersById = <T extends { id: string; createdAt?: string; updatedAt?: string }>(
    primary: T[],
    legacy: T[]
  ): T[] => {
    const byId = new Map<string, T>();
    for (const item of legacy) {
      if (item?.id) byId.set(item.id, item);
    }
    for (const item of primary) {
      if (!item?.id) continue;
      const prev = byId.get(item.id);
      if (!prev) {
        byId.set(item.id, item);
        continue;
      }
      const prevTs = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
      const currTs = Date.parse(item.updatedAt || item.createdAt || '') || 0;
      if (currTs >= prevTs) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values()).sort((a, b) => {
      const tsA = Date.parse(a.createdAt || '') || 0;
      const tsB = Date.parse(b.createdAt || '') || 0;
      return tsB - tsA;
    });
  };

  const computeNextOrderSeq = (
    orders: Array<{ orderNumber?: string }>,
    prefix: string,
    currentSeq: number
  ): number => {
    let maxSeq = Math.max(1000, Math.floor(Number(currentSeq) || 1001) - 1);
    const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
    for (const o of orders) {
      const match = String(o?.orderNumber || '').trim().match(regex);
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }
    return Math.max(1001, maxSeq + 1);
  };

  const hydrateRawConfigWithMenuOrders = async (
    shopId: string,
    rawConfig: Record<string, any>,
    shop: any
  ): Promise<{ hydratedConfig: Record<string, any>; mergedOrders: DigitalMenuOrder[] }> => {
    const currentMenu = getDigitalMenuFromConfig(rawConfig, shop);
    let tableOrders: DigitalMenuOrder[] = [];
    try {
      tableOrders = await cloudNicheDb.getDigitalMenuOrdersByShop(shopId);
    } catch (err: any) {
      console.warn('[MENU_ORDERS_READ_WARN]', err?.message || err);
    }
    const mergedOrders = mergeOrdersById(tableOrders, currentMenu.orders);
    const nextOrderSeq = computeNextOrderSeq(mergedOrders, 'CD', currentMenu.nextOrderSeq);
    const hydratedConfig: Record<string, any> = {
      ...DEFAULT_SETTINGS,
      ...rawConfig,
      _digitalMenu: {
        ...currentMenu,
        orders: mergedOrders,
        nextOrderSeq
      }
    };
    return { hydratedConfig, mergedOrders };
  };

  const hydrateRawConfigWithStoreOrders = async (
    shopId: string,
    rawConfig: Record<string, any>,
    shop: any
  ): Promise<{ hydratedConfig: Record<string, any>; mergedOrders: VirtualStoreOrder[] }> => {
    const currentStore = getVirtualStoreFromConfig(rawConfig, shop);
    let tableOrders: VirtualStoreOrder[] = [];
    try {
      tableOrders = await cloudNicheDb.getVirtualStoreOrdersByShop(shopId);
    } catch (err: any) {
      console.warn('[STORE_ORDERS_READ_WARN]', err?.message || err);
    }
    const mergedOrders = mergeOrdersById(tableOrders, currentStore.orders);
    const nextOrderSeq = computeNextOrderSeq(mergedOrders, 'LJ', currentStore.nextOrderSeq);
    const hydratedConfig: Record<string, any> = {
      ...DEFAULT_SETTINGS,
      ...rawConfig,
      _virtualStore: {
        ...currentStore,
        orders: mergedOrders,
        nextOrderSeq
      }
    };
    return { hydratedConfig, mergedOrders };
  };

  const getShopSettings = async (shopId: string) => {
    try {
      const config = await getRawShopConfig(shopId);
      const merged: any = {};
      Object.keys(DEFAULT_SETTINGS).forEach(day => {
        merged[day] = {
          ...(DEFAULT_SETTINGS as any)[day],
          ...((config as any)[day] || {})
        };
      });
      return merged;
    } catch (e) {
      console.error("Error fetching settings:", e);
      return DEFAULT_SETTINGS;
    }
  };

  // SEO Text endpoints
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain');
    res.send("User-agent: *\nAllow: /\nSitemap: https://doiseme-barber.onrender.com/sitemap.xml");
  });

  app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://doiseme-barber.onrender.com/</loc>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
  });

  // Rate limiters for authentication, public booking, billing, reset, and file uploads
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_LOGIN',
        severity: 'high',
        details: `Bloqueio temporário de força bruta no login`,
        userEmail: req.body?.email ? String(req.body.email).trim().toLowerCase() : undefined
      });
      res.status(429).json({ error: 'Muitas tentativas de login. Tente novamente mais tarde.' });
    }
  });

  const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 8,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_REGISTER',
        severity: 'medium',
        details: 'Excesso de tentativas de cadastro'
      });
      res.status(429).json({ error: 'Muitas tentativas de cadastro. Aguarde alguns minutos e tente novamente.' });
    }
  });

  const resetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_PASSWORD_RESET',
        severity: 'high',
        details: 'Excesso de requisições de redefinição/troca de senha'
      });
      res.status(429).json({ error: 'Muitas tentativas de redefinição de senha. Aguarde antes de tentar novamente.' });
    }
  });

  const bookingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_BOOKING',
        severity: 'medium',
        details: 'Excesso de criação de agendamentos públicos'
      });
      res.status(429).json({ error: 'Muitos agendamentos em sequência. Aguarde alguns minutos.' });
    }
  });

  const trackingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 180,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_TRACKING',
        severity: 'low',
        details: 'Excesso de consultas de acompanhamento de pedido'
      });
      res.status(429).json({ error: 'Muitas consultas de acompanhamento em sequência. Aguarde alguns instantes.' });
    }
  });

  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_UPLOAD',
        severity: 'medium',
        details: 'Excesso de uploads'
      });
      res.status(429).json({ error: 'Muitos uploads em um curto intervalo. Aguarde alguns minutos.' });
    }
  });

  const billingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    handler: (req, res) => {
      recordSecurityEvent(req, {
        eventType: 'RATE_LIMIT_BILLING',
        severity: 'medium',
        details: 'Excesso de requisições de pagamento'
      });
      res.status(429).json({ error: 'Muitas solicitações de pagamento. Aguarde um instante.' });
    }
  });

  const affiliateClickLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    validate: false,
    message: { ok: false, error: 'Muitas requisições.' }
  });

  const RESERVED_SLUGS = new Set([
    'admin', 'api', 'login', 'cadastro', 'register', 'signup',
    'recuperar-senha', 'redefinir-senha', 'master', 'b', 'doiseme',
    'suporte', 'app', 'www', 'public', 'health', 'seed'
  ]);

  const hashResetToken = (rawToken: string) =>
    nodeCrypto.createHash('sha256').update(rawToken).digest('hex');

  const getAppBaseUrl = (req: any) => {
    const envUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    if (envUrl && envUrl !== 'MY_APP_URL') return envUrl;
    const origin = req.headers?.origin?.trim().replace(/\/+$/, '');
    if (origin) return origin;
    const host = req.get('host');
    if (host) return `${req.protocol}://${host}`;
    if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
    }
    if (process.env.VERCEL_URL) {
      return `https://${process.env.VERCEL_URL}`;
    }
    return 'http://localhost:3000';
  };

  const maskEmail = (email: string) => {
    const [local, domain] = email.split('@');
    if (!local || !domain) return email;
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
  };

  const normalizeSupportWhatsapp = (raw?: string | null): string => {
    if (!raw) return '';
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10 || digits.length === 11) {
      return `55${digits}`;
    }
    return digits;
  };

  // Auth Middleware (Bearer token or HttpOnly session cookie + live DB user/role verification)
  const authenticateToken = async (req: any, res: any, next: any) => {
    try {
      const authHeader = req.headers['authorization'];
      const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
      const cookies = parseCookies(req.headers.cookie);
      const token = bearerToken || cookies[SESSION_COOKIE_NAME] || null;

      if (!token || token === 'null' || token === 'undefined') {
        return res.status(401).json({ error: 'Sessão inválida ou expirada. Por favor, faça login novamente.' });
      }

      const decoded: any = await new Promise((resolve, reject) => {
        jwt.verify(token, JWT_SECRET, (err: any, payload: any) => {
          if (err) reject(err);
          else resolve(payload);
        });
      });

      if (decoded?.typ === 'affiliate' || decoded?.role === 'affiliate') {
        recordSecurityEvent(req, {
          eventType: 'CROSS_ROLE_TOKEN_REJECTED',
          severity: 'high',
          details: 'Token de afiliado rejeitado em rota administrativa',
          userEmail: decoded?.email
        });
        return res.status(403).json({ error: 'Token de parceiro não tem acesso ao painel de estabelecimentos.' });
      }

      // Live DB verification so deleted/demoted/password-reset users cannot continue using stale tokens
      if (decoded?.id) {
        const { data: liveUser, error: liveUserErr } = await supabase
          .from('users')
          .select('*')
          .eq('id', decoded.id)
          .maybeSingle();

        if (!liveUserErr) {
          if (!liveUser) {
            recordSecurityEvent(req, {
              eventType: 'REVOKED_USER_TOKEN',
              severity: 'high',
              details: `Token usado para usuário removido (id=${decoded.id})`,
              userEmail: decoded.email
            });
            return res.status(401).json({ error: 'Conta não encontrada. Faça login novamente.' });
          }

          if (!decoded.isImpersonating && decoded.role !== liveUser.role) {
            recordSecurityEvent(req, {
              eventType: 'ROLE_MISMATCH_TOKEN',
              severity: 'critical',
              details: `Role no token (${decoded.role}) difere do banco (${liveUser.role})`,
              userEmail: liveUser.email
            });
            return res.status(403).json({ error: 'Permissões alteradas. Faça login novamente.' });
          }

          if (liveUser.role === 'master') {
            const liveEmail = String(liveUser.email || '').toLowerCase();
            if (!AUTHORIZED_MASTER_EMAILS.includes(liveEmail)) {
              recordSecurityEvent(req, {
                eventType: 'UNAUTHORIZED_MASTER_ROLE',
                severity: 'critical',
                details: `Conta com role master não autorizada na lista mestra`,
                userEmail: liveEmail
              });
              return res.status(403).json({ error: 'Acesso não autorizado.' });
            }
          }

          // Invalidate tokens issued strictly before last password change (5s clock-skew tolerance)
          if (liveUser.updated_at && decoded.iat) {
            const updatedMs = new Date(liveUser.updated_at).getTime();
            const issuedMs = Number(decoded.iat) * 1000;
            if (!Number.isNaN(updatedMs) && updatedMs - issuedMs > 5000) {
              recordSecurityEvent(req, {
                eventType: 'STALE_PASSWORD_TOKEN',
                severity: 'medium',
                details: 'Token emitido antes da última alteração de senha rejeitado',
                userEmail: liveUser.email
              });
              return res.status(401).json({ error: 'Sessão expirada após alteração de senha. Faça login novamente.' });
            }
          }
        }
      }

      req.user = decoded;

      // Enforce shop block / subscription expiry for non-master users
      if (decoded.role !== 'master' && decoded.barbershopId) {
        const { data: shop } = await supabase
          .from('barbershops')
          .select('is_blocked, expires_at')
          .eq('id', decoded.barbershopId)
          .maybeSingle();

        if (shop) {
          if (shop.is_blocked) {
            return res.status(403).json({ error: 'Sua conta está bloqueada pelo administrador.' });
          }
          if (shop.expires_at && new Date(shop.expires_at) < new Date()) {
            const pathAllowedWhenExpired =
              req.path === '/admin/shop-info' ||
              req.path.startsWith('/admin/billing') ||
              req.path === '/public/support-contact';
            if (!pathAllowedWhenExpired) {
              return res.status(403).json({
                error: 'Seu período de teste ou assinatura expirou.',
                subscriptionExpired: true
              });
            }
            req.subscriptionExpired = true;
          }
        }
      }

      next();
    } catch (err: any) {
      recordSecurityEvent(req, {
        eventType: 'JWT_INVALID',
        severity: 'low',
        details: err?.message || 'Token JWT inválido ou expirado'
      });
      return res.status(401).json({ error: 'Token inválido ou expirado' });
    }
  };

  // Super Admin Check Middleware
  const requireMaster = (req: any, res: any, next: any) => {
    const userEmail = req.user?.email?.toLowerCase();
    const isAuthorized = Boolean(userEmail && AUTHORIZED_MASTER_EMAILS.includes(userEmail));
    const isMasterRole = req.user?.role === 'master';

    if (isMasterRole && isAuthorized) {
      next();
    } else {
      recordSecurityEvent(req, {
        eventType: 'UNAUTHORIZED_MASTER_ACCESS',
        severity: 'critical',
        details: `Tentativa de acesso ao Painel Master (role=${req.user?.role || 'none'})`
      });
      res.status(403).json({ error: 'Acesso restrito ao Administrador Geral.' });
    }
  };

  // Owner or Master Check Middleware (Blocks role === 'barber')
  const requireOwnerOrMaster = (req: any, res: any, next: any) => {
    if (req.user?.role === 'barber') {
      recordSecurityEvent(req, {
        eventType: 'UNAUTHORIZED_OWNER_ROUTE',
        severity: 'medium',
        details: `Profissional tentou acessar rota exclusiva de proprietário`
      });
      return res.status(403).json({ error: 'Acesso restrito ao administrador do estabelecimento.' });
    }
    next();
  };

  // Global & Per-Shop Feature Flag: Virtual Store rollout to specific establishments or all admins
  const isVirtualStoreEnabledForAllAdmins = async (): Promise<boolean> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(VIRTUAL_STORE_PUBLIC_ROLLOUT_KEY);
      return parseVirtualStoreRolloutFlag(raw);
    } catch {
      return false;
    }
  };

  const getVirtualStoreEnabledShopIds = async (): Promise<string[]> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(VIRTUAL_STORE_ENABLED_SHOPS_KEY);
      return parseVirtualStoreEnabledShops(raw);
    } catch {
      return [];
    }
  };

  const setVirtualStoreEnabledForShop = async (shopId: string, enabled: boolean): Promise<string[]> => {
    const cleanId = String(shopId || '').trim();
    const current = await getVirtualStoreEnabledShopIds();
    const nextSet = new Set(current);
    if (enabled && cleanId) {
      nextSet.add(cleanId);
    } else if (cleanId) {
      nextSet.delete(cleanId);
    }
    const nextList = Array.from(nextSet);
    await cloudNicheDb.setPlatformSetting(VIRTUAL_STORE_ENABLED_SHOPS_KEY, JSON.stringify(nextList));
    return nextList;
  };

  // Virtual Store Access Middleware: always allowed for Master; allowed for Admin owners when their shop is enabled (or global toggle is ON)
  const requireVirtualStoreAccess = async (req: any, res: any, next: any) => {
    if (req.user?.role === 'barber') {
      return res.status(403).json({ error: 'Acesso restrito ao administrador do estabelecimento.' });
    }
    const userEmail = req.user?.email?.toLowerCase();
    const isAuthorizedMaster = Boolean(
      req.user?.role === 'master' && userEmail && AUTHORIZED_MASTER_EMAILS.includes(userEmail)
    );
    if (isAuthorizedMaster) {
      return next();
    }
    const [enabledForAll, enabledShopIds, rawConfig] = await Promise.all([
      isVirtualStoreEnabledForAllAdmins(),
      getVirtualStoreEnabledShopIds(),
      req.user?.barbershopId ? getRawShopConfig(req.user.barbershopId) : Promise.resolve({} as Record<string, any>)
    ]);
    if (
      Boolean((rawConfig as Record<string, any>)?._showcaseMode) ||
      canAccessVirtualStorePanel({
        role: req.user?.role,
        barbershopId: req.user?.barbershopId,
        enabledForAll,
        enabledShopIds
      })
    ) {
      return next();
    }
    return res.status(403).json({
      error: 'A função Loja Virtual não está liberada para este estabelecimento.'
    });
  };

  // Global & Per-Shop Feature Flag: Cardápio Virtual (estilo Anota AI)
  const isDigitalMenuEnabledForAllAdmins = async (): Promise<boolean> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(DIGITAL_MENU_PUBLIC_ROLLOUT_KEY);
      return parseDigitalMenuRolloutFlag(raw);
    } catch {
      return false;
    }
  };

  const getDigitalMenuEnabledShopIds = async (): Promise<string[]> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(DIGITAL_MENU_ENABLED_SHOPS_KEY);
      return parseDigitalMenuEnabledShops(raw);
    } catch {
      return [];
    }
  };

  const setDigitalMenuEnabledForShop = async (shopId: string, enabled: boolean): Promise<string[]> => {
    const cleanId = String(shopId || '').trim();
    const current = await getDigitalMenuEnabledShopIds();
    const nextSet = new Set(current);
    if (enabled && cleanId) {
      nextSet.add(cleanId);
    } else if (cleanId) {
      nextSet.delete(cleanId);
    }
    const nextList = Array.from(nextSet);
    await cloudNicheDb.setPlatformSetting(DIGITAL_MENU_ENABLED_SHOPS_KEY, JSON.stringify(nextList));
    return nextList;
  };

  const requireDigitalMenuAccess = async (req: any, res: any, next: any) => {
    if (req.user?.role === 'barber') {
      return res.status(403).json({ error: 'Acesso restrito ao administrador do estabelecimento.' });
    }
    const userEmail = req.user?.email?.toLowerCase();
    const isAuthorizedMaster = Boolean(
      req.user?.role === 'master' && userEmail && AUTHORIZED_MASTER_EMAILS.includes(userEmail)
    );
    if (isAuthorizedMaster) {
      return next();
    }
    const [enabledForAll, enabledShopIds, shopSegmentRes, rawConfig] = await Promise.all([
      isDigitalMenuEnabledForAllAdmins(),
      getDigitalMenuEnabledShopIds(),
      req.user?.barbershopId
        ? supabase.from('barbershops').select('segment').eq('id', req.user.barbershopId).maybeSingle()
        : Promise.resolve({ data: null }),
      req.user?.barbershopId ? getRawShopConfig(req.user.barbershopId) : Promise.resolve({} as Record<string, any>)
    ]);
    if (
      Boolean((rawConfig as Record<string, any>)?._showcaseMode) ||
      canAccessDigitalMenuPanel({
        role: req.user?.role,
        barbershopId: req.user?.barbershopId,
        segment: shopSegmentRes?.data?.segment || null,
        enabledForAll,
        enabledShopIds
      })
    ) {
      return next();
    }
    return res.status(403).json({
      error: 'A função Cardápio Virtual não está liberada para este estabelecimento.'
    });
  };

  // Resolve Barber ID for logged-in professional
  const resolveBarberId = async (user: any): Promise<string | null> => {
    if (!user) return null;
    if (user.barberId) return String(user.barberId);
    if (user.id) {
      const account = await cloudNicheDb.getBarberAccountByUserId(String(user.id));
      if (account?.barber_id) return account.barber_id;
    }
    return null;
  };

  // Dedicated Affiliate Portal Auth Middleware (strictly separated from admin/master/barber sessions)
  const authenticateAffiliate = async (req: any, res: any, next: any) => {
    try {
      const authHeader = req.headers['authorization'];
      const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;

      if (!bearerToken || bearerToken === 'null' || bearerToken === 'undefined') {
        return res.status(401).json({ error: 'Faça login no Portal de Afiliados para continuar.' });
      }

      const decoded: any = await new Promise((resolve, reject) => {
        jwt.verify(bearerToken, JWT_SECRET, (err: any, payload: any) => {
          if (err) reject(err);
          else resolve(payload);
        });
      });

      if (decoded?.typ !== 'affiliate' || decoded?.role !== 'affiliate' || !decoded?.id) {
        return res.status(403).json({ error: 'Sessão inválida para o Portal de Afiliados.' });
      }

      const affiliate = await cloudNicheDb.getAffiliateById(String(decoded.id));
      if (!affiliate) {
        return res.status(401).json({ error: 'Conta de afiliado não encontrada.' });
      }
      if (!affiliate.active) {
        return res.status(403).json({ error: 'Sua conta de parceiro está pausada ou desativada.' });
      }

      req.affiliate = affiliate;
      next();
    } catch {
      return res.status(401).json({ error: 'Sessão do afiliado inválida ou expirada.' });
    }
  };

  // Helper: Generates idempotent D+15 recurring commission when a referred shop's SaaS payment is approved
  const createCommissionForSaasPayment = async (payment: any) => {
    try {
      if (!payment || payment.status !== 'approved') return null;
      const grossAmount = Number(payment.amount) || 0;
      if (grossAmount <= 0) return null;

      const referral = await cloudNicheDb.getReferralByShopId(payment.barbershop_id);
      if (!referral) return null;

      const affiliate = await cloudNicheDb.getAffiliateById(referral.affiliate_id);
      if (!affiliate || !affiliate.active) return null;

      const rate = Math.max(0.01, Math.min(0.5, Number(affiliate.commission_rate) || 0.25));
      const commissionAmount = Number((grossAmount * rate).toFixed(2));
      if (commissionAmount <= 0) return null;

      const paidMs = payment.paid_at ? new Date(payment.paid_at).getTime() : Date.now();
      const baseMs = Number.isNaN(paidMs) ? Date.now() : paidMs;
      const availableAt = new Date(baseMs + 15 * 24 * 60 * 60 * 1000).toISOString();

      const { commission } = await cloudNicheDb.createAffiliateCommissionIdempotent({
        id: `comm_${nodeCrypto.randomUUID()}`,
        affiliate_id: affiliate.id,
        shop_id: payment.barbershop_id,
        payment_id: payment.id,
        plan_id: payment.plan_id || 'essencial',
        plan_name: payment.plan_name || 'Assinatura',
        gross_amount: grossAmount,
        commission_rate: rate,
        commission_amount: commissionAmount,
        status: 'pending',
        available_at: availableAt
      });

      return commission;
    } catch (err: any) {
      console.warn('[AFFILIATE_COMMISSION_HOOK_WARN]', err?.message || err);
      return null;
    }
  };

  api.get('/health', async (_req, res) => {
    try {
      if (!isBackendSupabaseConfigured(process.env)) {
        return res.status(503).json({
          status: 'misconfigured',
          database: 'not_configured',
          code: 'SUPABASE_CONFIG_MISSING'
        });
      }
      const { error } = await supabase.from('barbershops').select('id').limit(1);
      if (error) {
        if ((error as any).code === 'SUPABASE_CONFIG_MISSING') {
          return res.status(503).json({
            status: 'misconfigured',
            database: 'not_configured',
            code: 'SUPABASE_CONFIG_MISSING'
          });
        }
        return res.status(500).json({ status: 'error', database: 'failed' });
      }
      res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res.status(500).json({ status: 'error' });
    }
  });

  // --- PUBLIC ROUTES ---

  // Helper to standardize slugs (mirroring frontend src/lib/slugify.ts)
  const standardizeSlug = (text: string) => {
    if (!text) return null;
    return text
      .toString()
      .toLowerCase()
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9 -]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+/, '')
      .replace(/-+$/, '');
  };

  // DEBUG endpoint disabled in production
  if (!IS_PRODUCTION) {
    api.get('/admin/debug/shops', authenticateToken, requireMaster, async (_req: any, res) => {
      try {
        const { data, error } = await supabase.from('barbershops').select('id, name, slug, is_blocked');
        if (error) console.warn('[DEBUG_DB_SCAN_WARN]', error.message);
        res.json({ count: data?.length, shops: data });
      } catch (e: any) {
        res.status(500).json(safeErrorResponse(e, 'Erro interno'));
      }
    });
  }

  // Public Affiliate Referral Lookup (returns non-sensitive badge metadata + promotional catalog)
  api.get('/public/affiliate/:code', async (req, res) => {
    try {
      const parsed = AffiliateCodeSchema.safeParse(req.params.code);
      if (!parsed.success) {
        return res.json({ valid: false });
      }
      const affiliate = await cloudNicheDb.getAffiliateByCode(parsed.data);
      if (!affiliate || !affiliate.active) {
        return res.json({ valid: false });
      }
      const firstName = String(affiliate.name || '').trim().split(/\s+/)[0] || 'Parceiro';
      const normalizedDemoWa = normalizeWhatsAppNumber(affiliate.phone_whatsapp || '');
      return res.json({
        valid: true,
        code: affiliate.code,
        firstName,
        niche: affiliate.niche || null,
        demoWhatsapp: normalizedDemoWa.length >= 10 ? normalizedDemoWa : null,
        trialDays: 7,
        plans: buildPublicPlansList(true)
      });
    } catch {
      return res.json({ valid: false });
    }
  });

  // Public Affiliate Click Tracking (counts visit & unique visitor hash without PII)
  api.post('/public/affiliate/:code/click', affiliateClickLimiter, async (req, res) => {
    try {
      const parsed = AffiliateCodeSchema.safeParse(req.params.code);
      if (!parsed.success) {
        return res.json({ ok: false });
      }
      const affiliate = await cloudNicheDb.getAffiliateByCode(parsed.data);
      if (!affiliate || !affiliate.active) {
        return res.json({ ok: false });
      }

      const rawVisitorId =
        typeof req.body?.visitorId === 'string'
          ? req.body.visitorId.trim().slice(0, 80)
          : '';
      const rawIp = String(req.ip || req.headers['x-forwarded-for'] || 'anon').split(',')[0].trim();
      const rawUa = String(req.headers['user-agent'] || '').slice(0, 120);
      const fingerprintSource = rawVisitorId
        ? `${affiliate.id}|vid:${rawVisitorId}`
        : `${affiliate.id}|ip:${rawIp}|ua:${rawUa}`;
      const visitorHash = nodeCrypto
        .createHash('sha256')
        .update(fingerprintSource)
        .digest('hex')
        .slice(0, 24);

      await cloudNicheDb.recordAffiliateClick(affiliate.id, visitorHash);
      return res.json({ ok: true });
    } catch {
      return res.json({ ok: false });
    }
  });

  const buildPublicShopProfileDto = (shop: any, rawConfig: Record<string, any>) => {
    let primaryColor = shop.primary_color || '#D4AF37';
    let backgroundColor = shop.background_color || shop.secondary_color || '#0a0a0a';
    let textColor = shop.text_color || '#ffffff';

    if (shop.booking_layout && typeof shop.booking_layout === 'string' && shop.booking_layout.startsWith('{')) {
      try {
        const parsed = JSON.parse(shop.booking_layout);
        if (parsed.primaryColor) primaryColor = parsed.primaryColor;
        if (parsed.backgroundColor) backgroundColor = parsed.backgroundColor;
        if (parsed.textColor) textColor = parsed.textColor;
      } catch {}
    }

    const virtualStoreSummary = getPublicStoreSummary(rawConfig, shop);
    const digitalMenuSummary = getPublicDigitalMenuSummary(rawConfig, shop);

    return {
      name: shop.name,
      slug: shop.slug,
      segment: shop.segment || shop.business_type || 'barbershop',
      business_type: shop.business_type || shop.segment || 'barbershop',
      address: shop.address || null,
      phone: shop.phone || null,
      whatsapp: shop.whatsapp || shop.phone || null,
      instagram: shop.instagram ? String(shop.instagram).replace('@', '') : null,
      maps_url: shop.maps_url || null,
      logo_url: shop.logo_url || null,
      banner_url: shop.banner_url || null,
      booking_layout: shop.booking_layout || null,
      show_whatsapp: shop.show_whatsapp ?? true,
      show_instagram: shop.show_instagram ?? true,
      show_address: shop.show_address ?? true,
      primary_color: primaryColor,
      primaryColor,
      secondary_color: backgroundColor,
      secondaryColor: backgroundColor,
      background_color: backgroundColor,
      backgroundColor,
      text_color: textColor,
      textColor,
      virtual_store: virtualStoreSummary,
      digital_menu: digitalMenuSummary
    };
  };

  // Get barbershop info by slug (Public - sanitized DTO without internal DB identifiers)
  api.get('/public/shop/:identifier', async (req, res) => {
    try {
      const identifier = req.params.identifier.trim().toLowerCase();

      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('*')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        if (error) console.warn('[SHOP_NOT_FOUND_WARN]', identifier);
        return res.status(404).json({
          error: 'Estabelecimento não encontrado'
        });
      }

      if (shop.is_blocked) {
        return res.status(403).json({
          error: 'Estabelecimento temporariamente indisponível',
          details: 'Este espaço está com agendamentos pausados no momento.'
        });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      return res.json(buildPublicShopProfileDto(shop, rawConfig));
    } catch (e: any) {
      console.error('[PUBLIC_SHOP_CRASH]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro interno ao buscar estabelecimento'));
    }
  });

  // Public Booking BFF by slug (returns sanitized shop profile + active professionals + active services without internal userId/barbershopId)
  api.get('/public/shop/:identifier/booking-data', async (req, res) => {
    try {
      const identifier = String(req.params.identifier || '').trim().toLowerCase();
      if (!identifier) {
        return res.status(400).json({ error: 'Link do estabelecimento não fornecido.' });
      }

      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('*')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      }

      if (shop.is_blocked) {
        return res.status(403).json({
          error: 'Estabelecimento temporariamente indisponível',
          details: 'Este espaço está com agendamentos pausados no momento.'
        });
      }

      const [rawConfig, barbersRes, servicesRes] = await Promise.all([
        getRawShopConfig(shop.id),
        supabase
          .from('barbers')
          .select('*')
          .eq('barbershop_id', shop.id)
          .eq('active', true),
        supabase
          .from('services')
          .select('*')
          .eq('barbershop_id', shop.id)
          .eq('active', true)
      ]);

      if (barbersRes.error) throw barbersRes.error;
      if (servicesRes.error) throw servicesRes.error;

      const shopBarbers = barbersRes.data || [];
      const shopServices = servicesRes.data || [];
      const entityIds = [
        ...shopBarbers.map((b: any) => String(b.id)),
        ...shopServices.map((s: any) => String(s.id))
      ];
      const photosMap = entityIds.length > 0 ? await cloudNicheDb.getEntityPhotosMap(entityIds) : {};

      return res.json({
        shop: buildPublicShopProfileDto(shop, rawConfig),
        barbers: shopBarbers.map((b: any) => ({
          id: b.id,
          name: b.name,
          active: b.active,
          photoUrl: photosMap[b.id] || b.photo_url || b.avatar_url || null,
          photo_url: photosMap[b.id] || b.photo_url || b.avatar_url || null,
          serviceIds: Array.isArray(b.service_ids) ? b.service_ids : []
        })),
        services: shopServices.map((s: any) => ({
          id: s.id,
          name: s.name,
          durationMinutes: s.duration_minutes,
          price: s.price,
          active: s.active,
          imageUrl: photosMap[s.id] || s.image_url || s.photo_url || null,
          image_url: photosMap[s.id] || s.image_url || s.photo_url || null
        }))
      });
    } catch (e: any) {
      console.error('[PUBLIC_BOOKING_DATA_ERR]', e);
      return res.status(500).json(safeErrorResponse(e, 'Erro ao carregar página de agendamento'));
    }
  });

  // Public Virtual Storefront by shop slug
  api.get('/public/shop/:identifier/store', async (req, res) => {
    try {
      const identifier = req.params.identifier.trim().toLowerCase();
      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('id, name, slug, is_blocked, logo_url, banner_url, primary_color, secondary_color, whatsapp, phone')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      }
      if (shop.is_blocked) {
        return res.status(403).json({
          error: 'Loja temporariamente indisponível',
          details: 'Este estabelecimento está pausado no momento.'
        });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      const payload = getPublicStorefrontPayload(rawConfig, shop);
      if (!payload.layout.enabled) {
        return res.status(404).json({
          error: 'Loja virtual não ativada',
          details: 'A loja virtual deste estabelecimento ainda não está disponível ao público.'
        });
      }

      return res.json(payload);
    } catch (e: any) {
      console.error('[PUBLIC_STORE_ERR]', e);
      return res.status(500).json(safeErrorResponse(e, 'Erro ao carregar loja virtual'));
    }
  });

  // Public Virtual Storefront order creation (registers order + updates stock server-side)
  api.post('/public/shop/:identifier/store/orders', bookingLimiter, async (req, res) => {
    try {
      const identifier = String(req.params.identifier || '').trim().toLowerCase();
      if (!identifier) {
        return res.status(400).json({ error: 'Estabelecimento inválido.' });
      }
      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('id, name, slug, is_blocked, logo_url, banner_url, primary_color, secondary_color, whatsapp, phone')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }
      if (shop.is_blocked) {
        return res.status(403).json({ error: 'Esta loja está temporariamente pausada.' });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      const currentStore = getVirtualStoreFromConfig(rawConfig, shop);
      if (!currentStore.layout.enabled) {
        return res.status(404).json({ error: 'Loja virtual não ativada para este estabelecimento.' });
      }

      const { hydratedConfig } = await hydrateRawConfigWithStoreOrders(shop.id, rawConfig, shop);
      const body = req.body || {};
      const { nextConfig, order } = createStoreOrder(
        hydratedConfig,
        {
          customerName: typeof body.customerName === 'string' ? sanitizePlainText(body.customerName, 100) : '',
          customerPhone: typeof body.customerPhone === 'string' ? sanitizePlainText(body.customerPhone, 30) : '',
          customerNotes: typeof body.customerNotes === 'string' ? sanitizePlainText(body.customerNotes, 400) : '',
          paymentMethod: body.paymentMethod,
          source: 'vitrine',
          status: 'pending',
          items: Array.isArray(body.items) ? body.items : []
        },
        shop
      );

      await cloudNicheDb.upsertVirtualStoreOrder(shop.id, order);
      try {
        await saveRawShopConfig(shop.id, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[STORE_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      return res.status(201).json({ success: true, order });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Não foi possível registrar o pedido.' });
    }
  });

  // Public Digital Menu (Cardápio Virtual estilo Anota AI) by shop slug
  api.get('/public/shop/:identifier/menu', async (req, res) => {
    try {
      const identifier = String(req.params.identifier || '').trim().toLowerCase();
      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('id, name, slug, is_blocked, logo_url, banner_url, primary_color, secondary_color, whatsapp, phone, address')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      }
      if (shop.is_blocked) {
        return res.status(403).json({
          error: 'Cardápio temporariamente indisponível',
          details: 'Este estabelecimento está pausado no momento.'
        });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      const payload = getPublicDigitalMenuPayload(rawConfig, shop);
      if (!payload.layout.enabled) {
        return res.status(404).json({
          error: 'Cardápio virtual não ativado',
          details: 'O cardápio virtual deste estabelecimento ainda não está publicado.'
        });
      }

      if (!payload.layout.address && (shop as any).address) {
        payload.layout.address = String((shop as any).address);
      }

      return res.json(payload);
    } catch (e: any) {
      console.error('[PUBLIC_MENU_ERR]', e);
      return res.status(500).json(safeErrorResponse(e, 'Erro ao carregar cardápio virtual'));
    }
  });

  // Public Digital Menu order submission (server-side price/addons/delivery calculation)
  api.post('/public/shop/:identifier/menu/orders', bookingLimiter, async (req, res) => {
    try {
      const identifier = String(req.params.identifier || '').trim().toLowerCase();
      if (!identifier) {
        return res.status(400).json({ error: 'Estabelecimento inválido.' });
      }
      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('id, name, slug, is_blocked, logo_url, banner_url, primary_color, secondary_color, whatsapp, phone')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }
      if (shop.is_blocked) {
        return res.status(403).json({ error: 'Este cardápio está temporariamente pausado.' });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      const currentMenu = getDigitalMenuFromConfig(rawConfig, shop);
      if (!currentMenu.layout.enabled) {
        return res.status(404).json({ error: 'Cardápio virtual não ativado para este estabelecimento.' });
      }

      const { hydratedConfig } = await hydrateRawConfigWithMenuOrders(shop.id, rawConfig, shop);
      const body = req.body || {};
      const addr = body.deliveryAddress && typeof body.deliveryAddress === 'object'
        ? {
            street: sanitizePlainText(body.deliveryAddress.street, 140),
            number: sanitizePlainText(body.deliveryAddress.number, 30),
            neighborhood: sanitizePlainText(body.deliveryAddress.neighborhood, 80),
            complement: sanitizePlainText(body.deliveryAddress.complement, 120),
            reference: sanitizePlainText(body.deliveryAddress.reference, 140)
          }
        : null;

      const sanitizedItems = Array.isArray(body.items)
        ? body.items.map((it: any) => ({
            itemId: typeof it?.itemId === 'string' ? it.itemId.trim() : '',
            quantity: Number(it?.quantity),
            selectedAddons: Array.isArray(it?.selectedAddons) ? it.selectedAddons : [],
            notes: typeof it?.notes === 'string' ? sanitizePlainText(it.notes, 240) : ''
          }))
        : [];

      const { nextConfig, order } = createDigitalMenuOrder(
        hydratedConfig,
        {
          customerName: sanitizePlainText(body.customerName, 100),
          customerPhone: sanitizePlainText(body.customerPhone, 30),
          fulfillmentType: body.fulfillmentType === 'pickup' ? 'pickup' : 'delivery',
          deliveryAddress: addr,
          paymentMethod: body.paymentMethod,
          changeFor: body.changeFor,
          notes: sanitizePlainText(body.notes, 400),
          source: 'cardapio',
          status: 'pending',
          items: sanitizedItems
        },
        shop
      );

      await cloudNicheDb.upsertDigitalMenuOrder(shop.id, order);
      try {
        await saveRawShopConfig(shop.id, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[MENU_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      const whatsappNotification = order.customerPhone
        ? await Promise.race([
            communicationService.dispatchDigitalMenuOrderNotification({
              organizationId: shop.id,
              businessName: currentMenu.layout.menuName || shop.name,
              shopSlug: shop.slug,
              shopAddress: currentMenu.layout.address || null,
              order,
              sourceAction: 'created',
              ip: req.ip || null
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
          ]).catch(() => null)
        : null;
      return res.status(201).json({ success: true, order, whatsappNotification });
    } catch (e: any) {
      return res.status(400).json({ error: e?.message || 'Não foi possível registrar seu pedido.' });
    }
  });

  // Public Digital Menu live order tracking (protected by per-order trackingToken, returns non-PII payload)
  api.get('/public/shop/:identifier/menu/orders/:orderNumber', trackingLimiter, async (req, res) => {
    try {
      const identifier = String(req.params.identifier || '').trim().toLowerCase();
      const orderNumberParam = String(req.params.orderNumber || '').trim().toUpperCase();
      const providedToken = String(req.query?.token || '').trim();

      if (!identifier || !orderNumberParam || providedToken.length < 8) {
        return res.status(400).json({ error: 'Código ou token de acompanhamento inválido.' });
      }

      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('id, name, slug, is_blocked, whatsapp, phone')
        .eq('slug', identifier)
        .single();

      if (error || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      const rawConfig = await getRawShopConfig(shop.id);
      const menu = getDigitalMenuFromConfig(rawConfig, shop);

      let targetOrder: DigitalMenuOrder | null = null;
      try {
        targetOrder = await cloudNicheDb.getDigitalMenuOrderByNumberOrId(
          shop.id,
          String(req.params.orderNumber || '').trim()
        );
      } catch (lookupErr: any) {
        console.warn('[MENU_ORDER_TRACK_LOOKUP_WARN]', lookupErr?.message || lookupErr);
      }

      if (!targetOrder) {
        targetOrder =
          menu.orders.find(
            (o) =>
              o.orderNumber.toUpperCase() === orderNumberParam ||
              o.id === req.params.orderNumber
          ) || null;
      }

      if (!targetOrder || !targetOrder.trackingToken) {
        return res.status(404).json({ error: 'Pedido não encontrado.' });
      }

      const expectedBuf = Buffer.from(targetOrder.trackingToken, 'utf8');
      const actualBuf = Buffer.from(providedToken, 'utf8');
      if (
        expectedBuf.length !== actualBuf.length ||
        !nodeCrypto.timingSafeEqual(expectedBuf, actualBuf)
      ) {
        return res.status(403).json({ error: 'Token de acompanhamento inválido.' });
      }

      return res.json({
        order: getPublicTrackedOrderPayload(targetOrder),
        shop: {
          name: shop.name,
          slug: shop.slug,
          whatsapp: menu.layout.whatsappNumber || String(shop.whatsapp || shop.phone || '')
        },
        layout: {
          menuName: menu.layout.menuName,
          estimatedDeliveryTime: menu.layout.estimatedDeliveryTime,
          isOpen: menu.layout.isOpen
        }
      });
    } catch (e: any) {
      return res.status(500).json(safeErrorResponse(e, 'Erro ao consultar acompanhamento do pedido.'));
    }
  });

  // Legacy slug lookup preserved with sanitized fields and block check
  api.get('/barbershops/:slug', async (req, res) => {
    try {
      const { data: shop, error } = await supabase
        .from('barbershops')
        .select('name, slug, address, phone, instagram, maps_url, logo_url, banner_url, primary_color, secondary_color, booking_layout, is_blocked')
        .eq('slug', req.params.slug.toLowerCase())
        .maybeSingle();

      if (error || !shop) return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      if (shop.is_blocked) {
        return res.status(403).json({ error: 'Estabelecimento temporariamente indisponível' });
      }
      const { is_blocked: _blocked, ...publicFields } = shop as any;
      res.json(publicFields);
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar estabelecimento' });
    }
  });

  // Upload proxy to Supabase Storage (scoped per tenant + strict MIME/magic-bytes/size enforcement)
  api.post('/admin/upload', uploadLimiter, authenticateToken, async (req: any, res) => {
    const { filePath, content, contentType } = req.body || {};
    const BUCKET_NAME = 'barbearias-assets';

    if (!filePath || !content || typeof content !== 'string') {
      return res.status(400).json({ error: 'Faltando dados de upload.' });
    }

    // Strip optional base64 data URI prefix safely while inspecting declared MIME
    let cleanBase64 = content.trim();
    let declaredMime = typeof contentType === 'string' ? contentType.trim().toLowerCase() : '';
    const dataUriMatch = /^data:([^;]+);base64,(.*)$/is.exec(cleanBase64);
    if (dataUriMatch) {
      if (!declaredMime) declaredMime = dataUriMatch[1].toLowerCase();
      cleanBase64 = dataUriMatch[2];
    }
    if (declaredMime === 'image/jpg') declaredMime = 'image/jpeg';

    if (declaredMime && !ALLOWED_IMAGE_MIME_TYPES.has(declaredMime)) {
      recordSecurityEvent(req, {
        eventType: 'INVALID_UPLOAD_MIME',
        severity: 'high',
        details: `Tipo MIME rejeitado no upload: ${declaredMime}`
      });
      return res.status(415).json({ error: 'Formato não permitido. Envie apenas imagens PNG, JPG, WEBP ou GIF.' });
    }

    // Scope upload path by barbershopId and prevent path traversal
    const sanitizedPath = String(filePath)
      .replace(/\\/g, '/')
      .replace(/\.\./g, '')
      .replace(/^\/+/, '');
    const ext = path.extname(sanitizedPath).toLowerCase();
    const allowedExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
    if (!allowedExtensions.has(ext)) {
      recordSecurityEvent(req, {
        eventType: 'INVALID_UPLOAD_EXT',
        severity: 'high',
        details: `Extensão proibida no upload: ${ext || '(none)'}`
      });
      return res.status(400).json({ error: 'Extensão de arquivo não permitida. Use .png, .jpg, .webp ou .gif.' });
    }

    const legacyTenantPrefix = `shops/${req.user.barbershopId}/`;
    const opaqueTenantFolder = nodeCrypto
      .createHmac('sha256', JWT_SECRET)
      .update(`storage:${String(req.user.barbershopId)}`)
      .digest('base64url')
      .slice(0, 22);
    const opaqueTenantPrefix = `media/${opaqueTenantFolder}/`;

    if (
      (sanitizedPath.startsWith('shops/') && !sanitizedPath.startsWith(legacyTenantPrefix)) ||
      (sanitizedPath.startsWith('media/') && !sanitizedPath.startsWith(opaqueTenantPrefix))
    ) {
      recordSecurityEvent(req, {
        eventType: 'CROSS_TENANT_UPLOAD',
        severity: 'critical',
        details: `Tentativa de upload fora do tenant autenticado`
      });
      return res.status(403).json({ error: 'Acesso negado para caminho de armazenamento de outro estabelecimento.' });
    }

    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_UPLOAD_BYTES) {
      recordSecurityEvent(req, {
        eventType: 'UPLOAD_SIZE_EXCEEDED',
        severity: 'medium',
        details: `Upload fora do limite (${buffer.length} bytes)`
      });
      return res.status(413).json({ error: 'A imagem excede o limite máximo de 5 MB.' });
    }

    const detected = detectImageMagicType(buffer);
    if (!detected) {
      recordSecurityEvent(req, {
        eventType: 'INVALID_UPLOAD_MAGIC_BYTES',
        severity: 'critical',
        details: `Conteúdo binário não corresponde a uma imagem válida (file=${path.basename(sanitizedPath)})`
      });
      return res.status(415).json({ error: 'Arquivo inválido ou corrompido. Envie uma imagem real (PNG, JPG, WEBP ou GIF).' });
    }

    // Store new uploads under an opaque HMAC-derived tenant folder (never exposing raw barbershopId in public CDN URLs)
    let relativeSubPath = sanitizedPath;
    if (relativeSubPath.startsWith(legacyTenantPrefix)) {
      relativeSubPath = relativeSubPath.slice(legacyTenantPrefix.length);
    } else if (relativeSubPath.startsWith(opaqueTenantPrefix)) {
      relativeSubPath = relativeSubPath.slice(opaqueTenantPrefix.length);
    } else if (relativeSubPath.startsWith(`${req.user.barbershopId}/`)) {
      relativeSubPath = relativeSubPath.slice(`${req.user.barbershopId}/`.length);
    }
    const rawRelDir = path.posix.dirname(relativeSubPath);
    const safeRelDir = rawRelDir && rawRelDir !== '.'
      ? rawRelDir.replace(/[^a-zA-Z0-9/_-]/g, '_').replace(/^\/+|\/+$/g, '')
      : '';
    const safeDir = safeRelDir ? `${opaqueTenantPrefix}${safeRelDir}` : `media/${opaqueTenantFolder}`;
    const safeBase = path.basename(sanitizedPath, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'image';
    const finalFileName = `${safeBase}-${Date.now()}-${nodeCrypto.randomBytes(8).toString('hex')}${detected.ext}`;
    const scopedFilePath = `${safeDir}/${finalFileName}`;

    try {
      const { error } = await supabase.storage
        .from(BUCKET_NAME)
        .upload(scopedFilePath, buffer, {
          contentType: detected.mime,
          upsert: false
        });

      if (!error) {
        const { data: { publicUrl } } = supabase.storage
          .from(BUCKET_NAME)
          .getPublicUrl(scopedFilePath);
        return res.json({ publicUrl });
      }

      console.warn('[SERVER_UPLOAD_SUPABASE_WARN] Falling back to local storage:', error.message);

      if (!fs.existsSync(uploadsBaseDir)) {
        fs.mkdirSync(uploadsBaseDir, { recursive: true, mode: 0o750 });
      }
      const targetDiskPath = path.join(uploadsBaseDir, finalFileName);
      fs.writeFileSync(targetDiskPath, buffer);

      return res.json({ publicUrl: `/uploads/${finalFileName}` });
    } catch (e: any) {
      console.error('[SERVER_UPLOAD_CATCH]', e);
      try {
        if (!fs.existsSync(uploadsBaseDir)) {
          fs.mkdirSync(uploadsBaseDir, { recursive: true, mode: 0o750 });
        }
        fs.writeFileSync(path.join(uploadsBaseDir, finalFileName), buffer);
        return res.json({ publicUrl: `/uploads/${finalFileName}` });
      } catch (diskErr: any) {
        return res.status(500).json(safeErrorResponse(diskErr, 'Erro interno ao salvar imagem'));
      }
    }
  });

  type PlanId = 'trial' | 'essencial' | 'profissional' | 'premium';
  const PLAN_META: Record<
    PlanId,
    {
      id: PlanId;
      name: string;
      monthlyPrice: number;
      annualPrice: number;
      promoMonthlyPrice: number;
      promoAnnualPrice: number;
      maxActiveProfessionals: number | null;
    }
  > = {
    trial: {
      id: 'trial',
      name: 'Teste Grátis (7 dias)',
      monthlyPrice: 0,
      annualPrice: 0,
      promoMonthlyPrice: 0,
      promoAnnualPrice: 0,
      maxActiveProfessionals: null
    },
    essencial: {
      id: 'essencial',
      name: 'Agenda Individual (Básico)',
      monthlyPrice: 79.9,
      annualPrice: 958.8,
      promoMonthlyPrice: 79.9,
      promoAnnualPrice: 958.8,
      maxActiveProfessionals: 1
    },
    profissional: {
      id: 'profissional',
      name: 'Plano Pro',
      monthlyPrice: 119.9,
      annualPrice: 1438.8,
      promoMonthlyPrice: 119.9,
      promoAnnualPrice: 1438.8,
      maxActiveProfessionals: 4
    },
    premium: {
      id: 'premium',
      name: 'Plano Completo',
      monthlyPrice: 139.9,
      annualPrice: 1678.8,
      promoMonthlyPrice: 139.9,
      promoAnnualPrice: 1678.8,
      maxActiveProfessionals: null
    }
  };

  const normalizePlanId = (raw?: string | null): PlanId => {
    const v = String(raw || '').trim().toLowerCase();
    if (v === 'essencial' || v === 'solo' || v === 'basico' || v === 'básico') return 'essencial';
    if (v === 'profissional' || v === 'pro') return 'profissional';
    if (v === 'premium' || v === 'completo') return 'premium';
    return 'trial';
  };

  const getPlanMeta = (raw?: string | null) => PLAN_META[normalizePlanId(raw)];

  const getShopPlansMap = async (): Promise<Record<string, PlanId>> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting('shop_plans_map');
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      const out: Record<string, PlanId> = {};
      for (const [k, v] of Object.entries(parsed)) {
        out[k] = normalizePlanId(String(v));
      }
      return out;
    } catch {
      return {};
    }
  };

  const setShopPlan = async (shopId: string, rawPlanId: string): Promise<PlanId> => {
    const planId = normalizePlanId(rawPlanId);
    const currentMap = await getShopPlansMap();
    currentMap[shopId] = planId;
    await cloudNicheDb.setPlatformSetting('shop_plans_map', JSON.stringify(currentMap));

    try {
      const { error } = await supabase
        .from('barbershops')
        .update({ plan_id: planId })
        .eq('id', shopId);
      if (error && !String(error.message || '').toLowerCase().includes('plan_id') && error.code !== 'PGRST204') {
        console.warn('[SET_SHOP_PLAN_COLUMN_WARN]', error.message);
      }
    } catch {
      // Ignore if column does not exist yet in Supabase
    }
    return planId;
  };

  const resolveShopPlanId = (shop: any, plansMap?: Record<string, PlanId>): PlanId => {
    if (plansMap && plansMap[shop?.id]) {
      return normalizePlanId(plansMap[shop.id]);
    }
    if (shop?.plan_id) {
      return normalizePlanId(shop.plan_id);
    }
    return 'trial';
  };

  api.get('/admin/shop-info', authenticateToken, async (req: any, res) => {
    try {
      const [
        { data, error },
        plansMap,
        rawConfig,
        virtualStoreEnabledForAll,
        virtualStoreEnabledShopIds,
        digitalMenuEnabledForAll,
        digitalMenuEnabledShopIds
      ] = await Promise.all([
        supabase
          .from('barbershops')
          .select('*')
          .eq('id', req.user.barbershopId)
          .single(),
        getShopPlansMap(),
        getRawShopConfig(req.user.barbershopId),
        isVirtualStoreEnabledForAllAdmins(),
        getVirtualStoreEnabledShopIds(),
        isDigitalMenuEnabledForAllAdmins(),
        getDigitalMenuEnabledShopIds()
      ]);
      if (error) throw error;

      let primaryColor = data.primary_color || '#D4AF37';
      let backgroundColor = data.background_color || data.secondary_color || '#0a0a0a';
      let textColor = data.text_color || '#ffffff';

      if (data.booking_layout && typeof data.booking_layout === 'string' && data.booking_layout.startsWith('{')) {
        try {
          const parsed = JSON.parse(data.booking_layout);
          if (parsed.primaryColor) primaryColor = parsed.primaryColor;
          if (parsed.backgroundColor) backgroundColor = parsed.backgroundColor;
          if (parsed.textColor) textColor = parsed.textColor;
        } catch (e) {}
      }

      const resolvedPlanId = resolveShopPlanId(data, plansMap);
      const planMeta = getPlanMeta(resolvedPlanId);
      const { returnDays, isCustom: isReturnDaysCustom } = resolveReturnDays(rawConfig);
      const isShowcaseMode = Boolean(rawConfig?._showcaseMode);
      const virtualStoreEnabledForShop =
        isShowcaseMode || virtualStoreEnabledShopIds.includes(String(req.user.barbershopId));
      const canAccessVirtualStore =
        isShowcaseMode ||
        canAccessVirtualStorePanel({
          role: req.user?.role,
          barbershopId: req.user?.barbershopId,
          enabledForAll: virtualStoreEnabledForAll,
          enabledShopIds: virtualStoreEnabledShopIds
        });
      const digitalMenuEnabledForShop =
        isShowcaseMode || digitalMenuEnabledShopIds.includes(String(req.user.barbershopId));
      const canAccessDigitalMenu =
        isShowcaseMode ||
        canAccessDigitalMenuPanel({
          role: req.user?.role,
          barbershopId: req.user?.barbershopId,
          segment: data?.segment || null,
          enabledForAll: digitalMenuEnabledForAll,
          enabledShopIds: digitalMenuEnabledShopIds
        });

      res.json({
        ...data,
        plan_id: resolvedPlanId,
        plan_name: planMeta.name,
        inactivity_return_days: returnDays,
        inactivityReturnDays: returnDays,
        isReturnDaysCustom,
        showcase_mode: isShowcaseMode,
        virtual_store_enabled_for_all: virtualStoreEnabledForAll,
        virtual_store_enabled_for_shop: virtualStoreEnabledForShop,
        can_access_virtual_store: canAccessVirtualStore,
        digital_menu_enabled_for_all: digitalMenuEnabledForAll,
        digital_menu_enabled_for_shop: digitalMenuEnabledForShop,
        can_access_digital_menu: canAccessDigitalMenu,
        primary_color: primaryColor,
        primaryColor,
        secondary_color: backgroundColor,
        secondaryColor: backgroundColor,
        background_color: backgroundColor,
        backgroundColor,
        text_color: textColor,
        textColor
      });
    } catch (e) { res.status(500).json({ error: 'Erro ao buscar dados do estabelecimento' }); }
  });

  // Switch niche inside a Showcase / Demo account (strictly restricted to shops flagged with _showcaseMode=true)
  api.post('/admin/showcase/switch-niche', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = String(req.user?.barbershopId || '').trim();
      if (!shopId) {
        return res.status(400).json({ error: 'Estabelecimento inválido.' });
      }
      const rawConfig = await getRawShopConfig(shopId);
      if (!rawConfig?._showcaseMode) {
        return res.status(403).json({
          error: 'A troca rápida entre todos os nichos só está disponível para contas de Demonstração (Showcase).'
        });
      }

      const targetSegment = String(req.body?.segment || '').trim().toLowerCase();
      if (!isValidShowcaseSegment(targetSegment)) {
        return res.status(400).json({ error: 'Nicho inválido selecionado.' });
      }

      const { data: shopRow, error: shopErr } = await supabase
        .from('barbershops')
        .select('id, slug')
        .eq('id', shopId)
        .maybeSingle();

      if (shopErr || !shopRow) {
        return res.status(404).json({ error: 'Estabelecimento de demonstração não encontrado.' });
      }

      const seeded = await seedShowcaseNicheOperationalData({
        supabase,
        shopId,
        segmentId: targetSegment,
        shopSlug: String(shopRow.slug || 'doiseme-demo'),
        existingConfig: rawConfig,
        defaultSettings: DEFAULT_SETTINGS,
        saveRawShopConfig
      });

      res.json({
        success: true,
        ...seeded
      });
    } catch (e: any) {
      console.error('[SHOWCASE_SWITCH_NICHE_ERROR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao trocar nicho da conta de demonstração'));
    }
  });

  // Get active barbers for a shop (legacy route - omits internal userId and barbershopId)
  api.get('/barbershops/:id/barbers', async (req, res) => {
    try {
      const { data: shopBarbers, error } = await supabase
        .from('barbers')
        .select('*')
        .eq('barbershop_id', req.params.id)
        .eq('active', true);

      if (error) throw error;

      const barberIds = (shopBarbers || []).map((b: any) => b.id.toString());
      const photosMap = await cloudNicheDb.getEntityPhotosMap(barberIds);

      res.json((shopBarbers || []).map((b: any) => ({
        id: b.id,
        name: b.name,
        active: b.active,
        photoUrl: photosMap[b.id] || b.photo_url || b.avatar_url || null,
        photo_url: photosMap[b.id] || b.photo_url || b.avatar_url || null,
        serviceIds: Array.isArray(b.service_ids) ? b.service_ids : []
      })));
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar profissionais' });
    }
  });

  // Get active services for a shop (legacy route - omits internal barbershopId)
  api.get('/barbershops/:id/services', async (req, res) => {
    try {
      const { data: shopServices, error } = await supabase
        .from('services')
        .select('*')
        .eq('barbershop_id', req.params.id)
        .eq('active', true);

      if (error) throw error;

      const serviceIds = (shopServices || []).map(s => s.id.toString());
      const photosMap = await cloudNicheDb.getEntityPhotosMap(serviceIds);

      res.json((shopServices || []).map((s: any) => ({
        id: s.id,
        name: s.name,
        durationMinutes: s.duration_minutes,
        price: s.price,
        active: s.active,
        imageUrl: photosMap[s.id] || s.image_url || s.photo_url || null,
        image_url: photosMap[s.id] || s.image_url || s.photo_url || null
      })));
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar serviços' });
    }
  });

  // Helpers de fuso horário (Brasil - America/Sao_Paulo) e intervalos de agenda
  const getSaoPauloNow = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const map: Record<string, string> = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    const rawHour = Number(map.hour);
    const hour = rawHour === 24 ? 0 : rawHour;
    const minute = Number(map.minute);
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      hour,
      minute,
      totalMinutes: hour * 60 + minute
    };
  };

  const timeToMinutes = (t?: string | null, fallback = 0): number => {
    if (!t || typeof t !== 'string' || !t.includes(':')) return fallback;
    const [hStr, mStr] = t.split(':');
    const h = Number(hStr);
    const m = Number(mStr);
    if (Number.isNaN(h) || Number.isNaN(m)) return fallback;
    return h * 60 + m;
  };

  const minutesToTime = (totalMins: number): string => {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const dispatchAppointmentWhatsApp = async (params: {
    shopId: string;
    appointmentId?: string | null;
    eventType: 'confirmation' | 'reminder_24h' | 'reminder_2h' | 'cancellation';
    clientName: string;
    clientPhone: string;
    date: string;
    startTime: string;
    serviceName?: string;
    barberName?: string;
    shopName?: string;
  }): Promise<{ sent?: boolean; skipped?: boolean; reason?: string; error?: string }> => {
    try {
      const evoConfig = await resolveEvolutionConfig();
      if (!evoConfig.apiUrl || !evoConfig.apiKey) {
        return { skipped: true, reason: 'server_not_configured' };
      }

      const integration = await cloudNicheDb.getWhatsAppIntegration(params.shopId);
      if (!integration || integration.connection_status !== 'connected') {
        return { skipped: true, reason: 'instance_not_connected' };
      }

      const toggleEnabled =
        params.eventType === 'confirmation'
          ? Boolean(integration.auto_confirm_enabled)
          : params.eventType === 'reminder_24h'
          ? Boolean(integration.reminder_24h_enabled)
          : params.eventType === 'reminder_2h'
          ? Boolean(integration.reminder_2h_enabled)
          : Boolean(integration.auto_cancel_enabled);

      if (!toggleEnabled) {
        return { skipped: true, reason: 'toggle_disabled' };
      }

      if (params.appointmentId) {
        const alreadySent = await cloudNicheDb.hasSentWhatsAppEvent(params.appointmentId, params.eventType);
        if (alreadySent) {
          return { skipped: true, reason: 'already_sent' };
        }
      }

      let shopName = params.shopName || '';
      if (!shopName) {
        const { data: shopRow } = await supabase
          .from('barbershops')
          .select('name')
          .eq('id', params.shopId)
          .maybeSingle();
        shopName = shopRow?.name || 'Estabelecimento';
      }

      const template =
        params.eventType === 'confirmation'
          ? (integration.template_confirm || DEFAULT_WHATSAPP_TEMPLATES.template_confirm)
          : params.eventType === 'reminder_24h'
          ? (integration.template_reminder_24h || DEFAULT_WHATSAPP_TEMPLATES.template_reminder_24h)
          : params.eventType === 'reminder_2h'
          ? (integration.template_reminder_2h || DEFAULT_WHATSAPP_TEMPLATES.template_reminder_2h)
          : (integration.template_cancel || DEFAULT_WHATSAPP_TEMPLATES.template_cancel);

      const messageText = renderWhatsAppTemplate(template, {
        cliente: params.clientName || 'Cliente',
        estabelecimento: shopName,
        servico: params.serviceName || 'Atendimento',
        profissional: params.barberName || 'Equipe',
        data: formatBrDate(params.date),
        horario: String(params.startTime || '').slice(0, 5)
      });

      const sendRes = await sendEvolutionTextMessage(
        evoConfig,
        integration.instance_name,
        params.clientPhone,
        messageText
      );

      await cloudNicheDb.createWhatsAppLog({
        id: crypto.randomUUID(),
        barbershop_id: params.shopId,
        appointment_id: params.appointmentId || null,
        event_type: params.eventType,
        recipient_phone: params.clientPhone,
        recipient_name: params.clientName || null,
        message_text: messageText,
        status: sendRes.ok ? 'sent' : 'failed',
        error_message: sendRes.ok ? null : (sendRes.error || 'Falha no envio'),
        provider_message_id: sendRes.messageId || null
      });

      return sendRes.ok ? { sent: true } : { sent: false, error: sendRes.error };
    } catch (err: any) {
      console.warn('[WHATSAPP_DISPATCH_WARN]', err?.message || err);
      return { sent: false, error: err?.message || 'Erro interno' };
    }
  };

  const buildOccupiedIntervals = (rows: any[]): Array<[number, number]> => {
    return (rows || []).map((appt) => {
      const startMin = timeToMinutes(appt.start_time, -1);
      if (startMin < 0) return null;
      const rawEnd = timeToMinutes(appt.end_time, -1);
      const endMin = rawEnd > startMin ? rawEnd : startMin + 30;
      return [startMin, endMin] as [number, number];
    }).filter((x): x is [number, number] => Boolean(x));
  };

  const computeAvailableSlotsForShop = async (
    shopId: string,
    params: { date: string; barberId: string; serviceId: string; durationQuery: number }
  ): Promise<{ status: number; body: any }> => {
    const { date, barberId, serviceId, durationQuery } = params;
    const spNow = getSaoPauloNow();
    if (date < spNow.dateStr) return { status: 200, body: [] };

    const targetDate = new Date(`${date}T12:00:00Z`);
    if (Number.isNaN(targetDate.getTime())) {
      return { status: 400, body: { error: 'Data inválida' } };
    }
    const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const dayName = days[targetDate.getUTCDay()];

    const config = await getShopSettings(shopId);
    const dayConfig = (config as any)[dayName];

    if (!dayConfig || dayConfig.isClosed) return { status: 200, body: [] };

    // Resolver duração do serviço selecionado (scoped to shopId)
    let serviceDuration = durationQuery > 0 ? Math.min(720, Math.max(15, durationQuery)) : 30;
    if (serviceId && !serviceId.startsWith('sug-')) {
      const { data: svc } = await supabase
        .from('services')
        .select('duration_minutes')
        .eq('id', serviceId)
        .eq('barbershop_id', shopId)
        .maybeSingle();
      if (svc?.duration_minutes) {
        serviceDuration = Math.min(720, Math.max(15, Number(svc.duration_minutes)));
      }
    }

    let existing: any[] = [];
    if (barberId !== 'prof-default-1') {
      const { data: apptRows, error } = await supabase
        .from('appointments')
        .select('start_time, end_time, status')
        .eq('barbershop_id', shopId)
        .eq('barber_id', barberId)
        .eq('date', date)
        .in('status', ['scheduled', 'blocked']);

      if (error) {
        if (error.code !== '22P02') throw error;
      } else {
        existing = apptRows || [];
      }
    }

    const occupiedIntervals = buildOccupiedIntervals(existing);

    const openMinutes = timeToMinutes(dayConfig.open, 9 * 60);
    const closeMinutes = timeToMinutes(dayConfig.close, 18 * 60);

    const hasLunch = Boolean(dayConfig.hasLunchBreak);
    const lunchStart = hasLunch ? timeToMinutes(dayConfig.lunchOpen, 12 * 60) : -1;
    const lunchEnd = hasLunch ? timeToMinutes(dayConfig.lunchClose, 13 * 60) : -1;

    const slots: string[] = [];
    const isToday = date === spNow.dateStr;

    for (let slotStart = openMinutes; slotStart + serviceDuration <= closeMinutes; slotStart += 30) {
      const slotEnd = slotStart + serviceDuration;

      if (isToday && slotStart <= spNow.totalMinutes) {
        continue;
      }

      if (hasLunch && lunchEnd > lunchStart && slotStart < lunchEnd && slotEnd > lunchStart) {
        continue;
      }

      const hasConflict = occupiedIntervals.some(([apptStart, apptEnd]) => slotStart < apptEnd && slotEnd > apptStart);
      if (hasConflict) {
        continue;
      }

      slots.push(minutesToTime(slotStart));
    }

    return { status: 200, body: slots };
  };

  // Public availability by shop slug (no internal shopId exposed in URL)
  api.get('/public/shop/:identifier/availability', async (req, res) => {
    const identifier = String(req.params.identifier || '').trim().toLowerCase();
    const date = String(req.query.date || '').trim();
    const barberId = String(req.query.barberId || '').trim();
    const serviceId = String(req.query.serviceId || '').trim();
    const durationQuery = Number(req.query.durationMinutes || 0);

    if (!identifier || !date || !barberId) {
      return res.status(400).json({ error: 'Data e profissional são obrigatórios' });
    }

    try {
      const { data: shop, error: shopErr } = await supabase
        .from('barbershops')
        .select('id, is_blocked')
        .eq('slug', identifier)
        .maybeSingle();

      if (shopErr) throw shopErr;
      if (!shop) return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      if (shop.is_blocked) {
        return res.status(403).json({ error: 'Estabelecimento temporariamente indisponível' });
      }

      const result = await computeAvailableSlotsForShop(shop.id, { date, barberId, serviceId, durationQuery });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[PUBLIC_AVAILABILITY_ERR]', error);
      return res.status(500).json({ error: 'Erro ao buscar disponibilidade' });
    }
  });

  // Get available slots (legacy ID-based route preserved for compatibility)
  api.get('/barbershops/:id/availability', async (req, res) => {
    const date = String(req.query.date || '').trim();
    const barberId = String(req.query.barberId || '').trim();
    const serviceId = String(req.query.serviceId || '').trim();
    const durationQuery = Number(req.query.durationMinutes || 0);

    if (!date || !barberId) return res.status(400).json({ error: 'Data e profissional são obrigatórios' });

    try {
      const { data: shop, error: shopErr } = await supabase
        .from('barbershops')
        .select('id, is_blocked')
        .eq('id', req.params.id)
        .maybeSingle();
      if (shopErr) throw shopErr;
      if (!shop) return res.status(404).json({ error: 'Estabelecimento não encontrado' });
      if (shop.is_blocked) {
        return res.status(403).json({ error: 'Estabelecimento temporariamente indisponível' });
      }

      const result = await computeAvailableSlotsForShop(shop.id, { date, barberId, serviceId, durationQuery });
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[AVAILABILITY_ERR]', error);
      return res.status(500).json({ error: 'Erro ao buscar disponibilidade' });
    }
  });

  const createPublicAppointmentForShop = async (
    barbershopId: string,
    payload: {
      barberId: string;
      serviceId: string;
      clientName: string;
      clientPhone: string;
      date: string;
      startTime: string;
      notes?: string | null;
      durationMinutes?: number;
    }
  ): Promise<{ status: number; body: any }> => {
    const {
      barberId,
      serviceId,
      clientName,
      clientPhone,
      date,
      startTime,
      notes,
      durationMinutes
    } = payload;

    const spNow = getSaoPauloNow();
    const reqStartMinutes = timeToMinutes(String(startTime), -1);
    if (reqStartMinutes < 0) {
      return { status: 400, body: { error: 'Horário de início inválido.' } };
    }
    if (String(date) < spNow.dateStr || (String(date) === spNow.dateStr && reqStartMinutes <= spNow.totalMinutes)) {
      return { status: 400, body: { error: 'Este horário já passou. Por favor, escolha um horário futuro.' } };
    }

    let resolvedBarberName = 'Equipe';
    if (barberId !== 'prof-default-1') {
      const { data: validBarber } = await supabase
        .from('barbers')
        .select('id, name')
        .eq('id', barberId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (!validBarber) {
        return { status: 404, body: { error: 'Profissional não encontrado neste estabelecimento.' } };
      }
      if (validBarber.name) resolvedBarberName = validBarber.name;
    }

    const cleanPhone = String(clientPhone).replace(/\D/g, '');
    const trimmedPhone = String(clientPhone).trim();
    const lookupPhone = cleanPhone || trimmedPhone;
    if (!lookupPhone || lookupPhone.length < 8) {
      return { status: 400, body: { error: 'Telefone inválido.' } };
    }

    let { data: client } = await supabase
      .from('clients')
      .select('id')
      .eq('barbershop_id', barbershopId)
      .eq('phone', lookupPhone)
      .limit(1)
      .maybeSingle();

    if (!client && trimmedPhone !== lookupPhone) {
      const fallbackLookup = await supabase
        .from('clients')
        .select('id')
        .eq('barbershop_id', barbershopId)
        .eq('phone', trimmedPhone)
        .limit(1)
        .maybeSingle();
      client = fallbackLookup.data;
    }

    const sanitizedClientName = sanitizePlainText(clientName, 120);
    if (!client) {
      const { data: newC, error: createError } = await supabase
        .from('clients')
        .insert({
          id: crypto.randomUUID(),
          name: sanitizedClientName,
          phone: lookupPhone,
          barbershop_id: barbershopId
        })
        .select('id')
        .single();

      if (createError) throw createError;
      client = newC;
    }

    let duration = Number(durationMinutes) > 0 ? Math.min(720, Math.max(15, Number(durationMinutes))) : 30;
    let resolvedServiceName = 'Atendimento';
    let resolvedServiceId: string | null = String(serviceId);
    if (!resolvedServiceId.startsWith('sug-')) {
      const { data: service } = await supabase
        .from('services')
        .select('name, duration_minutes')
        .eq('id', resolvedServiceId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (!service) {
        return { status: 404, body: { error: 'Serviço não encontrado neste estabelecimento.' } };
      }
      if (service?.name) resolvedServiceName = service.name;
      if (service?.duration_minutes) {
        duration = Math.min(720, Math.max(15, Number(service.duration_minutes)));
      }
    } else {
      resolvedServiceId = null;
    }

    const totalMinutes = reqStartMinutes + duration;
    const endTime = minutesToTime(totalMinutes);

    if (barberId !== 'prof-default-1') {
      const { data: dayAppts, error: conflictFetchErr } = await supabase
        .from('appointments')
        .select('start_time, end_time, status')
        .eq('barbershop_id', barbershopId)
        .eq('barber_id', barberId)
        .eq('date', date)
        .in('status', ['scheduled', 'blocked']);

      if (!conflictFetchErr && dayAppts) {
        const occupied = buildOccupiedIntervals(dayAppts);
        const hasOverlap = occupied.some(([aStart, aEnd]) => reqStartMinutes < aEnd && totalMinutes > aStart);
        if (hasOverlap) {
          return { status: 409, body: { error: 'Este horário acabou de ser ocupado. Por favor, selecione outro horário.' } };
        }
      }
    }

    const trimmedNotes = notes ? sanitizePlainText(notes, 2000, true) : '';
    const appointmentId = crypto.randomUUID();
    const baseInsert: Record<string, any> = {
      id: appointmentId,
      barbershop_id: barbershopId,
      barber_id: barberId === 'prof-default-1' ? null : barberId,
      service_id: resolvedServiceId,
      client_id: client.id,
      date,
      start_time: minutesToTime(reqStartMinutes),
      end_time: endTime,
      status: 'scheduled'
    };

    let insertResult = await supabase
      .from('appointments')
      .insert([trimmedNotes ? { ...baseInsert, notes: trimmedNotes } : baseInsert])
      .select('id, date, start_time, end_time, status');

    if (insertResult.error && trimmedNotes && /notes|column|schema cache/i.test(insertResult.error.message || '')) {
      insertResult = await supabase
        .from('appointments')
        .insert([baseInsert])
        .select('id, date, start_time, end_time, status');
    }

    if (insertResult.error) {
      console.error('🚨 ERRO NO INSERT:', insertResult.error.message);
      return { status: 400, body: safeErrorResponse(insertResult.error, 'Não foi possível criar o agendamento.') };
    }

    if (trimmedNotes) {
      await cloudNicheDb.upsertAppointmentNote(appointmentId, barbershopId, trimmedNotes);
    }

    await Promise.race([
      dispatchAppointmentWhatsApp({
        shopId: barbershopId,
        appointmentId,
        eventType: 'confirmation',
        clientName: sanitizedClientName,
        clientPhone: lookupPhone,
        date,
        startTime: minutesToTime(reqStartMinutes),
        serviceName: resolvedServiceName,
        barberName: resolvedBarberName
      }),
      new Promise((resolve) => setTimeout(resolve, 3500))
    ]);

    return {
      status: 200,
      body: {
        success: true,
        data: insertResult.data
      }
    };
  };

  // Public booking creation by shop slug (browser never needs or transmits internal barbershopId)
  api.post('/public/shop/:identifier/appointments', bookingLimiter, async (req, res) => {
    const identifier = String(req.params.identifier || '').trim().toLowerCase();
    const parsedBody = CreatePublicSlugAppointmentSchema.safeParse(req.body);
    if (!identifier || !parsedBody.success) {
      const firstIssue = parsedBody.success ? 'Estabelecimento inválido.' : (parsedBody.error.issues[0]?.message || 'Dados do agendamento inválidos.');
      return res.status(400).json({ error: firstIssue });
    }

    try {
      const { data: targetShopRow, error: targetShopErr } = await supabase
        .from('barbershops')
        .select('id, is_blocked')
        .eq('slug', identifier)
        .maybeSingle();

      if (targetShopErr) throw targetShopErr;
      if (!targetShopRow) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }
      if (targetShopRow.is_blocked) {
        return res.status(403).json({ error: 'Este estabelecimento não está aceitando agendamentos no momento.' });
      }

      const result = await createPublicAppointmentForShop(targetShopRow.id, parsedBody.data);
      return res.status(result.status).json(result.body);
    } catch (e: any) {
      console.error('🔥 CRASH NA ROTA /api/public/shop/:identifier/appointments:', e);
      return res.status(400).json(safeErrorResponse(e, 'Erro ao salvar agendamento'));
    }
  });

  // Create appointment (legacy ID-based route preserved for compatibility)
  api.post('/appointments', bookingLimiter, async (req, res) => {
    const parsedBody = CreatePublicAppointmentSchema.safeParse(req.body);
    if (!parsedBody.success) {
      const firstIssue = parsedBody.error.issues[0]?.message || 'Dados do agendamento inválidos.';
      return res.status(400).json({ error: firstIssue });
    }

    const { barbershopId, ...restPayload } = parsedBody.data;
    try {
      const { data: targetShopRow, error: targetShopErr } = await supabase
        .from('barbershops')
        .select('id, is_blocked')
        .eq('id', barbershopId)
        .maybeSingle();

      if (targetShopErr) throw targetShopErr;
      if (!targetShopRow) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }
      if (targetShopRow.is_blocked) {
        return res.status(403).json({ error: 'Este estabelecimento não está aceitando agendamentos no momento.' });
      }

      const result = await createPublicAppointmentForShop(targetShopRow.id, restPayload);
      return res.status(result.status).json(result.body);
    } catch (e: any) {
      console.error('🔥 CRASH NA ROTA /api/appointments:', e);
      return res.status(400).json(safeErrorResponse(e, 'Erro ao salvar agendamento'));
    }
  });

  // --- ADMIN AUTH ---
  api.get('/admin/settings', authenticateToken, async (req: any, res) => {
    const [settings, rawConfig] = await Promise.all([
      getShopSettings(req.user.barbershopId),
      getRawShopConfig(req.user.barbershopId)
    ]);
    const { returnDays, isCustom } = resolveReturnDays(rawConfig);
    res.json({
      ...settings,
      inactivityReturnDays: returnDays,
      isReturnDaysCustom: isCustom
    });
  });

  api.post('/admin/settings', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const shopId = req.user.barbershopId;
    try {
      const existingRaw = await getRawShopConfig(shopId);
      const nextConfig = mergeSettingsPreservingMetadata(
        { ...DEFAULT_SETTINGS, ...existingRaw },
        req.body,
        true
      );
      await saveRawShopConfig(shopId, nextConfig);
      const { returnDays, isCustom } = resolveReturnDays(nextConfig);
      res.json({ success: true, inactivityReturnDays: returnDays, isReturnDaysCustom: isCustom });
    } catch (error: any) {
      console.error(error);
      res.status(400).json({ error: error?.message || 'Erro ao salvar configurações' });
    }
  });

  // Trocar senha do usuário autenticado (rate-limited + senha forte >= 8 chars + invalida tokens anteriores)
  api.post('/admin/change-password', resetLimiter, authenticateToken, async (req: any, res) => {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body || {};
      const userId = req.user.id;
      const userEmail = req.user.email;

      if (!currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({ error: 'Todos os campos de senha são obrigatórios' });
      }

      if (newPassword !== confirmPassword) {
        return res.status(400).json({ error: 'A nova senha e a confirmação não coincidem' });
      }

      const pwdCheck = validatePasswordStrength(String(newPassword));
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error || 'Senha fraca.' });
      }

      let { data: user, error: fetchErr } = await supabase
        .from('users')
        .select('id, password_hash, email')
        .eq('id', userId)
        .maybeSingle();

      if (!user && userEmail) {
        const fallback = await supabase
          .from('users')
          .select('id, password_hash, email')
          .eq('email', userEmail)
          .maybeSingle();
        user = fallback.data;
        fetchErr = fallback.error;
      }

      if (fetchErr || !user) {
        return res.status(404).json({ error: 'Usuário não encontrado' });
      }

      const isCurrentValid = await bcrypt.compare(currentPassword, user.password_hash);
      if (!isCurrentValid) {
        recordSecurityEvent(req, {
          eventType: 'CHANGE_PASSWORD_WRONG_CURRENT',
          severity: 'medium',
          details: 'Senha atual incorreta ao tentar alterar senha'
        });
        return res.status(400).json({ error: 'A senha atual informada está incorreta' });
      }

      const isSamePassword = await bcrypt.compare(newPassword, user.password_hash);
      if (isSamePassword) {
        return res.status(400).json({ error: 'A nova senha deve ser diferente da senha atual' });
      }

      const newHash = await bcrypt.hash(newPassword, 12);
      const { error: updateErr } = await supabase
        .from('users')
        .update({
          password_hash: newHash,
          updated_at: new Date().toISOString()
        })
        .eq('id', user.id);

      if (updateErr) {
        console.warn('[CHANGE_PASSWORD_ERR]', updateErr.message);
        return res.status(500).json({ error: 'Erro ao atualizar a senha no banco de dados' });
      }

      // Issue fresh token/cookie so current session stays valid while older tokens are revoked
      const freshToken = jwt.sign(
        {
          id: req.user.id,
          barbershopId: req.user.barbershopId,
          role: req.user.role,
          email: req.user.email,
          ...(req.user.barberId ? { barberId: req.user.barberId } : {})
        },
        JWT_SECRET,
        { expiresIn: '7d' }
      );
      setSessionCookie(res, req, freshToken);

      console.log(`[PASSWORD CHANGED] User ${maskEmailForLog(user.email)} successfully updated their password`);
      return res.json({ success: true, token: freshToken, message: 'Senha alterada com sucesso!' });
    } catch (error: any) {
      console.error('[CHANGE_PASSWORD_CRASH]', error);
      return res.status(500).json(safeErrorResponse(error, 'Erro interno ao processar troca de senha'));
    }
  });

  // Check if slug is available for self-service signup
  api.get('/auth/check-slug/:slug', async (req, res) => {
    try {
      const cleanSlug = standardizeSlug(req.params.slug || '');
      if (!cleanSlug || cleanSlug.length < 3) {
        return res.json({
          available: false,
          normalizedSlug: cleanSlug || '',
          reason: 'O link deve ter pelo menos 3 caracteres.'
        });
      }
      if (RESERVED_SLUGS.has(cleanSlug)) {
        return res.json({
          available: false,
          normalizedSlug: cleanSlug,
          reason: 'Este link é reservado pelo sistema.'
        });
      }

      const { data: existingShop, error } = await supabase
        .from('barbershops')
        .select('id')
        .eq('slug', cleanSlug)
        .maybeSingle();

      if (error) throw error;

      return res.json({
        available: !existingShop,
        normalizedSlug: cleanSlug,
        reason: existingShop ? 'Este link já está em uso por outro estabelecimento.' : undefined
      });
    } catch (error: any) {
      console.error('[CHECK_SLUG_ERR]', error);
      return res.status(500).json({ available: false, error: 'Erro ao verificar disponibilidade do link' });
    }
  });

  // Self-service shop + owner registration (7-day free trial)
  api.post('/auth/register', registerLimiter, async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || 'Dados de cadastro inválidos.';
      return res.status(400).json({ error: firstErr });
    }

    const {
      businessName,
      ownerName,
      slug,
      email,
      phone,
      segment,
      password,
      confirmPassword,
      seedStarterServices = true,
      createOwnerAsProfessional = true,
      acceptedTerms,
      referralCode
    } = parsed.data;

    if (acceptedTerms === false) {
      return res.status(400).json({ error: 'Você precisa aceitar os Termos de Uso e a Política de Privacidade (LGPD).' });
    }

    const cleanBusinessName = sanitizePlainText(businessName, 120);
    const cleanOwnerName = sanitizePlainText(ownerName, 120);
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPhone = phone ? sanitizePlainText(phone, 30) : '';
    const cleanSlug = standardizeSlug(String(slug));

    if (!cleanSlug || cleanSlug.length < 3) {
      return res.status(400).json({ error: 'O link personalizado deve ter pelo menos 3 caracteres válidos.' });
    }
    if (RESERVED_SLUGS.has(cleanSlug)) {
      return res.status(400).json({ error: 'Este link personalizado é reservado. Escolha outro.' });
    }
    const pwdStrength = validatePasswordStrength(password);
    if (!pwdStrength.valid) {
      return res.status(400).json({ error: pwdStrength.error });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ error: 'As senhas não coincidem.' });
    }

    try {
      const { data: existingSlug, error: slugErr } = await supabase
        .from('barbershops')
        .select('id')
        .eq('slug', cleanSlug)
        .maybeSingle();

      if (slugErr) throw slugErr;
      if (existingSlug) {
        return res.status(400).json({ error: 'Este link personalizado já está em uso. Escolha outro.' });
      }

      const { data: existingUser, error: emailErr } = await supabase
        .from('users')
        .select('id')
        .ilike('email', cleanEmail)
        .maybeSingle();

      if (emailErr) throw emailErr;
      if (existingUser) {
        return res.status(400).json({ error: 'Este e-mail já está cadastrado. Faça login ou recupere sua senha.' });
      }

      const preset = getSegment(segment);
      const shopId = crypto.randomUUID();
      const userId = crypto.randomUUID();
      const trialDays = 7;
      const trialExpiresAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString();

      const shopPayload: Record<string, any> = {
        id: shopId,
        name: cleanBusinessName,
        slug: cleanSlug,
        segment: preset.id,
        plan_id: 'trial',
        whatsapp: cleanPhone || null,
        phone: cleanPhone || null,
        primary_color: preset.defaultColors.primary,
        secondary_color: preset.defaultColors.secondary,
        is_blocked: false,
        expires_at: trialExpiresAt
      };

      let { error: shopInsertErr } = await supabase.from('barbershops').insert(shopPayload);
      if (shopInsertErr && (shopInsertErr.code === 'PGRST204' || shopInsertErr.message?.includes('column') || shopInsertErr.message?.includes('schema cache'))) {
        if (shopInsertErr.message?.includes('plan_id')) {
          delete shopPayload.plan_id;
        } else {
          delete shopPayload.plan_id;
          delete shopPayload.segment;
        }
        const retryShop = await supabase.from('barbershops').insert(shopPayload);
        shopInsertErr = retryShop.error;
      }
      if (shopInsertErr) throw shopInsertErr;

      await setShopPlan(shopId, 'trial');

      const isDelivery = isDeliverySegment(preset.id);

      // Initialize default business hours and fresh onboarding metadata (preserving default 20-day return period)
      let initialSettingsConfig: Record<string, any> = {
        ...DEFAULT_SETTINGS,
        _onboarding: {
          status: isDelivery ? 'completed' : 'not_started',
          currentStep: null,
          completedSteps: isDelivery ? ['niche', 'hours', 'public_link'] : [],
          skippedSteps: [],
          soloOperation: false,
          nicheConfirmed: isDelivery,
          publicLinkReviewed: isDelivery,
          returnPeriodReviewed: false,
          startedAt: isDelivery ? new Date().toISOString() : null,
          completedAt: isDelivery ? new Date().toISOString() : null,
          updatedAt: new Date().toISOString()
        },
        ...(isDelivery ? { _scheduleConfirmed: true, _shareConfirmed: true } : {})
      };

      if (isDelivery) {
        const deliveryShopContext = {
          id: shopId,
          name: cleanBusinessName,
          slug: cleanSlug,
          whatsapp: cleanPhone || null,
          primary_color: preset.defaultColors.primary
        };
        if (seedStarterServices) {
          initialSettingsConfig = buildDemoDigitalMenuConfig(
            initialSettingsConfig,
            deliveryShopContext,
            { overwrite: true }
          );
        } else {
          initialSettingsConfig = updateDigitalMenuLayout(
            initialSettingsConfig,
            {
              enabled: true,
              showPublicButton: true,
              isOpen: true,
              menuName: cleanBusinessName,
              whatsappNumber: cleanPhone || ''
            },
            deliveryShopContext
          );
        }
      }

      const { error: settingsErr } = await supabase.from('shop_settings').insert({
        id: crypto.randomUUID(),
        barbershop_id: shopId,
        config: JSON.stringify(initialSettingsConfig)
      });
      if (settingsErr) {
        console.warn('[REGISTER_SETTINGS_WARN]', settingsErr.message);
      }

      // Create admin user with bcrypt cost 12 (rollback shop if user creation fails)
      const passwordHash = await bcrypt.hash(password, 12);
      const { error: userInsertErr } = await supabase.from('users').insert({
        id: userId,
        barbershop_id: shopId,
        name: cleanOwnerName,
        email: cleanEmail,
        password_hash: passwordHash,
        role: 'admin'
      });

      if (userInsertErr) {
        await supabase.from('shop_settings').delete().eq('barbershop_id', shopId);
        await supabase.from('barbershops').delete().eq('id', shopId);
        throw userInsertErr;
      }

      // Optional: Create owner as first active professional so booking link works immediately (non-delivery)
      let createdBarberId: string | null = null;
      if (!isDelivery && createOwnerAsProfessional) {
        createdBarberId = crypto.randomUUID();
        const { error: barberErr } = await supabase.from('barbers').insert({
          id: createdBarberId,
          barbershop_id: shopId,
          name: cleanOwnerName,
          active: true
        });
        if (barberErr) {
          console.warn('[REGISTER_BARBER_WARN]', barberErr.message);
          createdBarberId = null;
        }
      }

      // Optional: Seed starter services for the chosen niche (non-delivery)
      if (!isDelivery && seedStarterServices && preset.suggestedServices.length > 0) {
        const servicesPayload = preset.suggestedServices.slice(0, 4).map((srv) => ({
          id: crypto.randomUUID(),
          barbershop_id: shopId,
          name: srv.name,
          duration_minutes: srv.durationMinutes,
          price: srv.price,
          active: true
        }));
        const { error: srvErr } = await supabase.from('services').insert(servicesPayload);
        if (srvErr) {
          console.warn('[REGISTER_SERVICES_WARN]', srvErr.message);
        }
      }

      // Optional: Affiliate Referral Attribution (with anti-self-referral guard)
      let attributedReferralCode: string | null = null;
      if (referralCode) {
        const parsedCode = AffiliateCodeSchema.safeParse(referralCode);
        if (parsedCode.success) {
          try {
            const affiliate = await cloudNicheDb.getAffiliateByCode(parsedCode.data);
            if (affiliate && affiliate.active) {
              const sameEmail = String(affiliate.email || '').trim().toLowerCase() === cleanEmail;
              const affPhoneDigits = String(affiliate.phone_whatsapp || '').replace(/\D/g, '');
              const userPhoneDigits = cleanPhone.replace(/\D/g, '');
              const samePhone =
                affPhoneDigits.length >= 10 &&
                userPhoneDigits.length >= 10 &&
                affPhoneDigits.slice(-10) === userPhoneDigits.slice(-10);

              if (sameEmail || samePhone) {
                recordSecurityEvent(req, {
                  eventType: 'AFFILIATE_SELF_REFERRAL_BLOCKED',
                  severity: 'medium',
                  details: `Autoindicação bloqueada no cadastro (${cleanEmail} -> código ${affiliate.code}, shop=${shopId})`,
                  userEmail: cleanEmail
                });
              } else {
                await cloudNicheDb.createReferralAttribution({
                  shop_id: shopId,
                  affiliate_id: affiliate.id,
                  affiliate_code: affiliate.code,
                  referred_email: cleanEmail
                });
                attributedReferralCode = affiliate.code;
              }
            }
          } catch (refErr: any) {
            console.warn('[REGISTER_REFERRAL_WARN]', refErr?.message || refErr);
          }
        }
      }

      const token = jwt.sign(
        {
          id: userId,
          barbershopId: shopId,
          role: 'admin',
          email: cleanEmail
        },
        JWT_SECRET,
        { expiresIn: '7d' }
      );
      setSessionCookie(res, req, token);

      console.log(`[REGISTER SUCCESS] New tenant created (/b/${cleanSlug}) by ${maskEmailForLog(cleanEmail)}${attributedReferralCode ? ` [ref:${attributedReferralCode}]` : ''}`);

      return res.status(201).json({
        success: true,
        token,
        trialDays,
        defaultHomePath: isDelivery ? '/admin/cardapio/dashboard' : '/admin/onboarding',
        user: {
          id: userId,
          name: cleanOwnerName,
          email: cleanEmail,
          role: 'admin',
          barbershopId: shopId,
          segment: preset.id
        },
        shop: {
          id: shopId,
          name: cleanBusinessName,
          slug: cleanSlug,
          segment: preset.id,
          expires_at: trialExpiresAt
        }
      });
    } catch (error: any) {
      console.error('[REGISTER_ERROR]', error);
      return res.status(500).json(safeErrorResponse(error, 'Erro ao criar estabelecimento. Tente novamente.'));
    }
  });

  // Public Support WhatsApp contact for password recovery & account help
  api.get('/public/support-contact', async (_req, res) => {
    try {
      const saved = await cloudNicheDb.getPlatformSetting('support_whatsapp');
      const raw = saved || process.env.SUPPORT_WHATSAPP || '';
      const whatsapp = normalizeSupportWhatsapp(raw);
      return res.json({
        configured: Boolean(whatsapp),
        whatsapp,
        raw: saved || process.env.SUPPORT_WHATSAPP || ''
      });
    } catch (error: any) {
      console.error('[SUPPORT_CONTACT_GET_ERR]', error);
      return res.status(500).json({ configured: false, whatsapp: '' });
    }
  });

  // Verify reset token validity (rate-limited, 30-min expiry enforced)
  api.get('/auth/verify-reset-token', resetLimiter, async (req, res) => {
    const rawToken = String(req.query.token || '').trim();
    if (!rawToken || rawToken.length < 20) {
      return res.status(400).json({ valid: false, error: 'Link de redefinição inválido.' });
    }

    try {
      const tokenHash = hashResetToken(rawToken);
      const record = await cloudNicheDb.getPasswordResetTokenByHash(tokenHash);

      if (!record) {
        return res.status(400).json({ valid: false, error: 'Link de redefinição não encontrado ou inválido.' });
      }
      if (record.used_at) {
        return res.status(400).json({ valid: false, error: 'Este link já foi utilizado. Solicite uma nova recuperação.' });
      }
      if (new Date(record.expires_at) < new Date()) {
        return res.status(400).json({ valid: false, error: 'Este link expirou (validade de 30 minutos). Solicite um novo.' });
      }

      return res.json({
        valid: true,
        emailMasked: maskEmail(record.email)
      });
    } catch (error: any) {
      console.error('[VERIFY_RESET_TOKEN_ERR]', error);
      return res.status(500).json({ valid: false, error: 'Erro ao validar link de redefinição.' });
    }
  });

  // Reset Password using expiring one-time token (rate-limited + password strength + token invalidation)
  api.post('/auth/reset-password', resetLimiter, async (req, res) => {
    const { token, newPassword, confirmPassword } = req.body || {};
    const rawToken = String(token || '').trim();

    if (!rawToken || !newPassword) {
      return res.status(400).json({ error: 'Token e nova senha são obrigatórios.' });
    }
    const pwdCheck = validatePasswordStrength(String(newPassword));
    if (!pwdCheck.valid) {
      return res.status(400).json({ error: pwdCheck.error });
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'As senhas não coincidem.' });
    }

    try {
      const tokenHash = hashResetToken(rawToken);
      const record = await cloudNicheDb.getPasswordResetTokenByHash(tokenHash);

      if (!record) {
        recordSecurityEvent(req, {
          eventType: 'RESET_TOKEN_INVALID',
          severity: 'medium',
          details: 'Tentativa de redefinição com token inexistente'
        });
        return res.status(400).json({ error: 'Link de redefinição inválido.' });
      }
      if (record.used_at) {
        return res.status(400).json({ error: 'Este link já foi utilizado.' });
      }
      if (new Date(record.expires_at) < new Date()) {
        return res.status(400).json({ error: 'Este link expirou. Solicite uma nova recuperação.' });
      }

      const newHash = await bcrypt.hash(newPassword, 12);
      let { error: updateErr } = await supabase
        .from('users')
        .update({ password_hash: newHash, updated_at: new Date().toISOString() })
        .eq('id', record.user_id);

      if (updateErr && updateErr.message?.includes('updated_at')) {
        const retryUpdate = await supabase
          .from('users')
          .update({ password_hash: newHash })
          .eq('id', record.user_id);
        updateErr = retryUpdate.error;
      }

      if (updateErr) throw updateErr;

      await cloudNicheDb.markPasswordResetTokenUsed(record.id);
      console.log(`[PASSWORD_RESET_SUCCESS] Senha redefinida para ${maskEmailForLog(record.email)}`);

      return res.json({ success: true, message: 'Senha redefinida com sucesso! Você já pode fazer login.' });
    } catch (error: any) {
      console.error('[RESET_PASSWORD_ERR]', error);
      return res.status(500).json(safeErrorResponse(error, 'Erro ao redefinir senha.'));
    }
  });

  // Logout endpoint (clears HttpOnly session cookie)
  api.post('/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    return res.json({ success: true });
  });

  api.post('/auth/login', loginLimiter, async (req, res) => {
    if (IS_PRODUCTION && !hasJwtSecretEnv) {
      return res.status(503).json({
        error: 'Configuração de segurança incompleta no servidor (JWT_SECRET ausente ou menor que 16 caracteres nas variáveis de ambiente da Vercel).'
      });
    }

    const parsedLogin = LoginSchema.safeParse(req.body);
    if (!parsedLogin.success) {
      return res.status(400).json({ error: parsedLogin.error.issues[0]?.message || 'Email e senha são obrigatórios' });
    }

    const cleanEmail = parsedLogin.data.email.trim().toLowerCase();
    const password = parsedLogin.data.password;

    try {
      const { data: user, error } = await supabase
        .from('users')
        .select('*')
        .ilike('email', cleanEmail)
        .maybeSingle();

      if (error) {
        console.error(`[LOGIN ERROR] Supabase query failed:`, error.message);
        return res.status(500).json(safeErrorResponse(error, 'Erro na conexão com o banco de dados'));
      }

      if (!user) {
        recordSecurityEvent(req, {
          eventType: 'LOGIN_FAILED_UNKNOWN_USER',
          severity: 'low',
          userEmail: cleanEmail
        });
        return res.status(401).json({ error: 'E-mail ou senha inválidos' });
      }

      // Check password first before disclosing shop status (mitigates user/shop enumeration)
      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        recordSecurityEvent(req, {
          eventType: 'LOGIN_FAILED_BAD_PASSWORD',
          severity: 'low',
          userEmail: cleanEmail
        });
        return res.status(401).json({ error: 'E-mail ou senha inválidos' });
      }

      let subscriptionExpired = false;
      let shopSegment: string | null = null;
      if (user.role !== 'master') {
        const { data: shop } = await supabase
          .from('barbershops')
          .select('is_blocked, expires_at, segment')
          .eq('id', user.barbershop_id)
          .maybeSingle();

        if (shop) {
          shopSegment = shop.segment ? String(shop.segment) : null;
          if (shop.is_blocked) {
            return res.status(403).json({ error: 'Este estabelecimento está bloqueado. Entre em contato com o suporte.' });
          }
          if (shop.expires_at) {
            const expiryDate = new Date(shop.expires_at);
            if (expiryDate < new Date()) {
              subscriptionExpired = true;
            }
          }
        }
      }

      let resolvedBarberId: string | null = null;
      if (user.role === 'barber') {
        resolvedBarberId = (user as any).barber_id || (await cloudNicheDb.getBarberAccountByUserId(user.id))?.barber_id || null;
        if (!resolvedBarberId) {
          return res.status(403).json({
            error: 'Conta de profissional sem vínculo ativo. Peça ao administrador do estabelecimento para vincular seu acesso.'
          });
        }
        const { data: linkedBarber } = await supabase
          .from('barbers')
          .select('id, active')
          .eq('id', resolvedBarberId)
          .eq('barbershop_id', user.barbershop_id)
          .maybeSingle();

        if (!linkedBarber || linkedBarber.active === false) {
          return res.status(403).json({
            error: 'Seu acesso de profissional está desativado no momento. Fale com o administrador.'
          });
        }
      }

      console.log(`[LOGIN SUCCESS] User authenticated: ${maskEmailForLog(user.email)} (Role: ${user.role}, BarberId: ${resolvedBarberId || 'n/a'}, Expired: ${subscriptionExpired})`);
      const tokenPayload: Record<string, any> = {
        id: user.id,
        barbershopId: user.barbershop_id,
        role: user.role,
        email: user.email
      };
      if (resolvedBarberId) {
        tokenPayload.barberId = resolvedBarberId;
      }

      const rememberMe = parsedLogin.data.rememberMe !== false;
      const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: rememberMe ? '30d' : '7d' });
      setSessionCookie(res, req, token, (rememberMe ? 30 : 7) * 24 * 60 * 60 * 1000);

      let isShowcaseModeLogin = false;
      if (user.role === 'admin' && user.barbershop_id) {
        try {
          const loginShopConfig = await getRawShopConfig(String(user.barbershop_id));
          isShowcaseModeLogin = Boolean(loginShopConfig?._showcaseMode);
        } catch {
          isShowcaseModeLogin = false;
        }
      }

      res.json({
        token,
        subscriptionExpired,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          barbershopId: user.barbershop_id,
          ...(shopSegment ? { segment: shopSegment } : {}),
          ...(resolvedBarberId ? { barberId: resolvedBarberId } : {}),
          ...(isShowcaseModeLogin ? { showcase_mode: true } : {})
        }
      });
    } catch (error: any) {
      console.error(`[LOGIN FATAL ERROR]`, error);
      res.status(500).json(safeErrorResponse(error, 'Erro interno ao processar login'));
    }
  });

  // --- PROTECTED ADMIN ROUTES ---
  
  // Dashboard stats (Owner / Master only)
  api.patch('/admin/shop/:id?', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const requestedId = req.params.id ? String(req.params.id).trim() : null;
      if (requestedId && requestedId !== req.user.barbershopId && req.user.role !== 'master') {
        console.warn(`[SECURITY_ALERT] Cross-tenant shop update blocked: user=${req.user.email} ownShop=${req.user.barbershopId} target=${requestedId}`);
        return res.status(403).json({ error: 'Acesso negado: você não tem permissão para alterar outro estabelecimento.' });
      }
      const targetId = (req.user.role === 'master' && requestedId) ? requestedId : req.user.barbershopId;

      const userEmail = String(req.user?.email || '').toLowerCase();
      const isAuthorizedMaster = Boolean(
        req.user?.role === 'master' && userEmail && AUTHORIZED_MASTER_EMAILS.includes(userEmail)
      );

      const { data: existingShop, error: existingShopErr } = await supabase
        .from('barbershops')
        .select('id, segment')
        .eq('id', targetId)
        .maybeSingle();

      if (existingShopErr) {
        return res.status(500).json(safeErrorResponse(existingShopErr, 'Erro ao consultar estabelecimento'));
      }
      if (!existingShop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      const rawRequestedSegment =
        req.body.segment !== undefined
          ? req.body.segment
          : req.body.business_type !== undefined
          ? req.body.business_type
          : req.body.businessType;

      const segmentCheck = canAssignDeliverySegment({
        role: req.user?.role,
        isMaster: isAuthorizedMaster,
        currentSegment: existingShop.segment,
        targetSegment: rawRequestedSegment
      });

      if (!segmentCheck.allowed) {
        recordSecurityEvent(req, {
          eventType: 'UNAUTHORIZED_DELIVERY_PROFILE_SWITCH',
          severity: 'high',
          details: `Tentativa bloqueada de alteração de segmento (${segmentCheck.normalizedCurrent} -> ${segmentCheck.normalizedTarget}) para loja ${targetId}`,
          userEmail: req.user?.email
        });
        return res.status(403).json({
          error: segmentCheck.reason || 'Acesso negado para alteração do perfil Delivery.'
        });
      }

      const normalizedSegmentToSave =
        rawRequestedSegment !== undefined && rawRequestedSegment !== null && String(rawRequestedSegment).trim() !== ''
          ? segmentCheck.normalizedTarget
          : undefined;

      let validatedSlug: string | undefined = undefined;
      if (req.body.slug !== undefined) {
        const normalizedSlug = standardizeSlug(String(req.body.slug));
        if (!normalizedSlug || normalizedSlug.length < 3) {
          return res.status(400).json({ error: 'O link personalizado deve ter pelo menos 3 caracteres válidos.' });
        }
        if (RESERVED_SLUGS.has(normalizedSlug)) {
          return res.status(400).json({ error: 'Este link personalizado é reservado pelo sistema.' });
        }
        const { data: conflictingShop } = await supabase
          .from('barbershops')
          .select('id')
          .eq('slug', normalizedSlug)
          .neq('id', targetId)
          .maybeSingle();
        if (conflictingShop) {
          return res.status(400).json({ error: 'Este link personalizado já está sendo utilizado por outro estabelecimento.' });
        }
        validatedSlug = normalizedSlug;
      }

      const primaryColor = req.body.primary_color || req.body.primaryColor;
      const backgroundColor = req.body.background_color || req.body.backgroundColor || req.body.secondary_color || req.body.secondaryColor;
      const textColor = req.body.text_color || req.body.textColor;
      const rawLayout = req.body.booking_layout || req.body.bookingLayout || 'grid';

      // Serialize colors into booking_layout JSON to guarantee persistence even without dedicated DB columns
      let bookingLayoutPayload = rawLayout;
      try {
        const layoutObj = typeof rawLayout === 'string' && rawLayout.startsWith('{')
          ? JSON.parse(rawLayout)
          : { layout: rawLayout };
        if (primaryColor) layoutObj.primaryColor = primaryColor;
        if (backgroundColor) layoutObj.backgroundColor = backgroundColor;
        if (textColor) layoutObj.textColor = textColor;
        bookingLayoutPayload = JSON.stringify(layoutObj);
      } catch (e) {
        bookingLayoutPayload = JSON.stringify({
          layout: rawLayout,
          primaryColor,
          backgroundColor,
          textColor
        });
      }

      const safeLogo = req.body.logo_url !== undefined || req.body.logoUrl !== undefined
        ? sanitizeSafeUrl(req.body.logo_url ?? req.body.logoUrl)
        : undefined;
      const safeBanner = req.body.banner_url !== undefined || req.body.bannerUrl !== undefined
        ? sanitizeSafeUrl(req.body.banner_url ?? req.body.bannerUrl)
        : undefined;
      const safeMaps = req.body.maps_url !== undefined || req.body.mapsUrl !== undefined
        ? sanitizeSafeUrl(req.body.maps_url ?? req.body.mapsUrl, false)
        : undefined;

      const updateData: any = {
        name: req.body.name !== undefined ? sanitizePlainText(req.body.name, 120) : undefined,
        logo_url: safeLogo === null ? null : safeLogo,
        banner_url: safeBanner === null ? null : safeBanner,
        whatsapp: req.body.whatsapp !== undefined ? sanitizePlainText(req.body.whatsapp, 30) : undefined,
        phone: req.body.whatsapp !== undefined ? sanitizePlainText(req.body.whatsapp, 30) : undefined,
        instagram: req.body.instagram !== undefined ? sanitizePlainText(req.body.instagram, 80) : undefined,
        address: req.body.address !== undefined ? sanitizePlainText(req.body.address, 250) : undefined,
        slug: validatedSlug,
        primary_color: primaryColor,
        secondary_color: backgroundColor, // store background color in secondary_color as well
        background_color: backgroundColor,
        text_color: textColor,
        booking_layout: bookingLayoutPayload,
        segment: normalizedSegmentToSave,
        maps_url: safeMaps === null ? null : safeMaps,
        show_whatsapp: req.body.show_whatsapp !== undefined ? Boolean(req.body.show_whatsapp) : req.body.showWhatsapp,
        show_instagram: req.body.show_instagram !== undefined ? Boolean(req.body.show_instagram) : req.body.showInstagram,
        show_address: req.body.show_address !== undefined ? Boolean(req.body.show_address) : req.body.showAddress,
        updated_at: new Date().toISOString()
      };

      // Limpar campos undefined
      Object.keys(updateData).forEach(key => {
        if ((updateData as any)[key] === undefined) delete (updateData as any)[key];
      });

      let { data, error } = await supabase
        .from('barbershops')
        .update(updateData)
        .eq('id', targetId)
        .select();

      // If optional columns do not exist yet in Supabase (e.g. background_color, text_color, segment), retry without them
      if (error && error.message?.includes('column')) {
        console.warn('⚠️ Coluna opcional ainda não existe no Supabase. Removendo campos não existentes e retentando...', error.message);
        if (error.message.includes('background_color')) delete updateData.background_color;
        if (error.message.includes('text_color')) delete updateData.text_color;
        if (error.message.includes('segment')) delete updateData.segment;

        const retry = await supabase
          .from('barbershops')
          .update(updateData)
          .eq('id', targetId)
          .select();
        
        if (retry.error && retry.error.message?.includes('column')) {
          if (retry.error.message.includes('background_color')) delete updateData.background_color;
          if (retry.error.message.includes('text_color')) delete updateData.text_color;
          if (retry.error.message.includes('segment')) delete updateData.segment;
          const retry2 = await supabase
            .from('barbershops')
            .update(updateData)
            .eq('id', targetId)
            .select();
          data = retry2.data;
          error = retry2.error;
        } else {
          data = retry.data;
          error = retry.error;
        }
      }

      if (error) {
        console.error('🚨 ERRO NO UPDATE:', error.message);
        return res.status(400).json(safeErrorResponse(error, 'Erro ao atualizar perfil do estabelecimento'));
      }

      const updatedShop = data?.[0] || {};
      return res.json({
        success: true,
        data: {
          ...updatedShop,
          primary_color: primaryColor || updatedShop.primary_color,
          primaryColor: primaryColor || updatedShop.primary_color,
          secondary_color: backgroundColor || updatedShop.secondary_color,
          secondaryColor: backgroundColor || updatedShop.secondary_color,
          background_color: backgroundColor || updatedShop.background_color,
          backgroundColor: backgroundColor || updatedShop.background_color,
          text_color: textColor || updatedShop.text_color,
          textColor: textColor || updatedShop.text_color,
          booking_layout: bookingLayoutPayload
        }
      });

    } catch (e: any) {
      console.error('🔥 CRASH NA ROTA /api/admin/shop:', e);
      return res.status(400).json(safeErrorResponse(e, 'Erro ao salvar perfil'));
    }
  });

  api.get('/admin/dashboard', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { barbershopId } = (req as any).user;
    const { start, end } = req.query;
    console.log(`[DASHBOARD] Loading for shop ${barbershopId}, range: ${start} to ${end}`);
    
    try {
      // Use "date" column instead of "start_time" for date filtering
      let appointmentsQuery = supabase.from('appointments').select('*').eq('barbershop_id', barbershopId);
      
      if (start && end) {
        appointmentsQuery = appointmentsQuery.gte('date', start).lte('date', end);
      } else {
        // Fallback to current month if no range provided
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];
        appointmentsQuery = appointmentsQuery.gte('date', startOfMonth).lte('date', endOfMonth);
      }

      const { data: allAppointments, error: appErr } = await appointmentsQuery;
      if (appErr) console.error('[DASHBOARD_APP_ERR]', appErr);

      const { data: allServices, error: svcErr } = await supabase.from('services').select('*').eq('barbershop_id', barbershopId);
      if (svcErr) console.error('[DASHBOARD_SVC_ERR]', svcErr);

      const { data: allBarbers, error: brbErr } = await supabase.from('barbers').select('*').eq('barbershop_id', barbershopId);
      if (brbErr) console.error('[DASHBOARD_BRB_ERR]', brbErr);
      
      if (appErr || svcErr || brbErr) {
        return res.status(500).json(safeErrorResponse(appErr || svcErr || brbErr, 'Erro ao carregar dados do banco de dados'));
      }

      const totalAppointments = allAppointments?.length || 0;
      
      const barberIds = (allBarbers || []).map(b => b.id.toString());
      const barbersMetaMap = await cloudNicheDb.getBarbersMetadataMap(barberIds);
      const enrichedBarbers = (allBarbers || []).map(b => ({
        ...b,
        commission_percentage: barbersMetaMap[b.id]?.commission_percentage ?? b.commission_percentage ?? 50
      }));

      // Calculate revenue and commissions
      let totalRevenue = 0;
      let totalCommissions = 0;
      (allAppointments || []).forEach(app => {
        if (app.status === 'completed' || app.status === 'confirmed') {
          const service = (allServices || []).find(s => s.id === app.service_id);
          const barber = enrichedBarbers.find(b => b.id === app.barber_id);
          if (service) {
            const price = Number(service.price) || 0;
            totalRevenue += price;
            const rate = barber?.commission_percentage || 50;
            totalCommissions += (price * rate) / 100;
          }
        }
      });

      // Get expenses from "finances" table (the correct one in schema)
      const { data: allExpenses, error: expErr } = await supabase
        .from('finances')
        .select('*')
        .eq('barbershop_id', barbershopId)
        .eq('type', 'expense')
        .gte('date', start || '2000-01-01')
        .lte('date', end || '2100-01-01');

      if (expErr) console.error('[DASHBOARD_EXP_ERR]', expErr);

      const totalExpenses = (allExpenses || []).reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
      const totalDraws = (allExpenses || [])
        .filter(e => e.category === 'draw')
        .reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

      // Calculate appointments by barber
      const appointmentsByBarber = enrichedBarbers.map(barber => {
        const barberApps = (allAppointments || []).filter(app => app.barber_id === barber.id && (app.status === 'completed' || app.status === 'confirmed'));
        const count = barberApps.length;
        const revenue = barberApps.reduce((acc, app) => {
          const service = (allServices || []).find(s => s.id === app.service_id);
          return acc + (Number(service?.price) || 0);
        }, 0);
        return { 
          id: barber.id,
          name: barber.name, 
          count, 
          revenue,
          commission_percentage: barber.commission_percentage || 50
        };
      }).sort((a, b) => b.count - a.count);

      res.json({
        totalAppointments,
        totalRevenue,
        totalCommissions,
        totalExpenses,
        totalDraws,
        netProfit: totalRevenue - totalCommissions - (totalExpenses - totalDraws),
        appointmentsByBarber
      });
    } catch (error: any) {
      console.error('[DASHBOARD_CATCH]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro interno ao processar dashboard'));
    }
  });

  // Finances / Expenses (Owner / Master only)
  api.get('/admin/expenses', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { start, end } = req.query;
    try {
      let query = supabase
        .from('finances')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .eq('type', 'expense');

      if (start && end) {
        query = query.gte('date', start).lte('date', end);
      }

      const { data: financesList, error } = await query.order('date', { ascending: false });
      if (error) throw error;
      res.json(financesList || []);
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar despesas' });
    }
  });

  api.post('/admin/expenses', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const parsed = CreateExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de despesa inválidos.' });
    }
    const { description, amount, category, date, barberId } = parsed.data;
    try {
      const id = crypto.randomUUID();
      const { error } = await supabase.from('finances').insert({
        id,
        barbershop_id: req.user.barbershopId,
        type: 'expense',
        description: sanitizePlainText(description, 250),
        amount: Number(amount),
        category: sanitizePlainText(category, 60),
        date,
        barber_id: barberId || null
      });
      if (error) throw error;
      res.json({ success: true, id });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao criar despesa' });
    }
  });

  api.delete('/admin/expenses/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { error } = await supabase
        .from('finances')
        .delete()
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao excluir despesa' });
    }
  });

  // Individual Professional Commissions Summary (Part 5)
  api.get('/admin/my-commissions', authenticateToken, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const requestedBarberId = req.query.barberId ? String(req.query.barberId) : null;
      const barberId = req.user.role === 'barber'
        ? await resolveBarberId(req.user)
        : requestedBarberId;

      if (!barberId) {
        return res.status(400).json({ error: 'Profissional não identificado para consulta de comissões.' });
      }

      const now = new Date();
      const defaultStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
      const defaultEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];
      const start = String(req.query.start || defaultStart);
      const end = String(req.query.end || defaultEnd);

      const [barberRes, metaMap, apptsRes, servicesRes, drawsRes] = await Promise.all([
        supabase.from('barbers').select('*').eq('id', barberId).eq('barbershop_id', shopId).maybeSingle(),
        cloudNicheDb.getBarbersMetadataMap([barberId]),
        supabase
          .from('appointments')
          .select('id, date, start_time, end_time, status, service_id, clients (name)')
          .eq('barbershop_id', shopId)
          .eq('barber_id', barberId)
          .gte('date', start)
          .lte('date', end)
          .order('date', { ascending: false })
          .order('start_time', { ascending: false }),
        supabase.from('services').select('id, name, price').eq('barbershop_id', shopId),
        supabase
          .from('finances')
          .select('id, description, amount, date')
          .eq('barbershop_id', shopId)
          .eq('type', 'expense')
          .eq('category', 'draw')
          .eq('barber_id', barberId)
          .gte('date', start)
          .lte('date', end)
          .order('date', { ascending: false })
      ]);

      if (apptsRes.error) throw apptsRes.error;
      const commissionPercentage = Number(
        metaMap[barberId]?.commission_percentage ?? barberRes.data?.commission_percentage ?? 50
      );

      const servicesMap = new Map((servicesRes.data || []).map((s: any) => [s.id, s]));
      const items: any[] = [];
      let totalRevenue = 0;
      let totalCommission = 0;
      let completedCount = 0;
      let scheduledCount = 0;

      (apptsRes.data || []).forEach((apt: any) => {
        if (apt.status === 'scheduled') {
          scheduledCount += 1;
        }
        if (apt.status === 'completed' || apt.status === 'confirmed') {
          completedCount += 1;
          const srv = servicesMap.get(apt.service_id);
          const price = Number(srv?.price || 0);
          const commissionEarned = (price * commissionPercentage) / 100;
          totalRevenue += price;
          totalCommission += commissionEarned;
          items.push({
            id: apt.id,
            date: apt.date,
            startTime: apt.start_time,
            endTime: apt.end_time,
            status: apt.status,
            clientName: (apt.clients as any)?.name || 'Cliente',
            serviceName: srv?.name || 'Atendimento',
            price,
            commissionEarned
          });
        }
      });

      const draws = (drawsRes.data || []).map((d: any) => ({
        id: d.id,
        date: d.date,
        description: d.description || 'Vale / Adiantamento',
        amount: Number(d.amount || 0)
      }));
      const totalDraws = draws.reduce((acc: number, d: any) => acc + d.amount, 0);

      res.json({
        barber: barberRes.data ? { id: barberRes.data.id, name: barberRes.data.name } : { id: barberId, name: 'Profissional' },
        range: { start, end },
        commissionPercentage,
        completedCount,
        scheduledCount,
        totalRevenue,
        totalCommission,
        totalDraws,
        netPayable: totalCommission - totalDraws,
        items,
        draws
      });
    } catch (error: any) {
      console.error('[MY_COMMISSIONS_ERR]', error);
      res.status(500).json({ error: 'Erro ao calcular suas comissões' });
    }
  });

  const loadShopOnboardingData = async (shopId: string) => {
    const [shopRes, rawConfig, servicesRes, barbersRes, shopPhotosMap] = await Promise.all([
      supabase.from('barbershops').select('*').eq('id', shopId).maybeSingle(),
      getRawShopConfig(shopId),
      supabase.from('services').select('*').eq('barbershop_id', shopId).order('name', { ascending: true }),
      supabase.from('barbers').select('*').eq('barbershop_id', shopId).order('name', { ascending: true }),
      cloudNicheDb.getEntityPhotosMap([shopId])
    ]);

    const shop: any = shopRes.data || {};
    const servicesList = (servicesRes.data || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      durationMinutes: Number(s.duration_minutes || 30),
      price: Number(s.price || 0),
      active: Boolean(s.active)
    }));
    const professionalsList = (barbersRes.data || []).map((b: any) => ({
      id: b.id,
      name: b.name,
      active: Boolean(b.active)
    }));

    const activeServicesCount = servicesList.filter((s) => s.active).length;
    const activeProfessionalsCount = professionalsList.filter((b) => b.active).length;

    const hours: Record<string, any> = {};
    Object.keys(DEFAULT_SETTINGS).forEach((day) => {
      hours[day] = {
        ...(DEFAULT_SETTINGS as any)[day],
        ...(rawConfig[day] || {})
      };
    });

    const snapshot = computeOnboardingSnapshot({
      shop,
      rawConfig,
      activeServicesCount,
      activeProfessionalsCount,
      hasShopPhoto: Boolean(shopPhotosMap[shopId])
    });

    return {
      snapshot,
      shop: {
        id: shop.id || shopId,
        name: shop.name || '',
        slug: shop.slug || '',
        segment: snapshot.segmentId,
        whatsapp: shop.whatsapp || shop.phone || '',
        address: shop.address || '',
        logoUrl: shopPhotosMap[shopId] || shop.logo_url || null
      },
      services: servicesList,
      professionals: professionalsList,
      hours
    };
  };

  // Guided Onboarding State (Owner / Master only)
  api.get('/admin/onboarding', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const payload = await loadShopOnboardingData(req.user.barbershopId);
      res.json(payload);
    } catch (error: any) {
      console.error('[ONBOARDING_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar o onboarding do estabelecimento' });
    }
  });

  api.patch('/admin/onboarding', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const requestedOnboardingSegment =
        req.body?.segment ?? req.body?.business_type ?? req.body?.businessType;
      if (requestedOnboardingSegment !== undefined) {
        const userEmail = String(req.user?.email || '').toLowerCase();
        const isAuthorizedMaster = Boolean(
          req.user?.role === 'master' && userEmail && AUTHORIZED_MASTER_EMAILS.includes(userEmail)
        );
        const { data: existingShop } = await supabase
          .from('barbershops')
          .select('segment')
          .eq('id', shopId)
          .maybeSingle();
        const check = canAssignDeliverySegment({
          role: req.user?.role,
          isMaster: isAuthorizedMaster,
          currentSegment: existingShop?.segment,
          targetSegment: requestedOnboardingSegment
        });
        if (!check.allowed) {
          return res.status(403).json({
            error: check.reason || 'O perfil Delivery é exclusivo e bloqueado para outros nichos.'
          });
        }
      }
      const existingRaw = await getRawShopConfig(shopId);
      const nextConfig = applyOnboardingPatch(
        { ...DEFAULT_SETTINGS, ...existingRaw },
        req.body || {}
      );
      await saveRawShopConfig(shopId, nextConfig);
      const payload = await loadShopOnboardingData(shopId);
      res.json({ success: true, ...payload });
    } catch (error: any) {
      console.error('[ONBOARDING_PATCH_ERR]', error);
      res.status(400).json({ error: error?.message || 'Erro ao salvar progresso do onboarding' });
    }
  });

  // Onboarding First-Steps & Pending Setup Checklist (Owner / Master only)
  api.get('/admin/onboarding-checklist', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { snapshot } = await loadShopOnboardingData(req.user.barbershopId);
      res.json({
        shopSlug: snapshot.shopSlug,
        shopName: snapshot.shopName,
        segmentId: snapshot.segmentId,
        segmentName: snapshot.segmentName,
        returnDays: snapshot.returnDays,
        completedCount: snapshot.completedCount,
        totalCount: snapshot.totalCount,
        progressPercent: snapshot.progressPercent,
        recommendedStep: snapshot.recommendedStep,
        shouldPromptOnboarding: snapshot.shouldPromptOnboarding,
        onboardingStatus: snapshot.state.status,
        readiness: snapshot.readiness,
        steps: snapshot.steps,
        pendingSteps: snapshot.pendingSteps
      });
    } catch (error: any) {
      console.error('[ONBOARDING_CHECKLIST_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar checklist inicial' });
    }
  });

  api.post('/admin/onboarding-confirm-share', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const existingRaw = await getRawShopConfig(shopId);
      const nextConfig = applyOnboardingPatch(
        { ...DEFAULT_SETTINGS, ...existingRaw },
        { publicLinkReviewed: true, completeStep: 'public_link' }
      );
      await saveRawShopConfig(shopId, nextConfig);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: 'Erro ao confirmar etapa' });
    }
  });

  // =========================================================================
  // LOJA VIRTUAL (Fase de Teste — Exclusivo Admin Master, separado do Painel Master)
  // =========================================================================
  const loadShopForVirtualStore = async (shopId: string) => {
    const [{ data: shop }, rawConfig] = await Promise.all([
      supabase
        .from('barbershops')
        .select('id, name, slug, logo_url, banner_url, primary_color, secondary_color, whatsapp, phone')
        .eq('id', shopId)
        .maybeSingle(),
      getRawShopConfig(shopId)
    ]);
    return { shop: shop || { id: shopId, name: '', slug: '' }, rawConfig };
  };

  // Master Feature Flags (liberação da Loja Virtual e do Cardápio Virtual por estabelecimento específico ou global)
  api.get('/admin/master/feature-flags', authenticateToken, requireMaster, async (_req: any, res) => {
    try {
      const [
        virtualStoreEnabledForAll,
        enabledShopIds,
        digitalMenuEnabledForAll,
        digitalMenuEnabledShopIds
      ] = await Promise.all([
        isVirtualStoreEnabledForAllAdmins(),
        getVirtualStoreEnabledShopIds(),
        isDigitalMenuEnabledForAllAdmins(),
        getDigitalMenuEnabledShopIds()
      ]);
      return res.json({
        virtualStoreEnabledForAll,
        enabledShopIds,
        digitalMenuEnabledForAll,
        digitalMenuEnabledShopIds
      });
    } catch (error: any) {
      console.error('[MASTER_FEATURE_FLAGS_GET_ERR]', error);
      return res.status(500).json({ error: 'Erro ao consultar configurações de recursos.' });
    }
  });

  api.patch('/admin/master/feature-flags', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      if (req.body?.virtualStoreEnabledForAll !== undefined) {
        const nextStore = Boolean(req.body.virtualStoreEnabledForAll);
        await cloudNicheDb.setPlatformSetting(
          VIRTUAL_STORE_PUBLIC_ROLLOUT_KEY,
          nextStore ? 'true' : 'false'
        );
      }
      if (req.body?.digitalMenuEnabledForAll !== undefined) {
        const nextMenu = Boolean(req.body.digitalMenuEnabledForAll);
        await cloudNicheDb.setPlatformSetting(
          DIGITAL_MENU_PUBLIC_ROLLOUT_KEY,
          nextMenu ? 'true' : 'false'
        );
      }
      const [
        virtualStoreEnabledForAll,
        enabledShopIds,
        digitalMenuEnabledForAll,
        digitalMenuEnabledShopIds
      ] = await Promise.all([
        isVirtualStoreEnabledForAllAdmins(),
        getVirtualStoreEnabledShopIds(),
        isDigitalMenuEnabledForAllAdmins(),
        getDigitalMenuEnabledShopIds()
      ]);
      return res.json({
        success: true,
        virtualStoreEnabledForAll,
        enabledShopIds,
        digitalMenuEnabledForAll,
        digitalMenuEnabledShopIds
      });
    } catch (error: any) {
      console.error('[MASTER_FEATURE_FLAGS_PATCH_ERR]', error);
      return res.status(500).json({ error: 'Erro ao salvar configuração de liberação de recursos.' });
    }
  });

  api.patch('/admin/master/shops/:id/virtual-store', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      const shopId = String(req.params.id || '').trim();
      if (!shopId) {
        return res.status(400).json({ error: 'ID do estabelecimento inválido.' });
      }
      const nextEnabled = Boolean(req.body?.enabled);
      const enabledShopIds = await setVirtualStoreEnabledForShop(shopId, nextEnabled);
      return res.json({
        success: true,
        shopId,
        enabled: nextEnabled,
        enabledShopIds
      });
    } catch (error: any) {
      console.error('[MASTER_SHOP_VIRTUAL_STORE_ERR]', error);
      return res.status(500).json({ error: 'Erro ao atualizar liberação da loja virtual para o estabelecimento.' });
    }
  });

  api.patch('/admin/master/shops/:id/digital-menu', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      const shopId = String(req.params.id || '').trim();
      if (!shopId) {
        return res.status(400).json({ error: 'ID do estabelecimento inválido.' });
      }
      const nextEnabled = Boolean(req.body?.enabled);
      const digitalMenuEnabledShopIds = await setDigitalMenuEnabledForShop(shopId, nextEnabled);
      return res.json({
        success: true,
        shopId,
        enabled: nextEnabled,
        digitalMenuEnabledShopIds
      });
    } catch (error: any) {
      console.error('[MASTER_SHOP_DIGITAL_MENU_ERR]', error);
      return res.status(500).json({ error: 'Erro ao atualizar liberação do cardápio virtual para o estabelecimento.' });
    }
  });

  api.get('/admin/store', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithStoreOrders(shopId, rawConfig, shop);
      const store = getVirtualStoreFromConfig(hydratedConfig, shop);
      return res.json({
        shop: {
          id: shop.id,
          name: shop.name || '',
          slug: shop.slug || '',
          whatsapp: (shop as any).whatsapp || (shop as any).phone || '',
          logoUrl: (shop as any).logo_url || null
        },
        ...store
      });
    } catch (error: any) {
      console.error('[ADMIN_STORE_GET_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar dados da loja virtual.' });
    }
  });

  api.put('/admin/store/layout', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = updateVirtualStoreLayout(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({ success: true, layout: store.layout, updatedAt: store.updatedAt });
    } catch (error: any) {
      console.error('[ADMIN_STORE_LAYOUT_ERR]', error);
      return res.status(400).json({ error: error?.message || 'Erro ao salvar layout da loja virtual.' });
    }
  });

  api.post('/admin/store/categories', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, category } = upsertStoreCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        null,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.status(201).json({ success: true, category, categories: store.categories });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao cadastrar categoria.' });
    }
  });

  api.patch('/admin/store/categories/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, category } = upsertStoreCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({ success: true, category, categories: store.categories });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar categoria.' });
    }
  });

  api.delete('/admin/store/categories/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = deleteStoreCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({ success: true, categories: store.categories, products: store.products });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir categoria.' });
    }
  });

  api.post('/admin/store/products', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, product } = upsertStoreProduct(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        null,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.status(201).json({ success: true, product, products: store.products });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao cadastrar produto.' });
    }
  });

  api.patch('/admin/store/products/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const body = req.body || {};

      if (body.stockDelta !== undefined && body.name === undefined) {
        const { nextConfig, product } = adjustStoreProductStock(
          { ...DEFAULT_SETTINGS, ...rawConfig },
          req.params.id,
          Number(body.stockDelta),
          shop
        );
        await saveRawShopConfig(shopId, nextConfig);
        const store = getVirtualStoreFromConfig(nextConfig, shop);
        return res.json({ success: true, product, products: store.products });
      }

      const { nextConfig, product } = upsertStoreProduct(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        body,
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({ success: true, product, products: store.products });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar produto.' });
    }
  });

  api.delete('/admin/store/products/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = deleteStoreProduct(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({ success: true, products: store.products });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir produto.' });
    }
  });

  // Dashboard dedicado e Sistema de Pedidos da Loja Virtual
  api.get('/admin/store/dashboard', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig, mergedOrders } = await hydrateRawConfigWithStoreOrders(shopId, rawConfig, shop);
      const store = getVirtualStoreFromConfig(hydratedConfig, shop);

      const rawPeriod = String(req.query?.period || 'month').trim().toLowerCase();
      const validPeriods: StoreOrderDateFilter[] = ['today', 'week', 'month', 'date', 'all'];
      const period: StoreOrderDateFilter = validPeriods.includes(rawPeriod as StoreOrderDateFilter)
        ? (rawPeriod as StoreOrderDateFilter)
        : 'month';

      const dateParam = typeof req.query?.date === 'string' ? req.query.date.trim() : null;
      const refDateParam = typeof req.query?.refDate === 'string' ? req.query.refDate.trim() : null;
      const rawStatus = String(req.query?.status || 'all').trim().toLowerCase();
      const validStatuses: Array<VirtualStoreOrderStatus | 'all'> = [
        'all',
        'pending',
        'confirmed',
        'paid',
        'delivered',
        'cancelled'
      ];
      const status = validStatuses.includes(rawStatus as any)
        ? (rawStatus as VirtualStoreOrderStatus | 'all')
        : 'all';
      const search = typeof req.query?.search === 'string' ? req.query.search.trim().slice(0, 80) : '';

      const metrics = computeStoreDashboardMetrics(mergedOrders, {
        period,
        date: dateParam,
        referenceDate: refDateParam
      });

      const filteredOrders = filterStoreOrders(mergedOrders, {
        period,
        date: dateParam,
        referenceDate: refDateParam,
        status,
        search
      });

      return res.json({
        shop: {
          id: shop.id,
          name: shop.name || '',
          slug: shop.slug || '',
          whatsapp: (shop as any).whatsapp || (shop as any).phone || ''
        },
        layout: store.layout,
        categories: store.categories,
        products: store.products,
        metrics,
        orders: filteredOrders,
        totalOrdersAllTime: mergedOrders.length
      });
    } catch (error: any) {
      console.error('[ADMIN_STORE_DASHBOARD_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar dashboard da loja virtual.' });
    }
  });

  api.post('/admin/store/orders', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithStoreOrders(shopId, rawConfig, shop);
      const body = req.body || {};

      let createdAtIso: string | undefined;
      if (typeof body.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.orderDate.trim())) {
        // Usa meio-dia no fuso de Brasília (-03:00) para evitar deslocamento de dia
        createdAtIso = `${body.orderDate.trim()}T12:00:00-03:00`;
      }

      const { nextConfig, order } = createStoreOrder(
        hydratedConfig,
        {
          customerName: typeof body.customerName === 'string' ? sanitizePlainText(body.customerName, 100) : '',
          customerPhone: typeof body.customerPhone === 'string' ? sanitizePlainText(body.customerPhone, 30) : '',
          customerNotes: typeof body.customerNotes === 'string' ? sanitizePlainText(body.customerNotes, 400) : '',
          paymentMethod: body.paymentMethod,
          source: 'manual',
          status: body.status,
          createdAt: createdAtIso,
          items: Array.isArray(body.items) ? body.items : []
        },
        shop
      );

      await cloudNicheDb.upsertVirtualStoreOrder(shopId, order);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[STORE_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      return res.status(201).json({ success: true, order });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao registrar pedido.' });
    }
  });

  api.patch('/admin/store/orders/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const orderId = String(req.params.id || '').trim();
      const nextStatus = String(req.body?.status || '').trim() as VirtualStoreOrderStatus;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithStoreOrders(shopId, rawConfig, shop);

      const { nextConfig, order } = updateStoreOrderStatus(
        hydratedConfig,
        orderId,
        nextStatus,
        shop
      );
      await cloudNicheDb.upsertVirtualStoreOrder(shopId, order);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[STORE_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      return res.json({ success: true, order });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar status do pedido.' });
    }
  });

  api.delete('/admin/store/orders/:id', authenticateToken, requireVirtualStoreAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const orderId = String(req.params.id || '').trim();
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithStoreOrders(shopId, rawConfig, shop);

      const nextConfig = deleteStoreOrder(
        hydratedConfig,
        orderId,
        shop
      );
      await cloudNicheDb.deleteVirtualStoreOrder(shopId, orderId);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[STORE_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      return res.json({ success: true });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir pedido.' });
    }
  });

  api.post('/admin/store/seed-demo', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = buildDemoVirtualStoreConfig({ ...DEFAULT_SETTINGS, ...rawConfig }, shop);
      await saveRawShopConfig(shopId, nextConfig);
      const store = getVirtualStoreFromConfig(nextConfig, shop);
      return res.json({
        success: true,
        categories: store.categories,
        products: store.products,
        layout: store.layout
      });
    } catch (error: any) {
      console.error('[ADMIN_STORE_SEED_DEMO_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar catálogo de exemplo.' });
    }
  });

  // Popula catálogo de teste (6 categorias + 35 produtos) uma única vez na loja principal do Master (shop-1) se ainda estiver vazia
  (async () => {
    try {
      const { shop, rawConfig } = await loadShopForVirtualStore('shop-1');
      if (!shop?.id) return;
      const rawStore = rawConfig?._virtualStore;
      const current = getVirtualStoreFromConfig(rawConfig, shop);
      if (!rawStore?._demoSeeded && current.categories.length === 0 && current.products.length === 0) {
        const nextConfig = buildDemoVirtualStoreConfig({ ...DEFAULT_SETTINGS, ...rawConfig }, shop);
        await saveRawShopConfig('shop-1', nextConfig);
        console.log('[VIRTUAL_STORE_DEMO] Catálogo de exemplo (6 categorias, 35 produtos) populado para shop-1.');
      }
    } catch (err) {
      console.warn('[VIRTUAL_STORE_DEMO_WARN]', err);
    }
  })();

  // =========================================================================
  // CARDÁPIO VIRTUAL (Estilo Anota AI — Pedidos via WhatsApp + Gestão de Pedidos)
  // =========================================================================
  api.get('/admin/menu', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithMenuOrders(shopId, rawConfig, shop);
      const menu = getDigitalMenuFromConfig(hydratedConfig, shop);
      return res.json({
        shop: {
          id: shop.id,
          name: shop.name || '',
          slug: shop.slug || '',
          whatsapp: (shop as any).whatsapp || (shop as any).phone || '',
          logoUrl: (shop as any).logo_url || null
        },
        menu,
        ...menu
      });
    } catch (error: any) {
      console.error('[ADMIN_MENU_GET_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar dados do cardápio virtual.' });
    }
  });

  api.put('/admin/menu/layout', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = updateDigitalMenuLayout(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({ success: true, layout: menu.layout, updatedAt: menu.updatedAt });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao salvar configurações do cardápio.' });
    }
  });

  api.post('/admin/menu/categories', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, category } = upsertMenuCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        null,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.status(201).json({ success: true, category, categories: menu.categories });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao cadastrar categoria do cardápio.' });
    }
  });

  api.patch('/admin/menu/categories/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, category } = upsertMenuCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({ success: true, category, categories: menu.categories });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar categoria.' });
    }
  });

  api.delete('/admin/menu/categories/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = deleteMenuCategory(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({ success: true, categories: menu.categories, items: menu.items });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir categoria.' });
    }
  });

  api.post('/admin/menu/items', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, item } = upsertMenuItem(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        null,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.status(201).json({ success: true, item, items: menu.items });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao cadastrar item do cardápio.' });
    }
  });

  api.patch('/admin/menu/items/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { nextConfig, item } = upsertMenuItem(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.body || {},
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({ success: true, item, items: menu.items });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar item.' });
    }
  });

  api.delete('/admin/menu/items/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = deleteMenuItem(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        req.params.id,
        shop
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({ success: true, items: menu.items });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir item.' });
    }
  });

  api.get('/admin/menu/dashboard', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig, mergedOrders } = await hydrateRawConfigWithMenuOrders(shopId, rawConfig, shop);
      const menu = getDigitalMenuFromConfig(hydratedConfig, shop);

      const rawPeriod = String(req.query?.period || 'today').trim().toLowerCase();
      const validPeriods: DigitalMenuDateFilter[] = ['today', 'week', 'month', 'date', 'all'];
      const period: DigitalMenuDateFilter = validPeriods.includes(rawPeriod as DigitalMenuDateFilter)
        ? (rawPeriod as DigitalMenuDateFilter)
        : 'today';

      const dateParam = typeof req.query?.date === 'string' ? req.query.date.trim() : null;
      const refDateParam = typeof req.query?.refDate === 'string' ? req.query.refDate.trim() : null;
      const rawStatus = String(req.query?.status || 'all').trim().toLowerCase();
      const validStatuses: Array<DigitalMenuOrderStatus | 'all'> = [
        'all',
        'pending',
        'confirmed',
        'preparing',
        'out_for_delivery',
        'delivered',
        'cancelled'
      ];
      const status = validStatuses.includes(rawStatus as any)
        ? (rawStatus as DigitalMenuOrderStatus | 'all')
        : 'all';
      const search = typeof req.query?.search === 'string' ? req.query.search.trim().slice(0, 80) : '';

      const metrics = computeDigitalMenuDashboardMetrics(mergedOrders, {
        period,
        date: dateParam,
        referenceDate: refDateParam
      });

      const filteredOrders = filterDigitalMenuOrders(mergedOrders, {
        period,
        date: dateParam,
        referenceDate: refDateParam,
        status,
        search
      });

      return res.json({
        shop: {
          id: shop.id,
          name: shop.name || '',
          slug: shop.slug || '',
          whatsapp: (shop as any).whatsapp || (shop as any).phone || ''
        },
        layout: menu.layout,
        categories: menu.categories,
        items: menu.items,
        metrics,
        orders: filteredOrders,
        totalOrdersAllTime: mergedOrders.length
      });
    } catch (error: any) {
      console.error('[ADMIN_MENU_DASHBOARD_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar dashboard do cardápio virtual.' });
    }
  });

  api.post('/admin/menu/orders', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithMenuOrders(shopId, rawConfig, shop);
      const body = req.body || {};

      let createdAtIso: string | undefined;
      if (typeof body.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.orderDate.trim())) {
        createdAtIso = `${body.orderDate.trim()}T19:00:00-03:00`;
      }

      const { nextConfig, order } = createDigitalMenuOrder(
        hydratedConfig,
        {
          customerName: sanitizePlainText(body.customerName, 100) || 'Cliente balcão',
          customerPhone: sanitizePlainText(body.customerPhone, 30),
          fulfillmentType: body.fulfillmentType === 'pickup' ? 'pickup' : 'delivery',
          deliveryAddress: body.deliveryAddress || null,
          paymentMethod: body.paymentMethod,
          changeFor: body.changeFor,
          notes: sanitizePlainText(body.notes, 400),
          source: 'manual',
          status: body.status,
          createdAt: createdAtIso,
          items: Array.isArray(body.items) ? body.items : []
        },
        shop
      );

      await cloudNicheDb.upsertDigitalMenuOrder(shopId, order);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[MENU_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      const whatsappNotification = order.customerPhone
        ? await Promise.race([
            communicationService.dispatchDigitalMenuOrderNotification({
              organizationId: shopId,
              businessName: hydratedConfig?._digitalMenu?.layout?.menuName || shop.name,
              shopSlug: shop.slug,
              shopAddress: hydratedConfig?._digitalMenu?.layout?.address || (shop as any)?.address || null,
              order,
              sourceAction: 'created',
              ip: req.ip || null
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
          ]).catch(() => null)
        : null;
      return res.status(201).json({ success: true, order, whatsappNotification });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao registrar pedido.' });
    }
  });

  api.patch('/admin/menu/orders/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const orderId = String(req.params.id || '').trim();
      const nextStatus = String(req.body?.status || '').trim() as DigitalMenuOrderStatus;
      const estimatedDeliveryTime =
        typeof req.body?.estimatedDeliveryTime === 'string' && req.body.estimatedDeliveryTime.trim()
          ? sanitizePlainText(req.body.estimatedDeliveryTime, 40)
          : undefined;
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithMenuOrders(shopId, rawConfig, shop);
      const previousOrder = Array.isArray(hydratedConfig?._digitalMenu?.orders)
        ? hydratedConfig._digitalMenu.orders.find((o: any) => o && o.id === orderId)
        : null;

      const { nextConfig, order } = updateDigitalMenuOrderStatus(
        hydratedConfig,
        orderId,
        nextStatus,
        shop,
        new Date().toISOString(),
        estimatedDeliveryTime ? { estimatedDeliveryTime } : undefined
      );
      await cloudNicheDb.upsertDigitalMenuOrder(shopId, order);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[MENU_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      const whatsappNotification =
        order.customerPhone && (!previousOrder || previousOrder.status !== order.status)
          ? await Promise.race([
              communicationService.dispatchDigitalMenuOrderNotification({
                organizationId: shopId,
                businessName: hydratedConfig?._digitalMenu?.layout?.menuName || shop.name,
                shopSlug: shop.slug,
                shopAddress: hydratedConfig?._digitalMenu?.layout?.address || (shop as any)?.address || null,
                order,
                previousStatus: previousOrder?.status ?? null,
                sourceAction: 'status_changed',
                ip: req.ip || null
              }),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
            ]).catch(() => null)
          : null;
      return res.json({ success: true, order, whatsappNotification });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao atualizar status do pedido.' });
    }
  });

  api.delete('/admin/menu/orders/:id', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const orderId = String(req.params.id || '').trim();
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const { hydratedConfig } = await hydrateRawConfigWithMenuOrders(shopId, rawConfig, shop);

      const nextConfig = deleteDigitalMenuOrder(
        hydratedConfig,
        orderId,
        shop
      );
      await cloudNicheDb.deleteDigitalMenuOrder(shopId, orderId);
      try {
        await saveRawShopConfig(shopId, nextConfig);
      } catch (mirrorErr: any) {
        console.warn('[MENU_ORDER_CONFIG_MIRROR_WARN]', mirrorErr?.message || mirrorErr);
      }
      return res.json({ success: true });
    } catch (error: any) {
      return res.status(400).json({ error: error?.message || 'Erro ao excluir pedido.' });
    }
  });

  api.post('/admin/menu/seed-demo', authenticateToken, requireDigitalMenuAccess, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const overwrite = Boolean(req.body?.overwrite);
      const { shop, rawConfig } = await loadShopForVirtualStore(shopId);
      const nextConfig = buildDemoDigitalMenuConfig(
        { ...DEFAULT_SETTINGS, ...rawConfig },
        shop,
        { overwrite }
      );
      await saveRawShopConfig(shopId, nextConfig);
      const menu = getDigitalMenuFromConfig(nextConfig, shop);
      return res.json({
        success: true,
        menu,
        layout: menu.layout,
        categories: menu.categories,
        items: menu.items,
        categoriesCount: menu.categories.length,
        itemsCount: menu.items.length
      });
    } catch (error: any) {
      console.error('[ADMIN_MENU_SEED_DEMO_ERR]', error);
      return res.status(500).json({ error: 'Erro ao carregar cardápio de exemplo.' });
    }
  });

  // Popula/atualiza o cardápio de exemplo completo na loja principal do Master (shop-1) preservando itens e pedidos já criados
  (async () => {
    try {
      const { shop, rawConfig } = await loadShopForVirtualStore('shop-1');
      if (!shop?.id) return;
      const rawMenu = rawConfig?._digitalMenu;
      const currentVersion = Number(rawMenu?._demoSeedVersion || 0);
      if (currentVersion < DIGITAL_MENU_DEMO_VERSION) {
        const nextConfig = buildDemoDigitalMenuConfig(
          { ...DEFAULT_SETTINGS, ...rawConfig },
          shop,
          { overwrite: false }
        );
        await saveRawShopConfig('shop-1', nextConfig);
        const seeded = getDigitalMenuFromConfig(nextConfig, shop);
        console.log(
          `[DIGITAL_MENU_DEMO] Cardápio completo v${DIGITAL_MENU_DEMO_VERSION} populado para shop-1 (${seeded.categories.length} categorias, ${seeded.items.length} itens com adicionais).`
        );
      }
    } catch (err) {
      console.warn('[DIGITAL_MENU_DEMO_WARN]', err);
    }
  })();

  // Client Packages (Owner / Master only)
  api.get('/admin/packages', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { data, error } = await supabase
        .from('client_packages')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      res.json(data || []);
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar pacotes' });
    }
  });

  api.post('/admin/packages', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const parsed = CreatePackageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de pacote inválidos.' });
    }
    const { clientName, clientWhatsapp, packageName, totalQuantity, pricePaid } = parsed.data;
    try {
      const id = crypto.randomUUID();
      const { error } = await supabase.from('client_packages').insert({
        id,
        barbershop_id: req.user.barbershopId,
        client_name: sanitizePlainText(clientName, 120),
        client_whatsapp: sanitizePlainText(clientWhatsapp, 30),
        package_name: sanitizePlainText(packageName, 120),
        total_quantity: Number(totalQuantity),
        remaining_quantity: Number(totalQuantity),
        price_paid: Number(pricePaid)
      });
      if (error) throw error;
      res.json({ success: true, id });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao criar pacote' });
    }
  });

  const searchPackagesByWhatsapp = async (barbershopId: string, rawWhatsapp: unknown) => {
    const whatsapp = sanitizePlainText(rawWhatsapp, 30);
    if (!whatsapp) return [];
    const { data, error } = await supabase
      .from('client_packages')
      .select('*')
      .eq('barbershop_id', barbershopId)
      .eq('client_whatsapp', whatsapp)
      .gt('remaining_quantity', 0);
    if (error) throw error;
    return data || [];
  };

  api.post('/admin/packages/search', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const parsed = PackageSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Telefone inválido.' });
    }
    try {
      const results = await searchPackagesByWhatsapp(req.user.barbershopId, parsed.data.whatsapp);
      res.json(results);
    } catch {
      res.status(500).json({ error: 'Erro ao pesquisar pacote' });
    }
  });

  // Legacy GET route kept for backwards compatibility; prefer POST /admin/packages/search
  api.get('/admin/packages/search', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const results = await searchPackagesByWhatsapp(req.user.barbershopId, req.query.whatsapp);
      res.json(results);
    } catch {
      res.status(500).json({ error: 'Erro ao pesquisar pacote' });
    }
  });

  api.post('/admin/packages/use/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { data: pkg, error: fetchError } = await supabase
        .from('client_packages')
        .select('remaining_quantity')
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId)
        .single();
      
      if (fetchError || !pkg) throw new Error('Pacote não encontrado');
      if (pkg.remaining_quantity <= 0) throw new Error('Pacote esgotado');

      const { error: updateError } = await supabase
        .from('client_packages')
        .update({ remaining_quantity: pkg.remaining_quantity - 1 })
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      
      if (updateError) throw updateError;
      res.json({ success: true, remaining: pkg.remaining_quantity - 1 });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Erro ao usar pacote' });
    }
  });

  api.delete('/admin/packages/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { error } = await supabase
        .from('client_packages')
        .delete()
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao excluir pacote' });
    }
  });

  // Appointments (Scoped to barberId when req.user.role === 'barber')
  api.get('/admin/appointments', authenticateToken, async (req: any, res) => {
    const { barbershopId } = req.user;
    const { date } = req.query;

    try {
      let query = supabase
        .from('appointments')
        .select(`
          *,
          clients (id, name, phone),
          barbers (name),
          services (name, price, duration_minutes)
        `)
        .eq('barbershop_id', barbershopId)
        .order('start_time');

      if (req.user.role === 'barber') {
        const barberId = await resolveBarberId(req.user);
        if (!barberId) {
          return res.json([]);
        }
        query = query.eq('barber_id', barberId);
      }

      if (date) {
        query = query.eq('date', date);
      }

      const { data: rawAppointments, error } = await query;
      if (error) throw error;

      const apptIds = (rawAppointments || []).map((a: any) => a.id).filter(Boolean);
      const sidecarNotesMap = await cloudNicheDb.getAppointmentNotesMap(apptIds);

      const results = (rawAppointments || []).map((apt: any) => ({
        id: apt.id,
        date: apt.date,
        startTime: apt.start_time,
        endTime: apt.end_time,
        status: apt.status,
        notes: apt.notes || sidecarNotesMap[apt.id] || '',
        clientId: (apt.clients as any)?.id || apt.client_id,
        clientName: (apt.clients as any)?.name,
        clientPhone: (apt.clients as any)?.phone,
        barberId: apt.barber_id,
        barberName: (apt.barbers as any)?.name,
        serviceId: apt.service_id,
        serviceName: (apt.services as any)?.name,
        servicePrice: (apt.services as any)?.price,
        durationMinutes: (apt.services as any)?.duration_minutes
      }));

      res.json(results);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao buscar agendamentos' });
    }
  });

  api.patch('/admin/appointments/:id/status', authenticateToken, async (req: any, res) => {
    const { status } = req.body;
    try {
      let query = supabase
        .from('appointments')
        .update({ status })
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);

      if (req.user.role === 'barber') {
        const barberId = await resolveBarberId(req.user);
        if (!barberId) return res.status(403).json({ error: 'Acesso não vinculado a profissional.' });
        query = query.eq('barber_id', barberId);
      }

      const { data: updatedRows, error } = await query.select('id');
      if (error) throw error;
      if (!updatedRows || updatedRows.length === 0) {
        return res.status(404).json({ error: 'Agendamento não encontrado ou sem permissão.' });
      }

      if (status === 'cancelled') {
        const { data: aptDetail } = await supabase
          .from('appointments')
          .select('id, date, start_time, clients(name, phone), barbers(name), services(name)')
          .eq('id', req.params.id)
          .eq('barbershop_id', req.user.barbershopId)
          .maybeSingle();

        if (aptDetail && (aptDetail.clients as any)?.phone) {
          await Promise.race([
            dispatchAppointmentWhatsApp({
              shopId: req.user.barbershopId,
              appointmentId: aptDetail.id,
              eventType: 'cancellation',
              clientName: (aptDetail.clients as any)?.name || 'Cliente',
              clientPhone: (aptDetail.clients as any)?.phone,
              date: aptDetail.date,
              startTime: aptDetail.start_time,
              serviceName: (aptDetail.services as any)?.name || 'Atendimento',
              barberName: (aptDetail.barbers as any)?.name || 'Equipe'
            }),
            new Promise((resolve) => setTimeout(resolve, 3500))
          ]);
        }
      }

      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao atualizar status' });
    }
  });

  api.post('/admin/appointments', authenticateToken, async (req: any, res) => {
    const { barberId: bodyBarberId, serviceId, clientName, clientPhone, date, startTime, notes } = req.body;
    const barbershopId = req.user.barbershopId;

    try {
      let barberId = bodyBarberId;
      if (req.user.role === 'barber') {
        const ownBarberId = await resolveBarberId(req.user);
        if (!ownBarberId) return res.status(403).json({ error: 'Conta sem profissional vinculado.' });
        barberId = ownBarberId;
      }

      const cleanPhone = String(clientPhone || '').replace(/\D/g, '');
      let { data: client } = await supabase
        .from('clients')
        .select('*')
        .eq('barbershop_id', barbershopId)
        .eq('phone', cleanPhone)
        .maybeSingle();

      if (!client) {
        const clientId = crypto.randomUUID();
        const { data: newClient, error: clientErr } = await supabase.from('clients').insert({
          id: clientId,
          barbershop_id: barbershopId,
          name: clientName,
          phone: cleanPhone,
        }).select().single();
        if (clientErr) throw clientErr;
        client = newClient;
      }

      const { data: barberRow } = await supabase
        .from('barbers')
        .select('id')
        .eq('id', barberId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (!barberRow) {
        return res.status(404).json({ error: 'Profissional não encontrado neste estabelecimento' });
      }

      const { data: service, error: svcErr } = await supabase
        .from('services')
        .select('*')
        .eq('id', serviceId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();

      if (svcErr || !service) return res.status(404).json({ error: 'Serviço não encontrado neste estabelecimento' });

      const startMin = timeToMinutes(startTime, -1);
      if (startMin < 0) return res.status(400).json({ error: 'Horário de início inválido.' });
      const endMin = startMin + Number(service.duration_minutes || 30);
      const endTime = minutesToTime(endMin);

      const { data: dayAppts } = await supabase
        .from('appointments')
        .select('start_time, end_time, status')
        .eq('barbershop_id', barbershopId)
        .eq('barber_id', barberId)
        .eq('date', date)
        .in('status', ['scheduled', 'blocked']);

      const occupied = buildOccupiedIntervals(dayAppts || []);
      const hasOverlap = occupied.some(([aStart, aEnd]) => startMin < aEnd && endMin > aStart);
      if (hasOverlap) {
        return res.status(409).json({ error: 'Horário em conflito com outro atendimento ou bloqueio.' });
      }

      const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
      const appointmentId = crypto.randomUUID();
      const baseInsert: Record<string, any> = {
        id: appointmentId,
        barbershop_id: barbershopId,
        barber_id: barberId,
        service_id: serviceId,
        client_id: client.id,
        date,
        start_time: minutesToTime(startMin),
        end_time: endTime,
        status: 'scheduled'
      };

      let apptInsert = await supabase
        .from('appointments')
        .insert(trimmedNotes ? { ...baseInsert, notes: trimmedNotes } : baseInsert);

      if (apptInsert.error && trimmedNotes && /notes|column|schema cache/i.test(apptInsert.error.message || '')) {
        apptInsert = await supabase.from('appointments').insert(baseInsert);
      }

      if (apptInsert.error) throw apptInsert.error;

      if (trimmedNotes) {
        await cloudNicheDb.upsertAppointmentNote(appointmentId, barbershopId, trimmedNotes);
      }

      res.json({ success: true, appointmentId });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao criar agendamento' });
    }
  });

  api.patch('/admin/appointments/:id', authenticateToken, async (req: any, res) => {
    const { id } = req.params;
    const { barberId: bodyBarberId, serviceId, clientName, clientPhone, date, startTime, notes } = req.body;
    const barbershopId = req.user.barbershopId;

    try {
      const { data: existingAppt, error: existingErr } = await supabase
        .from('appointments')
        .select('*')
        .eq('id', id)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();

      if (existingErr || !existingAppt) {
        return res.status(404).json({ error: 'Agendamento não encontrado.' });
      }

      let barberId = bodyBarberId || existingAppt.barber_id;
      if (req.user.role === 'barber') {
        const ownBarberId = await resolveBarberId(req.user);
        if (!ownBarberId || existingAppt.barber_id !== ownBarberId) {
          return res.status(403).json({ error: 'Você só pode editar seus próprios agendamentos.' });
        }
        barberId = ownBarberId;
      }

      const { data: barberRow } = await supabase
        .from('barbers')
        .select('id')
        .eq('id', barberId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (!barberRow) {
        return res.status(404).json({ error: 'Profissional não encontrado neste estabelecimento.' });
      }

      const targetServiceId = serviceId || existingAppt.service_id;
      const { data: service, error: svcErr } = await supabase
        .from('services')
        .select('*')
        .eq('id', targetServiceId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (svcErr || !service) {
        return res.status(404).json({ error: 'Serviço não encontrado neste estabelecimento.' });
      }

      const targetDate = date || existingAppt.date;
      const startMin = timeToMinutes(startTime || existingAppt.start_time, -1);
      if (startMin < 0) {
        return res.status(400).json({ error: 'Horário de início inválido.' });
      }
      const endMin = startMin + Number(service.duration_minutes || 30);
      const computedStart = minutesToTime(startMin);
      const computedEnd = minutesToTime(endMin);

      const { data: dayAppts } = await supabase
        .from('appointments')
        .select('id, start_time, end_time, status')
        .eq('barbershop_id', barbershopId)
        .eq('barber_id', barberId)
        .eq('date', targetDate)
        .neq('id', id)
        .in('status', ['scheduled', 'blocked']);

      const occupied = buildOccupiedIntervals(dayAppts || []);
      const hasOverlap = occupied.some(([aStart, aEnd]) => startMin < aEnd && endMin > aStart);
      if (hasOverlap) {
        return res.status(409).json({ error: 'Horário em conflito com outro atendimento ou bloqueio.' });
      }

      let targetClientId = existingAppt.client_id;
      const cleanPhone = typeof clientPhone === 'string' ? clientPhone.replace(/\D/g, '') : '';
      const cleanName = typeof clientName === 'string' ? sanitizePlainText(clientName, 120) : '';

      if (cleanPhone.length >= 8) {
        const { data: clientByPhone } = await supabase
          .from('clients')
          .select('*')
          .eq('barbershop_id', barbershopId)
          .eq('phone', cleanPhone)
          .maybeSingle();

        if (clientByPhone) {
          targetClientId = clientByPhone.id;
          if (cleanName && clientByPhone.name !== cleanName) {
            await supabase
              .from('clients')
              .update({ name: cleanName })
              .eq('id', clientByPhone.id)
              .eq('barbershop_id', barbershopId);
          }
        } else if (targetClientId) {
          const clientUpdates: Record<string, any> = { phone: cleanPhone };
          if (cleanName) clientUpdates.name = cleanName;
          await supabase
            .from('clients')
            .update(clientUpdates)
            .eq('id', targetClientId)
            .eq('barbershop_id', barbershopId);
        } else {
          const newClientId = crypto.randomUUID();
          await supabase.from('clients').insert({
            id: newClientId,
            barbershop_id: barbershopId,
            name: cleanName || 'Cliente',
            phone: cleanPhone
          });
          targetClientId = newClientId;
        }
      } else if (cleanName && targetClientId) {
        await supabase
          .from('clients')
          .update({ name: cleanName })
          .eq('id', targetClientId)
          .eq('barbershop_id', barbershopId);
      }

      const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
      const baseUpdate: Record<string, any> = {
        barber_id: barberId,
        service_id: targetServiceId,
        client_id: targetClientId,
        date: targetDate,
        start_time: computedStart,
        end_time: computedEnd
      };

      let updRes = await supabase
        .from('appointments')
        .update({ ...baseUpdate, notes: trimmedNotes || null })
        .eq('id', id)
        .eq('barbershop_id', barbershopId);

      if (updRes.error && /notes|column|schema cache/i.test(updRes.error.message || '')) {
        updRes = await supabase
          .from('appointments')
          .update(baseUpdate)
          .eq('id', id)
          .eq('barbershop_id', barbershopId);
      }

      if (updRes.error) throw updRes.error;

      await cloudNicheDb.upsertAppointmentNote(id, barbershopId, trimmedNotes);
      res.json({ success: true });
    } catch (error) {
      console.error('[UPDATE_APPOINTMENT_ERR]', error);
      res.status(500).json({ error: 'Erro ao atualizar agendamento' });
    }
  });

  api.post('/admin/appointments/block', authenticateToken, async (req: any, res) => {
    const { date, startTime, endTime, barberId: bodyBarberId } = req.body; // endTime is optional
    try {
      let barberId = bodyBarberId;
      if (req.user.role === 'barber') {
        const ownBarberId = await resolveBarberId(req.user);
        if (!ownBarberId) return res.status(403).json({ error: 'Conta sem profissional vinculado.' });
        barberId = ownBarberId;
      }

      if (barberId) {
        const { data: ownedBarber } = await supabase
          .from('barbers')
          .select('id')
          .eq('id', barberId)
          .eq('barbershop_id', req.user.barbershopId)
          .maybeSingle();
        if (!ownedBarber) {
          return res.status(404).json({ error: 'Profissional não encontrado neste estabelecimento.' });
        }
      }

      let { data: client } = await supabase
        .from('clients')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .eq('phone', '00000000000')
        .maybeSingle();
      if (!client) {
        const { data: newC } = await supabase.from('clients').insert({ id: crypto.randomUUID(), name: 'BLOQUEIO SISTEMA', phone: '00000000000', barbershop_id: req.user.barbershopId }).select().single();
        client = newC;
      }

      // Generate times to block
      const times = [];
      if (endTime && endTime > startTime) {
        let [sh, sm] = startTime.split(':').map(Number);
        const [eh, em] = endTime.split(':').map(Number);
        while (sh < eh || (sh === eh && sm < em)) {
          times.push(`${String(sh).padStart(2, '0')}:${String(sm).padStart(2, '0')}`);
          sm += 30;
          if (sm >= 60) {
            sh += 1;
            sm = 0;
          }
        }
      } else {
        times.push(startTime);
      }

      const inserts = times.map(t => ({
        id: crypto.randomUUID(),
        barbershop_id: req.user.barbershopId,
        barber_id: barberId,
        service_id: null,
        client_id: client.id,
        date,
        start_time: t,
        end_time: t,
        status: 'blocked'
      }));

      const { error } = await supabase.from('appointments').insert(inserts);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao bloquear horário' });
    }
  });

  // Barbers (GET allowed for barber to see own profile in Agenda; mutations restricted to Owner/Master)
  api.get('/admin/barbers', authenticateToken, async (req: any, res) => {
    try {
      let query = supabase
        .from('barbers')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId);

      if (req.user.role === 'barber') {
        const ownBarberId = await resolveBarberId(req.user);
        if (!ownBarberId) return res.json([]);
        query = query.eq('id', ownBarberId);
      }

      const { data: barbersList, error } = await query;
      if (error) throw error;

      const barberIds = (barbersList || []).map((b: any) => b.id.toString());
      const [photosMap, metaMap, accountsMap] = await Promise.all([
        cloudNicheDb.getEntityPhotosMap(barberIds),
        cloudNicheDb.getBarbersMetadataMap(barberIds),
        req.user.role === 'barber'
          ? Promise.resolve({} as Record<string, { user_id: string; email: string }>)
          : cloudNicheDb.getBarberAccountsByShop(req.user.barbershopId)
      ]);

      res.json((barbersList || []).map((b: any) => ({
        ...b,
        commission_percentage: metaMap[b.id]?.commission_percentage ?? b.commission_percentage ?? 50,
        photo_url: photosMap[b.id] || b.photo_url || b.avatar_url || null,
        photoUrl: photosMap[b.id] || b.photo_url || b.avatar_url || null,
        service_ids: Array.isArray(b.service_ids) ? b.service_ids : [],
        loginEmail: accountsMap[b.id]?.email || null
      })));
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar profissionais' });
    }
  });

  api.post('/admin/barbers', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { name, commission_percentage, commissionPercentage, service_ids, photo_url, photoUrl, loginEmail, loginPassword } = req.body;
    const effectiveCommission = commission_percentage ?? commissionPercentage;
    const cleanBarberName = sanitizePlainText(name, 120);
    if (!cleanBarberName) {
      return res.status(400).json({ error: 'Nome do profissional é obrigatório.' });
    }
    if (effectiveCommission !== undefined && (!Number.isFinite(Number(effectiveCommission)) || Number(effectiveCommission) < 0 || Number(effectiveCommission) > 100)) {
      return res.status(400).json({ error: 'Comissão deve estar entre 0% e 100%.' });
    }
    try {
      // Enforce plan team limit for non-master owners
      if (req.user.role !== 'master' && !req.user.isImpersonating) {
        const [{ data: shopRow }, plansMap, { data: activeBarbers }] = await Promise.all([
          supabase.from('barbershops').select('id, plan_id').eq('id', req.user.barbershopId).maybeSingle(),
          getShopPlansMap(),
          supabase.from('barbers').select('id').eq('barbershop_id', req.user.barbershopId).eq('active', true)
        ]);
        const currentPlanId = resolveShopPlanId(shopRow || { id: req.user.barbershopId }, plansMap);
        const planMeta = getPlanMeta(currentPlanId);
        if (planMeta.maxActiveProfessionals !== null && (activeBarbers || []).length >= planMeta.maxActiveProfessionals) {
          return res.status(403).json({
            error: `Seu plano atual (${planMeta.name}) permite até ${planMeta.maxActiveProfessionals} profissional(is) ativo(s). Faça upgrade em Assinatura ou solicite ao suporte.`
          });
        }
      }

      const cleanLoginEmail = typeof loginEmail === 'string' ? loginEmail.trim().toLowerCase() : '';
      const cleanLoginPassword = typeof loginPassword === 'string' ? loginPassword : '';

      if (cleanLoginEmail) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanLoginEmail)) {
          return res.status(400).json({ error: 'Informe um e-mail válido para o acesso do profissional.' });
        }
        const pwCheck = validatePasswordStrength(cleanLoginPassword);
        if (!pwCheck.valid) {
          return res.status(400).json({ error: pwCheck.error || 'A senha do profissional deve ter no mínimo 8 caracteres com letras e números.' });
        }
        const { data: existingEmailUser } = await supabase
          .from('users')
          .select('id')
          .ilike('email', cleanLoginEmail)
          .maybeSingle();
        if (existingEmailUser) {
          return res.status(400).json({ error: 'Este e-mail já está em uso por outro usuário.' });
        }
      }

      const id = crypto.randomUUID();
      const rawFinalPhoto = photo_url || photoUrl || null;
      const finalPhoto = rawFinalPhoto ? sanitizeSafeUrl(rawFinalPhoto) : null;
      if (rawFinalPhoto && !finalPhoto) {
        return res.status(400).json({ error: 'URL da foto inválida.' });
      }

      const insertData: any = {
        id,
        barbershop_id: req.user.barbershopId,
        name: cleanBarberName,
        active: true
      };
      if (Array.isArray(service_ids)) {
        insertData.service_ids = service_ids.map((sid: any) => sanitizePlainText(sid, 100)).filter(Boolean);
      }

      let { error } = await supabase.from('barbers').insert(insertData);

      if (error && (error.code === 'PGRST204' || error.message?.includes('service_ids') || error.message?.includes('schema cache'))) {
        console.warn('[DB_FALLBACK] service_ids column not yet migrated in Supabase. Inserting without it.');
        delete insertData.service_ids;
        const retry = await supabase.from('barbers').insert(insertData);
        error = retry.error;
      }

      if (error) throw error;

      if (effectiveCommission !== undefined) {
        await cloudNicheDb.upsertBarberMetadata(id, req.user.barbershopId, Number(effectiveCommission));
      }

      if (finalPhoto) {
        await cloudNicheDb.upsertEntityPhoto(id, req.user.barbershopId, 'barber', finalPhoto);
      }

      if (cleanLoginEmail) {
        const userId = crypto.randomUUID();
        const passwordHash = await bcrypt.hash(cleanLoginPassword, 12);
        const userInsertPayload: Record<string, any> = {
          id: userId,
          barbershop_id: req.user.barbershopId,
          name: cleanBarberName,
          email: cleanLoginEmail,
          password_hash: passwordHash,
          role: 'barber',
          barber_id: id
        };
        let { error: userErr } = await supabase.from('users').insert(userInsertPayload);
        if (userErr && (userErr.message?.includes('barber_id') || userErr.message?.includes('schema cache'))) {
          delete userInsertPayload.barber_id;
          const retryUser = await supabase.from('users').insert(userInsertPayload);
          userErr = retryUser.error;
        }
        if (userErr) throw userErr;

        await cloudNicheDb.upsertBarberAccount({
          barber_id: id,
          user_id: userId,
          barbershop_id: req.user.barbershopId,
          email: cleanLoginEmail
        });
      }

      res.json({ success: true, id, photo_url: finalPhoto, loginEmail: cleanLoginEmail || null });
    } catch (error: any) {
      console.error('[CREATE_BARBER_ERROR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao criar profissional'));
    }
  });

  api.patch('/admin/barbers/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { active, name, commission_percentage, service_ids, photo_url, photoUrl, loginEmail, loginPassword, removeAccess } = req.body;
    try {
      const barberId = req.params.id;
      const shopId = req.user.barbershopId;

      const { data: targetBarber, error: targetBarberErr } = await supabase
        .from('barbers')
        .select('id, active, name')
        .eq('id', barberId)
        .eq('barbershop_id', shopId)
        .maybeSingle();
      if (targetBarberErr) throw targetBarberErr;
      if (!targetBarber) {
        return res.status(404).json({ error: 'Profissional não encontrado neste estabelecimento.' });
      }

      if (active === true && req.user.role !== 'master' && !req.user.isImpersonating) {
        const [{ data: shopRow }, plansMap, { data: activeBarbers }] = await Promise.all([
          supabase.from('barbershops').select('id, plan_id').eq('id', shopId).maybeSingle(),
          getShopPlansMap(),
          supabase.from('barbers').select('id').eq('barbershop_id', shopId).eq('active', true)
        ]);
        if (!targetBarber.active) {
          const currentPlanId = resolveShopPlanId(shopRow || { id: shopId }, plansMap);
          const planMeta = getPlanMeta(currentPlanId);
          if (planMeta.maxActiveProfessionals !== null && (activeBarbers || []).length >= planMeta.maxActiveProfessionals) {
            return res.status(403).json({
              error: `Seu plano atual (${planMeta.name}) permite até ${planMeta.maxActiveProfessionals} profissional(is) ativo(s). Faça upgrade em Assinatura.`
            });
          }
        }
      }

      const cleanLoginEmail = typeof loginEmail === 'string' ? loginEmail.trim().toLowerCase() : undefined;
      const cleanLoginPassword = typeof loginPassword === 'string' ? loginPassword : undefined;

      // Validate credentials payload before mutating
      const existingAccount = await cloudNicheDb.getBarberAccountByBarberId(barberId);
      if (!removeAccess && cleanLoginEmail !== undefined && cleanLoginEmail !== '') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanLoginEmail)) {
          return res.status(400).json({ error: 'Informe um e-mail válido para o acesso do profissional.' });
        }
        const { data: emailConflict } = await supabase
          .from('users')
          .select('id')
          .ilike('email', cleanLoginEmail)
          .maybeSingle();
        if (emailConflict && emailConflict.id !== existingAccount?.user_id) {
          return res.status(400).json({ error: 'Este e-mail já está em uso por outro usuário.' });
        }
        if (!existingAccount) {
          const pwCheck = validatePasswordStrength(cleanLoginPassword || '');
          if (!pwCheck.valid) {
            return res.status(400).json({ error: pwCheck.error || 'Defina uma senha com no mínimo 8 caracteres, com letras e números.' });
          }
        }
        if (cleanLoginPassword) {
          const pwCheck = validatePasswordStrength(cleanLoginPassword);
          if (!pwCheck.valid) {
            return res.status(400).json({ error: pwCheck.error || 'A nova senha deve ter no mínimo 8 caracteres, com letras e números.' });
          }
        }
      }

      if (commission_percentage !== undefined && (!Number.isFinite(Number(commission_percentage)) || Number(commission_percentage) < 0 || Number(commission_percentage) > 100)) {
        return res.status(400).json({ error: 'Comissão deve estar entre 0% e 100%.' });
      }

      const rawPhotoInput = photo_url !== undefined ? photo_url : photoUrl;
      const sanitizedPhoto = rawPhotoInput ? sanitizeSafeUrl(rawPhotoInput) : null;
      if (rawPhotoInput && !sanitizedPhoto) {
        return res.status(400).json({ error: 'URL da foto inválida.' });
      }

      const updateData: any = {};
      if (active !== undefined) updateData.active = Boolean(active);
      if (name !== undefined) {
        const cleanName = sanitizePlainText(name, 120);
        if (!cleanName) return res.status(400).json({ error: 'Nome inválido.' });
        updateData.name = cleanName;
      }
      if (service_ids !== undefined && Array.isArray(service_ids)) {
        updateData.service_ids = service_ids.map((sid: any) => sanitizePlainText(sid, 100)).filter(Boolean);
      }

      if (Object.keys(updateData).length > 0) {
        let { error } = await supabase
          .from('barbers')
          .update(updateData)
          .eq('id', barberId)
          .eq('barbershop_id', shopId);

        if (error && (error.code === 'PGRST204' || error.message?.includes('service_ids') || error.message?.includes('schema cache'))) {
          console.warn('[DB_FALLBACK] service_ids column not yet migrated in Supabase. Updating without it.');
          delete updateData.service_ids;
          if (Object.keys(updateData).length > 0) {
            const retry = await supabase
              .from('barbers')
              .update(updateData)
              .eq('id', barberId)
              .eq('barbershop_id', shopId);
            error = retry.error;
          } else {
            error = null;
          }
        }

        if (error) throw error;
      }

      if (commission_percentage !== undefined) {
        await cloudNicheDb.upsertBarberMetadata(barberId, shopId, Number(commission_percentage));
      }

      if (photo_url !== undefined || photoUrl !== undefined) {
        await cloudNicheDb.upsertEntityPhoto(barberId, shopId, 'barber', sanitizedPhoto);
      }

      if (removeAccess === true) {
        if (existingAccount?.user_id) {
          await supabase.from('users').delete().eq('id', existingAccount.user_id).eq('barbershop_id', shopId).eq('role', 'barber');
        }
        await cloudNicheDb.deleteBarberAccount(barberId);
      } else if (cleanLoginEmail !== undefined && cleanLoginEmail !== '') {
        if (existingAccount) {
          const userUpdate: Record<string, any> = {
            email: cleanLoginEmail,
            ...(name ? { name: sanitizePlainText(name, 120) } : {})
          };
          if (cleanLoginPassword && validatePasswordStrength(cleanLoginPassword).valid) {
            userUpdate.password_hash = await bcrypt.hash(cleanLoginPassword, 12);
            userUpdate.updated_at = new Date().toISOString();
          }
          await supabase.from('users').update(userUpdate).eq('id', existingAccount.user_id).eq('barbershop_id', shopId);
          await cloudNicheDb.upsertBarberAccount({
            barber_id: barberId,
            user_id: existingAccount.user_id,
            barbershop_id: shopId,
            email: cleanLoginEmail
          });
        } else if (cleanLoginPassword && validatePasswordStrength(cleanLoginPassword).valid) {
          const userId = crypto.randomUUID();
          const passwordHash = await bcrypt.hash(cleanLoginPassword, 12);
          const { data: barberRow } = await supabase.from('barbers').select('name').eq('id', barberId).maybeSingle();
          const userInsertPayload: Record<string, any> = {
            id: userId,
            barbershop_id: shopId,
            name: sanitizePlainText(name || barberRow?.name || 'Profissional', 120),
            email: cleanLoginEmail,
            password_hash: passwordHash,
            role: 'barber',
            barber_id: barberId
          };
          let { error: userErr } = await supabase.from('users').insert(userInsertPayload);
          if (userErr && (userErr.message?.includes('barber_id') || userErr.message?.includes('schema cache'))) {
            delete userInsertPayload.barber_id;
            const retryUser = await supabase.from('users').insert(userInsertPayload);
            userErr = retryUser.error;
          }
          if (userErr) throw userErr;

          await cloudNicheDb.upsertBarberAccount({
            barber_id: barberId,
            user_id: userId,
            barbershop_id: shopId,
            email: cleanLoginEmail
          });
        }
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error('[UPDATE_BARBER_ERROR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao atualizar profissional'));
    }
  });

  // Services (Read allowed for Agenda; mutations restricted to Owner/Master)
  api.get('/admin/services', authenticateToken, async (req: any, res) => {
    try {
      const { data: servicesList, error } = await supabase
        .from('services')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId);
      if (error) throw error;
      
      const serviceIds = (servicesList || []).map((s: any) => s.id.toString());
      const photosMap = await cloudNicheDb.getEntityPhotosMap(serviceIds);

      res.json((servicesList || []).map(s => ({
        id: s.id,
        barbershopId: s.barbershop_id,
        name: s.name,
        durationMinutes: s.duration_minutes,
        price: s.price,
        active: s.active,
        isUnderEvaluation: Boolean(s.is_under_evaluation),
        maxDurationMinutes: s.max_duration_minutes || s.duration_minutes,
        image_url: photosMap[s.id] || s.image_url || s.photo_url || null,
        imageUrl: photosMap[s.id] || s.image_url || s.photo_url || null
      })));
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar serviços' });
    }
  });

  api.post('/admin/services', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const parsed = CreateServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados do serviço inválidos.' });
    }
    const {
      name,
      durationMinutes,
      price,
      image_url,
      imageUrl,
      photo_url,
      is_under_evaluation,
      underEvaluation,
      max_duration_minutes,
      maxDurationMinutes
    } = parsed.data;
    const rawFinalImage = image_url || imageUrl || photo_url || null;
    const finalImage = rawFinalImage ? sanitizeSafeUrl(rawFinalImage) : null;
    if (rawFinalImage && !finalImage) {
      return res.status(400).json({ error: 'URL da imagem do serviço inválida.' });
    }
    const isUnderEval = Boolean(is_under_evaluation ?? underEvaluation ?? false);
    const maxDur = max_duration_minutes !== undefined ? max_duration_minutes : (maxDurationMinutes !== undefined ? maxDurationMinutes : null);

    try {
      const id = crypto.randomUUID();

      const { error } = await supabase.from('services').insert({
        id,
        barbershop_id: req.user.barbershopId,
        name: sanitizePlainText(name, 120),
        duration_minutes: Number(durationMinutes),
        price: Number(price),
        active: true,
        is_under_evaluation: isUnderEval,
        max_duration_minutes: maxDur !== null ? Number(maxDur) : null
      });
      if (error) throw error;

      // Save photo
      if (finalImage) {
        await cloudNicheDb.upsertEntityPhoto(id, req.user.barbershopId, 'service', finalImage);
      }

      res.json({ success: true, id, image_url: finalImage });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao criar serviço' });
    }
  });

  api.patch('/admin/services/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const parsed = UpdateServiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de atualização inválidos.' });
    }
    const {
      active,
      name,
      durationMinutes,
      price,
      image_url,
      imageUrl,
      photo_url,
      is_under_evaluation,
      underEvaluation,
      max_duration_minutes,
      maxDurationMinutes
    } = parsed.data;
    const rawImage = image_url !== undefined ? image_url : (imageUrl !== undefined ? imageUrl : photo_url);
    const cleanImage = rawImage ? sanitizeSafeUrl(rawImage) : null;
    if (rawImage && !cleanImage) {
      return res.status(400).json({ error: 'URL da imagem do serviço inválida.' });
    }
    const isUnderEval = is_under_evaluation !== undefined ? is_under_evaluation : underEvaluation;
    const maxDur = max_duration_minutes !== undefined ? max_duration_minutes : maxDurationMinutes;

    try {
      const { data: existingService, error: svcCheckErr } = await supabase
        .from('services')
        .select('id')
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId)
        .maybeSingle();
      if (svcCheckErr) throw svcCheckErr;
      if (!existingService) {
        return res.status(404).json({ error: 'Serviço não encontrado neste estabelecimento.' });
      }

      const updateData: any = {};
      if (active !== undefined) updateData.active = active;
      if (name !== undefined) updateData.name = sanitizePlainText(name, 120);
      if (durationMinutes !== undefined) updateData.duration_minutes = durationMinutes;
      if (price !== undefined) updateData.price = price;
      if (isUnderEval !== undefined) updateData.is_under_evaluation = Boolean(isUnderEval);
      if (maxDur !== undefined) updateData.max_duration_minutes = maxDur !== null ? Number(maxDur) : null;

      if (Object.keys(updateData).length > 0) {
        const { error } = await supabase
          .from('services')
          .update(updateData)
          .eq('id', req.params.id)
          .eq('barbershop_id', req.user.barbershopId);
        if (error) throw error;
      }

      if (image_url !== undefined || imageUrl !== undefined || photo_url !== undefined) {
        await cloudNicheDb.upsertEntityPhoto(req.params.id, req.user.barbershopId, 'service', cleanImage);
      }

      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao atualizar serviço' });
    }
  });

  api.delete('/admin/services/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      console.log(`[DELETE_SERVICE] Attempting to delete service ${req.params.id} for shop ${req.user.barbershopId}`);
      
      // First delete associated appointments because of FK constraint
      const { error: apptErr } = await supabase
        .from('appointments')
        .delete()
        .eq('service_id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);

      if (apptErr) {
        console.error('[DELETE_SERVICE_APPOINTMENTS_ERR]', apptErr);
      }

      const { error } = await supabase
        .from('services')
        .delete()
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      
      if (error) {
        console.error('[DELETE_SERVICE_ERR]', error);
        throw error;
      }
      
      res.json({ success: true });
    } catch (error: any) {
      console.error('[DELETE_SERVICE_CRASH]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao excluir serviço'));
    }
  });

  // Notifications
  api.get('/admin/notifications', authenticateToken, async (req: any, res) => {
    try {
      const { data: notifs, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      res.json(notifs || []);
    } catch (error) {
      res.status(500).json({ error: 'Erro ao buscar notificações' });
    }
  });

  api.patch('/admin/notifications/:id/read', authenticateToken, async (req: any, res) => {
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Erro ao marcar como lida' });
    }
  });

  const loadInactiveClientsForShop = async (barbershopId: string) => {
    const rawConfig = await getRawShopConfig(barbershopId);
    const { returnDays } = resolveReturnDays(rawConfig);
    const thresholdDate = new Date();
    thresholdDate.setDate(thresholdDate.getDate() - returnDays);
    const isoThreshold = thresholdDate.toISOString().split('T')[0];

    const { data: allAppointments, error: apptErr } = await supabase
      .from('appointments')
      .select(`
        date,
        status,
        clients (id, name, phone),
        barbers (name)
      `)
      .eq('barbershop_id', barbershopId)
      .order('date', { ascending: false });

    if (apptErr) throw apptErr;

    const clientMap = new Map<string, {
      id: string;
      name: string;
      phone: string;
      lastDate: string;
      lastBarberName: string;
    }>();

    allAppointments?.forEach((apt) => {
      if (!apt.clients || apt.status === 'cancelled') return;
      const c = apt.clients as any;
      if (!c?.id) return;
      if (!clientMap.has(c.id)) {
        clientMap.set(c.id, {
          id: c.id,
          name: c.name || 'Cliente',
          phone: c.phone || '',
          lastDate: apt.date,
          lastBarberName: (apt.barbers as any)?.name || 'Profissional'
        });
      } else {
        const existing = clientMap.get(c.id)!;
        if (apt.date > existing.lastDate) {
          existing.lastDate = apt.date;
          existing.lastBarberName = (apt.barbers as any)?.name || 'Profissional';
        }
      }
    });

    const inactive = Array.from(clientMap.values()).filter((c) => c.lastDate < isoThreshold);
    return { returnDays, isoThreshold, rawConfig, inactive };
  };

  // Inactive Clients (configurable return window, preserving 20-day default for existing shops)
  api.get('/admin/inactive-clients', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const { returnDays, inactive } = await loadInactiveClientsForShop(barbershopId);
      res.setHeader('X-Return-Days', String(returnDays));
      res.json(inactive);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao buscar clientes inativos' });
    }
  });

  api.get('/admin/inactive-clients/whatsapp-config', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const [{ data: shopRow }, rawConfig, queue] = await Promise.all([
        supabase
          .from('barbershops')
          .select('id, name, slug, business_type')
          .eq('id', barbershopId)
          .maybeSingle(),
        getRawShopConfig(barbershopId),
        communicationService.getInactiveReengagementQueueState(barbershopId)
      ]);

      const { returnDays } = resolveReturnDays(rawConfig);
      const config = normalizeInactiveWhatsAppConfig(rawConfig?._inactiveWhatsApp);
      const publicBase = resolvePublicWebhookBaseUrl();
      const bookingUrl =
        publicBase && shopRow?.slug
          ? `${publicBase.replace(/\/+$/, '')}/b/${encodeURIComponent(String(shopRow.slug).trim().toLowerCase())}`
          : null;

      const samplePreview = buildInactiveClientBookingMessage({
        clientName: 'Mariana',
        businessName: shopRow?.name || 'Nosso Espaço',
        segment: shopRow?.business_type || null,
        lastBarberName: 'Equipe',
        lastDate: new Date(Date.now() - Math.max(1, returnDays) * 86_400_000).toISOString().slice(0, 10),
        bookingUrl,
        templateId: config.selectedTemplateIds[0] || INACTIVE_PREPROGRAMMED_TEMPLATES[0].id,
        customIntroMessage: config.templateMode === 'custom' ? config.customIntroMessage : null
      });

      res.json({
        config,
        templates: INACTIVE_PREPROGRAMMED_TEMPLATES,
        queue,
        returnDays,
        intervalMs: INACTIVE_DISPATCH_INTERVAL_MS,
        samplePreview
      });
    } catch (error: any) {
      console.error('[INACTIVE_WA_CONFIG_GET_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao carregar configuração de envio para inativos'));
    }
  });

  api.put('/admin/inactive-clients/whatsapp-config', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const existingRaw = await getRawShopConfig(barbershopId);
      const normalized = normalizeInactiveWhatsAppConfig({
        ...(req.body || {}),
        updatedAt: new Date().toISOString()
      });

      if (normalized.templateMode === 'custom' && !normalized.customIntroMessage.trim()) {
        return res.status(400).json({
          error: 'Informe o texto da mensagem personalizada ou selecione o modo de rotação pré-programada.'
        });
      }

      const nextConfig = {
        ...existingRaw,
        _inactiveWhatsApp: normalized
      };
      await saveRawShopConfig(barbershopId, nextConfig);

      const { data: shopRow } = await supabase
        .from('barbershops')
        .select('id, name, slug, business_type')
        .eq('id', barbershopId)
        .maybeSingle();
      const { returnDays } = resolveReturnDays(nextConfig);
      const publicBase = resolvePublicWebhookBaseUrl();
      const bookingUrl =
        publicBase && shopRow?.slug
          ? `${publicBase.replace(/\/+$/, '')}/b/${encodeURIComponent(String(shopRow.slug).trim().toLowerCase())}`
          : null;

      const samplePreview = buildInactiveClientBookingMessage({
        clientName: 'Mariana',
        businessName: shopRow?.name || 'Nosso Espaço',
        segment: shopRow?.business_type || null,
        lastBarberName: 'Equipe',
        lastDate: new Date(Date.now() - Math.max(1, returnDays) * 86_400_000).toISOString().slice(0, 10),
        bookingUrl,
        templateId: normalized.selectedTemplateIds[0] || INACTIVE_PREPROGRAMMED_TEMPLATES[0].id,
        customIntroMessage: normalized.templateMode === 'custom' ? normalized.customIntroMessage : null
      });

      res.json({ ok: true, config: normalized, samplePreview });
    } catch (error: any) {
      console.error('[INACTIVE_WA_CONFIG_PUT_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao salvar configuração de envio para inativos'));
    }
  });

  api.post('/admin/inactive-clients/dispatch', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const [{ data: shopRow }, { rawConfig, inactive }] = await Promise.all([
        supabase
          .from('barbershops')
          .select('id, name, slug, business_type')
          .eq('id', barbershopId)
          .maybeSingle(),
        loadInactiveClientsForShop(barbershopId)
      ]);

      if (!shopRow) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      const requestedIds: string[] = Array.isArray(req.body?.clientIds)
        ? req.body.clientIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
        : [];
      const singleMode = requestedIds.length === 1;
      const targets =
        requestedIds.length > 0
          ? inactive.filter((c) => requestedIds.includes(String(c.id)))
          : inactive;

      if (targets.length === 0) {
        const queue = await communicationService.getInactiveReengagementQueueState(barbershopId);
        return res.status(400).json({
          error: 'Nenhum cliente inativo elegível selecionado para disparo.',
          queue
        });
      }

      const savedCfg = normalizeInactiveWhatsAppConfig(rawConfig?._inactiveWhatsApp);
      const overrideTemplateId =
        typeof req.body?.templateId === 'string' && req.body.templateId.trim()
          ? req.body.templateId.trim()
          : null;
      const effectiveCfg = normalizeInactiveWhatsAppConfig({
        ...savedCfg,
        ...(overrideTemplateId
          ? { templateMode: 'rotate', selectedTemplateIds: [overrideTemplateId] }
          : {}),
        ...(typeof req.body?.customIntroMessage === 'string' && req.body.customIntroMessage.trim()
          ? { templateMode: 'custom', customIntroMessage: req.body.customIntroMessage.trim() }
          : {})
      });

      const bypassCooldown =
        req.body?.bypassCooldown !== undefined ? Boolean(req.body.bypassCooldown) : singleMode;

      const batchResult = await communicationService.enqueueInactiveClientsReengagement({
        organizationId: barbershopId,
        businessName: shopRow.name || 'Estabelecimento',
        shopSlug: shopRow.slug || null,
        segment: shopRow.business_type || null,
        clients: targets,
        config: effectiveCfg,
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        bypassCooldown,
        dispatchFirstImmediately: true,
        ignoreQuietHours: false,
        ip: req.ip
      });

      const queue = await communicationService.getInactiveReengagementQueueState(barbershopId);

      if (!batchResult.ok && batchResult.reason === 'NO_CONNECTED_CHANNEL') {
        return res.status(409).json({
          error: 'Nenhum canal de WhatsApp conectado na Central de Comunicação.',
          code: 'NO_CONNECTED_CHANNEL',
          batch: batchResult,
          queue
        });
      }

      res.json({
        ok: true,
        batch: batchResult,
        queue
      });
    } catch (error: any) {
      console.error('[INACTIVE_WA_DISPATCH_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao iniciar envio de mensagens para clientes inativos'));
    }
  });

  api.post('/admin/inactive-clients/process-queue', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const result = await communicationService.processNextDueInactiveDispatch({
        organizationId: barbershopId,
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        ip: req.ip
      });
      const queue = await communicationService.getInactiveReengagementQueueState(barbershopId);
      res.json({ ok: true, result, queue });
    } catch (error: any) {
      console.error('[INACTIVE_WA_PROCESS_QUEUE_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao processar fila de envio'));
    }
  });

  api.post('/admin/inactive-clients/cancel-queue', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const barbershopId = req.user.barbershopId;
      const { cancelledCount } = await communicationService.cancelPendingInactiveReengagement({
        organizationId: barbershopId,
        actorUserId: req.user.userId,
        actorRole: req.user.role,
        ip: req.ip
      });
      const queue = await communicationService.getInactiveReengagementQueueState(barbershopId);
      res.json({ ok: true, cancelledCount, queue });
    } catch (error: any) {
      console.error('[INACTIVE_WA_CANCEL_QUEUE_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao cancelar fila de envio'));
    }
  });

  // --- CLIENTS ---
  api.get('/admin/clients', authenticateToken, async (req: any, res) => {
    try {
      if (req.user.role === 'barber') {
        const barberId = await resolveBarberId(req.user);
        if (!barberId) return res.json([]);
        const { data: appts, error: apptErr } = await supabase
          .from('appointments')
          .select('client_id')
          .eq('barbershop_id', req.user.barbershopId)
          .eq('barber_id', barberId);
        if (apptErr) throw apptErr;

        const clientIds = Array.from(new Set((appts || []).map((a: any) => a.client_id).filter(Boolean)));
        if (clientIds.length === 0) return res.json([]);

        const { data: scopedClients, error } = await supabase
          .from('clients')
          .select('*')
          .eq('barbershop_id', req.user.barbershopId)
          .in('id', clientIds)
          .neq('phone', '00000000000')
          .order('name');
        if (error) throw error;
        return res.json(scopedClients || []);
      }

      const { data: clientsList, error } = await supabase
        .from('clients')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .order('name');
      if (error) throw error;
      res.json(clientsList || []);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao buscar clientes' });
    }
  });

  api.post('/admin/clients', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { name, phone } = req.body;
    try {
      // Basic check for existing client
      const { data: existing } = await supabase.from('clients')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .eq('phone', phone)
        .single();
        
      if (existing) {
        return res.status(409).json({ error: 'Telefone já cadastrado' });
      }

      const id = crypto.randomUUID();
      const { error } = await supabase.from('clients').insert({
        id,
        barbershop_id: req.user.barbershopId,
        name,
        phone
      });
      if (error) throw error;
      res.json({ success: true, id });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao cadastrar cliente' });
    }
  });

  api.patch('/admin/clients/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { id } = req.params;
    const cleanName = sanitizePlainText(req.body?.name || '', 120);
    const cleanPhone = String(req.body?.phone || '').replace(/\D/g, '').slice(0, 15);

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'Informe um nome válido para o cliente.' });
    }
    if (!cleanPhone || cleanPhone.length < 8) {
      return res.status(400).json({ error: 'Informe um telefone/WhatsApp válido.' });
    }

    try {
      const { data: existingClient } = await supabase
        .from('clients')
        .select('id')
        .eq('id', id)
        .eq('barbershop_id', req.user.barbershopId)
        .maybeSingle();

      if (!existingClient) {
        return res.status(404).json({ error: 'Cliente não encontrado.' });
      }

      const { data: duplicatePhone } = await supabase
        .from('clients')
        .select('id')
        .eq('barbershop_id', req.user.barbershopId)
        .eq('phone', cleanPhone)
        .neq('id', id)
        .maybeSingle();

      if (duplicatePhone) {
        return res.status(409).json({ error: 'Já existe outro cliente cadastrado com este telefone.' });
      }

      const { data: updated, error } = await supabase
        .from('clients')
        .update({ name: cleanName, phone: cleanPhone })
        .eq('id', id)
        .eq('barbershop_id', req.user.barbershopId)
        .select('*')
        .single();

      if (error) throw error;
      res.json({ success: true, client: updated });
    } catch (error) {
      console.error('[UPDATE_CLIENT_ERR]', error);
      res.status(500).json({ error: 'Erro ao atualizar cliente' });
    }
  });

  api.post('/admin/clients/batch', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { clients } = req.body; // Array of { name, phone }
    try {
      // First get existing to avoid duplicates easily.
      const { data: existingClients } = await supabase.from('clients')
        .select('phone')
        .eq('barbershop_id', req.user.barbershopId);
        
      const existingPhones = new Set((existingClients || []).map(c => c.phone));
      const inserts = [];
      const addedPhones = new Set(existingPhones);

      for (const client of clients) {
        let cleanPhone = client.phone.replace(/\D/g, '');
        if (!cleanPhone || cleanPhone.length < 8) continue; 
        
        if (!addedPhones.has(cleanPhone)) {
          addedPhones.add(cleanPhone);
          inserts.push({
            id: crypto.randomUUID(),
            barbershop_id: req.user.barbershopId,
            name: client.name || 'Sem Nome',
            phone: cleanPhone
          });
        }
      }

      if (inserts.length > 0) {
        // Supabase bulk insert limit is typically 1000, so we chunk it to be safe
        const chunkSize = 500;
        for (let i = 0; i < inserts.length; i += chunkSize) {
          const chunk = inserts.slice(i, i + chunkSize);
          const { error } = await supabase.from('clients').insert(chunk);
          if (error) throw error;
        }
      }
      
      res.json({ success: true, count: inserts.length });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao importar clientes' });
    }
  });

  const deleteClientsForShop = async (barbershopId: string, rawIds: unknown[]) => {
    const cleanIds = Array.from(
      new Set((rawIds || []).map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (cleanIds.length === 0) {
      return { count: 0 };
    }

    console.log(`[DELETE_CLIENTS] Attempting to delete ${cleanIds.length} client(s) for shop ${barbershopId}`);

    // 1. Delete associated appointments first to satisfy FK constraints
    const { error: apptErr } = await supabase
      .from('appointments')
      .delete()
      .in('client_id', cleanIds)
      .eq('barbershop_id', barbershopId);

    if (apptErr) {
      console.error('[DELETE_CLIENTS_APPOINTMENTS_ERR]', apptErr);
      throw new Error(`Erro ao remover agendamentos do cliente: ${apptErr.message}`);
    }

    // 2. Delete associated clinical/niche records across cloud & local fallback
    await cloudNicheDb.deleteClientsData(barbershopId, cleanIds);

    // 3. Delete client records themselves
    const { data: deletedRows, error } = await supabase
      .from('clients')
      .delete()
      .in('id', cleanIds)
      .eq('barbershop_id', barbershopId)
      .select('id');

    if (error) {
      console.error('[DELETE_CLIENTS_ERR]', error);
      throw error;
    }

    const deletedCount = Array.isArray(deletedRows) ? deletedRows.length : cleanIds.length;
    console.log(`[DELETE_CLIENTS_SUCCESS] Excluded ${deletedCount} client(s).`);
    return { count: deletedCount };
  };

  api.delete('/admin/clients', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const queryIds =
      typeof req.query?.ids === 'string'
        ? req.query.ids.split(',').map((s: string) => s.trim()).filter(Boolean)
        : [];
    const ids = Array.isArray(req.body?.ids) && req.body.ids.length > 0 ? req.body.ids : queryIds;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Nenhum cliente selecionado' });
    }

    try {
      const result = await deleteClientsForShop(req.user.barbershopId, ids);
      res.json({ success: true, count: result.count });
    } catch (error: any) {
      console.error('[DELETE_CLIENTS_CRASH]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao excluir clientes'));
    }
  });

  api.post('/admin/clients/delete', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Nenhum cliente selecionado' });
    }

    try {
      const result = await deleteClientsForShop(req.user.barbershopId, ids);
      res.json({ success: true, count: result.count });
    } catch (error: any) {
      console.error('[POST_DELETE_CLIENTS_CRASH]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao excluir clientes'));
    }
  });

  api.delete('/admin/clients/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const id = String(req.params.id || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'ID do cliente inválido' });
    }

    try {
      const result = await deleteClientsForShop(req.user.barbershopId, [id]);
      if (result.count === 0) {
        return res.status(404).json({ error: 'Cliente não encontrado neste estabelecimento' });
      }
      res.json({ success: true, count: result.count });
    } catch (error: any) {
      console.error('[DELETE_SINGLE_CLIENT_CRASH]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro ao excluir cliente'));
    }
  });

  // --- CLIENT CLINICAL RECORDS & ANAMNESIS (NICHE: PSYCHOLOGY & OTHERS) ---
  api.use('/admin/clients/:id/*', authenticateToken, async (req: any, res, next) => {
    try {
      const clientId = String(req.params.id || '').trim();
      const barbershopId = req.user?.barbershopId;
      if (!clientId || !barbershopId) {
        return res.status(400).json({ error: 'Cliente inválido.' });
      }
      const { data: clientRow, error: clientCheckErr } = await supabase
        .from('clients')
        .select('id')
        .eq('id', clientId)
        .eq('barbershop_id', barbershopId)
        .maybeSingle();
      if (clientCheckErr) throw clientCheckErr;
      if (!clientRow) {
        return res.status(404).json({ error: 'Cliente não encontrado neste estabelecimento.' });
      }
      next();
    } catch (err: any) {
      console.error('[CLIENT_SCOPE_CHECK_ERR]', err);
      res.status(500).json({ error: 'Erro ao validar cliente do estabelecimento.' });
    }
  });

  api.get('/admin/clients/:id/records', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    try {
      // 1. Fetch client details
      const { data: client, error: clientErr } = await supabase
        .from('clients')
        .select('*')
        .eq('id', clientId)
        .eq('barbershop_id', barbershopId)
        .single();

      if (clientErr || !client) {
        return res.status(404).json({ error: 'Cliente não encontrado' });
      }

      // 2. Fetch clinical notes
      const notes = await cloudNicheDb.getNotesByClient(barbershopId, clientId);

      // 3. Fetch anamnesis
      const anamnesis = await cloudNicheDb.getAnamnesis(barbershopId, clientId);

      // 4. Fetch client appointments history
      const { data: appts } = await supabase
        .from('appointments')
        .select('*')
        .eq('client_id', clientId)
        .eq('barbershop_id', barbershopId)
        .order('date', { ascending: false });

      // Fetch service and barber names for human-readable display
      const { data: services } = await supabase
        .from('services')
        .select('id, name')
        .eq('barbershop_id', barbershopId);

      const { data: barbers } = await supabase
        .from('barbers')
        .select('id, name')
        .eq('barbershop_id', barbershopId);

      const apptIds = (appts || []).map((a: any) => a.id).filter(Boolean);
      const sidecarNotesMap = await cloudNicheDb.getAppointmentNotesMap(apptIds);

      const enrichedAppts = (appts || []).map(a => {
        const s = (services || []).find(srv => srv.id === a.service_id);
        const b = (barbers || []).find(brb => brb.id === a.barber_id);
        return {
          ...a,
          notes: a.notes || sidecarNotesMap[a.id] || '',
          serviceName: s?.name || 'Sessão / Consulta',
          barberName: b?.name || 'Profissional'
        };
      });

      res.json({
        client,
        notes,
        anamnesis,
        appointments: enrichedAppts
      });
    } catch (error: any) {
      console.error('[CLIENT_RECORDS_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar prontuário do cliente' });
    }
  });

  api.post('/admin/clients/:id/notes', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { 
      title, 
      content, 
      session_date, 
      session_time, 
      patient_mood, 
      therapeutic_goals, 
      techniques_used, 
      is_private 
    } = req.body;

    if (!title || !content) {
      return res.status(400).json({ error: 'Título e conteúdo da anotação são obrigatórios' });
    }

    try {
      const id = crypto.randomUUID();
      const newNote = await cloudNicheDb.createNote({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        author_name: req.user.email || 'Psicólogo(a)',
        session_date: session_date || new Date().toISOString().split('T')[0],
        session_time: session_time || undefined,
        title,
        content,
        patient_mood,
        therapeutic_goals,
        techniques_used,
        is_private: is_private !== undefined ? (is_private ? 1 : 0) : 1
      });

      res.json({ success: true, note: newNote });
    } catch (error: any) {
      console.error('[CREATE_NOTE_ERR]', error);
      res.status(500).json({ error: 'Erro ao registrar anotação clínica' });
    }
  });

  api.put('/admin/clients/:id/notes/:noteId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const noteId = req.params.noteId;
    const { 
      title, 
      content, 
      session_date, 
      session_time, 
      patient_mood, 
      therapeutic_goals, 
      techniques_used, 
      is_private 
    } = req.body;

    try {
      const updated = await cloudNicheDb.updateNote(noteId, barbershopId, {
        title,
        content,
        session_date,
        session_time,
        patient_mood,
        therapeutic_goals,
        techniques_used,
        is_private: is_private !== undefined ? (is_private ? 1 : 0) : undefined
      });

      if (!updated) {
        return res.status(404).json({ error: 'Anotação não encontrada' });
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error('[UPDATE_NOTE_ERR]', error);
      res.status(500).json({ error: 'Erro ao atualizar anotação clínica' });
    }
  });

  api.delete('/admin/clients/:id/notes/:noteId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const noteId = req.params.noteId;

    try {
      const deleted = await cloudNicheDb.deleteNote(noteId, barbershopId);
      if (!deleted) {
        return res.status(404).json({ error: 'Anotação não encontrada' });
      }
      res.json({ success: true });
    } catch (error: any) {
      console.error('[DELETE_NOTE_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir anotação' });
    }
  });

  api.post('/admin/clients/:id/anamnesis', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const {
      chief_complaint,
      history_of_problem,
      family_medical_history,
      current_medications,
      emergency_contact_name,
      emergency_contact_phone,
      notes
    } = req.body;

    try {
      const anamnesis = await cloudNicheDb.upsertAnamnesis({
        client_id: clientId,
        barbershop_id: barbershopId,
        chief_complaint,
        history_of_problem,
        family_medical_history,
        current_medications,
        emergency_contact_name,
        emergency_contact_phone,
        notes
      });

      res.json({ success: true, anamnesis });
    } catch (error: any) {
      console.error('[ANAMNESIS_ERR]', error);
      res.status(500).json({ error: 'Erro ao salvar ficha de anamnese' });
    }
  });

  // --- NICHE 2: AESTHETICS & BEAUTY (ANAMNESIS, BEFORE/AFTER PHOTOS, TOUCHUP CYCLES) ---
  api.get('/admin/clients/:id/aesthetics', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const anamnesis = await cloudNicheDb.getAestheticsAnamnesis(barbershopId, clientId);
      const photos = await cloudNicheDb.getAestheticsPhotos(barbershopId, clientId);
      const touchups = await cloudNicheDb.getAestheticsTouchups(barbershopId, clientId);

      res.json({
        anamnesis: anamnesis || {
          skin_phototype: '',
          skin_type: '',
          allergies: '',
          contraindications: '',
          main_complaints: '',
          home_care_routine: '',
          treatment_plan: '',
          notes: ''
        },
        photos: photos || [],
        touchups: touchups || []
      });
    } catch (error: any) {
      console.error('[AESTHETICS_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar dados de estética da cliente' });
    }
  });

  api.post('/admin/clients/:id/aesthetics/anamnesis', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const {
      skin_phototype,
      skin_type,
      allergies,
      contraindications,
      main_complaints,
      home_care_routine,
      treatment_plan,
      notes
    } = req.body;

    try {
      const anamnesis = await cloudNicheDb.upsertAestheticsAnamnesis({
        client_id: clientId,
        barbershop_id: barbershopId,
        skin_phototype,
        skin_type,
        allergies,
        contraindications,
        main_complaints,
        home_care_routine,
        treatment_plan,
        notes
      });

      res.json({ success: true, anamnesis });
    } catch (error: any) {
      console.error('[AESTHETICS_ANAMNESIS_ERR]', error);
      res.status(500).json({ error: 'Erro ao salvar anamnese estética' });
    }
  });

  api.post('/admin/clients/:id/aesthetics/photos', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { procedure_name, date, before_photo_url, after_photo_url, notes } = req.body;

    const cleanProcedure = sanitizePlainText(procedure_name, 150);
    if (!cleanProcedure) {
      return res.status(400).json({ error: 'Nome do procedimento é obrigatório' });
    }

    const cleanBeforeUrl = before_photo_url ? sanitizeSafeUrl(before_photo_url) : undefined;
    const cleanAfterUrl = after_photo_url ? sanitizeSafeUrl(after_photo_url) : undefined;
    if ((before_photo_url && !cleanBeforeUrl) || (after_photo_url && !cleanAfterUrl)) {
      return res.status(400).json({ error: 'URL de imagem inválida.' });
    }

    try {
      const id = crypto.randomUUID();
      const photoRecord = await cloudNicheDb.addAestheticsPhoto({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        procedure_name: cleanProcedure,
        date: sanitizePlainText(date, 20) || new Date().toISOString().split('T')[0],
        before_photo_url: cleanBeforeUrl,
        after_photo_url: cleanAfterUrl,
        notes: notes ? sanitizePlainText(notes, 1000, true) : undefined
      });

      res.json({ success: true, photo: photoRecord });
    } catch (error: any) {
      console.error('[AESTHETICS_PHOTO_ERR]', error);
      res.status(500).json({ error: 'Erro ao salvar fotos de evolução' });
    }
  });

  api.delete('/admin/clients/:id/aesthetics/photos/:photoId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const photoId = req.params.photoId;

    try {
      const deleted = await cloudNicheDb.deleteAestheticsPhoto(photoId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Registro fotográfico não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[AESTHETICS_PHOTO_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir registro fotográfico' });
    }
  });

  api.post('/admin/clients/:id/aesthetics/touchups', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { procedure_name, performed_date, return_due_date, interval_days, notes } = req.body;

    if (!procedure_name || !return_due_date) {
      return res.status(400).json({ error: 'Procedimento e data de retorno são obrigatórios' });
    }

    try {
      const id = crypto.randomUUID();
      const touchup = await cloudNicheDb.createAestheticsTouchup({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        procedure_name,
        performed_date: performed_date || new Date().toISOString().split('T')[0],
        return_due_date,
        interval_days: Number(interval_days || 15),
        status: 'pending',
        notes
      });

      res.json({ success: true, touchup });
    } catch (error: any) {
      console.error('[AESTHETICS_TOUCHUP_ERR]', error);
      res.status(500).json({ error: 'Erro ao criar alerta de retorno/retoque' });
    }
  });

  api.patch('/admin/clients/:id/aesthetics/touchups/:touchupId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const touchupId = req.params.touchupId;
    const { status } = req.body;

    if (!['pending', 'contacted', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'Status inválido' });
    }

    try {
      const updated = await cloudNicheDb.updateAestheticsTouchupStatus(touchupId, barbershopId, status);
      if (!updated) return res.status(404).json({ error: 'Alerta de retorno não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[AESTHETICS_TOUCHUP_PATCH_ERR]', error);
      res.status(500).json({ error: 'Erro ao atualizar status do retorno' });
    }
  });

  api.delete('/admin/clients/:id/aesthetics/touchups/:touchupId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const touchupId = req.params.touchupId;

    try {
      const deleted = await cloudNicheDb.deleteAestheticsTouchup(touchupId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Alerta não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[AESTHETICS_TOUCHUP_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir alerta de retorno' });
    }
  });

  // --- NICHE: PET SHOP & BANHO E TOSA ---
  api.get('/admin/clients/:id/pets', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const pets = await cloudNicheDb.getPets(barbershopId, clientId);
      res.json({ pets });
    } catch (error: any) {
      console.error('[PETS_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar pets do cliente' });
    }
  });

  api.post('/admin/clients/:id/pets', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { pet_name, species, breed, size, coat_type, birth_year, temperament, allergies_medical, special_instructions } = req.body;

    if (!pet_name) {
      return res.status(400).json({ error: 'Nome do pet é obrigatório' });
    }

    try {
      const id = crypto.randomUUID();
      const pet = await cloudNicheDb.createPet({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        pet_name,
        species: species || 'Cão',
        breed,
        size,
        coat_type,
        birth_year,
        temperament,
        allergies_medical,
        special_instructions
      });

      res.json({ success: true, pet });
    } catch (error: any) {
      console.error('[PETS_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao cadastrar pet' });
    }
  });

  api.delete('/admin/clients/:id/pets/:petId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const petId = req.params.petId;

    try {
      const deleted = await cloudNicheDb.deletePet(petId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Pet não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[PETS_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao remover pet' });
    }
  });

  // --- NICHE: OFICINA MECÂNICA & ESTÉTICA AUTOMOTIVA ---
  api.get('/admin/clients/:id/vehicles', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const vehicles = await cloudNicheDb.getVehicles(barbershopId, clientId);
      res.json({ vehicles });
    } catch (error: any) {
      console.error('[VEHICLES_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar veículos do cliente' });
    }
  });

  api.post('/admin/clients/:id/vehicles', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { plate, brand, model, year, color, current_km, next_oil_change_km, fuel_level, pre_existing_damages, notes } = req.body;

    if (!plate || !brand || !model) {
      return res.status(400).json({ error: 'Placa, marca e modelo são obrigatórios' });
    }

    try {
      const id = crypto.randomUUID();
      const vehicle = await cloudNicheDb.createVehicle({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        plate,
        brand,
        model,
        year,
        color,
        current_km: current_km ? Number(current_km) : undefined,
        next_oil_change_km: next_oil_change_km ? Number(next_oil_change_km) : undefined,
        fuel_level,
        pre_existing_damages,
        notes
      });

      res.json({ success: true, vehicle });
    } catch (error: any) {
      console.error('[VEHICLES_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao registrar veículo' });
    }
  });

  api.delete('/admin/clients/:id/vehicles/:vehicleId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const vehicleId = req.params.vehicleId;

    try {
      const deleted = await cloudNicheDb.deleteVehicle(vehicleId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Veículo não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[VEHICLES_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao remover veículo' });
    }
  });

  // --- NICHE: BARBEARIA & SALÃO (PREFERÊNCIAS & COLORAÇÃO) ---
  api.get('/admin/clients/:id/style-preferences', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const preferences = await cloudNicheDb.getStylePreferences(barbershopId, clientId);
      res.json({
        preferences: preferences || {
          hair_cut_style: '',
          beard_style: '',
          blade_sizes: '',
          hair_color_formula: '',
          shampoo_preference: '',
          aftershave_allergies: '',
          notes: ''
        }
      });
    } catch (error: any) {
      console.error('[STYLE_PREFS_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar preferências de estilo' });
    }
  });

  api.post('/admin/clients/:id/style-preferences', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { hair_cut_style, beard_style, blade_sizes, hair_color_formula, shampoo_preference, aftershave_allergies, notes } = req.body;

    try {
      const preferences = await cloudNicheDb.upsertStylePreferences({
        client_id: clientId,
        barbershop_id: barbershopId,
        hair_cut_style,
        beard_style,
        blade_sizes,
        hair_color_formula,
        shampoo_preference,
        aftershave_allergies,
        notes
      });

      res.json({ success: true, preferences });
    } catch (error: any) {
      console.error('[STYLE_PREFS_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao salvar preferências de estilo e coloração' });
    }
  });

  // --- NICHE: PERSONAL TRAINER & PILATES & NUTRIÇÃO ---
  api.get('/admin/clients/:id/fitness-assessments', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const assessments = await cloudNicheDb.getFitnessAssessments(barbershopId, clientId);
      res.json({ assessments });
    } catch (error: any) {
      console.error('[FITNESS_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar avaliações físicas' });
    }
  });

  api.post('/admin/clients/:id/fitness-assessments', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const {
      assessment_date, weight_kg, height_cm, body_fat_pct, muscle_mass_kg,
      chest_cm, waist_cm, abdomen_cm, hips_cm, arms_cm, thighs_cm,
      physical_restrictions, training_goal, workout_prescription, notes
    } = req.body;

    try {
      const id = crypto.randomUUID();
      const assessment = await cloudNicheDb.createFitnessAssessment({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        assessment_date: assessment_date || new Date().toISOString().split('T')[0],
        weight_kg: weight_kg ? Number(weight_kg) : undefined,
        height_cm: height_cm ? Number(height_cm) : undefined,
        body_fat_pct: body_fat_pct ? Number(body_fat_pct) : undefined,
        muscle_mass_kg: muscle_mass_kg ? Number(muscle_mass_kg) : undefined,
        chest_cm: chest_cm ? Number(chest_cm) : undefined,
        waist_cm: waist_cm ? Number(waist_cm) : undefined,
        abdomen_cm: abdomen_cm ? Number(abdomen_cm) : undefined,
        hips_cm: hips_cm ? Number(hips_cm) : undefined,
        arms_cm: arms_cm ? Number(arms_cm) : undefined,
        thighs_cm: thighs_cm ? Number(thighs_cm) : undefined,
        physical_restrictions,
        training_goal,
        workout_prescription,
        notes
      });

      res.json({ success: true, assessment });
    } catch (error: any) {
      console.error('[FITNESS_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao salvar avaliação física' });
    }
  });

  api.delete('/admin/clients/:id/fitness-assessments/:assessmentId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const assessmentId = req.params.assessmentId;

    try {
      const deleted = await cloudNicheDb.deleteFitnessAssessment(assessmentId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Avaliação não encontrada' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[FITNESS_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir avaliação física' });
    }
  });

  // --- NICHE: TATTOO & PIERCING ---
  api.get('/admin/clients/:id/tattoo-records', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const records = await cloudNicheDb.getTattooRecords(barbershopId, clientId);
      res.json({ records });
    } catch (error: any) {
      console.error('[TATTOO_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar registros de tatuagem/piercing' });
    }
  });

  api.post('/admin/clients/:id/tattoo-records', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const { title, placement, style, needle_batch, ink_batch, session_date, healing_stage, consent_signed, aftercare_instructions, notes } = req.body;

    if (!title || !placement) {
      return res.status(400).json({ error: 'Título do projeto e local do corpo são obrigatórios' });
    }

    try {
      const id = crypto.randomUUID();
      const record = await cloudNicheDb.createTattooRecord({
        id,
        barbershop_id: barbershopId,
        client_id: clientId,
        title,
        placement,
        style,
        needle_batch,
        ink_batch,
        session_date: session_date || new Date().toISOString().split('T')[0],
        healing_stage: healing_stage || 'Recente',
        consent_signed: consent_signed !== undefined ? (consent_signed ? 1 : 0) : 1,
        aftercare_instructions,
        notes
      });

      res.json({ success: true, record });
    } catch (error: any) {
      console.error('[TATTOO_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao registrar sessão de tatuagem/piercing' });
    }
  });

  api.delete('/admin/clients/:id/tattoo-records/:recordId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const recordId = req.params.recordId;

    try {
      const deleted = await cloudNicheDb.deleteTattooRecord(recordId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Registro não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[TATTOO_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir registro de tatuagem' });
    }
  });

  // --- NICHE: PROJETOS CRIATIVOS (MARCENARIA, ARQUITETURA, FOTOGRAFIA, AUDIOVISUAL) ---
  api.get('/admin/clients/:id/creative-projects', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;

    try {
      const projects = await cloudNicheDb.getCreativeProjects(barbershopId, clientId);
      res.json({ projects });
    } catch (error: any) {
      console.error('[CREATIVE_PROJECTS_GET_ERR]', error);
      res.status(500).json({ error: 'Erro ao carregar projetos e produções' });
    }
  });

  api.post('/admin/clients/:id/creative-projects', authenticateToken, async (req: any, res) => {
    const clientId = req.params.id;
    const barbershopId = req.user.barbershopId;
    const {
      segment_type,
      project_title,
      category_or_style,
      location_or_room,
      dimensions_or_scope,
      materials_or_specs,
      status,
      delivery_date,
      deliverable_link,
      estimated_value,
      notes
    } = req.body;

    const cleanTitle = sanitizePlainText(project_title, 150);
    if (!cleanTitle) {
      return res.status(400).json({ error: 'O título do projeto / ensaio é obrigatório.' });
    }

    const cleanDeliverableUrl = deliverable_link ? sanitizeSafeUrl(deliverable_link) : undefined;
    if (deliverable_link && !cleanDeliverableUrl) {
      return res.status(400).json({ error: 'Link de entrega inválido. Utilize http:// ou https://.' });
    }

    try {
      const project = await cloudNicheDb.createCreativeProject({
        id: crypto.randomUUID(),
        barbershop_id: barbershopId,
        client_id: clientId,
        segment_type: sanitizePlainText(segment_type, 60) || 'woodwork',
        project_title: cleanTitle,
        category_or_style: category_or_style ? sanitizePlainText(category_or_style, 120) : undefined,
        location_or_room: location_or_room ? sanitizePlainText(location_or_room, 120) : undefined,
        dimensions_or_scope: dimensions_or_scope ? sanitizePlainText(dimensions_or_scope, 300) : undefined,
        materials_or_specs: materials_or_specs ? sanitizePlainText(materials_or_specs, 500, true) : undefined,
        status: status ? sanitizePlainText(status, 80) : 'Briefing / Orçamento',
        delivery_date: delivery_date ? sanitizePlainText(delivery_date, 20) : undefined,
        deliverable_link: cleanDeliverableUrl,
        estimated_value: estimated_value !== undefined && estimated_value !== '' && Number.isFinite(Number(estimated_value)) ? Number(estimated_value) : undefined,
        notes: notes ? sanitizePlainText(notes, 1000, true) : undefined
      });

      res.json({ success: true, project });
    } catch (error: any) {
      console.error('[CREATIVE_PROJECTS_POST_ERR]', error);
      res.status(500).json({ error: 'Erro ao registrar projeto' });
    }
  });

  api.patch('/admin/clients/:id/creative-projects/:projectId/status', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const projectId = req.params.projectId;
    const { status } = req.body;

    if (!status || !String(status).trim()) {
      return res.status(400).json({ error: 'Status é obrigatório.' });
    }

    try {
      const updated = await cloudNicheDb.updateCreativeProjectStatus(projectId, barbershopId, String(status).trim());
      if (!updated) return res.status(404).json({ error: 'Projeto não encontrado.' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[CREATIVE_PROJECTS_PATCH_ERR]', error);
      res.status(500).json({ error: 'Erro ao atualizar status do projeto' });
    }
  });

  api.delete('/admin/clients/:id/creative-projects/:projectId', authenticateToken, async (req: any, res) => {
    const barbershopId = req.user.barbershopId;
    const projectId = req.params.projectId;

    try {
      const deleted = await cloudNicheDb.deleteCreativeProject(projectId, barbershopId);
      if (!deleted) return res.status(404).json({ error: 'Projeto não encontrado' });
      res.json({ success: true });
    } catch (error: any) {
      console.error('[CREATIVE_PROJECTS_DEL_ERR]', error);
      res.status(500).json({ error: 'Erro ao excluir projeto' });
    }
  });

  // --- CAMPAIGNS (Owner / Master only) ---
  api.post('/admin/campaigns', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    const { name, messageTemplate, daysActive } = req.body;
    try {
      const expirationDate = new Date();
      expirationDate.setDate(expirationDate.getDate() + Number(daysActive || 7));
      
      const id = crypto.randomUUID();
      const { error } = await supabase.from('notifications').insert({
        id,
        barbershop_id: req.user.barbershopId,
        type: 'campaign',
        title: name,
        message: JSON.stringify({
          template: messageTemplate,
          expiresAt: expirationDate.toISOString()
        })
      });
      if (error) throw error;
      res.json({ success: true, id });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao criar campanha' });
    }
  });

  api.get('/admin/campaigns', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { data: campaignRows, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('barbershop_id', req.user.barbershopId)
        .eq('type', 'campaign')
        .order('created_at', { ascending: false });
        
      if (error) throw error;

      const nowStr = new Date().toISOString();
      const activeCampaigns = [];
      const expiredIds = [];

      for (const row of (campaignRows || [])) {
        try {
          const data = JSON.parse(row.message);
          if (data.expiresAt < nowStr) {
            expiredIds.push(row.id);
          } else {
            activeCampaigns.push(row);
          }
        } catch(e) { }
      }

      // Cleanup expired campaigns (auto-delete after 7 days logic)
      if (expiredIds.length > 0) {
        await supabase.from('notifications').delete().in('id', expiredIds).eq('barbershop_id', req.user.barbershopId);
      }

      res.json(activeCampaigns);
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao carregar campanhas' });
    }
  });

  api.delete('/admin/campaigns/:id', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', req.params.id)
        .eq('barbershop_id', req.user.barbershopId);
      if (error) throw error;
      res.json({ success: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: 'Erro ao excluir campanha' });
    }
  });

  // Seed endpoint
  // --- MASTER ADMIN ROUTES ---

  // Create new shop + master user
  api.post('/admin/master/shops', authenticateToken, requireMaster, async (req, res) => {
    const { name, slug, email, password, segment, plan_id, planId, phone, whatsapp, expires_at } = req.body;
    const cleanName = sanitizePlainText(name, 120);
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!cleanName || !slug || !cleanEmail || !password) {
      return res.status(400).json({ error: 'Todos os campos são obrigatórios' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'E-mail do administrador inválido.' });
    }

    const pwCheck = validatePasswordStrength(String(password));
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error || 'A senha deve ter no mínimo 8 caracteres, com letras e números.' });
    }

    try {
      const cleanSlug = standardizeSlug(slug);
      if (cleanSlug.length < 3 || RESERVED_SLUGS.has(cleanSlug)) {
        return res.status(400).json({ error: 'Slug inválido ou reservado.' });
      }
      
      // Check if slug taken
      const { data: existingShop } = await supabase
        .from('barbershops')
        .select('id')
        .eq('slug', cleanSlug)
        .maybeSingle();

      if (existingShop) {
        return res.status(400).json({ error: 'Este link (slug) já está em uso.' });
      }

      // Check if email taken
      const { data: existingUser } = await supabase
        .from('users')
        .select('id')
        .ilike('email', cleanEmail)
        .maybeSingle();

      if (existingUser) {
        return res.status(400).json({ error: 'Este email já está cadastrado.' });
      }

      // Create shop with segment / business_type / plan_id
      const shopId = crypto.randomUUID();
      const shopType = req.body.business_type || req.body.businessType || segment || 'barbershop';
      const targetPlanId = normalizePlanId(plan_id || planId || 'trial');
      const cleanContact = whatsapp || phone ? sanitizePlainText(whatsapp || phone, 40) : null;
      const defaultExpires = expires_at || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const insertShopPayload: Record<string, any> = {
        id: shopId,
        name: cleanName,
        slug: cleanSlug,
        segment: shopType,
        plan_id: targetPlanId,
        whatsapp: cleanContact,
        phone: cleanContact,
        is_blocked: false,
        expires_at: defaultExpires
      };

      let { error: shopErr } = await supabase.from('barbershops').insert(insertShopPayload);
      if (shopErr && (shopErr.code === 'PGRST204' || shopErr.message?.includes('plan_id') || shopErr.message?.includes('schema cache'))) {
        delete insertShopPayload.plan_id;
        const retry = await supabase.from('barbershops').insert(insertShopPayload);
        shopErr = retry.error;
      }

      if (shopErr) throw shopErr;

      await setShopPlan(shopId, targetPlanId);

      // Create Admin User
      const userId = crypto.randomUUID();
      const passwordHash = await bcrypt.hash(String(password), 12);
      const { error: userErr } = await supabase
        .from('users')
        .insert({
          id: userId,
          barbershop_id: shopId,
          name: `${cleanName} Admin`,
          email: cleanEmail,
          password_hash: passwordHash,
          role: 'admin'
        });

      if (userErr) throw userErr;

      res.json({ 
        success: true, 
        message: 'Estabelecimento e administrador criados com sucesso!', 
        shop: { id: shopId, name: cleanName, slug: cleanSlug, plan_id: targetPlanId, plan_name: getPlanMeta(targetPlanId).name },
        admin: { email: cleanEmail }
      });
    } catch (e: any) {
      console.error('[MASTER_CREATE_SHOP_ERROR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao criar estabelecimento'));
    }
  });

  // Create or reset a Full Showcase / Demo Admin Profile (all 17 niches, Virtual Store, Delivery Menu, WhatsApp Bots — strictly NO Master Panel access)
  api.post('/admin/master/showcase-profile', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      const cleanEmail = String(req.body?.email || 'demo@doisemepro.com').trim().toLowerCase();
      const rawPassword = String(req.body?.password || '');
      const cleanSlug = standardizeSlug(String(req.body?.slug || 'doiseme-demo'));
      const requestedSegment = String(req.body?.initialSegment || 'beauty_salon').trim().toLowerCase();
      const targetSegment = isValidShowcaseSegment(requestedSegment) ? requestedSegment : 'beauty_salon';

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido para o perfil de demonstração.' });
      }
      if (AUTHORIZED_MASTER_EMAILS.includes(cleanEmail)) {
        return res.status(400).json({ error: 'Não use um e-mail Master para o perfil de demonstração.' });
      }
      if (!cleanSlug || cleanSlug.length < 3 || RESERVED_SLUGS.has(cleanSlug)) {
        return res.status(400).json({ error: 'Slug inválido ou reservado. Ex: doiseme-demo' });
      }
      const pwCheck = validatePasswordStrength(rawPassword);
      if (!pwCheck.valid) {
        return res.status(400).json({
          error: pwCheck.error || 'A senha deve ter no mínimo 8 caracteres, com letras e números.'
        });
      }

      const passwordHash = await bcrypt.hash(rawPassword, 12);
      const tenYearsFromNow = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000).toISOString();

      // Check if user or showcase shop already exists
      const [{ data: existingUser }, { data: existingShopBySlug }] = await Promise.all([
        supabase.from('users').select('id, barbershop_id, role, email').ilike('email', cleanEmail).maybeSingle(),
        supabase.from('barbershops').select('id, slug, name').eq('slug', cleanSlug).maybeSingle()
      ]);

      if (existingUser && existingUser.role === 'master') {
        return res.status(400).json({ error: 'Este e-mail pertence a um administrador Master e não pode ser convertido em conta demo.' });
      }

      let shopId: string;
      let actionMode: 'created' | 'updated' = 'created';

      if (existingUser?.barbershop_id) {
        shopId = String(existingUser.barbershop_id);
        actionMode = 'updated';
        // Guard against slug collision with another shop
        if (existingShopBySlug && existingShopBySlug.id !== shopId) {
          return res.status(400).json({ error: 'Este link (slug) já pertence a outro estabelecimento.' });
        }
        await supabase
          .from('users')
          .update({
            name: 'Gestora Demo · DoisemePRO',
            password_hash: passwordHash,
            role: 'admin'
          })
          .eq('id', existingUser.id);
        await supabase
          .from('barbershops')
          .update({
            slug: cleanSlug,
            is_blocked: false,
            expires_at: tenYearsFromNow
          })
          .eq('id', shopId);
      } else {
        if (existingShopBySlug) {
          return res.status(400).json({ error: 'Este link (slug) já está em uso por outro estabelecimento. Escolha outro ou informe o e-mail da conta demo já criada.' });
        }

        shopId = crypto.randomUUID();
        const preset = getSegment(targetSegment);
        const insertShopPayload: Record<string, any> = {
          id: shopId,
          name: 'Studio Bella · Salão & Estética',
          slug: cleanSlug,
          segment: preset.id,
          plan_id: 'anual',
          whatsapp: '5541999000100',
          phone: '5541999000100',
          primary_color: preset.defaultColors.primary,
          secondary_color: preset.defaultColors.secondary,
          is_blocked: false,
          expires_at: tenYearsFromNow
        };

        let { error: shopErr } = await supabase.from('barbershops').insert(insertShopPayload);
        if (shopErr && (shopErr.code === 'PGRST204' || shopErr.message?.includes('plan_id') || shopErr.message?.includes('schema cache'))) {
          delete insertShopPayload.plan_id;
          const retry = await supabase.from('barbershops').insert(insertShopPayload);
          shopErr = retry.error;
        }
        if (shopErr) throw shopErr;

        const { error: userErr } = await supabase.from('users').insert({
          id: crypto.randomUUID(),
          barbershop_id: shopId,
          name: 'Gestora Demo · DoisemePRO',
          email: cleanEmail,
          password_hash: passwordHash,
          role: 'admin'
        });
        if (userErr) {
          await supabase.from('barbershops').delete().eq('id', shopId);
          throw userErr;
        }
      }

      // Activate annual plan, Virtual Store, and Digital Menu/Delivery on this showcase shop
      await Promise.all([
        setShopPlan(shopId, 'anual'),
        setVirtualStoreEnabledForShop(shopId, true),
        setDigitalMenuEnabledForShop(shopId, true)
      ]);

      const existingConfig = await getRawShopConfig(shopId);
      const seeded = await seedShowcaseNicheOperationalData({
        supabase,
        shopId,
        segmentId: targetSegment,
        shopSlug: cleanSlug,
        existingConfig,
        defaultSettings: DEFAULT_SETTINGS,
        saveRawShopConfig
      });

      const commResult = await seedShowcaseCommunicationHub({
        shopId,
        shopName: seeded.brandName,
        shopSlug: cleanSlug,
        actorUserId: String(req.user?.id || 'master')
      });

      res.json({
        success: true,
        mode: actionMode,
        shop: {
          id: shopId,
          name: seeded.brandName,
          slug: cleanSlug,
          segment: seeded.segmentId
        },
        credentials: {
          email: cleanEmail,
          role: 'admin'
        },
        seeded: {
          ...seeded,
          virtualStoreEnabled: true,
          digitalMenuEnabled: true,
          communicationHubSeeded: commResult.seeded
        },
        urls: {
          login: '/admin/login',
          booking: `/b/${cleanSlug}`,
          store: `/b/${cleanSlug}/loja`,
          menu: `/b/${cleanSlug}/cardapio`
        }
      });
    } catch (e: any) {
      console.error('[MASTER_SHOWCASE_PROFILE_ERROR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao criar perfil de demonstração completo'));
    }
  });

  // List all shops (Master only) — enriched with plan, permission, admin contact, virtual store access & payment totals
  api.get('/admin/master/shops', authenticateToken, requireMaster, async (req, res) => {
    try {
      const [
        { data: shopsRows, error },
        { data: usersRows },
        plansMap,
        payments,
        virtualStoreEnabledShopIds,
        digitalMenuEnabledShopIds
      ] = await Promise.all([
        supabase.from('barbershops').select('*').order('created_at', { ascending: false }),
        supabase.from('users').select('id, barbershop_id, name, email, role, created_at').order('created_at', { ascending: true }),
        getShopPlansMap(),
        cloudNicheDb.getAllSaasPayments(),
        getVirtualStoreEnabledShopIds(),
        getDigitalMenuEnabledShopIds()
      ]);

      if (error) throw error;

      const usersByShop = new Map<string, any[]>();
      for (const u of usersRows || []) {
        const list = usersByShop.get(u.barbershop_id) || [];
        list.push(u);
        usersByShop.set(u.barbershop_id, list);
      }

      const paidByShop = new Map<string, { totalPaid: number; lastPaymentAt: string | null }>();
      for (const p of payments || []) {
        if (p.status !== 'approved') continue;
        const prev = paidByShop.get(p.barbershop_id) || { totalPaid: 0, lastPaymentAt: null };
        prev.totalPaid += Number(p.amount) || 0;
        const pDate = p.paid_at || p.created_at || null;
        if (pDate && (!prev.lastPaymentAt || pDate > prev.lastPaymentAt)) {
          prev.lastPaymentAt = pDate;
        }
        paidByShop.set(p.barbershop_id, prev);
      }

      const enabledStoreSet = new Set(virtualStoreEnabledShopIds);
      const enabledMenuSet = new Set(digitalMenuEnabledShopIds);

      const enriched = (shopsRows || []).map((shop: any) => {
        const shopUsers = usersByShop.get(shop.id) || [];
        const adminUser =
          shopUsers.find((u) => u.role === 'admin') ||
          shopUsers.find((u) => u.role === 'master') ||
          shopUsers.find((u) => u.role !== 'barber') ||
          shopUsers[0] ||
          null;
        const planId = resolveShopPlanId(shop, plansMap);
        const planMeta = getPlanMeta(planId);
        const payStats = paidByShop.get(shop.id) || { totalPaid: 0, lastPaymentAt: null };

        return {
          ...shop,
          plan_id: planId,
          plan_name: planMeta.name,
          plan_monthly_price: planMeta.monthlyPrice,
          admin_name: adminUser?.name || null,
          admin_email: adminUser?.email || null,
          contact_whatsapp: shop.whatsapp || shop.phone || '',
          total_paid: Number(payStats.totalPaid.toFixed(2)),
          last_payment_at: payStats.lastPaymentAt,
          virtual_store_enabled: shop.id === 'shop-1' || enabledStoreSet.has(shop.id),
          digital_menu_enabled: shop.id === 'shop-1' || enabledMenuSet.has(shop.id)
        };
      });

      res.json(enriched);
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao buscar lojas'));
    }
  });

  // Update shop plan, permission & optional manual payment recording (Master only)
  api.patch('/admin/master/shops/:id/plan', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const {
        plan_id,
        planId,
        is_blocked,
        expires_at,
        extend_days,
        record_payment,
        payment_amount,
        billing_cycle
      } = req.body;

      const rawPlan = plan_id || planId;
      if (!rawPlan) {
        return res.status(400).json({ error: 'Informe o nível do plano (plan_id).' });
      }

      const { data: existingShop, error: fetchErr } = await supabase
        .from('barbershops')
        .select('id, name, expires_at, is_blocked')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr) throw fetchErr;
      if (!existingShop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      const targetPlanId = await setShopPlan(id, String(rawPlan));
      const planMeta = getPlanMeta(targetPlanId);

      const shopUpdates: Record<string, any> = {};
      let finalBlocked = Boolean(existingShop.is_blocked);
      let finalExpiresAt = existingShop.expires_at || null;

      if (typeof is_blocked === 'boolean') {
        shopUpdates.is_blocked = is_blocked;
        finalBlocked = is_blocked;
      }

      if (expires_at !== undefined) {
        shopUpdates.expires_at = expires_at;
        finalExpiresAt = expires_at;
      } else if (extend_days !== undefined && Number(extend_days) > 0) {
        const now = Date.now();
        const curr = existingShop.expires_at ? new Date(existingShop.expires_at).getTime() : 0;
        const base = curr > now ? curr : now;
        finalExpiresAt = new Date(base + Number(extend_days) * 24 * 60 * 60 * 1000).toISOString();
        shopUpdates.expires_at = finalExpiresAt;
      }

      if (Object.keys(shopUpdates).length > 0) {
        const { error: updErr } = await supabase
          .from('barbershops')
          .update(shopUpdates)
          .eq('id', id);
        if (updErr) throw updErr;
      }

      let recordedPayment: any = null;
      if (record_payment === true && targetPlanId !== 'trial') {
        const cycle = billing_cycle === 'annual' ? 'annual' : 'monthly';
        const defaultAmt = cycle === 'annual' ? planMeta.annualPrice : planMeta.monthlyPrice;
        const amount = payment_amount !== undefined && Number(payment_amount) > 0 ? Number(payment_amount) : defaultAmt;
        const daysAdded = Number(extend_days) > 0 ? Number(extend_days) : (cycle === 'annual' ? 365 : 30);
        const nowIso = new Date().toISOString();
        const paymentId = `pay_manual_${crypto.randomUUID()}`;

        recordedPayment = {
          id: paymentId,
          barbershop_id: id,
          plan_id: targetPlanId,
          plan_name: planMeta.name,
          amount,
          billing_cycle: cycle,
          payment_method: 'manual_master',
          external_reference: `master:${id}:${Date.now()}`,
          status: 'approved',
          days_added: daysAdded,
          paid_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso
        };
        await cloudNicheDb.createSaasPayment(recordedPayment);
        await createCommissionForSaasPayment(recordedPayment);
      }

      res.json({
        success: true,
        shop_id: id,
        plan_id: targetPlanId,
        plan_name: planMeta.name,
        is_blocked: finalBlocked,
        expires_at: finalExpiresAt,
        recordedPayment
      });
    } catch (e: any) {
      console.error('[MASTER_UPDATE_PLAN_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar plano do estabelecimento'));
    }
  });

  // Update shop admin contact phone / WhatsApp (Master only)
  api.patch('/admin/master/shops/:id/contact', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const rawContact = req.body.whatsapp ?? req.body.phone ?? '';
      const cleanContact = String(rawContact).trim() || null;

      let { error } = await supabase
        .from('barbershops')
        .update({ whatsapp: cleanContact, phone: cleanContact })
        .eq('id', id);

      if (error && (error.code === 'PGRST204' || error.message?.includes('whatsapp') || error.message?.includes('phone'))) {
        const retry = await supabase
          .from('barbershops')
          .update(error.message?.includes('whatsapp') ? { phone: cleanContact } : { whatsapp: cleanContact })
          .eq('id', id);
        error = retry.error;
      }

      if (error) throw error;
      res.json({ success: true, whatsapp: cleanContact || '' });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar contato da loja'));
    }
  });

  // Toggle block status (grant / revoke usage permission)
  api.post('/admin/master/shops/:id/toggle-block', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const { is_blocked, expires_at, extend_days_if_expired } = req.body;

      const updates: Record<string, any> = { is_blocked: Boolean(is_blocked) };
      let finalExpiresAt: string | null | undefined = undefined;

      if (expires_at !== undefined) {
        updates.expires_at = expires_at;
        finalExpiresAt = expires_at;
      } else if (is_blocked === false && extend_days_if_expired && Number(extend_days_if_expired) > 0) {
        const { data: currentShop } = await supabase
          .from('barbershops')
          .select('expires_at')
          .eq('id', id)
          .maybeSingle();
        const currExp = currentShop?.expires_at ? new Date(currentShop.expires_at).getTime() : 0;
        if (!currExp || currExp < Date.now()) {
          finalExpiresAt = new Date(Date.now() + Number(extend_days_if_expired) * 24 * 60 * 60 * 1000).toISOString();
          updates.expires_at = finalExpiresAt;
        }
      }

      const { error } = await supabase
        .from('barbershops')
        .update(updates)
        .eq('id', id);
      
      if (error) throw error;
      res.json({ success: true, is_blocked: Boolean(is_blocked), expires_at: finalExpiresAt });
    } catch (e: any) {
      res.status(500).json({ error: 'Erro ao alterar permissão de uso do estabelecimento' });
    }
  });

  // Update expiration date
  api.post('/admin/master/shops/:id/expiration', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const { expires_at } = req.body;
      
      const { error } = await supabase
        .from('barbershops')
        .update({ expires_at })
        .eq('id', id);
      
      if (error) throw error;
      res.json({ success: true, expires_at });
    } catch (e: any) {
      res.status(500).json({ error: 'Erro ao alterar data de expiração' });
    }
  });

  // Master Analytics Dashboard (Revenue + Niche + Date Range filtering)
  api.get('/admin/master/analytics', authenticateToken, requireMaster, async (req, res) => {
    try {
      const startParam = typeof req.query.start === 'string' && req.query.start.trim() ? req.query.start.trim().slice(0, 10) : '';
      const endParam = typeof req.query.end === 'string' && req.query.end.trim() ? req.query.end.trim().slice(0, 10) : '';
      const segmentFilter = typeof req.query.segment === 'string' && req.query.segment.trim() ? req.query.segment.trim() : 'all';

      const [
        { data: allShops, error: shopsErr },
        { data: allUsers },
        plansMap,
        allPayments
      ] = await Promise.all([
        supabase.from('barbershops').select('*'),
        supabase.from('users').select('id, barbershop_id, role'),
        getShopPlansMap(),
        cloudNicheDb.getAllSaasPayments()
      ]);

      if (shopsErr) throw shopsErr;

      const shopsList = allShops || [];
      const matchingShops = segmentFilter !== 'all'
        ? shopsList.filter((s: any) => (s.segment || s.business_type || 'barbershop') === segmentFilter)
        : shopsList;
      const matchingShopIds = new Set(matchingShops.map((s: any) => s.id));
      const shopLookup = new Map(shopsList.map((s: any) => [s.id, s]));

      const nowMs = Date.now();
      let activeShops = 0;
      let blockedShops = 0;
      let expiredShops = 0;
      let trialShops = 0;
      let paidShops = 0;
      let mrrEstimate = 0;

      const planCounts: Record<PlanId, { planId: PlanId; name: string; count: number; activeCount: number; mrr: number }> = {
        trial: { planId: 'trial', name: PLAN_META.trial.name, count: 0, activeCount: 0, mrr: 0 },
        essencial: { planId: 'essencial', name: PLAN_META.essencial.name, count: 0, activeCount: 0, mrr: 0 },
        profissional: { planId: 'profissional', name: PLAN_META.profissional.name, count: 0, activeCount: 0, mrr: 0 },
        premium: { planId: 'premium', name: PLAN_META.premium.name, count: 0, activeCount: 0, mrr: 0 }
      };

      const segmentStats = new Map<string, {
        segment: string;
        segmentName: string;
        shopsCount: number;
        activeShopsCount: number;
        paidShopsCount: number;
        saasRevenue: number;
        approvedPaymentsCount: number;
        mrrEstimate: number;
        ecosystemRevenue: number;
        ecosystemAppointmentsCount: number;
      }>();

      const ensureSegmentStat = (segId: string) => {
        const key = segId || 'barbershop';
        if (!segmentStats.has(key)) {
          segmentStats.set(key, {
            segment: key,
            segmentName: getSegment(key).name,
            shopsCount: 0,
            activeShopsCount: 0,
            paidShopsCount: 0,
            saasRevenue: 0,
            approvedPaymentsCount: 0,
            mrrEstimate: 0,
            ecosystemRevenue: 0,
            ecosystemAppointmentsCount: 0
          });
        }
        return segmentStats.get(key)!;
      };

      for (const s of matchingShops) {
        const segId = s.segment || s.business_type || 'barbershop';
        const segStat = ensureSegmentStat(segId);
        segStat.shopsCount += 1;

        const isBlocked = Boolean(s.is_blocked);
        const isExpired = Boolean(s.expires_at && new Date(s.expires_at).getTime() < nowMs);
        const isActive = !isBlocked && !isExpired;
        const planId = resolveShopPlanId(s, plansMap);
        const planMeta = getPlanMeta(planId);

        if (isBlocked) blockedShops += 1;
        else if (isExpired) expiredShops += 1;
        else activeShops += 1;

        if (planId === 'trial') trialShops += 1;
        else paidShops += 1;

        planCounts[planId].count += 1;
        if (isActive) {
          segStat.activeShopsCount += 1;
          planCounts[planId].activeCount += 1;
          if (planId !== 'trial') {
            segStat.paidShopsCount += 1;
            mrrEstimate += planMeta.monthlyPrice;
            planCounts[planId].mrr += planMeta.monthlyPrice;
            segStat.mrrEstimate += planMeta.monthlyPrice;
          }
        }
      }

      const inDateRange = (isoOrDate?: string | null) => {
        if (!isoOrDate) return !startParam && !endParam;
        const day = String(isoOrDate).slice(0, 10);
        if (startParam && day < startParam) return false;
        if (endParam && day > endParam) return false;
        return true;
      };

      let saasRevenue = 0;
      let manualRevenue = 0;
      let gatewayRevenue = 0;
      let approvedPaymentsCount = 0;
      let pendingPaymentsCount = 0;
      let pendingPaymentsAmount = 0;
      const filteredApprovedPayments: any[] = [];

      for (const p of allPayments || []) {
        if (!matchingShopIds.has(p.barbershop_id)) continue;
        const shop = shopLookup.get(p.barbershop_id);
        const segId = shop?.segment || shop?.business_type || 'barbershop';

        if (p.status === 'pending') {
          if (inDateRange(p.created_at)) {
            pendingPaymentsCount += 1;
            pendingPaymentsAmount += Number(p.amount) || 0;
          }
          continue;
        }

        if (p.status === 'approved') {
          const effectiveDate = p.paid_at || p.created_at;
          if (!inDateRange(effectiveDate)) continue;
          const amt = Number(p.amount) || 0;
          saasRevenue += amt;
          approvedPaymentsCount += 1;
          if (p.payment_method === 'manual_master') {
            manualRevenue += amt;
          } else {
            gatewayRevenue += amt;
          }
          const segStat = ensureSegmentStat(segId);
          segStat.saasRevenue += amt;
          segStat.approvedPaymentsCount += 1;

          filteredApprovedPayments.push({
            id: p.id,
            barbershop_id: p.barbershop_id,
            shopName: shop?.name || p.barbershop_id,
            segment: segId,
            segmentName: getSegment(segId).name,
            plan_id: p.plan_id,
            plan_name: p.plan_name,
            amount: amt,
            billing_cycle: p.billing_cycle,
            payment_method: p.payment_method,
            paid_at: effectiveDate
          });
        }
      }

      // Fetch appointments + services to calculate Store Ecosystem Revenue
      let ecosystemRevenue = 0;
      let ecosystemAppointmentsCount = 0;
      try {
        let apptQuery = supabase.from('appointments').select('id, barbershop_id, service_id, status, date');
        if (startParam) apptQuery = apptQuery.gte('date', startParam);
        if (endParam) apptQuery = apptQuery.lte('date', endParam);
        const [{ data: appts }, { data: services }] = await Promise.all([
          apptQuery,
          supabase.from('services').select('id, price')
        ]);

        const priceMap = new Map((services || []).map((sv: any) => [sv.id, Number(sv.price) || 0]));
        for (const a of appts || []) {
          if (!matchingShopIds.has(a.barbershop_id)) continue;
          ecosystemAppointmentsCount += 1;
          const shop = shopLookup.get(a.barbershop_id);
          const segStat = ensureSegmentStat(shop?.segment || shop?.business_type || 'barbershop');
          segStat.ecosystemAppointmentsCount += 1;
          if (a.status === 'completed' || a.status === 'confirmed') {
            const val = priceMap.get(a.service_id) || 0;
            ecosystemRevenue += val;
            segStat.ecosystemRevenue += val;
          }
        }
      } catch (ecoErr: any) {
        console.warn('[MASTER_ANALYTICS_ECO_WARN]', ecoErr?.message);
      }

      const filteredUsersCount = (allUsers || []).filter((u: any) => matchingShopIds.has(u.barbershop_id)).length;

      const bySegment = Array.from(segmentStats.values())
        .map((row) => ({
          ...row,
          saasRevenue: Number(row.saasRevenue.toFixed(2)),
          mrrEstimate: Number(row.mrrEstimate.toFixed(2)),
          ecosystemRevenue: Number(row.ecosystemRevenue.toFixed(2))
        }))
        .sort((a, b) => (b.saasRevenue - a.saasRevenue) || (b.mrrEstimate - a.mrrEstimate) || (b.shopsCount - a.shopsCount));

      res.json({
        filters: {
          start: startParam || null,
          end: endParam || null,
          segment: segmentFilter
        },
        summary: {
          totalShops: matchingShops.length,
          activeShops,
          blockedShops,
          expiredShops,
          trialShops,
          paidShops,
          totalUsers: filteredUsersCount,
          saasRevenue: Number(saasRevenue.toFixed(2)),
          manualRevenue: Number(manualRevenue.toFixed(2)),
          gatewayRevenue: Number(gatewayRevenue.toFixed(2)),
          approvedPaymentsCount,
          pendingPaymentsCount,
          pendingPaymentsAmount: Number(pendingPaymentsAmount.toFixed(2)),
          mrrEstimate: Number(mrrEstimate.toFixed(2)),
          ecosystemRevenue: Number(ecosystemRevenue.toFixed(2)),
          ecosystemAppointmentsCount
        },
        planBreakdown: Object.values(planCounts).map((item) => ({
          ...item,
          mrr: Number(item.mrr.toFixed(2))
        })),
        bySegment,
        recentApprovedPayments: filteredApprovedPayments.slice(0, 12)
      });
    } catch (e: any) {
      console.error('[MASTER_ANALYTICS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao calcular métricas administrativas'));
    }
  });

  // Update shop segment / business_type (Master only)
  api.patch('/admin/master/shops/:id/segment', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const rawTargetType = req.body.business_type || req.body.businessType || req.body.segment;

      if (!rawTargetType) {
        return res.status(400).json({ error: 'business_type ou segment é obrigatório' });
      }

      const targetType = getSegment(String(rawTargetType)).id;

      const { error } = await supabase
        .from('barbershops')
        .update({ 
          segment: targetType, 
          business_type: targetType, // If column exists in Supabase, update it too
          updated_at: new Date().toISOString() 
        })
        .eq('id', id);

      if (error) {
        // Fallback without business_type if column is named segment
        const { error: fallbackErr } = await supabase
          .from('barbershops')
          .update({ 
            segment: targetType, 
            updated_at: new Date().toISOString() 
          })
          .eq('id', id);

        if (fallbackErr) throw fallbackErr;
      }

      res.json({ success: true, business_type: targetType, segment: targetType });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao alterar segmento do estabelecimento'));
    }
  });

  // Impersonate a shop (Master only)
  api.post('/admin/master/impersonate/:shopId', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { shopId } = req.params;
      
      // Get the shop details to confirm it exists
      const { data: shop, error: shopError } = await supabase
        .from('barbershops')
        .select('*')
        .eq('id', shopId)
        .maybeSingle();
      
      if (shopError || !shop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      // Create a master-elevated token for this specific shop
      const token = jwt.sign({ 
        id: (req as any).user.id, 
        barbershopId: shopId, 
        role: 'master',
        email: (req as any).user.email,
        isImpersonating: true
      }, JWT_SECRET, { expiresIn: '2h' });

      setSessionCookie(res, req, token, 2 * 60 * 60 * 1000);
      recordSecurityEvent(req, {
        eventType: 'MASTER_IMPERSONATE',
        severity: 'low',
        details: `Master assumiu sessão da loja ${shop.slug} (${shopId})`
      });
      
      res.json({ success: true, token, shop });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao entrar no dashboard'));
    }
  });

  // Exit shop impersonation and restore Master session without logging out
  api.post('/admin/master/exit-impersonation', authenticateToken, requireMaster, async (req, res) => {
    try {
      const token = jwt.sign(
        {
          id: (req as any).user.id,
          barbershopId: 'shop-1',
          role: 'master',
          email: (req as any).user.email,
          isImpersonating: false
        },
        JWT_SECRET,
        { expiresIn: '24h' }
      );
      setSessionCookie(res, req, token, 24 * 60 * 60 * 1000);
      res.json({ success: true, token });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao retornar ao Painel Master'));
    }
  });

  // Generate password reset link for any shop's admin (Master only)
  api.post('/admin/master/shops/:id/reset-link', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const { data: adminUsers, error: userErr } = await supabase
        .from('users')
        .select('id, email, name, role')
        .eq('barbershop_id', id)
        .order('created_at', { ascending: true });

      if (userErr) throw userErr;
      const targetUser = (adminUsers || []).find((u: any) => u.role === 'admin') || adminUsers?.[0];
      if (!targetUser) {
        return res.status(404).json({ error: 'Nenhum usuário administrador encontrado para este estabelecimento.' });
      }

      await cloudNicheDb.invalidateUserResetTokens(targetUser.id);
      const rawToken = nodeCrypto.randomBytes(32).toString('hex');
      const tokenHash = hashResetToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await cloudNicheDb.createPasswordResetToken({
        id: crypto.randomUUID(),
        user_id: targetUser.id,
        email: targetUser.email,
        token_hash: tokenHash,
        expires_at: expiresAt,
        created_at: new Date().toISOString()
      });

      const resetUrl = `${getAppBaseUrl(req)}/admin/redefinir-senha?token=${rawToken}`;
      res.json({ success: true, resetUrl, adminEmail: targetUser.email });
    } catch (e: any) {
      console.error('[MASTER_RESET_LINK_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao gerar link de redefinição de senha'));
    }
  });

  // Delete an entire shop and all dependent data (Master only)
  const handleDeleteShopMaster = async (req: any, res: any) => {
    const { id } = req.params;
    try {
      if (!id || id === 'shop-1') {
        return res.status(400).json({ error: 'O estabelecimento raiz do sistema não pode ser excluído.' });
      }
      if (req.user?.barbershopId === id) {
        return res.status(400).json({ error: 'Você não pode excluir o estabelecimento ao qual está conectado.' });
      }

      const { data: targetShop, error: shopCheckErr } = await supabase
        .from('barbershops')
        .select('id, name, slug')
        .eq('id', id)
        .maybeSingle();

      if (shopCheckErr) throw shopCheckErr;
      if (!targetShop) {
        return res.status(404).json({ error: 'Estabelecimento não encontrado.' });
      }

      const { data: shopUsers, error: usersFetchErr } = await supabase
        .from('users')
        .select('id, role')
        .eq('barbershop_id', id);

      if (usersFetchErr) throw usersFetchErr;
      if ((shopUsers || []).some((u: any) => u.role === 'master')) {
        return res.status(400).json({ error: 'Não é permitido excluir um estabelecimento que possui usuário Master.' });
      }

      const userIds = (shopUsers || []).map((u: any) => u.id);
      console.log(`[MASTER_DELETE_SHOP] Deleting shop "${targetShop.name}" (${id}) and all child records...`);

      // 1. Delete niche/cloud/local records (notes, anamnesis, photos, touchups, pets, vehicles, saas_payments, reset tokens)
      await cloudNicheDb.deleteShopData(id, userIds);

      // 2. Delete core tables in strict foreign-key dependency order
      const deleteByShopId = async (table: string, ignoreMissing = false) => {
        const { error } = await supabase
          .from(table)
          .delete()
          .eq('barbershop_id', id);
        if (error) {
          const msg = String(error.message || '').toLowerCase();
          if (ignoreMissing && (error.code === 'PGRST205' || error.code === '42P01' || msg.includes('does not exist'))) {
            return;
          }
          throw new Error(`Falha ao limpar ${table}: ${error.message}`);
        }
      };

      await deleteByShopId('notifications', true);
      await deleteByShopId('appointments');
      await deleteByShopId('finances');
      await deleteByShopId('client_packages', true);
      await deleteByShopId('clients');
      await deleteByShopId('services');
      await deleteByShopId('barbers');
      await deleteByShopId('shop_settings');
      await deleteByShopId('users');

      // 3. Finally delete the barbershop row itself
      const { data: deletedShop, error: shopDelErr } = await supabase
        .from('barbershops')
        .delete()
        .eq('id', id)
        .select('id');

      if (shopDelErr) throw shopDelErr;
      if (!deletedShop || deletedShop.length === 0) {
        return res.status(404).json({ error: 'Estabelecimento não pôde ser removido ou já foi excluído.' });
      }

      console.log(`[MASTER_DELETE_SHOP_SUCCESS] Deleted "${targetShop.name}" (${id}).`);
      res.json({ success: true, deletedId: id, deletedName: targetShop.name });
    } catch (e: any) {
      console.error('[MASTER_DELETE_SHOP_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao excluir estabelecimento'));
    }
  };

  api.delete('/admin/master/shops/:id', authenticateToken, requireMaster, handleDeleteShopMaster);
  api.post('/admin/master/shops/:id/delete', authenticateToken, requireMaster, handleDeleteShopMaster);

  // Security Audit Logs (Master only)
  api.get('/admin/master/security-logs', authenticateToken, requireMaster, async (req, res) => {
    try {
      const rawLimit = Number(req.query.limit || 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 250) : 100;
      const logs = await cloudNicheDb.getRecentSecurityLogs(limit);
      res.json({ logs });
    } catch (e: any) {
      console.error('[MASTER_SECURITY_LOGS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao consultar logs de segurança'));
    }
  });

  // Update Support WhatsApp (Master only)
  api.post('/admin/master/support-contact', authenticateToken, requireMaster, async (req, res) => {
    try {
      const normalized = normalizeSupportWhatsapp(req.body?.whatsapp);
      if (!normalized || normalized.length < 10) {
        return res.status(400).json({ error: 'Informe um número de WhatsApp válido com DDD (ex: 5511999999999).' });
      }
      await cloudNicheDb.setPlatformSetting('support_whatsapp', normalized);
      res.json({ success: true, whatsapp: normalized });
    } catch (e: any) {
      console.error('[MASTER_SUPPORT_CONTACT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar WhatsApp do suporte'));
    }
  });

  // Cloud Persistence & Security Diagnostics (Master only)
  api.get('/admin/master/cloud-status', authenticateToken, requireMaster, async (req, res) => {
    try {
      const cloudStatus = await cloudNicheDb.checkCloudStatus();
      res.json({
        ...cloudStatus,
        security: {
          hasJwtSecret: hasJwtSecretEnv,
          hasServiceRoleKey: isBackendSupabaseConfigured(process.env),
          nodeEnv: process.env.NODE_ENV || 'development'
        }
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao verificar status da nuvem'));
    }
  });

  api.get('/admin/master/migration-sql', authenticateToken, requireMaster, async (req, res) => {
    try {
      const sqlPath = path.join(process.cwd(), 'supabase_niche_migration.sql');
      if (!fs.existsSync(sqlPath)) {
        return res.status(404).json({ error: 'Arquivo de migração não encontrado' });
      }
      const sql = fs.readFileSync(sqlPath, 'utf-8');
      res.json({ sql });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao ler script SQL'));
    }
  });

  api.post('/admin/master/migrate-niche-to-cloud', authenticateToken, requireMaster, async (req, res) => {
    try {
      const summary = await cloudNicheDb.migrateAllLocalToSupabase();
      res.json({ success: true, ...summary });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao migrar registros locais para o Supabase'));
    }
  });

  // --- SAAS PLANS, BILLING & MERCADO PAGO ---
  const SAAS_PLANS = [
    {
      id: 'premium',
      name: 'Plano Completo',
      subtitle: 'Retenção ativa, marketing de retorno e caixa no bolso',
      monthlyPrice: 139.90,
      annualPrice: 1678.80,
      promoMonthlyPrice: 139.90,
      promoAnnualPrice: 1678.80,
      highlighted: true,
      badge: 'Mais Lucrativo · Recomendado',
      features: [
        'Remarketing no WhatsApp para recuperar clientes inativos',
        'Controle financeiro completo: receitas, despesas, comissões e lucro líquido',
        'Pacotes recorrentes, combos e campanhas para lotar dias fracos',
        'Equipe e serviços ilimitados + agenda 24h para captar novos clientes',
        'Implantação assistida + Suporte VIP no WhatsApp'
      ]
    },
    {
      id: 'profissional',
      name: 'Plano Pro',
      subtitle: 'Caixa organizado, comissões automáticas e retorno recorrente',
      monthlyPrice: 119.90,
      annualPrice: 1438.80,
      promoMonthlyPrice: 119.90,
      promoAnnualPrice: 1438.80,
      highlighted: false,
      badge: 'Equipe até 4',
      features: [
        'Controle financeiro na palma da mão (caixa diário e despesas)',
        'Cálculo automático de comissões para até 4 profissionais',
        'Alertas de retorno para fidelizar clientes e reduzir sumiços',
        'Link de agendamento 24h com ficha e histórico completo do cliente'
      ]
    },
    {
      id: 'essencial',
      name: 'Agenda Individual',
      subtitle: 'Pare de perder horários e clientes trabalhando sozinho',
      monthlyPrice: 79.90,
      annualPrice: 958.80,
      promoMonthlyPrice: 79.90,
      promoAnnualPrice: 958.80,
      highlighted: false,
      badge: '1 Profissional',
      features: [
        'Link exclusivo de agendamento 24h para Instagram, Google e WhatsApp',
        'Histórico de visitas para saber exatamente quem precisa voltar',
        'Agenda inteligente sem conflitos nem furos de horário',
        'Controle essencial do faturamento diário para 1 profissional'
      ]
    }
  ];

  const buildPublicPlansList = (_promoApplied = false) =>
    SAAS_PLANS.map((plan) => ({
      id: plan.id,
      name: plan.name,
      subtitle: plan.subtitle,
      regularMonthlyPrice: plan.monthlyPrice,
      regularAnnualPrice: plan.annualPrice,
      monthlyPrice: plan.monthlyPrice,
      annualPrice: plan.annualPrice,
      promoApplied: false,
      highlighted: plan.highlighted,
      badge: plan.badge,
      features: plan.features
    }));

  const resolveShopPromoStatus = async (shopId: string) => {
    try {
      const referral = await cloudNicheDb.getReferralByShopId(shopId);
      if (!referral) {
        return { promoApplied: false, partnerCode: null as string | null, partnerFirstName: null as string | null };
      }
      const affiliate = await cloudNicheDb.getAffiliateById(referral.affiliate_id);
      const firstName = affiliate?.name ? String(affiliate.name).trim().split(/\s+/)[0] : null;
      return {
        promoApplied: false,
        partnerCode: referral.affiliate_code || affiliate?.code || null,
        partnerFirstName: firstName
      };
    } catch {
      return { promoApplied: false, partnerCode: null as string | null, partnerFirstName: null as string | null };
    }
  };

  const getMpAccessToken = async (): Promise<string> => {
    const saved = await cloudNicheDb.getPlatformSetting('mp_access_token');
    return (saved || process.env.MP_ACCESS_TOKEN || '').trim();
  };

  const getPlatformPixKey = async (): Promise<string> => {
    const saved = await cloudNicheDb.getPlatformSetting('pix_key');
    return (saved || process.env.MP_PIX_KEY || '').trim();
  };

  const getPlatformPixProfile = async () => {
    const [pixKey, receiverName, receiverCity] = await Promise.all([
      getPlatformPixKey(),
      cloudNicheDb.getPlatformSetting('pix_receiver_name'),
      cloudNicheDb.getPlatformSetting('pix_receiver_city')
    ]);
    return {
      pixKey,
      receiverName: (receiverName || 'DOISEME PRO').trim(),
      receiverCity: (receiverCity || 'SAO PAULO').trim()
    };
  };

  const getMpPaymentLinks = async (): Promise<Record<string, string>> => {
    const raw = await cloudNicheDb.getPlatformSetting('mp_payment_links');
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed ? parsed : {};
    } catch {
      return {};
    }
  };

  const KIWIFY_LINK_KEYS = [
    'premium_annual',
    'premium_monthly',
    'profissional_annual',
    'profissional_monthly',
    'essencial_annual',
    'essencial_monthly'
  ] as const;

  const SALES_PLATFORM_CHANNELS = ['propria', 'kiwify', 'eduzz', 'hotmart'] as const;
  type SalesPlatformChannel = (typeof SALES_PLATFORM_CHANNELS)[number];

  const isValidSalesChannel = (val: string): val is SalesPlatformChannel =>
    (SALES_PLATFORM_CHANNELS as readonly string[]).includes(val);

  const DEFAULT_KIWIFY_CHECKOUT_LINKS: Record<string, string> = {
    premium_annual: 'https://pay.kiwify.com.br/AdbQKln',
    premium_monthly: 'https://pay.kiwify.com.br/AdbQKln',
    profissional_annual: 'https://pay.kiwify.com.br/dCQubUk',
    profissional_monthly: 'https://pay.kiwify.com.br/dCQubUk',
    essencial_annual: 'https://pay.kiwify.com.br/m2FrUaz',
    essencial_monthly: 'https://pay.kiwify.com.br/m2FrUaz'
  };

  const getKiwifyCheckoutLinks = async (): Promise<Record<string, string>> => {
    const raw = await cloudNicheDb.getPlatformSetting('kiwify_checkout_links');
    if (!raw) return { ...DEFAULT_KIWIFY_CHECKOUT_LINKS };
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === 'object' && parsed
        ? { ...DEFAULT_KIWIFY_CHECKOUT_LINKS, ...parsed }
        : { ...DEFAULT_KIWIFY_CHECKOUT_LINKS };
    } catch {
      return { ...DEFAULT_KIWIFY_CHECKOUT_LINKS };
    }
  };

  const getPlatformSalesLinksMap = async (): Promise<Record<string, Record<string, string>>> => {
    const [rawAll, legacyKiwify] = await Promise.all([
      cloudNicheDb.getPlatformSetting('platform_sales_links'),
      getKiwifyCheckoutLinks()
    ]);
    let map: Record<string, Record<string, string>> = {};
    if (rawAll) {
      try {
        const parsed = JSON.parse(rawAll);
        if (parsed && typeof parsed === 'object') {
          map = parsed;
        }
      } catch {
        map = {};
      }
    }
    map.kiwify = { ...DEFAULT_KIWIFY_CHECKOUT_LINKS, ...legacyKiwify, ...(map.kiwify || {}) };
    return map;
  };

  const getPlatformCheckoutLinks = async (channel: SalesPlatformChannel): Promise<Record<string, string>> => {
    const all = await getPlatformSalesLinksMap();
    return all[channel] && typeof all[channel] === 'object' ? all[channel] : {};
  };

  const savePlatformCheckoutLinks = async (
    channel: SalesPlatformChannel,
    links: Record<string, string>
  ): Promise<Record<string, string>> => {
    const all = await getPlatformSalesLinksMap();
    const cleaned: Record<string, string> = {};
    for (const key of KIWIFY_LINK_KEYS) {
      if (typeof links[key] === 'string' && links[key].trim()) {
        const parsed = new URL(links[key].trim());
        if (parsed.protocol !== 'https:') {
          throw new Error(`O link (${key}) deve começar com https://.`);
        }
        cleaned[key] = parsed.toString();
      }
    }
    all[channel] = cleaned;
    await cloudNicheDb.setPlatformSetting('platform_sales_links', JSON.stringify(all));
    if (channel === 'kiwify') {
      await cloudNicheDb.setPlatformSetting('kiwify_checkout_links', JSON.stringify(cleaned));
    }
    return cleaned;
  };

  // Official Banco Central PIX BR Code (EMVCo + CRC16-CCITT)
  const formatTlv = (id: string, value: string): string => {
    const len = String(value.length).padStart(2, '0');
    return `${id}${len}${value}`;
  };

  const sanitizePixAscii = (text: string, maxLen: number): string => {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase()
      .slice(0, maxLen);
  };

  const normalizePixKeyForBrCode = (rawKey: string): string => {
    const trimmed = rawKey.trim();
    if (!trimmed) return '';
    if (trimmed.includes('@')) return trimmed.toLowerCase();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
      return trimmed.toLowerCase();
    }
    if (trimmed.startsWith('+')) {
      return '+' + trimmed.replace(/\D/g, '');
    }
    if (trimmed.includes('(') || trimmed.includes(')')) {
      const digits = trimmed.replace(/\D/g, '');
      return digits.startsWith('55') ? `+${digits}` : `+55${digits}`;
    }
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length === 13 && digitsOnly.startsWith('55')) {
      return `+${digitsOnly}`;
    }
    if (digitsOnly.length === 11 || digitsOnly.length === 14) {
      return digitsOnly;
    }
    return trimmed;
  };

  const crc16Ccitt = (payload: string): string => {
    let crc = 0xffff;
    for (let i = 0; i < payload.length; i++) {
      crc ^= payload.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        if ((crc & 0x8000) !== 0) {
          crc = ((crc << 1) ^ 0x1021) & 0xffff;
        } else {
          crc = (crc << 1) & 0xffff;
        }
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  };

  const generatePixBrCode = (params: {
    pixKey: string;
    receiverName: string;
    receiverCity: string;
    amount: number;
    txid?: string;
  }): string => {
    const normalizedKey = normalizePixKeyForBrCode(params.pixKey);
    const name = sanitizePixAscii(params.receiverName, 25) || 'DOISEME PRO';
    const city = sanitizePixAscii(params.receiverCity, 15) || 'SAO PAULO';
    const amountStr = Number(params.amount).toFixed(2);
    const txid = (params.txid || 'DOISEMEPRO').replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) || 'DOISEMEPRO';

    const merchantAccount = formatTlv('00', 'br.gov.bcb.pix') + formatTlv('01', normalizedKey);
    const additionalData = formatTlv('05', txid);

    const payloadWithoutCrc =
      formatTlv('00', '01') +
      formatTlv('26', merchantAccount) +
      formatTlv('52', '0000') +
      formatTlv('53', '986') +
      formatTlv('54', amountStr) +
      formatTlv('58', 'BR') +
      formatTlv('59', name) +
      formatTlv('60', city) +
      formatTlv('62', additionalData) +
      '6304';

    return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
  };

  const maskSecretToken = (token: string): string => {
    if (!token) return '';
    if (token.length <= 14) return '••••••••••••';
    return `${token.slice(0, 10)}••••••${token.slice(-4)}`;
  };

  const approveSaasPaymentIdempotently = async (paymentId: string, mpPaymentId?: string | null) => {
    const payment = await cloudNicheDb.getSaasPaymentById(paymentId);
    if (!payment) return { ok: false, reason: 'not_found' as const };

    if (payment.status === 'approved') {
      if (mpPaymentId && !payment.mp_payment_id) {
        await cloudNicheDb.updateSaasPayment(payment.id, { mp_payment_id: mpPaymentId });
      }
      const { data: shop } = await supabase
        .from('barbershops')
        .select('expires_at')
        .eq('id', payment.barbershop_id)
        .maybeSingle();
      return { ok: true, alreadyApproved: true, newExpiresAt: shop?.expires_at || null, payment };
    }

    const { data: shop } = await supabase
      .from('barbershops')
      .select('expires_at, is_blocked')
      .eq('id', payment.barbershop_id)
      .maybeSingle();

    const now = Date.now();
    const currentExpiry = shop?.expires_at ? new Date(shop.expires_at).getTime() : 0;
    const baseTime = currentExpiry > now ? currentExpiry : now;
    const daysAdded = Number(payment.days_added) || (payment.billing_cycle === 'annual' ? 365 : 30);
    const newExpiresAt = new Date(baseTime + daysAdded * 24 * 60 * 60 * 1000).toISOString();

    const { error: shopErr } = await supabase
      .from('barbershops')
      .update({ expires_at: newExpiresAt, is_blocked: false })
      .eq('id', payment.barbershop_id);
    if (shopErr) throw shopErr;

    const paidAt = new Date().toISOString();
    await cloudNicheDb.updateSaasPayment(payment.id, {
      status: 'approved',
      mp_payment_id: mpPaymentId || payment.mp_payment_id || null,
      paid_at: paidAt
    });

    if (payment.plan_id) {
      await setShopPlan(payment.barbershop_id, normalizePlanId(payment.plan_id));
    }

    const approvedPayment = {
      ...payment,
      status: 'approved',
      paid_at: paidAt,
      mp_payment_id: mpPaymentId || payment.mp_payment_id
    };
    await createCommissionForSaasPayment(approvedPayment);

    return {
      ok: true,
      alreadyApproved: false,
      newExpiresAt,
      payment: approvedPayment
    };
  };

  // Public SaaS Plans list (Landing Page & Affiliate Sales Page)
  api.get('/public/plans', async (req, res) => {
    try {
      const refRaw = typeof req.query.ref === 'string' ? req.query.ref : '';
      let partner: { code: string; firstName: string; niche: string | null } | null = null;
      if (refRaw) {
        const parsed = AffiliateCodeSchema.safeParse(refRaw);
        if (parsed.success) {
          const affiliate = await cloudNicheDb.getAffiliateByCode(parsed.data);
          if (affiliate && affiliate.active) {
            partner = {
              code: affiliate.code,
              firstName: String(affiliate.name || '').trim().split(/\s+/)[0] || 'Parceiro',
              niche: affiliate.niche || null
            };
          }
        }
      }
      res.json({ plans: buildPublicPlansList(false), trialDays: 7, promoApplied: false, partner });
    } catch {
      res.json({ plans: buildPublicPlansList(false), trialDays: 7, promoApplied: false, partner: null });
    }
  });

  // Public Kiwify Sales Page config (/vendas)
  api.get('/public/kiwify-config', async (_req, res) => {
    try {
      const [kiwifyLinks, savedWhatsapp] = await Promise.all([
        getPlatformCheckoutLinks('kiwify'),
        cloudNicheDb.getPlatformSetting('support_whatsapp')
      ]);
      const rawWhatsapp = savedWhatsapp || process.env.SUPPORT_WHATSAPP || '';
      res.json({
        channel: 'kiwify',
        plans: buildPublicPlansList(false),
        kiwifyLinks,
        checkoutLinks: kiwifyLinks,
        supportWhatsapp: normalizeSupportWhatsapp(rawWhatsapp)
      });
    } catch {
      res.json({
        channel: 'kiwify',
        plans: buildPublicPlansList(false),
        kiwifyLinks: {},
        checkoutLinks: {},
        supportWhatsapp: ''
      });
    }
  });

  // Public multi-platform sales page config (/vendas/:channel)
  api.get('/public/sales-config/:channel', async (req, res) => {
    const rawChannel = String(req.params.channel || '').trim().toLowerCase();
    const channel: SalesPlatformChannel = isValidSalesChannel(rawChannel) ? rawChannel : 'kiwify';
    try {
      const [checkoutLinks, savedWhatsapp] = await Promise.all([
        getPlatformCheckoutLinks(channel),
        cloudNicheDb.getPlatformSetting('support_whatsapp')
      ]);
      const rawWhatsapp = savedWhatsapp || process.env.SUPPORT_WHATSAPP || '';
      res.json({
        channel,
        plans: buildPublicPlansList(false),
        checkoutLinks,
        supportWhatsapp: normalizeSupportWhatsapp(rawWhatsapp)
      });
    } catch {
      res.json({
        channel,
        plans: buildPublicPlansList(false),
        checkoutLinks: {},
        supportWhatsapp: ''
      });
    }
  });

  // Public site/sales-page visit & link click tracking (per affiliate platform channel)
  api.post('/public/sales-metrics/event', affiliateClickLimiter, async (req, res) => {
    try {
      const rawChannel = String(req.body?.channel || '').trim().toLowerCase();
      if (!isValidSalesChannel(rawChannel)) {
        return res.json({ ok: false });
      }
      const eventType = req.body?.eventType === 'click' ? 'click' : req.body?.eventType === 'visit' ? 'visit' : null;
      if (!eventType) {
        return res.json({ ok: false });
      }
      const rawVisitorId =
        typeof req.body?.visitorId === 'string'
          ? req.body.visitorId.trim().slice(0, 80)
          : '';
      const rawIp = String(req.ip || req.headers['x-forwarded-for'] || 'anon').split(',')[0].trim();
      const rawUa = String(req.headers['user-agent'] || '').slice(0, 120);
      const fingerprintSource = rawVisitorId
        ? `${rawChannel}|vid:${rawVisitorId}`
        : `${rawChannel}|ip:${rawIp}|ua:${rawUa}`;
      const visitorHash = nodeCrypto
        .createHash('sha256')
        .update(fingerprintSource)
        .digest('hex')
        .slice(0, 24);
      const planKey = typeof req.body?.planKey === 'string' ? req.body.planKey.trim().slice(0, 48) : null;
      await cloudNicheDb.recordSalesChannelEvent(rawChannel, eventType, visitorHash, planKey);
      return res.json({ ok: true });
    } catch {
      return res.json({ ok: false });
    }
  });

  // Master: Sales channels overview (Própria, Kiwify, Eduzz, Hotmart) with visits & link clicks
  api.get('/admin/master/sales-channels', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const [metricsMap, linksMap, affiliateClicksMap] = await Promise.all([
        cloudNicheDb.getSalesChannelMetricsMap(),
        getPlatformSalesLinksMap(),
        cloudNicheDb.getAffiliateClicksMap()
      ]);

      const channelMeta: Record<
        SalesPlatformChannel,
        { name: string; subtitle: string; path: string; altPath: string; badge: string }
      > = {
        propria: {
          name: 'Plataforma Própria',
          subtitle: 'Site principal (/) + página direta /vendas/propria com PIX e Mercado Pago',
          path: '/vendas/propria',
          altPath: '/',
          badge: 'Site & Afiliados Próprios'
        },
        kiwify: {
          name: 'Kiwify',
          subtitle: 'Página de vendas dedicada e checkout recorrente na Kiwify',
          path: '/vendas/kiwify',
          altPath: '/vendas',
          badge: 'Marketplace Kiwify'
        },
        eduzz: {
          name: 'Eduzz',
          subtitle: 'Página de vendas dedicada e checkout recorrente na Eduzz',
          path: '/vendas/eduzz',
          altPath: '/eduzz',
          badge: 'Marketplace Eduzz'
        },
        hotmart: {
          name: 'Hotmart',
          subtitle: 'Página de vendas dedicada e checkout recorrente na Hotmart',
          path: '/vendas/hotmart',
          altPath: '/hotmart',
          badge: 'Marketplace Hotmart'
        }
      };

      const channels = SALES_PLATFORM_CHANNELS.map((id) => {
        const m = metricsMap[id] || {
          totalVisits: 0,
          uniqueVisits: 0,
          totalClicks: 0,
          uniqueClicks: 0,
          byPlanClicks: {},
          lastVisitedAt: null,
          lastClickedAt: null
        };
        const ctr = m.totalVisits > 0 ? Number(((m.totalClicks / m.totalVisits) * 100).toFixed(1)) : 0;
        const checkoutLinks = linksMap[id] && typeof linksMap[id] === 'object' ? linksMap[id] : {};
        const configuredLinksCount = Object.values(checkoutLinks).filter((u) => typeof u === 'string' && u.trim()).length;
        return {
          id,
          ...channelMeta[id],
          totalVisits: m.totalVisits,
          uniqueVisits: m.uniqueVisits,
          totalClicks: m.totalClicks,
          uniqueClicks: m.uniqueClicks,
          ctr,
          byPlanClicks: m.byPlanClicks || {},
          lastVisitedAt: m.lastVisitedAt,
          lastClickedAt: m.lastClickedAt,
          checkoutLinks,
          configuredLinksCount
        };
      });

      let affiliateTotalClicks = 0;
      let affiliateUniqueClicks = 0;
      for (const entry of Object.values(affiliateClicksMap)) {
        affiliateTotalClicks += entry.totalClicks || 0;
        affiliateUniqueClicks += entry.uniqueClicks || 0;
      }

      const totalVisits = channels.reduce((sum, c) => sum + c.totalVisits, 0);
      const uniqueVisits = channels.reduce((sum, c) => sum + c.uniqueVisits, 0);
      const totalClicks = channels.reduce((sum, c) => sum + c.totalClicks, 0);
      const uniqueClicks = channels.reduce((sum, c) => sum + c.uniqueClicks, 0);
      const avgCtr = totalVisits > 0 ? Number(((totalClicks / totalVisits) * 100).toFixed(1)) : 0;

      res.json({
        summary: {
          totalVisits,
          uniqueVisits,
          totalClicks,
          uniqueClicks,
          avgCtr,
          affiliateTotalClicks,
          affiliateUniqueClicks
        },
        channels
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar métricas das páginas de vendas'));
    }
  });

  // Master: Save checkout links for a specific sales channel (propria, kiwify, eduzz, hotmart)
  api.post('/admin/master/sales-channels/:channel/links', authenticateToken, requireMaster, async (req, res) => {
    const rawChannel = String(req.params.channel || '').trim().toLowerCase();
    if (!isValidSalesChannel(rawChannel)) {
      return res.status(400).json({ error: 'Plataforma inválida.' });
    }
    try {
      const links = req.body?.links;
      if (!links || typeof links !== 'object') {
        return res.status(400).json({ error: 'Objeto de links inválido.' });
      }
      const savedLinks = await savePlatformCheckoutLinks(rawChannel, links);
      res.json({ success: true, channel: rawChannel, checkoutLinks: savedLinks });
    } catch (e: any) {
      res.status(400).json({ error: e?.message || 'Erro ao salvar links da plataforma.' });
    }
  });

  // Admin Billing Status & Payment History (Owner / Master only)
  api.get('/admin/billing/status', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const [{ data: shop, error }, plansMap, promoStatus] = await Promise.all([
        supabase
          .from('barbershops')
          .select('*')
          .eq('id', shopId)
          .maybeSingle(),
        getShopPlansMap(),
        resolveShopPromoStatus(shopId)
      ]);
      if (error) throw error;

      const [payments, mpToken, pixProfile, mpLinks, savedWhatsapp] = await Promise.all([
        cloudNicheDb.getSaasPaymentsByShop(shopId),
        getMpAccessToken(),
        getPlatformPixProfile(),
        getMpPaymentLinks(),
        cloudNicheDb.getPlatformSetting('support_whatsapp')
      ]);

      const supportWhatsapp = normalizeSupportWhatsapp(savedWhatsapp || process.env.SUPPORT_WHATSAPP || '');
      const isExpired = Boolean(shop?.expires_at && new Date(shop.expires_at) < new Date());
      const currentPlanId = resolveShopPlanId(shop || { id: shopId }, plansMap);
      const currentPlanMeta = getPlanMeta(currentPlanId);

      res.json({
        shop: shop
          ? {
              id: shop.id,
              name: shop.name,
              slug: shop.slug,
              segment: shop.segment,
              is_blocked: shop.is_blocked,
              expires_at: shop.expires_at,
              created_at: shop.created_at,
              plan_id: currentPlanId,
              plan_name: currentPlanMeta.name
            }
          : null,
        currentPlanId,
        currentPlanName: currentPlanMeta.name,
        isExpired,
        promoApplied: promoStatus.promoApplied,
        partnerCode: promoStatus.partnerCode,
        partnerFirstName: promoStatus.partnerFirstName,
        plans: buildPublicPlansList(promoStatus.promoApplied),
        payments,
        mpConfigured: Boolean(mpToken),
        pixKeyConfigured: Boolean(pixProfile.pixKey),
        pixKey: pixProfile.pixKey || null,
        mpLinks,
        supportWhatsapp
      });
    } catch (e: any) {
      console.error('[BILLING_STATUS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar status da assinatura'));
    }
  });

  // Apply Affiliate Promotional Coupon before checkout/PIX payment (Owner / Master only)
  api.post('/admin/billing/apply-coupon', authenticateToken, requireOwnerOrMaster, billingLimiter, async (req: any, res) => {
    try {
      const parsed = ApplyAffiliateCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Código promocional inválido.' });
      }

      const shopId = req.user.barbershopId;
      const affiliate = await cloudNicheDb.getAffiliateByCode(parsed.data.code);
      if (!affiliate || !affiliate.active) {
        return res.status(404).json({ error: 'Código promocional não encontrado ou inativo.' });
      }

      const partnerFirstName = String(affiliate.name || '').trim().split(/\s+/)[0] || 'Parceiro';
      const existingReferral = await cloudNicheDb.getReferralByShopId(shopId);
      if (existingReferral) {
        const sameAffiliate =
          existingReferral.affiliate_id === affiliate.id ||
          String(existingReferral.affiliate_code || '').toLowerCase() === String(affiliate.code || '').toLowerCase();
        if (sameAffiliate) {
          return res.json({
            success: true,
            alreadyApplied: true,
            promoApplied: false,
            partnerCode: affiliate.code,
            partnerFirstName,
            plans: buildPublicPlansList(false)
          });
        }
        return res.status(409).json({
          error: `Sua conta já possui o código de indicação ${String(existingReferral.affiliate_code || '').toUpperCase()} vinculado.`
        });
      }

      const { data: shopRow } = await supabase
        .from('barbershops')
        .select('email, phone')
        .eq('id', shopId)
        .maybeSingle();

      const ownerEmail = String(req.user.email || '').trim().toLowerCase();
      const shopEmail = String(shopRow?.email || '').trim().toLowerCase();
      const affEmail = String(affiliate.email || '').trim().toLowerCase();
      const shopPhoneDigits = String(shopRow?.phone || '').replace(/\D/g, '');
      const affPhoneDigits = String(affiliate.phone_whatsapp || '').replace(/\D/g, '');

      const sameEmail = Boolean(affEmail && (ownerEmail === affEmail || shopEmail === affEmail));
      const samePhone =
        affPhoneDigits.length >= 10 &&
        shopPhoneDigits.length >= 10 &&
        affPhoneDigits.slice(-10) === shopPhoneDigits.slice(-10);

      if (sameEmail || samePhone) {
        recordSecurityEvent(req, {
          eventType: 'AFFILIATE_SELF_REFERRAL_BLOCKED',
          severity: 'medium',
          details: `Autoindicação bloqueada ao aplicar cupom no checkout (${ownerEmail || shopEmail} -> ${affiliate.code}, shop=${shopId})`,
          userEmail: ownerEmail || shopEmail || undefined
        });
        return res.status(400).json({ error: 'Você não pode aplicar seu próprio código de parceiro na sua loja.' });
      }

      await cloudNicheDb.createReferralAttribution({
        shop_id: shopId,
        affiliate_id: affiliate.id,
        affiliate_code: affiliate.code,
        referred_email: ownerEmail || shopEmail || ''
      });

      return res.json({
        success: true,
        promoApplied: false,
        partnerCode: affiliate.code,
        partnerFirstName,
        plans: buildPublicPlansList(false)
      });
    } catch (e: any) {
      console.error('[BILLING_APPLY_COUPON_ERR]', e);
      return res.status(500).json(safeErrorResponse(e, 'Erro ao aplicar código promocional'));
    }
  });

  // Create Mercado Pago Checkout Pro Preference (Owner / Master only)
  api.post('/admin/billing/checkout', authenticateToken, requireOwnerOrMaster, billingLimiter, async (req: any, res) => {
    try {
      const parsed = BillingCheckoutSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Plano selecionado inválido.' });
      }
      const { planId, billingCycle } = parsed.data;
      const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const plan = SAAS_PLANS.find((p) => p.id === planId);
      if (!plan) {
        return res.status(400).json({ error: 'Plano selecionado inválido.' });
      }

      const mpToken = await getMpAccessToken();
      if (!mpToken) {
        return res.status(400).json({
          error: 'Mercado Pago ainda não configurado no Painel Master. Utilize a opção de pagamento via PIX.'
        });
      }

      const amount = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
      const daysAdded = cycle === 'annual' ? 365 : 30;
      const paymentId = `pay_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const baseUrl = getAppBaseUrl(req);
      const isHttps = baseUrl.startsWith('https://');

      await cloudNicheDb.createSaasPayment({
        id: paymentId,
        barbershop_id: req.user.barbershopId,
        plan_id: plan.id,
        plan_name: plan.name,
        amount,
        billing_cycle: cycle,
        payment_method: 'mercadopago_checkout',
        external_reference: paymentId,
        status: 'pending',
        days_added: daysAdded,
        created_at: nowIso,
        updated_at: nowIso
      });

      const preferenceBody: any = {
        items: [
          {
            id: `${plan.id}_${cycle}`,
            title: `DoisemePRO - Plano ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensal'})`,
            quantity: 1,
            currency_id: 'BRL',
            unit_price: Number(amount.toFixed(2))
          }
        ],
        external_reference: paymentId,
        back_urls: {
          success: `${baseUrl}/admin/assinatura?payment=success&ref=${paymentId}`,
          failure: `${baseUrl}/admin/assinatura?payment=failure&ref=${paymentId}`,
          pending: `${baseUrl}/admin/assinatura?payment=pending&ref=${paymentId}`
        },
        statement_descriptor: 'DOISEMEPRO'
      };

      if (req.user?.email) {
        preferenceBody.payer = { email: req.user.email };
      }
      if (isHttps) {
        preferenceBody.auto_return = 'approved';
        preferenceBody.notification_url = `${baseUrl}/api/webhooks/mercadopago`;
      }

      const mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${mpToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(preferenceBody)
      });

      const mpData: any = await mpResponse.json();
      if (!mpResponse.ok) {
        console.error('[MP_CHECKOUT_ERR]', mpData);
        await cloudNicheDb.updateSaasPayment(paymentId, { status: 'failed' });
        return res.status(400).json({
          error: mpData?.message || 'Não foi possível criar o link de pagamento no Mercado Pago. Verifique o Access Token no Painel Master.'
        });
      }

      await cloudNicheDb.updateSaasPayment(paymentId, {
        mp_preference_id: mpData.id || null
      });

      return res.json({
        paymentId,
        preferenceId: mpData.id,
        checkoutUrl: mpData.init_point || mpData.sandbox_init_point
      });
    } catch (e: any) {
      console.error('[BILLING_CHECKOUT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao iniciar checkout no Mercado Pago'));
    }
  });

  // Create Instant PIX via Mercado Pago API OR Official Banco Central BR Code (using Chave PIX)
  api.post('/admin/billing/pix', authenticateToken, requireOwnerOrMaster, billingLimiter, async (req: any, res) => {
    try {
      const parsed = BillingCheckoutSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Plano selecionado inválido.' });
      }
      const { planId, billingCycle } = parsed.data;
      const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
      const plan = SAAS_PLANS.find((p) => p.id === planId);
      if (!plan) {
        return res.status(400).json({ error: 'Plano selecionado inválido.' });
      }

      const [mpToken, pixProfile, savedWhatsapp] = await Promise.all([
        getMpAccessToken(),
        getPlatformPixProfile(),
        cloudNicheDb.getPlatformSetting('support_whatsapp')
      ]);

      const amount = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
      const daysAdded = cycle === 'annual' ? 365 : 30;
      const paymentId = `pix_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();
      const supportWhatsapp = normalizeSupportWhatsapp(savedWhatsapp || process.env.SUPPORT_WHATSAPP || '');

      const buildBrCodeResponse = async () => {
        const txid = paymentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
        const brCode = generatePixBrCode({
          pixKey: pixProfile.pixKey,
          receiverName: pixProfile.receiverName,
          receiverCity: pixProfile.receiverCity,
          amount,
          txid
        });
        const dataUrl = await QRCode.toDataURL(brCode, { width: 320, margin: 2 });
        const qrCodeBase64 = dataUrl.replace(/^data:image\/png;base64,/, '');

        return {
          mode: 'brcode_pix',
          paymentId,
          amount,
          planName: plan.name,
          billingCycle: cycle,
          pixKey: pixProfile.pixKey,
          qrCode: brCode,
          qrCodeBase64,
          supportWhatsapp
        };
      };

      if (mpToken) {
        await cloudNicheDb.createSaasPayment({
          id: paymentId,
          barbershop_id: req.user.barbershopId,
          plan_id: plan.id,
          plan_name: plan.name,
          amount,
          billing_cycle: cycle,
          payment_method: 'mercadopago_pix',
          external_reference: paymentId,
          status: 'pending',
          days_added: daysAdded,
          created_at: nowIso,
          updated_at: nowIso
        });

        const baseUrl = getAppBaseUrl(req);
        const payerEmail = req.user?.email || `assinatura+${req.user.barbershopId}@doiseme.com`;
        const pixPayload: any = {
          transaction_amount: Number(amount.toFixed(2)),
          description: `DoisemePRO - Plano ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensal'})`,
          payment_method_id: 'pix',
          external_reference: paymentId,
          payer: {
            email: payerEmail,
            first_name: 'Assinante',
            last_name: 'DoisemePRO'
          }
        };
        if (baseUrl.startsWith('https://')) {
          pixPayload.notification_url = `${baseUrl}/api/webhooks/mercadopago`;
        }

        const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${mpToken}`,
            'Content-Type': 'application/json',
            'X-Idempotency-Key': paymentId
          },
          body: JSON.stringify(pixPayload)
        });

        const mpData: any = await mpRes.json();
        if (mpRes.ok && mpData?.point_of_interaction?.transaction_data?.qr_code) {
          const tx = mpData.point_of_interaction.transaction_data;
          await cloudNicheDb.updateSaasPayment(paymentId, {
            mp_payment_id: String(mpData.id)
          });

          return res.json({
            mode: 'mercadopago_pix',
            paymentId,
            mpPaymentId: String(mpData.id),
            amount,
            planName: plan.name,
            billingCycle: cycle,
            qrCode: tx.qr_code,
            qrCodeBase64: tx.qr_code_base64 || null,
            ticketUrl: tx.ticket_url || null
          });
        }

        console.warn('[MP_PIX_WARN]', mpData?.message || mpData);
        if (!pixProfile.pixKey) {
          await cloudNicheDb.updateSaasPayment(paymentId, { status: 'failed' });
          return res.status(400).json({
            error: mpData?.message || 'Não foi possível gerar o PIX pelo Mercado Pago. Cadastre sua Chave PIX no Painel Master.'
          });
        }

        await cloudNicheDb.updateSaasPayment(paymentId, { payment_method: 'pix_manual' });
        return res.json(await buildBrCodeResponse());
      }

      if (pixProfile.pixKey) {
        await cloudNicheDb.createSaasPayment({
          id: paymentId,
          barbershop_id: req.user.barbershopId,
          plan_id: plan.id,
          plan_name: plan.name,
          amount,
          billing_cycle: cycle,
          payment_method: 'pix_manual',
          external_reference: paymentId,
          status: 'pending',
          days_added: daysAdded,
          created_at: nowIso,
          updated_at: nowIso
        });

        return res.json(await buildBrCodeResponse());
      }

      return res.status(400).json({
        error: 'Nenhuma Chave PIX foi cadastrada no Painel Master ainda.'
      });
    } catch (e: any) {
      console.error('[BILLING_PIX_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao gerar pagamento PIX'));
    }
  });

  // Register intent when tenant uses a Mercado Pago App Payment Link (created from mobile app)
  api.post('/admin/billing/link-intent', authenticateToken, requireOwnerOrMaster, billingLimiter, async (req: any, res) => {
    try {
      const parsed = BillingLinkIntentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Plano selecionado inválido.' });
      }
      const { planId } = parsed.data;
      const plan = SAAS_PLANS.find((p) => p.id === planId);
      if (!plan) {
        return res.status(400).json({ error: 'Plano selecionado inválido.' });
      }

      const links = await getMpPaymentLinks();
      const paymentUrl = links[plan.id];
      if (!paymentUrl) {
        return res.status(400).json({ error: 'Link de pagamento não configurado para este plano.' });
      }

      // App Payment Links have a fixed monthly price
      const cycle = 'monthly';
      const amount = plan.monthlyPrice;
      const daysAdded = 30;
      const paymentId = `lnk_${crypto.randomUUID()}`;
      const nowIso = new Date().toISOString();

      await cloudNicheDb.createSaasPayment({
        id: paymentId,
        barbershop_id: req.user.barbershopId,
        plan_id: plan.id,
        plan_name: plan.name,
        amount,
        billing_cycle: cycle,
        payment_method: 'mercadopago_link',
        external_reference: paymentId,
        status: 'pending',
        days_added: daysAdded,
        created_at: nowIso,
        updated_at: nowIso
      });

      return res.json({ paymentId, paymentUrl, amount, planName: plan.name });
    } catch (e: any) {
      console.error('[BILLING_LINK_INTENT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao registrar link de pagamento'));
    }
  });

  // Verify / Poll a Payment Status
  api.post('/admin/billing/verify/:paymentId', authenticateToken, requireOwnerOrMaster, billingLimiter, async (req: any, res) => {
    try {
      const payment = await cloudNicheDb.getSaasPaymentById(req.params.paymentId);
      if (!payment) {
        return res.status(404).json({ error: 'Pagamento não encontrado.' });
      }
      if (req.user.role !== 'master' && payment.barbershop_id !== req.user.barbershopId) {
        return res.status(403).json({ error: 'Acesso negado.' });
      }

      if (payment.status === 'approved') {
        const { data: shop } = await supabase
          .from('barbershops')
          .select('expires_at')
          .eq('id', payment.barbershop_id)
          .maybeSingle();
        return res.json({ status: 'approved', newExpiresAt: shop?.expires_at || null });
      }

      const mpToken = await getMpAccessToken();
      if (!mpToken) {
        return res.json({
          status: payment.status,
          message: 'Pagamento aguardando confirmação manual do administrador.'
        });
      }

      let mpPayment: any = null;
      if (payment.mp_payment_id) {
        const r = await fetch(`https://api.mercadopago.com/v1/payments/${payment.mp_payment_id}`, {
          headers: { 'Authorization': `Bearer ${mpToken}` }
        });
        if (r.ok) mpPayment = await r.json();
      } else {
        const r = await fetch(
          `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(payment.external_reference)}&sort=date_created&criteria=desc`,
          { headers: { 'Authorization': `Bearer ${mpToken}` } }
        );
        if (r.ok) {
          const searchData: any = await r.json();
          const results = searchData?.results || [];
          mpPayment = results.find((item: any) => item.status === 'approved') || results[0] || null;
        }
      }

      if (mpPayment?.status === 'approved') {
        const refMatches = !mpPayment.external_reference || mpPayment.external_reference === payment.external_reference;
        const paidAmountOk = Number(mpPayment.transaction_amount || 0) + 0.01 >= Number(payment.amount);
        const currencyOk = !mpPayment.currency_id || mpPayment.currency_id === 'BRL';
        if (refMatches && paidAmountOk && currencyOk) {
          const result = await approveSaasPaymentIdempotently(payment.id, String(mpPayment.id));
          return res.json({ status: 'approved', newExpiresAt: result.newExpiresAt });
        }
        recordSecurityEvent(req, {
          eventType: 'PAYMENT_VERIFICATION_MISMATCH',
          severity: 'high',
          details: `Pagamento ${payment.id}: esperado=${payment.amount}, MP=${mpPayment.transaction_amount}, moeda=${mpPayment.currency_id}`
        });
      }

      return res.json({
        status: mpPayment?.status || payment.status,
        message: 'Pagamento ainda pendente de confirmação no Mercado Pago.'
      });
    } catch (e: any) {
      console.error('[BILLING_VERIFY_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao verificar pagamento'));
    }
  });

  // Mercado Pago Webhook (Public, verifies HMAC signature if configured + validates directly against MP API)
  api.post('/webhooks/mercadopago', mercadoPagoWebhookLimiter, async (req, res) => {
    try {
      const rawPaymentId =
        req.body?.data?.id ||
        req.body?.id ||
        req.query?.['data.id'] ||
        req.query?.id;

      const eventType = req.body?.type || req.body?.topic || req.query?.topic;
      const mpPaymentId = rawPaymentId ? String(rawPaymentId).trim() : '';
      if (!mpPaymentId || !/^\d+$/.test(mpPaymentId) || (eventType && !String(eventType).includes('payment'))) {
        return res.status(200).json({ received: true });
      }

      const webhookSecret =
        process.env.MP_WEBHOOK_SECRET?.trim() ||
        (await cloudNicheDb.getPlatformSetting('mp_webhook_secret'))?.trim() ||
        '';
      if (webhookSecret) {
        const xSig = String(req.headers['x-signature'] || '');
        const xReqId = String(req.headers['x-request-id'] || '');
        const sigParts: Record<string, string> = {};
        xSig.split(',').forEach((kv) => {
          const [k, v] = kv.split('=').map((s) => s.trim());
          if (k && v) sigParts[k] = v;
        });
        const ts = sigParts.ts || '';
        const v1 = sigParts.v1 || '';
        if (!ts || !v1) {
          recordSecurityEvent(req, {
            eventType: 'WEBHOOK_SIGNATURE_MISSING',
            severity: 'high',
            details: `Webhook Mercado Pago sem assinatura para payment=${mpPaymentId}`
          });
          return res.status(401).json({ error: 'Assinatura do webhook ausente.' });
        }
        const manifest = `id:${mpPaymentId};request-id:${xReqId};ts:${ts};`;
        const expectedHex = nodeCrypto.createHmac('sha256', webhookSecret).update(manifest).digest('hex');
        const providedBuf = Buffer.from(v1, 'utf8');
        const expectedBuf = Buffer.from(expectedHex, 'utf8');
        if (providedBuf.length !== expectedBuf.length || !nodeCrypto.timingSafeEqual(providedBuf, expectedBuf)) {
          recordSecurityEvent(req, {
            eventType: 'WEBHOOK_SIGNATURE_INVALID',
            severity: 'critical',
            details: `Assinatura HMAC inválida no webhook para payment=${mpPaymentId}`
          });
          return res.status(401).json({ error: 'Assinatura do webhook inválida.' });
        }
      }

      const mpToken = await getMpAccessToken();
      if (!mpToken) {
        return res.status(200).json({ received: true, skipped: 'no_mp_token' });
      }

      const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${mpPaymentId}`, {
        headers: { 'Authorization': `Bearer ${mpToken}` }
      });
      if (!mpRes.ok) {
        return res.status(200).json({ received: true });
      }

      const mpData: any = await mpRes.json();
      if (mpData?.status === 'approved' && mpData?.external_reference) {
        const localPayment = await cloudNicheDb.getSaasPaymentById(String(mpData.external_reference));
        if (localPayment) {
          const paidAmountOk = Number(mpData.transaction_amount || 0) + 0.01 >= Number(localPayment.amount);
          const currencyOk = !mpData.currency_id || mpData.currency_id === 'BRL';
          if (paidAmountOk && currencyOk) {
            await approveSaasPaymentIdempotently(localPayment.id, String(mpData.id));
            console.log(`[MP_WEBHOOK_APPROVED] Payment ${localPayment.id} approved automatically.`);
          } else {
            recordSecurityEvent(req, {
              eventType: 'PAYMENT_AMOUNT_MISMATCH',
              severity: 'critical',
              details: `Webhook payment ${localPayment.id}: esperado=${localPayment.amount}, recebido=${mpData.transaction_amount}, moeda=${mpData.currency_id}`
            });
          }
        }
      }

      return res.status(200).json({ received: true });
    } catch (e) {
      console.error('[MP_WEBHOOK_ERR]', e);
      return res.status(200).json({ received: true });
    }
  });

  // Master Gateway Config & Payments Management
  api.get('/admin/master/billing-config', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const [mpToken, pixProfile, mpLinks, kiwifyLinks] = await Promise.all([
        getMpAccessToken(),
        getPlatformPixProfile(),
        getMpPaymentLinks(),
        getKiwifyCheckoutLinks()
      ]);
      res.json({
        mpConfigured: Boolean(mpToken),
        mpTokenMasked: maskSecretToken(mpToken),
        pixKey: pixProfile.pixKey,
        pixReceiverName: pixProfile.receiverName,
        pixReceiverCity: pixProfile.receiverCity,
        mpLinks,
        kiwifyLinks
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar configuração de pagamentos'));
    }
  });

  api.post('/admin/master/billing-config', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { mpAccessToken, pixKey, pixReceiverName, pixReceiverCity, mpLinks, kiwifyLinks } = req.body;

      if (typeof mpAccessToken === 'string' && mpAccessToken.trim()) {
        const cleanToken = mpAccessToken.trim();
        if (!cleanToken.startsWith('APP_USR-') && !cleanToken.startsWith('TEST-')) {
          return res.status(400).json({
            error: 'Access Token inválido. O token do Mercado Pago começa com APP_USR- ou TEST-.'
          });
        }
        await cloudNicheDb.setPlatformSetting('mp_access_token', cleanToken);
      }

      if (typeof pixKey === 'string') {
        await cloudNicheDb.setPlatformSetting('pix_key', pixKey.trim());
      }
      if (typeof pixReceiverName === 'string') {
        await cloudNicheDb.setPlatformSetting('pix_receiver_name', pixReceiverName.trim() || 'DOISEME PRO');
      }
      if (typeof pixReceiverCity === 'string') {
        await cloudNicheDb.setPlatformSetting('pix_receiver_city', pixReceiverCity.trim() || 'SAO PAULO');
      }
      if (mpLinks && typeof mpLinks === 'object') {
        const cleanedLinks: Record<string, string> = {};
        for (const key of ['essencial', 'profissional', 'premium']) {
          if (typeof mpLinks[key] === 'string' && mpLinks[key].trim()) {
            const rawUrl = mpLinks[key].trim();
            try {
              const parsed = new URL(rawUrl);
              if (parsed.protocol !== 'https:') {
                return res.status(400).json({ error: `O link do plano ${key} deve começar com https://.` });
              }
              cleanedLinks[key] = parsed.toString();
            } catch {
              return res.status(400).json({ error: `Link inválido para o plano ${key}.` });
            }
          }
        }
        await cloudNicheDb.setPlatformSetting('mp_payment_links', JSON.stringify(cleanedLinks));
      }
      if (kiwifyLinks && typeof kiwifyLinks === 'object') {
        const cleanedKiwify: Record<string, string> = {};
        for (const key of KIWIFY_LINK_KEYS) {
          if (typeof kiwifyLinks[key] === 'string' && kiwifyLinks[key].trim()) {
            const rawUrl = kiwifyLinks[key].trim();
            try {
              const parsed = new URL(rawUrl);
              if (parsed.protocol !== 'https:') {
                return res.status(400).json({ error: `O link da Kiwify (${key}) deve começar com https://.` });
              }
              cleanedKiwify[key] = parsed.toString();
            } catch {
              return res.status(400).json({ error: `Link da Kiwify inválido para ${key}.` });
            }
          }
        }
        await cloudNicheDb.setPlatformSetting('kiwify_checkout_links', JSON.stringify(cleanedKiwify));
        const currentAll = await getPlatformSalesLinksMap();
        currentAll.kiwify = cleanedKiwify;
        await cloudNicheDb.setPlatformSetting('platform_sales_links', JSON.stringify(currentAll));
      }

      const [updatedToken, updatedProfile, updatedLinks, updatedKiwifyLinks] = await Promise.all([
        getMpAccessToken(),
        getPlatformPixProfile(),
        getMpPaymentLinks(),
        getKiwifyCheckoutLinks()
      ]);
      res.json({
        success: true,
        mpConfigured: Boolean(updatedToken),
        mpTokenMasked: maskSecretToken(updatedToken),
        pixKey: updatedProfile.pixKey,
        pixReceiverName: updatedProfile.receiverName,
        pixReceiverCity: updatedProfile.receiverCity,
        mpLinks: updatedLinks,
        kiwifyLinks: updatedKiwifyLinks
      });
    } catch (e: any) {
      console.error('[MASTER_BILLING_CONFIG_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar configuração de pagamentos'));
    }
  });

  api.get('/admin/master/payments', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const payments = await cloudNicheDb.getAllSaasPayments();
      const { data: shops } = await supabase.from('barbershops').select('id, name, slug');
      const shopMap = new Map((shops || []).map((s: any) => [s.id, s]));

      const enriched = payments.map((p: any) => ({
        ...p,
        shopName: shopMap.get(p.barbershop_id)?.name || p.barbershop_id,
        shopSlug: shopMap.get(p.barbershop_id)?.slug || ''
      }));

      res.json({ payments: enriched });
    } catch (e: any) {
      console.error('[MASTER_PAYMENTS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao listar pagamentos SaaS'));
    }
  });

  api.post('/admin/master/payments/:id/approve', authenticateToken, requireMaster, async (req, res) => {
    try {
      const result = await approveSaasPaymentIdempotently(req.params.id);
      if (!result.ok) {
        return res.status(404).json({ error: 'Pagamento não encontrado.' });
      }
      res.json({
        success: true,
        alreadyApproved: result.alreadyApproved,
        newExpiresAt: result.newExpiresAt,
        payment: result.payment
      });
    } catch (e: any) {
      console.error('[MASTER_PAYMENT_APPROVE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao aprovar pagamento'));
    }
  });

  // --- AFFILIATE & PARTNER PROGRAM (MASTER ADMIN + PARTNER PORTAL) ---
  const formatSafeAffiliate = (aff: any) => ({
    id: aff.id,
    name: aff.name,
    email: aff.email,
    phoneWhatsapp: aff.phone_whatsapp || '',
    pixKey: aff.pix_key || '',
    code: aff.code,
    commissionRate: Number(aff.commission_rate) || 0.25,
    commissionPercent: Math.round((Number(aff.commission_rate) || 0.25) * 100),
    niche: aff.niche || '',
    notes: aff.notes || '',
    active: Boolean(aff.active),
    createdAt: aff.created_at,
    updatedAt: aff.updated_at
  });

  const computeShopSubscriptionStatus = (shop: any, plansMap: Record<string, any>) => {
    if (!shop) return { planId: 'trial', planName: 'Teste Grátis', status: 'expired' as const };
    const planId = resolveShopPlanId(shop, plansMap);
    const planMeta = getPlanMeta(planId);
    const isBlocked = Boolean(shop.is_blocked);
    const isExpired = Boolean(shop.expires_at && new Date(shop.expires_at) < new Date());
    const status = isBlocked
      ? ('blocked' as const)
      : isExpired
        ? ('expired' as const)
        : planId === 'trial'
          ? ('trial' as const)
          : ('active' as const);
    return { planId, planName: planMeta.name, status };
  };

  // Master Admin: List affiliates with aggregated KPIs + recent commission ledger
  api.get('/admin/master/affiliates', authenticateToken, requireMaster, async (_req, res) => {
    try {
      await cloudNicheDb.promoteMaturedCommissions();
      const [affiliates, referrals, commissions, shopsRes, plansMap, clicksMap] = await Promise.all([
        cloudNicheDb.listAffiliates(),
        cloudNicheDb.listAllReferrals(),
        cloudNicheDb.listAffiliateCommissions(undefined, 500),
        supabase.from('barbershops').select('id, name, slug, segment, plan_id, is_blocked, expires_at, created_at'),
        getShopPlansMap(),
        cloudNicheDb.getAffiliateClicksMap()
      ]);

      const shopMap = new Map<string, any>((shopsRes.data || []).map((s: any) => [s.id, s]));
      const affMap = new Map<string, any>(affiliates.map((a) => [a.id, a]));

      const enrichedAffiliates = affiliates.map((aff) => {
        const affRefs = referrals.filter((r) => r.affiliate_id === aff.id);
        const affComms = commissions.filter((c) => c.affiliate_id === aff.id);

        let activePaidCount = 0;
        let trialCount = 0;
        for (const r of affRefs) {
          const shop = shopMap.get(r.shop_id);
          const { status } = computeShopSubscriptionStatus(shop, plansMap);
          if (status === 'active') activePaidCount += 1;
          else if (status === 'trial') trialCount += 1;
        }

        const clickEntry = clicksMap[aff.id] || { totalClicks: 0, uniqueClicks: 0, lastClickedAt: null };
        const totalClicks = clickEntry.totalClicks;
        const uniqueClicks = clickEntry.uniqueClicks;
        const signupConversionRate =
          totalClicks > 0 ? Number(((affRefs.length / totalClicks) * 100).toFixed(1)) : 0;
        const paidConversionRate =
          totalClicks > 0 ? Number(((activePaidCount / totalClicks) * 100).toFixed(1)) : 0;
        const trialToPaidRate =
          affRefs.length > 0 ? Number(((activePaidCount / affRefs.length) * 100).toFixed(1)) : 0;

        const pendingAmount = affComms
          .filter((c) => c.status === 'pending')
          .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
        const availableAmount = affComms
          .filter((c) => c.status === 'available')
          .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
        const paidAmount = affComms
          .filter((c) => c.status === 'paid')
          .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
        const totalSalesVolume = affComms
          .filter((c) => c.status !== 'reversed')
          .reduce((sum, c) => sum + (Number(c.gross_amount) || 0), 0);

        return {
          ...formatSafeAffiliate(aff),
          stats: {
            totalClicks,
            uniqueClicks,
            lastClickedAt: clickEntry.lastClickedAt,
            referralsCount: affRefs.length,
            activePaidCount,
            trialCount,
            signupConversionRate,
            paidConversionRate,
            trialToPaidRate,
            pendingAmount: Number(pendingAmount.toFixed(2)),
            availableAmount: Number(availableAmount.toFixed(2)),
            paidAmount: Number(paidAmount.toFixed(2)),
            totalEarned: Number((pendingAmount + availableAmount + paidAmount).toFixed(2)),
            totalSalesVolume: Number(totalSalesVolume.toFixed(2))
          }
        };
      });

      const enrichedCommissions = commissions.map((c) => {
        const shop = shopMap.get(c.shop_id);
        const aff = affMap.get(c.affiliate_id);
        return {
          ...c,
          affiliateName: aff?.name || 'Afiliado removido',
          affiliateCode: aff?.code || '',
          shopName: shop?.name || c.shop_id,
          shopSlug: shop?.slug || ''
        };
      });

      const summary = enrichedAffiliates.reduce(
        (acc, a) => {
          if (a.active) acc.activeAffiliates += 1;
          acc.totalClicks += a.stats.totalClicks;
          acc.totalUniqueClicks += a.stats.uniqueClicks;
          acc.totalReferrals += a.stats.referralsCount;
          acc.totalTrials += a.stats.trialCount;
          acc.totalActivePaid += a.stats.activePaidCount;
          acc.pendingPayouts += a.stats.pendingAmount;
          acc.availablePayouts += a.stats.availableAmount;
          acc.totalPaid += a.stats.paidAmount;
          return acc;
        },
        {
          activeAffiliates: 0,
          totalClicks: 0,
          totalUniqueClicks: 0,
          totalReferrals: 0,
          totalTrials: 0,
          totalActivePaid: 0,
          pendingPayouts: 0,
          availablePayouts: 0,
          totalPaid: 0
        }
      );

      const overallSignupConversionRate =
        summary.totalClicks > 0
          ? Number(((summary.totalReferrals / summary.totalClicks) * 100).toFixed(1))
          : 0;
      const overallPaidConversionRate =
        summary.totalClicks > 0
          ? Number(((summary.totalActivePaid / summary.totalClicks) * 100).toFixed(1))
          : 0;

      res.json({
        summary: {
          ...summary,
          overallSignupConversionRate,
          overallPaidConversionRate,
          pendingPayouts: Number(summary.pendingPayouts.toFixed(2)),
          availablePayouts: Number(summary.availablePayouts.toFixed(2)),
          totalPaid: Number(summary.totalPaid.toFixed(2))
        },
        affiliates: enrichedAffiliates,
        commissions: enrichedCommissions
      });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATES_LIST_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar programa de afiliados'));
    }
  });

  // Master Admin: Create new affiliate / niche influencer
  api.post('/admin/master/affiliates', authenticateToken, requireMaster, async (req, res) => {
    try {
      const parsed = CreateAffiliateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos para afiliado.' });
      }

      const { name, email, password, phoneWhatsapp, pixKey, code, commissionPercent, niche, notes } = parsed.data;
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error });
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanCode = code.trim().toLowerCase();

      if (RESERVED_SLUGS.has(cleanCode)) {
        return res.status(400).json({ error: 'Este código de indicação é reservado. Escolha outro.' });
      }

      const [existingEmail, existingCode] = await Promise.all([
        cloudNicheDb.getAffiliateByEmail(cleanEmail),
        cloudNicheDb.getAffiliateByCode(cleanCode)
      ]);
      if (existingEmail) {
        return res.status(400).json({ error: 'Já existe um afiliado cadastrado com este e-mail.' });
      }
      if (existingCode) {
        return res.status(400).json({ error: 'Este código de indicação já está em uso por outro parceiro.' });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const created = await cloudNicheDb.createAffiliate({
        id: `aff_${nodeCrypto.randomUUID()}`,
        name: sanitizePlainText(name, 120),
        email: cleanEmail,
        password_hash: passwordHash,
        phone_whatsapp: phoneWhatsapp ? sanitizePlainText(phoneWhatsapp, 30) : null,
        pix_key: pixKey ? sanitizePlainText(pixKey, 150) : null,
        code: cleanCode,
        commission_rate: Number((commissionPercent / 100).toFixed(4)),
        niche: niche ? sanitizePlainText(niche, 80) : null,
        notes: notes ? sanitizePlainText(notes, 500, true) : null,
        active: 1
      });

      res.status(201).json({ success: true, affiliate: formatSafeAffiliate(created) });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATE_CREATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao cadastrar afiliado'));
    }
  });

  // Master Admin: Create or reset the dedicated Muse AI Lash Designer affiliate profile
  api.post('/admin/master/affiliates/muse-lash', authenticateToken, requireMaster, async (req, res) => {
    try {
      const cleanEmail = String(req.body?.email || 'muse-lash@doisemepro.com').trim().toLowerCase();
      const rawPassword = String(req.body?.password || '');
      const cleanName = sanitizePlainText(String(req.body?.name || 'Muse AI · Lash Designer'), 120);
      const rawCode = String(req.body?.code || 'muse-lash')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9_-]/g, '')
        .slice(0, 30);
      const cleanCode = rawCode || 'muse-lash';
      const phoneWhatsapp = req.body?.phoneWhatsapp ? sanitizePlainText(String(req.body.phoneWhatsapp), 30) : null;
      const pixKey = req.body?.pixKey ? sanitizePlainText(String(req.body.pixKey), 150) : null;
      const commissionPercent = Math.min(50, Math.max(5, Number(req.body?.commissionPercent || 25)));

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Informe um e-mail válido para o afiliado Muse AI.' });
      }
      if (!cleanCode || cleanCode.length < 3 || RESERVED_SLUGS.has(cleanCode)) {
        return res.status(400).json({ error: 'Código de afiliado inválido ou reservado. Ex: muse-lash' });
      }
      const pwdCheck = validatePasswordStrength(rawPassword);
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error || 'A senha deve ter no mínimo 8 caracteres, com letras e números.' });
      }

      const [existingByEmail, existingByCode] = await Promise.all([
        cloudNicheDb.getAffiliateByEmail(cleanEmail),
        cloudNicheDb.getAffiliateByCode(cleanCode)
      ]);

      if (existingByEmail && existingByCode && existingByEmail.id !== existingByCode.id) {
        return res.status(400).json({ error: 'Este código já pertence a outro afiliado com e-mail diferente.' });
      }

      const passwordHash = await bcrypt.hash(rawPassword, 12);
      const existingTarget = existingByEmail || existingByCode;
      let savedAffiliate: any;
      let mode: 'created' | 'updated' = 'created';

      if (existingTarget) {
        mode = 'updated';
        savedAffiliate = await cloudNicheDb.updateAffiliate(existingTarget.id, {
          name: cleanName,
          email: cleanEmail,
          password_hash: passwordHash,
          phone_whatsapp: phoneWhatsapp ?? existingTarget.phone_whatsapp ?? null,
          pix_key: pixKey ?? existingTarget.pix_key ?? null,
          code: cleanCode,
          commission_rate: Number((commissionPercent / 100).toFixed(4)),
          niche: 'Lash Design',
          notes: 'Perfil comercial Muse AI dedicado à prospecção e vendas para Lash Designers (Evolution API habilitada).',
          active: 1
        });
      } else {
        savedAffiliate = await cloudNicheDb.createAffiliate({
          id: `aff_${nodeCrypto.randomUUID()}`,
          name: cleanName,
          email: cleanEmail,
          password_hash: passwordHash,
          phone_whatsapp: phoneWhatsapp,
          pix_key: pixKey,
          code: cleanCode,
          commission_rate: Number((commissionPercent / 100).toFixed(4)),
          niche: 'Lash Design',
          notes: 'Perfil comercial Muse AI dedicado à prospecção e vendas para Lash Designers (Evolution API habilitada).',
          active: 1
        });
      }

      return res.json({
        success: true,
        mode,
        affiliate: formatSafeAffiliate(savedAffiliate),
        urls: {
          portal: '/afiliado',
          lashSalesPage: `/lash/${cleanCode}`,
          standardSalesPage: `/r/${cleanCode}`
        }
      });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATE_MUSE_LASH_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao configurar perfil de afiliado Muse AI (Lash)'));
    }
  });

  // Master Admin: Update affiliate profile, commission %, or active toggle
  api.patch('/admin/master/affiliates/:id', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await cloudNicheDb.getAffiliateById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Afiliado não encontrado.' });
      }

      const parsed = UpdateAffiliateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }

      const updates: Record<string, any> = {};
      const data = parsed.data;

      if (data.name !== undefined) updates.name = sanitizePlainText(data.name, 120);
      if (data.email !== undefined) {
        const cleanEmail = data.email.trim().toLowerCase();
        if (cleanEmail !== existing.email.toLowerCase()) {
          const dup = await cloudNicheDb.getAffiliateByEmail(cleanEmail);
          if (dup && dup.id !== id) {
            return res.status(400).json({ error: 'E-mail já utilizado por outro afiliado.' });
          }
        }
        updates.email = cleanEmail;
      }
      if (data.code !== undefined) {
        const cleanCode = data.code.trim().toLowerCase();
        if (RESERVED_SLUGS.has(cleanCode)) {
          return res.status(400).json({ error: 'Código reservado pelo sistema.' });
        }
        if (cleanCode !== existing.code.toLowerCase()) {
          const dupCode = await cloudNicheDb.getAffiliateByCode(cleanCode);
          if (dupCode && dupCode.id !== id) {
            return res.status(400).json({ error: 'Código já utilizado por outro afiliado.' });
          }
        }
        updates.code = cleanCode;
      }
      if (data.phoneWhatsapp !== undefined) {
        updates.phone_whatsapp = data.phoneWhatsapp ? sanitizePlainText(data.phoneWhatsapp, 30) : null;
      }
      if (data.pixKey !== undefined) {
        updates.pix_key = data.pixKey ? sanitizePlainText(data.pixKey, 150) : null;
      }
      if (data.commissionPercent !== undefined) {
        updates.commission_rate = Number((data.commissionPercent / 100).toFixed(4));
      }
      if (data.niche !== undefined) {
        updates.niche = data.niche ? sanitizePlainText(data.niche, 80) : null;
      }
      if (data.notes !== undefined) {
        updates.notes = data.notes ? sanitizePlainText(data.notes, 500, true) : null;
      }
      if (data.active !== undefined) {
        updates.active = data.active ? 1 : 0;
      }
      if (data.password && data.password.trim().length > 0) {
        const pwdCheck = validatePasswordStrength(data.password);
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        updates.password_hash = await bcrypt.hash(data.password, 12);
      }

      const updated = await cloudNicheDb.updateAffiliate(id, updates);
      res.json({ success: true, affiliate: formatSafeAffiliate(updated || existing) });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATE_UPDATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar afiliado'));
    }
  });

  // Master Admin: Delete affiliate
  api.delete('/admin/master/affiliates/:id', authenticateToken, requireMaster, async (req, res) => {
    try {
      const deleted = await cloudNicheDb.deleteAffiliate(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Afiliado não encontrado.' });
      }
      res.json({ success: true });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATE_DELETE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao excluir afiliado'));
    }
  });

  // Master Admin: Mark matured (or pending) commissions of an affiliate as paid via PIX
  api.post('/admin/master/affiliates/:id/payout', authenticateToken, requireMaster, async (req: any, res) => {
    try {
      const affiliate = await cloudNicheDb.getAffiliateById(req.params.id);
      if (!affiliate) {
        return res.status(404).json({ error: 'Afiliado não encontrado.' });
      }
      await cloudNicheDb.promoteMaturedCommissions();
      const includePending = Boolean(req.body?.includePending);
      const payoutReference = req.body?.payoutReference
        ? sanitizePlainText(req.body.payoutReference, 120)
        : `PIX_${new Date().toISOString().slice(0, 10)}`;

      const result = await cloudNicheDb.markAffiliateCommissionsPaid(affiliate.id, {
        includePending,
        payoutReference
      });

      if (result.count === 0) {
        return res.status(400).json({
          error: 'Nenhuma comissão liberada para pagamento neste momento.'
        });
      }

      recordSecurityEvent(req, {
        eventType: 'AFFILIATE_PAYOUT_MARKED',
        severity: 'low',
        details: `Repasse PIX marcado como pago para ${affiliate.name} (${affiliate.code}): R$ ${result.totalAmount.toFixed(2)} (${result.count} comissão(ões))`
      });

      res.json({ success: true, ...result, payoutReference });
    } catch (e: any) {
      console.error('[MASTER_AFFILIATE_PAYOUT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao registrar repasse de comissão'));
    }
  });

  // Affiliate Partner Portal: Login
  api.post('/affiliate/auth/login', loginLimiter, async (req, res) => {
    try {
      const parsed = AffiliateLoginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Credenciais inválidas.' });
      }
      const cleanEmail = parsed.data.email.trim().toLowerCase();
      const affiliate = await cloudNicheDb.getAffiliateByEmail(cleanEmail);
      if (!affiliate) {
        return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      }

      const validPassword = await bcrypt.compare(parsed.data.password, affiliate.password_hash);
      if (!validPassword) {
        recordSecurityEvent(req, {
          eventType: 'AFFILIATE_LOGIN_FAILED',
          severity: 'low',
          userEmail: cleanEmail,
          details: 'Tentativa de login no Portal de Afiliados com senha inválida'
        });
        return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
      }

      if (!affiliate.active) {
        return res.status(403).json({ error: 'Sua conta de parceiro está desativada. Fale com o suporte.' });
      }

      const rememberMe = parsed.data.rememberMe !== false;
      const token = jwt.sign(
        {
          id: affiliate.id,
          code: affiliate.code,
          email: affiliate.email,
          role: 'affiliate',
          typ: 'affiliate'
        },
        JWT_SECRET,
        { expiresIn: rememberMe ? '30d' : '7d' }
      );

      res.json({
        token,
        affiliate: formatSafeAffiliate(affiliate)
      });
    } catch (e: any) {
      console.error('[AFFILIATE_LOGIN_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao autenticar parceiro'));
    }
  });

  // --- SUB-AFFILIATE NETWORK STORAGE HELPERS (ZERO-MIGRATION VIA PLATFORM_SETTINGS) ---
  const getSubAffiliateLinks = async (parentAffiliateId: string): Promise<SubAffiliateLinkRecord[]> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(`affiliate_sub_links:${parentAffiliateId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const saveSubAffiliateLinks = async (
    parentAffiliateId: string,
    links: SubAffiliateLinkRecord[]
  ): Promise<SubAffiliateLinkRecord[]> => {
    const dedup = new Map<string, SubAffiliateLinkRecord>();
    for (const item of links) {
      if (item?.childAffiliateId) {
        dedup.set(String(item.childAffiliateId), item);
      }
    }
    const clean = Array.from(dedup.values()).slice(0, 500);
    await cloudNicheDb.setPlatformSetting(`affiliate_sub_links:${parentAffiliateId}`, JSON.stringify(clean));
    return clean;
  };

  const getSubAffiliateParentId = async (childAffiliateId: string): Promise<string | null> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(`affiliate_parent_map:${childAffiliateId}`);
      return raw ? String(raw).trim() || null : null;
    } catch {
      return null;
    }
  };

  const canAffiliateManageSubAffiliates = async (affiliate: any): Promise<boolean> => {
    if (!affiliate?.id) return false;
    const parentId = await getSubAffiliateParentId(affiliate.id);
    // Top-level partners (including Muse) manage their own recruited network; child sub-affiliates do not nest further.
    return !parentId;
  };

  // Affiliate Partner Portal: Dashboard overview, referrals & recurring commissions
  api.get('/affiliate/me', authenticateAffiliate, async (req: any, res) => {
    try {
      const affiliate = req.affiliate;
      await cloudNicheDb.promoteMaturedCommissions();

      const [referrals, commissions, plansMap, clicksMap, canManageSubAffiliates, subLinks] = await Promise.all([
        cloudNicheDb.listReferralsByAffiliateId(affiliate.id),
        cloudNicheDb.listAffiliateCommissions(affiliate.id, 300),
        getShopPlansMap(),
        cloudNicheDb.getAffiliateClicksMap(),
        canAffiliateManageSubAffiliates(affiliate),
        getSubAffiliateLinks(affiliate.id)
      ]);

      const shopIds = referrals.map((r) => r.shop_id);
      let shopsList: any[] = [];
      if (shopIds.length > 0) {
        const { data: shopsData, error: shopsErr } = await supabase
          .from('barbershops')
          .select('id, name, segment, plan_id, is_blocked, expires_at, created_at')
          .in('id', shopIds);
        if (shopsErr) throw shopsErr;
        shopsList = shopsData || [];
      }
      const shopMap = new Map<string, any>(shopsList.map((s) => [s.id, s]));

      const referralItems = referrals.map((r) => {
        const shop = shopMap.get(r.shop_id);
        const { planId, planName, status } = computeShopSubscriptionStatus(shop, plansMap);
        return {
          shopId: r.shop_id,
          shopName: shop?.name || 'Estabelecimento',
          segment: shop?.segment || 'barbershop',
          planId,
          planName,
          status,
          registeredAt: r.created_at,
          expiresAt: shop?.expires_at || null
        };
      });

      const commissionItems = commissions.map((c) => {
        const shop = shopMap.get(c.shop_id);
        return {
          id: c.id,
          shopId: c.shop_id,
          shopName: shop?.name || 'Assinante',
          planId: c.plan_id,
          planName: c.plan_name,
          grossAmount: Number(c.gross_amount) || 0,
          commissionRate: Number(c.commission_rate) || 0.25,
          commissionAmount: Number(c.commission_amount) || 0,
          status: c.status,
          availableAt: c.available_at,
          paidAt: c.paid_at,
          payoutReference: c.payout_reference,
          createdAt: c.created_at
        };
      });

      const pendingAmount = commissionItems
        .filter((c) => c.status === 'pending')
        .reduce((sum, c) => sum + c.commissionAmount, 0);
      const availableAmount = commissionItems
        .filter((c) => c.status === 'available')
        .reduce((sum, c) => sum + c.commissionAmount, 0);
      const paidAmount = commissionItems
        .filter((c) => c.status === 'paid')
        .reduce((sum, c) => sum + c.commissionAmount, 0);

      const clickEntry = clicksMap[affiliate.id] || { totalClicks: 0, uniqueClicks: 0, lastClickedAt: null };
      const clicksCount = clickEntry.totalClicks;
      const uniqueClicks = clickEntry.uniqueClicks;
      const trialCount = referralItems.filter((r) => r.status === 'trial').length;
      const activePaidCount = referralItems.filter((r) => r.status === 'active').length;
      const signupConversionRate =
        clicksCount > 0 ? Number(((referralItems.length / clicksCount) * 100).toFixed(1)) : 0;
      const paidConversionRate =
        clicksCount > 0 ? Number(((activePaidCount / clicksCount) * 100).toFixed(1)) : 0;
      const trialToPaidRate =
        referralItems.length > 0 ? Number(((activePaidCount / referralItems.length) * 100).toFixed(1)) : 0;

      res.json({
        affiliate: {
          ...formatSafeAffiliate(affiliate),
          canManageSubAffiliates,
          maxSubAffiliateCommission: MAX_SUB_AFFILIATE_COMMISSION_PERCENT,
          subAffiliatesCount: subLinks.length
        },
        metrics: {
          clicksCount,
          uniqueClicks,
          lastClickedAt: clickEntry.lastClickedAt,
          referralsCount: referralItems.length,
          trialCount,
          activePaidCount,
          signupConversionRate,
          paidConversionRate,
          trialToPaidRate,
          pendingAmount: Number(pendingAmount.toFixed(2)),
          availableAmount: Number(availableAmount.toFixed(2)),
          paidAmount: Number(paidAmount.toFixed(2)),
          totalEarned: Number((pendingAmount + availableAmount + paidAmount).toFixed(2))
        },
        referrals: referralItems,
        commissions: commissionItems
      });
    } catch (e: any) {
      console.error('[AFFILIATE_ME_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar dados do afiliado'));
    }
  });

  // Affiliate Partner Portal: Update own PIX key, WhatsApp, or password
  api.patch('/affiliate/me/profile', authenticateAffiliate, async (req: any, res) => {
    try {
      const parsed = AffiliateProfileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
      }

      const updates: Record<string, any> = {};
      if (parsed.data.pixKey !== undefined) {
        updates.pix_key = parsed.data.pixKey ? sanitizePlainText(parsed.data.pixKey, 150) : null;
      }
      if (parsed.data.phoneWhatsapp !== undefined) {
        updates.phone_whatsapp = parsed.data.phoneWhatsapp ? sanitizePlainText(parsed.data.phoneWhatsapp, 30) : null;
      }
      if (parsed.data.newPassword && parsed.data.newPassword.trim().length > 0) {
        const pwdCheck = validatePasswordStrength(parsed.data.newPassword);
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        updates.password_hash = await bcrypt.hash(parsed.data.newPassword, 12);
      }

      const updated = await cloudNicheDb.updateAffiliate(req.affiliate.id, updates);
      res.json({
        success: true,
        affiliate: formatSafeAffiliate(updated || req.affiliate)
      });
    } catch (e: any) {
      console.error('[AFFILIATE_PROFILE_UPDATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar perfil do parceiro'));
    }
  });

  // --- AFFILIATE PARTNER PORTAL: EVOLUTION API WHATSAPP DISPATCH ---

  const validateSafeExternalEvolutionUrl = (rawUrl: string): { valid: boolean; url?: string; error?: string } => {
    const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!cleaned) return { valid: false, error: 'Informe a URL do servidor Evolution API.' };
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      return { valid: false, error: 'URL da Evolution API inválida.' };
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'A URL deve iniciar com https:// ou http://.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isBlockedHost =
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (isBlockedHost) {
      return { valid: false, error: 'Endereços internos ou locais não são permitidos por segurança.' };
    }
    return { valid: true, url: `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '') };
  };

  interface AffiliateEvoStoredConfig {
    mode: 'platform' | 'custom';
    apiUrl: string;
    apiKey: string;
    instanceName: string;
    updatedAt: string;
  }

  interface AffiliateEvoDispatchLog {
    id: string;
    phone: string;
    recipientName: string;
    preview: string;
    status: 'sent' | 'failed';
    messageId?: string;
    error?: string;
    createdAt: string;
  }

  const resolveRequestSlot = (req: any): AffiliateWhatsAppSlot =>
    normalizeAffiliateWhatsAppSlot(req?.query?.slot || req?.body?.slot || 'prospecting');

  const getAffiliateEvoConfig = async (
    affiliate: any,
    slot: AffiliateWhatsAppSlot = 'prospecting'
  ): Promise<AffiliateEvoStoredConfig> => {
    const fallback: AffiliateEvoStoredConfig = {
      mode: 'platform',
      apiUrl: '',
      apiKey: '',
      instanceName: buildAffiliateSlotInstanceName(affiliate, slot),
      updatedAt: ''
    };
    try {
      const raw = await cloudNicheDb.getPlatformSetting(getAffiliateEvoConfigKey(affiliate.id, slot));
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        mode: parsed?.mode === 'custom' ? 'custom' : 'platform',
        apiUrl: String(parsed?.apiUrl || '').trim(),
        apiKey: String(parsed?.apiKey || '').trim(),
        instanceName: String(parsed?.instanceName || '').trim() || fallback.instanceName,
        updatedAt: String(parsed?.updatedAt || '')
      };
    } catch {
      return fallback;
    }
  };

  const saveAffiliateEvoConfig = async (
    affiliateId: string,
    cfg: AffiliateEvoStoredConfig,
    slot: AffiliateWhatsAppSlot = 'prospecting'
  ): Promise<void> => {
    await cloudNicheDb.setPlatformSetting(getAffiliateEvoConfigKey(affiliateId, slot), JSON.stringify(cfg));
  };

  const getAffiliateEvoLogs = async (
    affiliateId: string,
    slot: AffiliateWhatsAppSlot = 'prospecting'
  ): Promise<AffiliateEvoDispatchLog[]> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(getAffiliateEvoLogsKey(affiliateId, slot));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
    } catch {
      return [];
    }
  };

  const appendAffiliateEvoLogs = async (
    affiliateId: string,
    entries: AffiliateEvoDispatchLog[],
    slot: AffiliateWhatsAppSlot = 'prospecting'
  ): Promise<AffiliateEvoDispatchLog[]> => {
    const existing = await getAffiliateEvoLogs(affiliateId, slot);
    const merged = [...entries, ...existing].slice(0, 30);
    await cloudNicheDb.setPlatformSetting(getAffiliateEvoLogsKey(affiliateId, slot), JSON.stringify(merged));
    return merged;
  };

  const resolveAffiliateEvoRuntime = async (
    affiliate: any,
    slot: AffiliateWhatsAppSlot = 'prospecting'
  ) => {
    const stored = await getAffiliateEvoConfig(affiliate, slot);
    const platformCfg = await resolveEvolutionConfig();
    const platformAvailable = Boolean(platformCfg.apiUrl && platformCfg.apiKey);

    if (stored.mode === 'custom') {
      return {
        slot,
        stored,
        platformAvailable,
        runtimeConfig: {
          apiUrl: stored.apiUrl,
          apiKey: stored.apiKey,
          source: 'database' as const
        },
        instanceName: stored.instanceName
      };
    }

    return {
      slot,
      stored,
      platformAvailable,
      runtimeConfig: platformCfg,
      instanceName: stored.instanceName
    };
  };

  const maskSecretKey = (key: string): string => {
    if (!key) return '';
    if (key.length <= 6) return '••••••';
    return `${key.slice(0, 4)}${'•'.repeat(Math.min(12, key.length - 6))}${key.slice(-2)}`;
  };

  const getAffiliateCoachingConfig = async (affiliateId: string): Promise<AffiliateCoachingConfig> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(`affiliate_evo_luna_coaching:${affiliateId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          museReportPhone: String(parsed?.museReportPhone || '').replace(/\D/g, '').slice(0, 20),
          autoReplyCoaching: parsed?.autoReplyCoaching !== false,
          autoCreateAffiliatesByLuna: Boolean(parsed?.autoCreateAffiliatesByLuna),
          defaultSubAffiliateCommission: clampSubAffiliateCommission(
            parsed?.defaultSubAffiliateCommission ?? DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT,
            DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT
          ),
          trainingNotes: Array.isArray(parsed?.trainingNotes)
            ? parsed.trainingNotes
                .filter((n: any) => n && typeof n.instruction === 'string' && n.instruction.trim())
                .slice(-30)
            : [],
          reportsHistory: Array.isArray(parsed?.reportsHistory) ? parsed.reportsHistory.slice(0, 20) : [],
          processedCoachingMessageIds: Array.isArray(parsed?.processedCoachingMessageIds)
            ? parsed.processedCoachingMessageIds.map(String).slice(-250)
            : [],
          updatedAt: String(parsed?.updatedAt || new Date().toISOString())
        };
      }
    } catch {
      // Fallback to default coaching config
    }

    return {
      museReportPhone: '',
      autoReplyCoaching: true,
      autoCreateAffiliatesByLuna: false,
      defaultSubAffiliateCommission: DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT,
      trainingNotes: [],
      reportsHistory: [],
      processedCoachingMessageIds: [],
      updatedAt: new Date().toISOString()
    };
  };

  const saveAffiliateCoachingConfig = async (
    affiliateId: string,
    cfg: AffiliateCoachingConfig
  ): Promise<AffiliateCoachingConfig> => {
    const next: AffiliateCoachingConfig = {
      ...cfg,
      museReportPhone: String(cfg.museReportPhone || '').replace(/\D/g, '').slice(0, 20),
      defaultSubAffiliateCommission: clampSubAffiliateCommission(
        cfg.defaultSubAffiliateCommission,
        DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT
      ),
      trainingNotes: (cfg.trainingNotes || []).slice(-30),
      reportsHistory: (cfg.reportsHistory || []).slice(0, 20),
      processedCoachingMessageIds: Array.from(
        new Set((cfg.processedCoachingMessageIds || []).filter(Boolean))
      ).slice(-250),
      updatedAt: new Date().toISOString()
    };
    await cloudNicheDb.setPlatformSetting(`affiliate_evo_luna_coaching:${affiliateId}`, JSON.stringify(next));
    return next;
  };

  const createSubAffiliateForParent = async (
    parentAffiliate: any,
    input: {
      name: string;
      email: string;
      password?: string;
      phoneWhatsapp?: string;
      pixKey?: string;
      code?: string;
      commissionPercent?: number;
      niche?: string;
      notes?: string;
      sourcePhone?: string | null;
    },
    createdBy: 'muse' | 'luna' | 'evolution',
    originHint?: string
  ): Promise<{
    ok: boolean;
    statusCode?: number;
    error?: string;
    affiliate?: any;
    createdBy?: 'muse' | 'luna' | 'evolution';
    temporaryPassword?: string;
    urls?: { referralUrl: string; lashSalesUrl: string; portalUrl: string };
  }> => {
    const allowed = await canAffiliateManageSubAffiliates(parentAffiliate);
    if (!allowed) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Apenas parceiros gestores podem criar e gerenciar novos afiliados.'
      };
    }

    const cleanName = sanitizePlainText(String(input.name || ''), 120);
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    if (!cleanName || cleanName.length < 2) {
      return { ok: false, statusCode: 400, error: 'Informe o nome completo do novo afiliado.' };
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, statusCode: 400, error: 'Informe um e-mail válido para o novo afiliado.' };
    }

    const commCheck = validateSubAffiliateCommission(
      input.commissionPercent ?? DEFAULT_SUB_AFFILIATE_COMMISSION_PERCENT
    );
    if (!commCheck.valid) {
      return { ok: false, statusCode: 400, error: commCheck.error };
    }

    const existingEmail = await cloudNicheDb.getAffiliateByEmail(cleanEmail);
    if (existingEmail) {
      return { ok: false, statusCode: 400, error: 'Já existe um afiliado cadastrado com este e-mail.' };
    }

    // Generate clean unique slug code
    let candidateCode = slugifyAffiliateCode(input.code || cleanName, 'beleza');
    if (RESERVED_SLUGS.has(candidateCode)) {
      candidateCode = `${candidateCode}-pro`;
    }
    let attempt = 0;
    while (attempt < 8) {
      const existingCode = await cloudNicheDb.getAffiliateByCode(candidateCode);
      if (!existingCode && !RESERVED_SLUGS.has(candidateCode)) break;
      attempt += 1;
      candidateCode = `${slugifyAffiliateCode(input.code || cleanName, 'beleza').slice(0, 18)}-${nodeCrypto.randomBytes(2).toString('hex')}`;
    }

    const rawPassword = String(input.password || '').trim() || generateSecureAffiliatePassword();
    const pwdCheck = validatePasswordStrength(rawPassword);
    if (!pwdCheck.valid) {
      return { ok: false, statusCode: 400, error: pwdCheck.error };
    }

    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const cleanNiche = sanitizePlainText(String(input.niche || DEFAULT_BEAUTY_NICHE), 80) || DEFAULT_BEAUTY_NICHE;
    const userNote = sanitizePlainText(String(input.notes || ''), 340, true);
    const taggedNotes = `[Rede: ${parentAffiliate.code} · criado por ${createdBy}]${userNote ? ` ${userNote}` : ''}`;

    const created = await cloudNicheDb.createAffiliate({
      id: `aff_${nodeCrypto.randomUUID()}`,
      name: cleanName,
      email: cleanEmail,
      password_hash: passwordHash,
      phone_whatsapp: input.phoneWhatsapp ? sanitizePlainText(input.phoneWhatsapp, 30) : null,
      pix_key: input.pixKey ? sanitizePlainText(input.pixKey, 150) : null,
      code: candidateCode,
      commission_rate: Number((commCheck.commissionPercent / 100).toFixed(4)),
      niche: cleanNiche,
      notes: taggedNotes,
      active: 1
    });

    const existingLinks = await getSubAffiliateLinks(parentAffiliate.id);
    await saveSubAffiliateLinks(parentAffiliate.id, [
      {
        childAffiliateId: created.id,
        createdBy,
        createdAt: new Date().toISOString(),
        sourcePhone: input.sourcePhone ? normalizeWhatsAppNumber(input.sourcePhone) : null,
        notes: userNote || null
      },
      ...existingLinks
    ]);
    await cloudNicheDb.setPlatformSetting(`affiliate_parent_map:${created.id}`, String(parentAffiliate.id));

    const cleanOrigin = resolvePublicAffiliateOrigin(originHint);

    return {
      ok: true,
      affiliate: formatSafeAffiliate(created),
      createdBy,
      temporaryPassword: rawPassword,
      urls: {
        referralUrl: `${cleanOrigin}/r/${created.code}`,
        lashSalesUrl: `${cleanOrigin}/lash/${created.code}`,
        portalUrl: `${cleanOrigin}/afiliado`
      }
    };
  };

  const buildSubAffiliateNetworkReport = async (parentAffiliate: any) => {
    await cloudNicheDb.promoteMaturedCommissions();
    const [subLinks, allAffiliates, allReferrals, allCommissions, clicksMap, plansMap] = await Promise.all([
      getSubAffiliateLinks(parentAffiliate.id),
      cloudNicheDb.listAffiliates(),
      cloudNicheDb.listAllReferrals(),
      cloudNicheDb.listAffiliateCommissions(undefined, 2000),
      cloudNicheDb.getAffiliateClicksMap(),
      getShopPlansMap()
    ]);

    const linkByChildId = new Map<string, SubAffiliateLinkRecord>();
    for (const link of subLinks) {
      linkByChildId.set(link.childAffiliateId, link);
    }

    const childAffiliates = allAffiliates.filter((a) => linkByChildId.has(a.id));
    const childIdSet = new Set(childAffiliates.map((a) => a.id));

    const childReferrals = allReferrals.filter((r) => childIdSet.has(r.affiliate_id));
    const childCommissions = allCommissions.filter((c) => childIdSet.has(c.affiliate_id));

    const shopIds = Array.from(
      new Set([
        ...childReferrals.map((r) => r.shop_id),
        ...childCommissions.map((c) => c.shop_id)
      ].filter(Boolean))
    );

    let shopsList: any[] = [];
    if (shopIds.length > 0) {
      const { data: shopsData, error: shopsErr } = await supabase
        .from('barbershops')
        .select('id, name, segment, plan_id, is_blocked, expires_at, created_at')
        .in('id', shopIds);
      if (shopsErr) throw shopsErr;
      shopsList = shopsData || [];
    }
    const shopMap = new Map<string, any>(shopsList.map((s) => [s.id, s]));
    const childNameById = new Map<string, { name: string; code: string }>(
      childAffiliates.map((a) => [a.id, { name: a.name, code: a.code }])
    );

    const affiliateReports = childAffiliates.map((child) => {
      const meta = linkByChildId.get(child.id);
      const refs = childReferrals.filter((r) => r.affiliate_id === child.id);
      const comms = childCommissions.filter((c) => c.affiliate_id === child.id);
      const clickEntry = clicksMap[child.id] || { totalClicks: 0, uniqueClicks: 0, lastClickedAt: null };

      let trialCount = 0;
      let activePaidCount = 0;
      for (const r of refs) {
        const shop = shopMap.get(r.shop_id);
        const { status } = computeShopSubscriptionStatus(shop, plansMap);
        if (status === 'trial') trialCount += 1;
        else if (status === 'active') activePaidCount += 1;
      }

      const pendingAmount = comms
        .filter((c) => c.status === 'pending')
        .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
      const availableAmount = comms
        .filter((c) => c.status === 'available')
        .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
      const paidAmount = comms
        .filter((c) => c.status === 'paid')
        .reduce((sum, c) => sum + (Number(c.commission_amount) || 0), 0);
      const grossSalesAmount = comms
        .filter((c) => c.status !== 'reversed')
        .reduce((sum, c) => sum + (Number(c.gross_amount) || 0), 0);

      const safe = formatSafeAffiliate(child);
      const conversionRate =
        clickEntry.totalClicks > 0
          ? Number(((activePaidCount / clickEntry.totalClicks) * 100).toFixed(1))
          : 0;

      return {
        ...safe,
        createdBy: meta?.createdBy || 'muse',
        linkedAt: meta?.createdAt || safe.createdAt,
        sourcePhone: meta?.sourcePhone || null,
        metrics: {
          clicksCount: clickEntry.totalClicks,
          uniqueClicks: clickEntry.uniqueClicks,
          lastClickedAt: clickEntry.lastClickedAt,
          referralsCount: refs.length,
          trialCount,
          activePaidCount,
          conversionRate,
          pendingAmount: Number(pendingAmount.toFixed(2)),
          availableAmount: Number(availableAmount.toFixed(2)),
          paidAmount: Number(paidAmount.toFixed(2)),
          totalEarned: Number((pendingAmount + availableAmount + paidAmount).toFixed(2)),
          grossSalesAmount: Number(grossSalesAmount.toFixed(2))
        }
      };
    });

    affiliateReports.sort((a, b) => {
      if (b.metrics.totalEarned !== a.metrics.totalEarned) {
        return b.metrics.totalEarned - a.metrics.totalEarned;
      }
      return Date.parse(b.linkedAt || b.createdAt || '') - Date.parse(a.linkedAt || a.createdAt || '');
    });

    const summary = affiliateReports.reduce(
      (acc, item) => {
        acc.totalSubAffiliates += 1;
        if (item.active) acc.activeSubAffiliates += 1;
        if (item.createdBy === 'luna') acc.createdByLunaCount += 1;
        else if (item.createdBy === 'evolution') acc.createdByEvolutionCount += 1;
        else acc.createdByMuseCount += 1;
        acc.totalClicks += item.metrics.clicksCount;
        acc.uniqueClicks += item.metrics.uniqueClicks;
        acc.totalReferrals += item.metrics.referralsCount;
        acc.trialCount += item.metrics.trialCount;
        acc.activePaidCount += item.metrics.activePaidCount;
        acc.pendingAmount += item.metrics.pendingAmount;
        acc.availableAmount += item.metrics.availableAmount;
        acc.paidAmount += item.metrics.paidAmount;
        acc.totalEarned += item.metrics.totalEarned;
        acc.totalGrossSales += item.metrics.grossSalesAmount;
        return acc;
      },
      {
        totalSubAffiliates: 0,
        activeSubAffiliates: 0,
        createdByLunaCount: 0,
        createdByMuseCount: 0,
        createdByEvolutionCount: 0,
        totalClicks: 0,
        uniqueClicks: 0,
        totalReferrals: 0,
        trialCount: 0,
        activePaidCount: 0,
        pendingAmount: 0,
        availableAmount: 0,
        paidAmount: 0,
        totalEarned: 0,
        totalGrossSales: 0
      }
    );

    summary.pendingAmount = Number(summary.pendingAmount.toFixed(2));
    summary.availableAmount = Number(summary.availableAmount.toFixed(2));
    summary.paidAmount = Number(summary.paidAmount.toFixed(2));
    summary.totalEarned = Number(summary.totalEarned.toFixed(2));
    summary.totalGrossSales = Number(summary.totalGrossSales.toFixed(2));

    const recentCommissions = childCommissions.slice(0, 60).map((c) => {
      const aff = childNameById.get(c.affiliate_id);
      const shop = shopMap.get(c.shop_id);
      return {
        id: c.id,
        affiliateId: c.affiliate_id,
        affiliateName: aff?.name || 'Afiliado',
        affiliateCode: aff?.code || '',
        shopName: shop?.name || 'Estabelecimento',
        planName: c.plan_name,
        grossAmount: Number(c.gross_amount) || 0,
        commissionPercent: Math.round((Number(c.commission_rate) || 0) * 100),
        commissionAmount: Number(c.commission_amount) || 0,
        status: c.status,
        createdAt: c.created_at
      };
    });

    return {
      summary,
      affiliates: affiliateReports,
      recentCommissions
    };
  };

  api.get('/affiliate/me/evolution', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const [primaryRuntime, secondaryRuntime, logs] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, slot),
        resolveAffiliateEvoRuntime(req.affiliate, slot === 'prospecting' ? 'coaching' : 'prospecting'),
        getAffiliateEvoLogs(req.affiliate.id, slot)
      ]);

      const { stored, platformAvailable, runtimeConfig, instanceName } = primaryRuntime;
      const configured = Boolean(runtimeConfig.apiUrl && runtimeConfig.apiKey && instanceName);
      let connectionStatus: 'connected' | 'connecting' | 'disconnected' = 'disconnected';
      let connectedPhone: string | null = null;
      let reachable = false;

      if (configured) {
        const state = await getEvolutionConnectionState(runtimeConfig, instanceName);
        connectionStatus = state.connectionStatus;
        connectedPhone = state.connectedPhone;
        reachable = state.reachable;
      }

      // Also check status of the other WhatsApp slot so switcher stays live
      let otherStatus: 'connected' | 'connecting' | 'disconnected' = 'disconnected';
      let otherPhone: string | null = null;
      const otherConfigured = Boolean(
        secondaryRuntime.runtimeConfig.apiUrl &&
          secondaryRuntime.runtimeConfig.apiKey &&
          secondaryRuntime.instanceName
      );
      if (otherConfigured) {
        try {
          const otherState = await getEvolutionConnectionState(
            secondaryRuntime.runtimeConfig,
            secondaryRuntime.instanceName
          );
          otherStatus = otherState.connectionStatus;
          otherPhone = otherState.connectedPhone;
        } catch {
          // Non-critical
        }
      }

      const slotsSummary = {
        prospecting:
          slot === 'prospecting'
            ? { connectionStatus, connectedPhone, instanceName }
            : {
                connectionStatus: otherStatus,
                connectedPhone: otherPhone,
                instanceName: secondaryRuntime.instanceName
              },
        coaching:
          slot === 'coaching'
            ? { connectionStatus, connectedPhone, instanceName }
            : {
                connectionStatus: otherStatus,
                connectedPhone: otherPhone,
                instanceName: secondaryRuntime.instanceName
              }
      };

      res.json({
        slot,
        mode: stored.mode,
        configured,
        platformAvailable,
        instanceName,
        apiUrl: stored.mode === 'custom' ? stored.apiUrl : '',
        hasApiKey: stored.mode === 'custom' ? Boolean(stored.apiKey) : platformAvailable,
        apiKeyMasked: stored.mode === 'custom' ? maskSecretKey(stored.apiKey) : (platformAvailable ? 'Servidor da plataforma ativo' : ''),
        connectionStatus,
        connectedPhone,
        reachable,
        logs,
        slotsSummary
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_GET_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar configuração da Evolution API'));
    }
  });

  api.put('/affiliate/me/evolution/config', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const current = await getAffiliateEvoConfig(req.affiliate, slot);
      const nextMode: 'platform' | 'custom' = req.body?.mode === 'custom' ? 'custom' : 'platform';
      const rawInstance = String(req.body?.instanceName || current.instanceName || '').trim();
      const safeInstance =
        rawInstance.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50) ||
        buildAffiliateSlotInstanceName(req.affiliate, slot);

      let nextApiUrl = current.apiUrl;
      let nextApiKey = current.apiKey;

      if (nextMode === 'custom') {
        const urlCheck = validateSafeExternalEvolutionUrl(String(req.body?.apiUrl || current.apiUrl || ''));
        if (!urlCheck.valid || !urlCheck.url) {
          return res.status(400).json({ error: urlCheck.error || 'URL da Evolution API inválida.' });
        }
        nextApiUrl = urlCheck.url;
        const incomingKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
        if (incomingKey) {
          nextApiKey = incomingKey.slice(0, 200);
        }
        if (!nextApiKey) {
          return res.status(400).json({ error: 'Informe a API Key da sua Evolution API.' });
        }
      }

      const saved: AffiliateEvoStoredConfig = {
        mode: nextMode,
        apiUrl: nextApiUrl,
        apiKey: nextApiKey,
        instanceName: safeInstance,
        updatedAt: new Date().toISOString()
      };
      await saveAffiliateEvoConfig(req.affiliate.id, saved, slot);

      res.json({
        success: true,
        slot,
        mode: saved.mode,
        instanceName: saved.instanceName,
        apiUrl: saved.mode === 'custom' ? saved.apiUrl : '',
        apiKeyMasked: saved.mode === 'custom' ? maskSecretKey(saved.apiKey) : 'Servidor da plataforma'
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_CONFIG_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar configuração Evolution API'));
    }
  });

  api.post('/affiliate/me/evolution/test', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, slot);
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey) {
        return res.status(400).json({ ok: false, message: 'Configure a URL e API Key da Evolution API primeiro.' });
      }
      const serverCheck = await testEvolutionServer(runtimeConfig);
      if (!serverCheck.ok) {
        return res.json({ ok: false, message: serverCheck.message, connectionStatus: 'disconnected' });
      }
      const state = await getEvolutionConnectionState(runtimeConfig, instanceName);
      res.json({
        ok: true,
        slot,
        message:
          state.connectionStatus === 'connected'
            ? 'Servidor Evolution API online e WhatsApp conectado!'
            : 'Servidor Evolution API autenticado. Conecte o WhatsApp por código ou QR Code.',
        connectionStatus: state.connectionStatus,
        connectedPhone: state.connectedPhone
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao testar Evolution API'));
    }
  });

  api.post('/affiliate/me/evolution/connect', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, slot);
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey) {
        return res.status(400).json({ error: 'Configure a Evolution API (servidor próprio ou da plataforma) antes de conectar.' });
      }
      const mode: 'pairing' | 'qr' =
        req.body?.mode === 'qr'
          ? 'qr'
          : req.body?.mode === 'pairing'
          ? 'pairing'
          : req.body?.pairingPhone || req.body?.phoneNumber
          ? 'pairing'
          : 'qr';
      const rawPhone =
        typeof req.body?.pairingPhone === 'string'
          ? req.body.pairingPhone.trim()
          : typeof req.body?.phoneNumber === 'string'
          ? req.body.phoneNumber.trim()
          : '';

      if (mode === 'pairing' && rawPhone.replace(/\D/g, '').length < 10) {
        return res.status(400).json({ error: 'Informe o número do WhatsApp com DDD (ex: 11999998888) para gerar o código de 8 dígitos.' });
      }

      const forceReset = Boolean(req.body?.forceReset);
      const result = await connectEvolutionInstance(
        runtimeConfig,
        instanceName,
        mode === 'pairing' ? rawPhone : undefined,
        { forceReset }
      );
      if (!result.ok) {
        const isTimeout = /tempo esgotado|timeout/i.test(String(result.error || ''));
        return res
          .status(isTimeout ? 504 : 502)
          .json({ error: result.error || 'Não foi possível iniciar a conexão do WhatsApp na Evolution API.' });
      }
      res.json({
        ...result,
        slot,
        instanceName,
        mode,
        warning:
          mode === 'pairing' && result.connectionStatus !== 'connected' && !result.pairingCode
            ? 'A Evolution API não retornou o código de 8 dígitos nesta tentativa. Confira se o número tem DDI/DDD corretos (ex: 11999998888) e clique em "Limpar sessão e tentar Código novamente".'
            : null
      });
    } catch (e: any) {
      if (e?.name === 'AbortError' || /aborted/i.test(String(e?.message || ''))) {
        return res
          .status(504)
          .json({ error: 'Tempo esgotado ao conectar com a Evolution API. Aguarde alguns segundos e tente novamente.' });
      }
      console.error('[AFFILIATE_EVO_CONNECT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao gerar conexão na Evolution API'));
    }
  });

  api.post('/affiliate/me/evolution/disconnect', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, slot);
      if (runtimeConfig.apiUrl && runtimeConfig.apiKey && instanceName) {
        await logoutEvolutionInstance(runtimeConfig, instanceName);
      }
      res.json({ success: true, slot, connectionStatus: 'disconnected' });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao desconectar WhatsApp'));
    }
  });

  api.post('/affiliate/me/evolution/send', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, slot);
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Configure e conecte a Evolution API antes de enviar mensagens.' });
      }

      const phone = String(req.body?.phone || '').trim();
      const recipientName = sanitizePlainText(String(req.body?.recipientName || ''), 80);
      const message = String(req.body?.message || '').trim();

      if (!phone || phone.replace(/\D/g, '').length < 10) {
        return res.status(400).json({ error: 'Informe um número de WhatsApp válido com DDD.' });
      }
      if (!message || message.length > 4000) {
        return res.status(400).json({ error: 'A mensagem precisa ter entre 1 e 4.000 caracteres.' });
      }

      const sendResult = await sendEvolutionTextMessage(runtimeConfig, instanceName, phone, message);
      const logEntry: AffiliateEvoDispatchLog = {
        id: nodeCrypto.randomUUID(),
        phone: normalizeWhatsAppNumber(phone),
        recipientName: recipientName || normalizeWhatsAppNumber(phone),
        preview: message.slice(0, 120),
        status: sendResult.ok ? 'sent' : 'failed',
        messageId: sendResult.messageId,
        error: sendResult.error,
        createdAt: new Date().toISOString()
      };
      const logs = await appendAffiliateEvoLogs(req.affiliate.id, [logEntry], slot);

      if (!sendResult.ok) {
        return res.status(502).json({
          error: sendResult.error || 'Falha ao enviar mensagem pela Evolution API.',
          logs
        });
      }

      res.json({
        success: true,
        slot,
        messageId: sendResult.messageId,
        logs
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_SEND_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao enviar mensagem via Evolution API'));
    }
  });

  api.post('/affiliate/me/evolution/send-batch', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, slot);
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Configure e conecte a Evolution API antes de disparar.' });
      }

      const rawContacts = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
      const template = String(req.body?.template || '').trim();
      const baseOrigin = resolvePublicAffiliateOrigin(String(req.body?.origin || '').trim());
      const lashUrl = `${baseOrigin}/lash/${req.affiliate.code}`;

      if (rawContacts.length === 0 || rawContacts.length > 25) {
        return res.status(400).json({ error: 'Envie entre 1 e 25 contatos por lote.' });
      }
      if (!template || template.length > 4000) {
        return res.status(400).json({ error: 'Informe um texto válido (até 4.000 caracteres).' });
      }

      const newLogs: AffiliateEvoDispatchLog[] = [];
      let sent = 0;
      let failed = 0;

      for (let i = 0; i < rawContacts.length; i++) {
        const contact = rawContacts[i];
        const cleanPhone = normalizeWhatsAppNumber(String(contact?.phone || ''));
        const cleanName = sanitizePlainText(String(contact?.name || ''), 80) || 'tudo bem';
        if (!cleanPhone || cleanPhone.length < 10) {
          failed += 1;
          newLogs.push({
            id: nodeCrypto.randomUUID(),
            phone: String(contact?.phone || 'inválido'),
            recipientName: cleanName,
            preview: 'Número inválido ignorado',
            status: 'failed',
            error: 'Número inválido',
            createdAt: new Date().toISOString()
          });
          continue;
        }

        const personalized = template
          .replace(/\{nome\}/gi, cleanName)
          .replace(/\{link\}/gi, lashUrl);

        const result = await sendEvolutionTextMessage(runtimeConfig, instanceName, cleanPhone, personalized);
        if (result.ok) sent += 1;
        else failed += 1;

        newLogs.push({
          id: nodeCrypto.randomUUID(),
          phone: cleanPhone,
          recipientName: cleanName,
          preview: personalized.slice(0, 120),
          status: result.ok ? 'sent' : 'failed',
          messageId: result.messageId,
          error: result.error,
          createdAt: new Date().toISOString()
        });

        if (i < rawContacts.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1100));
        }
      }

      const logs = await appendAffiliateEvoLogs(req.affiliate.id, newLogs, slot);
      res.json({
        success: true,
        slot,
        total: rawContacts.length,
        sent,
        failed,
        logs
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_BATCH_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao processar lote via Evolution API'));
    }
  });

  // --- AFFILIATE WHATSAPP INBOX, CONTACTS UPLOAD & LUNA AI CONTROL ---
  interface AffiliateEvoContact {
    id: string;
    name: string;
    phone: string;
    city: string;
    notes: string;
    status: 'pending' | 'sent' | 'replied' | 'paused' | 'opted_out';
    lastSentAt: string | null;
    createdAt: string;
  }

  interface AffiliateEvoLunaChatInsight {
    stage: string;
    summaryForOwner: string;
    handoffToOwner: boolean;
    proposedAffiliate?: ProposedSubAffiliateData | null;
    createdAffiliateCode?: string | null;
    updatedAt: string;
  }

  interface AffiliateEvoLunaConfig {
    enabled: boolean;
    autoReplyIncoming: boolean;
    prospectingMode: 'micro_influencers_beauty' | 'lash_clients';
    offerUrl: string;
    businessType: string;
    customInstructions: string;
    pausedPhones: string[];
    repliedMessageIds: string[];
    chatInsights: Record<string, AffiliateEvoLunaChatInsight>;
    updatedAt: string;
  }

  const getAffiliateEvoContacts = async (affiliateId: string): Promise<AffiliateEvoContact[]> => {
    try {
      const raw = await cloudNicheDb.getPlatformSetting(`affiliate_evo_contacts:${affiliateId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const saveAffiliateEvoContacts = async (
    affiliateId: string,
    contacts: AffiliateEvoContact[]
  ): Promise<AffiliateEvoContact[]> => {
    const trimmed = contacts.slice(0, 300);
    await cloudNicheDb.setPlatformSetting(`affiliate_evo_contacts:${affiliateId}`, JSON.stringify(trimmed));
    return trimmed;
  };

  const getAffiliateEvoLunaConfig = async (
    affiliate: any,
    originHint?: string
  ): Promise<AffiliateEvoLunaConfig> => {
    const cleanOrigin = resolvePublicAffiliateOrigin(originHint);
    const defaultOfferUrl = `${cleanOrigin}/lash/${affiliate.code}`;

    try {
      const raw = await cloudNicheDb.getPlatformSetting(`affiliate_evo_luna:${affiliate.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const storedOfferUrl =
          typeof parsed?.offerUrl === 'string' && parsed.offerUrl.trim() ? parsed.offerUrl.trim() : '';
        const sanitizedOfferUrl =
          storedOfferUrl && !/localhost|127\.0\.0\.1|ais-dev-|ais-pre-|\.run\.app/i.test(storedOfferUrl)
            ? storedOfferUrl
            : defaultOfferUrl;
        return {
          enabled: Boolean(parsed?.enabled),
          autoReplyIncoming: parsed?.autoReplyIncoming !== false,
          prospectingMode:
            parsed?.prospectingMode === 'lash_clients' ? 'lash_clients' : 'micro_influencers_beauty',
          offerUrl: sanitizedOfferUrl,
          businessType: typeof parsed?.businessType === 'string' && parsed.businessType.trim() ? parsed.businessType.trim() : 'lash_design',
          customInstructions: typeof parsed?.customInstructions === 'string' ? parsed.customInstructions.slice(0, 1400) : '',
          pausedPhones: Array.isArray(parsed?.pausedPhones) ? parsed.pausedPhones.map(String).slice(0, 300) : [],
          repliedMessageIds: Array.isArray(parsed?.repliedMessageIds) ? parsed.repliedMessageIds.map(String).slice(-250) : [],
          chatInsights: parsed?.chatInsights && typeof parsed.chatInsights === 'object' ? parsed.chatInsights : {},
          updatedAt: String(parsed?.updatedAt || new Date().toISOString())
        };
      }
    } catch {
      // Fallback to default config
    }

    return {
      enabled: false,
      autoReplyIncoming: true,
      prospectingMode: 'micro_influencers_beauty',
      offerUrl: defaultOfferUrl,
      businessType: 'lash_design',
      customInstructions: '',
      pausedPhones: [],
      repliedMessageIds: [],
      chatInsights: {},
      updatedAt: new Date().toISOString()
    };
  };

  const saveAffiliateEvoLunaConfig = async (
    affiliateId: string,
    cfg: AffiliateEvoLunaConfig
  ): Promise<AffiliateEvoLunaConfig> => {
    const next: AffiliateEvoLunaConfig = {
      ...cfg,
      pausedPhones: Array.from(new Set(cfg.pausedPhones.map((p) => normalizeWhatsAppNumber(p)).filter(Boolean))).slice(0, 300),
      repliedMessageIds: Array.from(new Set(cfg.repliedMessageIds.filter(Boolean))).slice(-250),
      updatedAt: new Date().toISOString()
    };
    await cloudNicheDb.setPlatformSetting(`affiliate_evo_luna:${affiliateId}`, JSON.stringify(next));
    return next;
  };

  const buildMuseReportSnapshotForAffiliate = async (
    affiliate: any,
    originHint?: string
  ): Promise<MuseReportSnapshot> => {
    const [prospectingRuntime, luna, coaching, contacts, prospectingLogs, networkReport] = await Promise.all([
      resolveAffiliateEvoRuntime(affiliate, 'prospecting'),
      getAffiliateEvoLunaConfig(affiliate, originHint),
      getAffiliateCoachingConfig(affiliate.id),
      getAffiliateEvoContacts(affiliate.id),
      getAffiliateEvoLogs(affiliate.id, 'prospecting'),
      buildSubAffiliateNetworkReport(affiliate)
    ]);

    let whatsappConnected = false;
    let connectedPhone: string | null = null;
    if (
      prospectingRuntime.runtimeConfig.apiUrl &&
      prospectingRuntime.runtimeConfig.apiKey &&
      prospectingRuntime.instanceName
    ) {
      try {
        const state = await getEvolutionConnectionState(
          prospectingRuntime.runtimeConfig,
          prospectingRuntime.instanceName
        );
        whatsappConnected = state.connectionStatus === 'connected';
        connectedPhone = state.connectedPhone;
      } catch {
        // Ignore connectivity error in report builder
      }
    }

    const insightsList = Object.values(luna.chatInsights || {});
    const hotLeadsCount = insightsList.filter(
      (i) => i.handoffToOwner || i.stage === 'sale_accepted' || i.stage === 'hot_handoff' || i.stage === 'negotiating'
    ).length;

    return {
      affiliateName: affiliate.name || affiliate.code || 'Parceiro',
      affiliateCode: affiliate.code || '',
      prospecting: {
        whatsappConnected,
        connectedPhone,
        totalContacts: contacts.length,
        pendingContacts: contacts.filter((c) => c.status === 'pending').length,
        sentContacts: contacts.filter((c) => c.status === 'sent').length,
        repliedContacts: contacts.filter((c) => c.status === 'replied').length,
        activeConversations: Math.max(insightsList.length, new Set(prospectingLogs.map((l) => l.phone)).size),
        hotLeadsCount,
        messagesSentRecent: prospectingLogs.filter((l) => l.status === 'sent').length,
        lunaEnabled: luna.enabled,
        trainingRulesCount: coaching.trainingNotes.length
      },
      network: {
        ...networkReport.summary,
        topPerformers: networkReport.affiliates.slice(0, 5).map((a) => ({
          name: a.name,
          code: a.code,
          commissionPercent: a.commissionPercent,
          clicksCount: a.metrics.clicksCount,
          referralsCount: a.metrics.referralsCount,
          activePaidCount: a.metrics.activePaidCount,
          totalEarned: a.metrics.totalEarned
        }))
      }
    };
  };

  // List real WhatsApp conversations from connected Evolution API instance (supports BOTH WhatsApp 1 & 2!)
  api.get('/affiliate/me/evolution/chats', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const [{ runtimeConfig, instanceName }, luna, contacts, logs] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, slot),
        getAffiliateEvoLunaConfig(req.affiliate),
        getAffiliateEvoContacts(req.affiliate.id),
        getAffiliateEvoLogs(req.affiliate.id, slot)
      ]);

      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.json({ slot, chats: [], luna, aiProviderConfigured: hasServerGeminiApiKey() });
      }

      const fetched = await fetchEvolutionChats(runtimeConfig, instanceName, 50);
      const contactByPhone = new Map<string, AffiliateEvoContact>();
      if (slot === 'prospecting') {
        for (const c of contacts) {
          if (c.phone) contactByPhone.set(normalizeWhatsAppNumber(c.phone), c);
        }
      }

      const mergedMap = new Map<string, any>();
      for (const chat of fetched.chats) {
        const normPhone = normalizeWhatsAppNumber(chat.phone);
        const imported = contactByPhone.get(normPhone);
        mergedMap.set(normPhone, {
          ...chat,
          phone: normPhone,
          name: imported?.name && chat.name === chat.phone ? imported.name : chat.name,
          lunaPaused: slot === 'prospecting' ? luna.pausedPhones.includes(normPhone) : false,
          lunaInsight: slot === 'prospecting' ? luna.chatInsights[normPhone] || null : null
        });
      }

      // Include recent sent logs not yet returned by findChats
      for (const log of logs.slice(0, 20)) {
        const normPhone = normalizeWhatsAppNumber(log.phone);
        if (!normPhone || normPhone.length < 10 || mergedMap.has(normPhone)) continue;
        mergedMap.set(normPhone, {
          remoteJid: `${normPhone}@s.whatsapp.net`,
          phone: normPhone,
          name: log.recipientName || normPhone,
          lastMessage: log.preview,
          lastMessageId: log.messageId || log.id,
          lastMessageFromMe: true,
          lastTimestamp: Date.parse(log.createdAt) || Date.now(),
          unreadCount: 0,
          lunaPaused: slot === 'prospecting' ? luna.pausedPhones.includes(normPhone) : false,
          lunaInsight: slot === 'prospecting' ? luna.chatInsights[normPhone] || null : null
        });
      }

      const chats = Array.from(mergedMap.values()).sort((a, b) => (b.lastTimestamp || 0) - (a.lastTimestamp || 0));

      res.json({
        slot,
        chats,
        evolutionError: fetched.ok ? null : fetched.error || null,
        luna,
        aiProviderConfigured: hasServerGeminiApiKey()
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_CHATS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar conversas do WhatsApp'));
    }
  });

  // Load real messages for a specific WhatsApp chat (supports BOTH WhatsApp 1 & 2!)
  api.get('/affiliate/me/evolution/chats/:phone/messages', authenticateAffiliate, async (req: any, res) => {
    try {
      const slot = resolveRequestSlot(req);
      const normPhone = normalizeWhatsAppNumber(String(req.params.phone || ''));
      if (!normPhone || normPhone.length < 10) {
        return res.status(400).json({ error: 'Número de contato inválido.' });
      }

      const [{ runtimeConfig, instanceName }, luna] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, slot),
        getAffiliateEvoLunaConfig(req.affiliate)
      ]);

      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Evolution API não configurada.' });
      }

      const fetched = await fetchEvolutionChatMessages(runtimeConfig, instanceName, normPhone, 50);
      res.json({
        slot,
        phone: normPhone,
        messages: fetched.messages,
        evolutionError: fetched.ok ? null : fetched.error || null,
        lunaPaused: slot === 'prospecting' ? luna.pausedPhones.includes(normPhone) : false,
        lunaInsight: slot === 'prospecting' ? luna.chatInsights[normPhone] || null : null
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_CHAT_MSGS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar mensagens da conversa'));
    }
  });

  // Contacts list (uploaded from file or added manually)
  api.get('/affiliate/me/evolution/contacts', authenticateAffiliate, async (req: any, res) => {
    try {
      const contacts = await getAffiliateEvoContacts(req.affiliate.id);
      res.json({ contacts });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar contatos salvos'));
    }
  });

  api.post('/affiliate/me/evolution/contacts/import', authenticateAffiliate, async (req: any, res) => {
    try {
      const incoming = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
      const replace = Boolean(req.body?.replace);
      if (incoming.length === 0) {
        return res.status(400).json({ error: 'Nenhum contato válido encontrado no arquivo.' });
      }

      const existing = replace ? [] : await getAffiliateEvoContacts(req.affiliate.id);
      const byPhone = new Map<string, AffiliateEvoContact>();
      for (const c of existing) {
        const p = normalizeWhatsAppNumber(c.phone);
        if (p) byPhone.set(p, c);
      }

      let added = 0;
      let updated = 0;
      const nowIso = new Date().toISOString();

      for (const raw of incoming.slice(0, 300)) {
        const phone = normalizeWhatsAppNumber(String(raw?.phone || ''));
        if (!phone || phone.length < 10 || phone.length > 15) continue;
        const name = sanitizePlainText(String(raw?.name || ''), 90) || phone;
        const city = sanitizePlainText(String(raw?.city || ''), 60);
        const notes = sanitizePlainText(String(raw?.notes || ''), 180);

        const prev = byPhone.get(phone);
        if (prev) {
          byPhone.set(phone, {
            ...prev,
            name: name !== phone ? name : prev.name,
            city: city || prev.city,
            notes: notes || prev.notes
          });
          updated += 1;
        } else {
          byPhone.set(phone, {
            id: nodeCrypto.randomUUID(),
            name,
            phone,
            city,
            notes,
            status: 'pending',
            lastSentAt: null,
            createdAt: nowIso
          });
          added += 1;
        }
      }

      const saved = await saveAffiliateEvoContacts(req.affiliate.id, Array.from(byPhone.values()));
      res.json({
        success: true,
        added,
        updated,
        total: saved.length,
        contacts: saved
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_CONTACTS_IMPORT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao importar contatos'));
    }
  });

  api.delete('/affiliate/me/evolution/contacts/:contactId', authenticateAffiliate, async (req: any, res) => {
    try {
      const targetId = String(req.params.contactId || '');
      const existing = await getAffiliateEvoContacts(req.affiliate.id);
      const next = existing.filter((c) => c.id !== targetId);
      const saved = await saveAffiliateEvoContacts(req.affiliate.id, next);
      res.json({ success: true, contacts: saved });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao remover contato'));
    }
  });

  api.delete('/affiliate/me/evolution/contacts', authenticateAffiliate, async (req: any, res) => {
    try {
      await saveAffiliateEvoContacts(req.affiliate.id, []);
      res.json({ success: true, contacts: [] });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao limpar lista de contatos'));
    }
  });

  // Luna AI Settings & ON/OFF Toggle for Affiliate WhatsApp
  api.get('/affiliate/me/evolution/luna', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.query?.origin === 'string' ? req.query.origin : undefined;
      const [luna, coaching] = await Promise.all([
        getAffiliateEvoLunaConfig(req.affiliate, origin),
        getAffiliateCoachingConfig(req.affiliate.id)
      ]);
      res.json({
        luna,
        coaching,
        aiProviderConfigured: hasServerGeminiApiKey()
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar configurações da Luna'));
    }
  });

  api.put('/affiliate/me/evolution/luna', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const current = await getAffiliateEvoLunaConfig(req.affiliate, origin);

      let pausedPhones = [...current.pausedPhones];
      if (req.body?.togglePhonePause && typeof req.body.togglePhonePause === 'object') {
        const p = normalizeWhatsAppNumber(String(req.body.togglePhonePause.phone || ''));
        const paused = Boolean(req.body.togglePhonePause.paused);
        if (p) {
          pausedPhones = paused
            ? Array.from(new Set([...pausedPhones, p]))
            : pausedPhones.filter((x) => x !== p);
        }
      } else if (Array.isArray(req.body?.pausedPhones)) {
        pausedPhones = req.body.pausedPhones
          .map((p: any) => normalizeWhatsAppNumber(String(p || '')))
          .filter(Boolean);
      }

      const rawOfferUrl = typeof req.body?.offerUrl === 'string' ? req.body.offerUrl.trim() : '';
      const safeOfferUrl = rawOfferUrl && /^https?:\/\//i.test(rawOfferUrl) ? rawOfferUrl.slice(0, 300) : current.offerUrl;
      const nextMode =
        req.body?.prospectingMode === 'lash_clients'
          ? 'lash_clients'
          : req.body?.prospectingMode === 'micro_influencers_beauty'
          ? 'micro_influencers_beauty'
          : current.prospectingMode;

      const saved = await saveAffiliateEvoLunaConfig(req.affiliate.id, {
        ...current,
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : current.enabled,
        autoReplyIncoming:
          typeof req.body?.autoReplyIncoming === 'boolean'
            ? req.body.autoReplyIncoming
            : current.autoReplyIncoming,
        prospectingMode: nextMode,
        offerUrl: safeOfferUrl,
        businessType:
          typeof req.body?.businessType === 'string' && req.body.businessType.trim()
            ? sanitizePlainText(req.body.businessType, 40)
            : current.businessType,
        customInstructions:
          typeof req.body?.customInstructions === 'string'
            ? sanitizePlainText(req.body.customInstructions, 1400)
            : current.customInstructions,
        pausedPhones
      });

      res.json({
        success: true,
        luna: saved,
        aiProviderConfigured: hasServerGeminiApiKey()
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_LUNA_PUT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar configurações da Luna'));
    }
  });

  // Helper to run a Luna prospecting turn on WhatsApp #1 (injects Muse's coaching trainingNotes!)
  const runAffiliateProspectingTurn = async (params: {
    affiliate: any;
    luna: AffiliateEvoLunaConfig;
    coaching: AffiliateCoachingConfig;
    contactName: string;
    normPhone: string;
    city?: string | null;
    notes?: string | null;
    history: Array<{ role: 'assistant' | 'user'; text: string }>;
    latestUserMessage: string;
    origin?: string;
  }) => {
    const cleanOrigin = resolvePublicAffiliateOrigin(params.origin);
    const lashSalesUrl = `${cleanOrigin}/lash/${params.affiliate.code}`;
    const generalSalesUrl = `${cleanOrigin}/r/${params.affiliate.code}`;

    if (params.luna.prospectingMode === 'micro_influencers_beauty') {
      return await generateLunaInfluencerTurn({
        contactName: params.contactName,
        contactPhone: params.normPhone,
        city: params.city,
        notes: params.notes,
        affiliateName: params.affiliate.name || params.affiliate.code || 'Muse',
        lashSalesUrl,
        generalSalesUrl,
        maxCommissionPercent: MAX_SUB_AFFILIATE_COMMISSION_PERCENT,
        defaultCommissionPercent: params.coaching.defaultSubAffiliateCommission,
        customInstructions: params.luna.customInstructions,
        trainingNotes: params.coaching.trainingNotes,
        history: params.history,
        latestUserMessage: params.latestUserMessage
      });
    }

    const trainedAddon =
      params.coaching.trainingNotes.length > 0
        ? `\nTreinamentos recentes:\n${params.coaching.trainingNotes
            .slice(-10)
            .map((t) => `- ${t.instruction}`)
            .join('\n')}`
        : '';

    const decision = await generateProspectSalesTurn({
      businessName: params.contactName,
      businessType: (params.luna.businessType as any) || 'lash_design',
      city: params.city || null,
      notes: params.notes || null,
      offerUrl: params.luna.offerUrl,
      trialDays: 7,
      maxDiscountPercent: 20,
      salesPlaybookPrompt: `${
        params.luna.customInstructions ||
        `Você está prospectando profissionais de beleza feminina pelo WhatsApp conectado. Quando a pessoa aceitar testar grátis, envie: ${params.luna.offerUrl}.`
      }${trainedAddon}`,
      history: params.history,
      latestUserMessage: params.latestUserMessage
    });

    return {
      ...decision,
      shouldPauseAutomation: Boolean(decision.shouldPauseAutomation),
      proposedAffiliate: null as ProposedSubAffiliateData | null
    };
  };

  // Generate (and optionally send) a Luna AI reply for a specific WhatsApp #1 chat
  api.post('/affiliate/me/evolution/luna/reply', authenticateAffiliate, async (req: any, res) => {
    try {
      const normPhone = normalizeWhatsAppNumber(String(req.body?.phone || ''));
      const contactName = sanitizePlainText(String(req.body?.contactName || ''), 90) || normPhone;
      const sendImmediately = Boolean(req.body?.sendImmediately);
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;

      if (!normPhone || normPhone.length < 10) {
        return res.status(400).json({ error: 'Selecione uma conversa válida.' });
      }

      const [{ runtimeConfig, instanceName }, luna, coaching, contacts] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, 'prospecting'),
        getAffiliateEvoLunaConfig(req.affiliate, origin),
        getAffiliateCoachingConfig(req.affiliate.id),
        getAffiliateEvoContacts(req.affiliate.id)
      ]);

      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Configure e conecte a Evolution API (WhatsApp 1) primeiro.' });
      }

      const fetched = await fetchEvolutionChatMessages(runtimeConfig, instanceName, normPhone, 20);
      const msgs = fetched.messages || [];
      const contactRecord = contacts.find((c) => normalizeWhatsAppNumber(c.phone) === normPhone);

      const lastInbound = [...msgs].reverse().find((m) => !m.fromMe);
      const historyBeforeLast = msgs
        .filter((m) => m.id !== lastInbound?.id)
        .slice(-14)
        .map((m) => ({
          role: (m.fromMe ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.text
        }));

      const latestUserMessage =
        String(req.body?.overridePrompt || '').trim() ||
        lastInbound?.text ||
        (luna.prospectingMode === 'micro_influencers_beauty'
          ? 'Oi, tudo bem? Como funciona a parceria de afiliada para beleza feminina?'
          : 'Oi, tudo bem? Como funciona o sistema de agenda para beleza feminina?');

      const decision = await runAffiliateProspectingTurn({
        affiliate: req.affiliate,
        luna,
        coaching,
        contactName: contactRecord?.name || contactName,
        normPhone,
        city: contactRecord?.city || null,
        notes: contactRecord?.notes || null,
        history: historyBeforeLast,
        latestUserMessage,
        origin
      });

      let finalReplyText = decision.reply;
      let autoCreatedAffiliate: any = null;

      // Auto-create sub-affiliate if Luna detected acceptance + email AND auto-creation is ON
      if (
        sendImmediately &&
        decision.proposedAffiliate?.readyToCreate &&
        coaching.autoCreateAffiliatesByLuna
      ) {
        const createdRes = await createSubAffiliateForParent(
          req.affiliate,
          {
            name: decision.proposedAffiliate.name,
            email: decision.proposedAffiliate.email,
            phoneWhatsapp: decision.proposedAffiliate.phoneWhatsapp || normPhone,
            commissionPercent: clampSubAffiliateCommission(
              decision.proposedAffiliate.commissionPercent ?? coaching.defaultSubAffiliateCommission,
              coaching.defaultSubAffiliateCommission
            ),
            code: decision.proposedAffiliate.code,
            niche: decision.proposedAffiliate.niche || DEFAULT_BEAUTY_NICHE,
            sourcePhone: normPhone
          },
          'luna',
          origin
        );
        if (createdRes.ok && createdRes.affiliate && createdRes.urls) {
          autoCreatedAffiliate = createdRes;
          finalReplyText = `${decision.reply}\n\n✅ *Seu acesso de afiliada já foi liberado!*\n• Comissão recorrente: *${createdRes.affiliate.commissionPercent}%*\n• Painel: ${createdRes.urls.portalUrl}\n• E-mail: ${createdRes.affiliate.email}\n• Senha provisória: ${createdRes.temporaryPassword}\n• Link Beleza Feminina: ${createdRes.urls.referralUrl}\n• Link Lash Designers: ${createdRes.urls.lashSalesUrl}`;
        }
      }

      let sentResult: { ok: boolean; messageId?: string; error?: string } | null = null;
      let updatedLuna = luna;

      if (sendImmediately) {
        sentResult = await sendEvolutionTextMessage(runtimeConfig, instanceName, normPhone, finalReplyText);
        await appendAffiliateEvoLogs(
          req.affiliate.id,
          [
            {
              id: nodeCrypto.randomUUID(),
              phone: normPhone,
              recipientName: `${contactName} (Luna IA)`,
              preview: finalReplyText.slice(0, 120),
              status: sentResult.ok ? 'sent' : 'failed',
              messageId: sentResult.messageId,
              error: sentResult.error,
              createdAt: new Date().toISOString()
            }
          ],
          'prospecting'
        );

        if (!sentResult.ok) {
          return res.status(502).json({
            error: sentResult.error || 'A Luna gerou a resposta, mas houve erro ao enviar pela Evolution API.',
            decision
          });
        }

        const nextRepliedIds = lastInbound?.id
          ? [...luna.repliedMessageIds, lastInbound.id]
          : luna.repliedMessageIds;
        const nextPaused = decision.shouldPauseAutomation
          ? Array.from(new Set([...luna.pausedPhones, normPhone]))
          : luna.pausedPhones;

        updatedLuna = await saveAffiliateEvoLunaConfig(req.affiliate.id, {
          ...luna,
          repliedMessageIds: nextRepliedIds,
          pausedPhones: nextPaused,
          chatInsights: {
            ...luna.chatInsights,
            [normPhone]: {
              stage: decision.stage,
              summaryForOwner: decision.summaryForOwner,
              handoffToOwner: decision.handoffToOwner,
              proposedAffiliate: autoCreatedAffiliate ? null : decision.proposedAffiliate || null,
              createdAffiliateCode: autoCreatedAffiliate?.affiliate?.code || null,
              updatedAt: new Date().toISOString()
            }
          }
        });
      }

      res.json({
        success: true,
        sent: Boolean(sentResult?.ok),
        decision: { ...decision, reply: finalReplyText },
        createdAffiliate: autoCreatedAffiliate?.affiliate || null,
        luna: updatedLuna
      });
    } catch (e: any) {
      const mapped = mapGeminiSdkError(e);
      res.status(mapped.statusCode).json({ error: mapped.userMessage, code: mapped.code });
    }
  });

  const isAffiliateTrainerChat = async (
    affiliate: any,
    coaching: AffiliateCoachingConfig,
    chatPhone: string,
    runtimeConfig: any,
    instanceName: string,
    checkConnectedFallback = false
  ): Promise<boolean> => {
    if (phonesMatchBr(chatPhone, DEFAULT_MUSE_TRAINING_PHONE)) return true;
    if (coaching.museReportPhone && phonesMatchBr(chatPhone, coaching.museReportPhone)) return true;
    if (affiliate?.phone_whatsapp && phonesMatchBr(chatPhone, affiliate.phone_whatsapp)) return true;
    if (checkConnectedFallback && runtimeConfig?.apiUrl && runtimeConfig?.apiKey && instanceName) {
      try {
        const state = await getEvolutionConnectionState(runtimeConfig, instanceName);
        if (state?.connectedPhone && phonesMatchBr(chatPhone, state.connectedPhone)) {
          return true;
        }
      } catch {
        // non-critical
      }
    }
    return false;
  };

  const affiliateSyncInFlight = new Map<string, Promise<any>>();
  const affiliateOutreachInFlight = new Set<string>();

  const runAffiliateProspectingSync = (affiliate: any, originHint?: string) => {
    const affiliateId = String(affiliate?.id || '');
    const existingSync = affiliateId ? affiliateSyncInFlight.get(affiliateId) : undefined;
    if (existingSync) {
      return existingSync;
    }

    const syncJob = (async () => {
    const [{ runtimeConfig, instanceName }, luna, coaching, contacts] = await Promise.all([
      resolveAffiliateEvoRuntime(affiliate, 'prospecting'),
      getAffiliateEvoLunaConfig(affiliate, originHint),
      getAffiliateCoachingConfig(affiliate.id),
      getAffiliateEvoContacts(affiliate.id)
    ]);

    if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
      return {
        enabled: luna.enabled,
        autoReplyIncoming: luna.autoReplyIncoming,
        processed: 0,
        repliedCount: 0,
        coachingRepliedCount: 0,
        replies: [] as Array<{ phone: string; name: string; reply: string; stage: string; createdAffiliateCode?: string }>,
        coachingEvents: [] as Array<{ phone: string; intent: string; reply: string; createdAffiliateCode?: string }>,
        luna,
        coaching
      };
    }

    const fetchedChats = await fetchEvolutionChats(runtimeConfig, instanceName, 20);
    if (!fetchedChats.ok) {
      return {
        enabled: luna.enabled,
        autoReplyIncoming: luna.autoReplyIncoming,
        processed: 0,
        repliedCount: 0,
        coachingRepliedCount: 0,
        replies: [] as Array<{ phone: string; name: string; reply: string; stage: string; createdAffiliateCode?: string }>,
        coachingEvents: [] as Array<{ phone: string; intent: string; reply: string; createdAffiliateCode?: string }>,
        evolutionError: fetchedChats.error,
        luna,
        coaching
      };
    }

    const nowMs = Date.now();
    const maxAgeMs = 12 * 60 * 60 * 1000;
    const processedCoachingIds = new Set(coaching.processedCoachingMessageIds);
    const repliedSet = new Set(luna.repliedMessageIds);
    const pausedSet = new Set(luna.pausedPhones);
    const nextInsights = { ...luna.chatInsights };

    let currentCoaching: AffiliateCoachingConfig = { ...coaching };
    const newLogs: AffiliateEvoDispatchLog[] = [];
    const coachingEvents: Array<{ phone: string; intent: string; reply: string; createdAffiliateCode?: string }> = [];
    const replies: Array<{ phone: string; name: string; reply: string; stage: string; createdAffiliateCode?: string }> = [];
    let processed = 0;

    // STEP 1: Single-number training & commands (/treinamento, /relatorio, /limpar-treinamento, /criar-afiliado, /ajuda)
    // Runs even if Luna auto-reply is paused, and supports Note-to-Self ("Mensagens para mim") on +5553981536614.
    for (const chat of fetchedChats.chats) {
      if (coachingEvents.length >= 2) break;
      const normPhone = normalizeWhatsAppNumber(chat.phone);
      if (!normPhone) continue;
      if (chat.lastTimestamp && nowMs - chat.lastTimestamp > maxAgeMs) continue;
      if (chat.lastMessageId && processedCoachingIds.has(chat.lastMessageId)) continue;

      const quickCmd = parseAffiliateSlashCommand(chat.lastMessage || '');
      const knownTrainer = await isAffiliateTrainerChat(
        affiliate,
        currentCoaching,
        normPhone,
        runtimeConfig,
        instanceName,
        Boolean(quickCmd)
      );

      // Only fetch messages if it's an authorized trainer phone OR a slash command on self/connected chat
      if (!knownTrainer) continue;
      if (chat.lastMessageFromMe && chat.lastMessage && !quickCmd) continue;

      processed += 1;
      const msgRes = await fetchEvolutionChatMessages(runtimeConfig, instanceName, chat.remoteJid || normPhone, 16);
      const msgs = msgRes.messages || [];
      const latestMsg = msgs[msgs.length - 1];
      if (!latestMsg || processedCoachingIds.has(latestMsg.id)) {
        if (chat.lastMessageId) processedCoachingIds.add(chat.lastMessageId);
        continue;
      }

      const cmd = parseAffiliateSlashCommand(latestMsg.text);
      // In Note-to-Self (fromMe === true), only act on explicit slash commands so normal personal notes aren't intercepted
      if (latestMsg.fromMe && !cmd) {
        if (chat.lastMessageId) processedCoachingIds.add(chat.lastMessageId);
        processedCoachingIds.add(latestMsg.id);
        continue;
      }

      try {
        let replyText = '';
        let intentLabel = 'general_chat';
        let createdAffiliateCode: string | undefined;

        if (cmd?.type === 'train') {
          const newNote: LunaTrainingNote = {
            id: nodeCrypto.randomUUID(),
            instruction: cmd.instruction,
            source: 'whatsapp',
            createdAt: new Date().toISOString()
          };
          const updatedNotes = [...currentCoaching.trainingNotes, newNote].slice(-30);
          currentCoaching = {
            ...currentCoaching,
            trainingNotes: updatedNotes
          };
          intentLabel = 'train_approach';
          replyText = `🧠 *Treinamento salvo na hora!*\n\n*Nova instrução ativa na Luna:*\n"${cmd.instruction}"\n\nTotal de regras ativas: *${updatedNotes.length}*.\nJá vou seguir esse direcionamento nas próximas abordagens no WhatsApp!`;
        } else if (cmd?.type === 'train_clear') {
          currentCoaching = {
            ...currentCoaching,
            trainingNotes: []
          };
          intentLabel = 'train_approach';
          replyText =
            '♻️ *Regras de treinamento limpas!*\nA Luna voltou ao roteiro base: primeira mensagem sempre leve, com elogio ao trabalho na beleza e pergunta de abertura (sem link e sem falar de comissão logo de cara).';
        } else if (cmd?.type === 'train_help' || cmd?.type === 'help') {
          replyText = [
            '💡 *Comandos da Luna direto neste número:*',
            '',
            '• */treinamento* _seu prompt de correção_ — ajusta na hora como a Luna aborda e responde.',
            '• */limpar-treinamento* — apaga as regras extras de treinamento.',
            '• */relatorio* — envia números ao vivo da prospecção e da sua rede.',
            '• */criar-afiliado Nome | email@exemplo.com | 30% | 11999998888* — cadastra novo afiliado (até 40%).'
          ].join('\n');
        } else {
          const history = msgs
            .slice(0, -1)
            .slice(-10)
            .map((m) => ({
              role: (m.fromMe ? 'assistant' : 'user') as 'assistant' | 'user',
              text: m.text
            }));
          const result = await processMuseCoachingMessage({
            affiliate,
            coaching: currentCoaching,
            museMessage: latestMsg.text,
            history,
            origin: originHint,
            sourcePhone: normPhone
          });
          currentCoaching = result.coaching;
          replyText = result.decision.reply;
          intentLabel = result.decision.intent;
          createdAffiliateCode = result.createdAffiliate?.code;
        }

        const targetPhone = normalizeWhatsAppNumber(chat.phone) || normPhone;
        const sendRes = await sendEvolutionTextMessage(runtimeConfig, instanceName, targetPhone, replyText);

        newLogs.push({
          id: nodeCrypto.randomUUID(),
          phone: targetPhone,
          recipientName: 'Muse · Treinamento Luna (WPP 1)',
          preview: replyText.slice(0, 120),
          status: sendRes.ok ? 'sent' : 'failed',
          messageId: sendRes.messageId,
          error: sendRes.error,
          createdAt: new Date().toISOString()
        });

        if (sendRes.ok) {
          if (chat.lastMessageId) processedCoachingIds.add(chat.lastMessageId);
          processedCoachingIds.add(latestMsg.id);
          if (sendRes.messageId) processedCoachingIds.add(sendRes.messageId);
          currentCoaching = {
            ...currentCoaching,
            museReportPhone: currentCoaching.museReportPhone || normPhone,
            processedCoachingMessageIds: Array.from(processedCoachingIds)
          };
          coachingEvents.push({
            phone: targetPhone,
            intent: intentLabel,
            reply: replyText,
            createdAffiliateCode
          });
        }
      } catch (coachErr: any) {
        console.warn('[AFFILIATE_SINGLE_NUM_COACH_WARN]', coachErr?.message || coachErr);
      }
    }

    // STEP 2: Prospecting auto-reply for leads when Luna is enabled
    if (luna.enabled && luna.autoReplyIncoming) {
      for (const chat of fetchedChats.chats) {
        if (replies.length >= 3) break;
        const normPhone = normalizeWhatsAppNumber(chat.phone);
        if (!normPhone || pausedSet.has(normPhone)) continue;
        if (chat.lastMessageFromMe) continue;
        if (!chat.lastMessageId || repliedSet.has(chat.lastMessageId)) continue;
        if (chat.lastTimestamp && nowMs - chat.lastTimestamp > maxAgeMs) continue;

        const isTrainer = await isAffiliateTrainerChat(
          affiliate,
          currentCoaching,
          normPhone,
          runtimeConfig,
          instanceName,
          true
        );
        if (isTrainer) continue;

        processed += 1;
        const msgRes = await fetchEvolutionChatMessages(runtimeConfig, instanceName, chat.remoteJid || normPhone, 16);
        const msgs = msgRes.messages || [];
        const latestMsg = msgs[msgs.length - 1];
        if (!latestMsg || latestMsg.fromMe || repliedSet.has(latestMsg.id)) {
          repliedSet.add(chat.lastMessageId);
          continue;
        }
        if (parseAffiliateSlashCommand(latestMsg.text)) {
          repliedSet.add(chat.lastMessageId);
          repliedSet.add(latestMsg.id);
          continue;
        }

        const contactRecord = contacts.find((c) => phonesMatchBr(c.phone, normPhone));
        const history = msgs.slice(0, -1).slice(-12).map((m) => ({
          role: (m.fromMe ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.text
        }));

        try {
          const decision = await runAffiliateProspectingTurn({
            affiliate,
            luna,
            coaching: currentCoaching,
            contactName: contactRecord?.name || chat.name || normPhone,
            normPhone,
            city: contactRecord?.city || null,
            notes: contactRecord?.notes || null,
            history,
            latestUserMessage: latestMsg.text,
            origin: originHint
          });

          let replyText = decision.reply;
          let createdCode: string | undefined;

          if (decision.proposedAffiliate?.readyToCreate && currentCoaching.autoCreateAffiliatesByLuna) {
            const createdRes = await createSubAffiliateForParent(
              affiliate,
              {
                name: decision.proposedAffiliate.name,
                email: decision.proposedAffiliate.email,
                phoneWhatsapp: decision.proposedAffiliate.phoneWhatsapp || normPhone,
                commissionPercent: clampSubAffiliateCommission(
                  decision.proposedAffiliate.commissionPercent ?? currentCoaching.defaultSubAffiliateCommission,
                  currentCoaching.defaultSubAffiliateCommission
                ),
                code: decision.proposedAffiliate.code,
                niche: decision.proposedAffiliate.niche || DEFAULT_BEAUTY_NICHE,
                sourcePhone: normPhone
              },
              'luna',
              originHint
            );
            if (createdRes.ok && createdRes.affiliate && createdRes.urls) {
              createdCode = createdRes.affiliate.code;
              replyText = `${decision.reply}\n\n✅ *Seu acesso de afiliada já foi liberado!*\n• Comissão recorrente: *${createdRes.affiliate.commissionPercent}%*\n• Painel: ${createdRes.urls.portalUrl}\n• E-mail: ${createdRes.affiliate.email}\n• Senha provisória: ${createdRes.temporaryPassword}\n• Link Beleza Feminina: ${createdRes.urls.referralUrl}\n• Link Lash Designers: ${createdRes.urls.lashSalesUrl}`;
            }
          }

          // Mark message IDs as handled BEFORE sending so Evolution timeouts/502s never resend the same reply in a loop
          if (chat.lastMessageId) repliedSet.add(chat.lastMessageId);
          if (latestMsg.id) repliedSet.add(latestMsg.id);
          const targetPhone = normalizeWhatsAppNumber(chat.phone) || normPhone;
          const sendRes = await sendEvolutionTextMessage(runtimeConfig, instanceName, targetPhone, replyText);
          newLogs.push({
            id: nodeCrypto.randomUUID(),
            phone: targetPhone,
            recipientName: `${chat.name || targetPhone} (Luna Auto)`,
            preview: replyText.slice(0, 120),
            status: sendRes.ok ? 'sent' : 'failed',
            messageId: sendRes.messageId,
            error: sendRes.error,
            createdAt: new Date().toISOString()
          });

          if (sendRes.ok) {
            if (decision.shouldPauseAutomation) {
              pausedSet.add(normPhone);
            }
            nextInsights[normPhone] = {
              stage: decision.stage,
              summaryForOwner: decision.summaryForOwner,
              handoffToOwner: decision.handoffToOwner,
              proposedAffiliate: createdCode ? null : decision.proposedAffiliate || null,
              createdAffiliateCode: createdCode || null,
              updatedAt: new Date().toISOString()
            };
            replies.push({
              phone: normPhone,
              name: chat.name || normPhone,
              reply: replyText,
              stage: decision.stage,
              createdAffiliateCode: createdCode
            });

            if (contactRecord) {
              contactRecord.status = decision.stage === 'opted_out' ? 'opted_out' : 'replied';
            }
          }
        } catch (aiErr: any) {
          console.warn('[AFFILIATE_LUNA_SYNC_CHAT_WARN]', aiErr?.message || aiErr);
        }
      }
    }

    if (newLogs.length > 0) {
      await appendAffiliateEvoLogs(affiliate.id, newLogs, 'prospecting');
    }
    if (replies.length > 0) {
      await saveAffiliateEvoContacts(affiliate.id, contacts);
    }

    const coachingChanged =
      coachingEvents.length > 0 ||
      currentCoaching.trainingNotes.length !== coaching.trainingNotes.length ||
      processedCoachingIds.size !== coaching.processedCoachingMessageIds.length;

    const savedCoaching = coachingChanged
      ? await saveAffiliateCoachingConfig(affiliate.id, {
          ...currentCoaching,
          processedCoachingMessageIds: Array.from(processedCoachingIds)
        })
      : coaching;

    const savedLuna =
      replies.length > 0 || repliedSet.size !== luna.repliedMessageIds.length
        ? await saveAffiliateEvoLunaConfig(affiliate.id, {
            ...luna,
            repliedMessageIds: Array.from(repliedSet),
            pausedPhones: Array.from(pausedSet),
            chatInsights: nextInsights
          })
        : luna;

    return {
      enabled: savedLuna.enabled,
      autoReplyIncoming: savedLuna.autoReplyIncoming,
      processed,
      repliedCount: replies.length,
      coachingRepliedCount: coachingEvents.length,
      replies,
      coachingEvents,
      luna: savedLuna,
      coaching: savedCoaching
    };
    })().finally(() => {
      if (affiliateId) {
        affiliateSyncInFlight.delete(affiliateId);
      }
    });

    if (affiliateId) {
      affiliateSyncInFlight.set(affiliateId, syncJob);
    }
    return syncJob;
  };

  // Safe auto-reply sync tick for WhatsApp #1: answers unanswered incoming chats AND processes /treinamento commands
  api.post('/affiliate/me/evolution/luna/sync', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const syncResult = await runAffiliateProspectingSync(req.affiliate, origin);
      res.json(syncResult);
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_LUNA_SYNC_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro na sincronização automática da Luna'));
    }
  });

  // Launch Luna first-contact outreach for selected uploaded contacts on WhatsApp #1
  api.post('/affiliate/me/evolution/luna/outreach', authenticateAffiliate, async (req: any, res) => {
    const affId = String(req.affiliate?.id || '');
    if (affId && affiliateOutreachInFlight.has(affId)) {
      return res.status(409).json({
        error: 'Já existe um disparo da Luna em andamento para este número. Aguarde a conclusão para evitar duplicidade.'
      });
    }
    if (affId) affiliateOutreachInFlight.add(affId);
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const contactIds: string[] = Array.isArray(req.body?.contactIds) ? req.body.contactIds.map(String) : [];
      const customTemplate = typeof req.body?.template === 'string' ? req.body.template.trim() : '';

      const [{ runtimeConfig, instanceName }, luna, coaching, contacts] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, 'prospecting'),
        getAffiliateEvoLunaConfig(req.affiliate, origin),
        getAffiliateCoachingConfig(req.affiliate.id),
        getAffiliateEvoContacts(req.affiliate.id)
      ]);

      if (!luna.enabled) {
        return res.status(400).json({ error: 'Ative a IA Luna antes de iniciar o disparo pela Luna.' });
      }
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Configure e conecte a Evolution API (WhatsApp 1) primeiro.' });
      }

      const selected = contacts
        .filter((c) => (contactIds.length > 0 ? contactIds.includes(c.id) : c.status === 'pending'))
        .slice(0, 15);

      if (selected.length === 0) {
        return res.status(400).json({ error: 'Nenhum contato pendente/selecionado para disparo.' });
      }

      const defaultLunaOpener =
        luna.prospectingMode === 'micro_influencers_beauty'
          ? 'Oi {nome}, tudo bem? Acompanhei seu trabalho na área da beleza e achei incrível o capricho no seu conteúdo ✨ Posso te fazer uma pergunta rápida?'
          : 'Oi {nome}, tudo bem? Vi seu trabalho como lash designer e achei lindo demais ✨ Posso te fazer uma pergunta rápida sobre a rotina do seu estúdio?';

      const templateToUse = customTemplate || defaultLunaOpener;
      const newLogs: AffiliateEvoDispatchLog[] = [];
      let sent = 0;
      let failed = 0;

      for (let i = 0; i < selected.length; i++) {
        const c = selected[i];
        const firstName = c.name.split(/\s+/)[0] || 'tudo bem';
        const messageText = templateToUse
          .replace(/\{nome\}/gi, firstName)
          .replace(/\{nome_completo\}/gi, c.name)
          .replace(/\{cidade\}/gi, c.city || 'sua região')
          .replace(/\{comissao\}/gi, `${coaching.defaultSubAffiliateCommission}%`)
          .replace(/\{link\}/gi, luna.offerUrl);

        const result = await sendEvolutionTextMessage(runtimeConfig, instanceName, c.phone, messageText);
        if (result.ok) {
          sent += 1;
          c.status = 'sent';
          c.lastSentAt = new Date().toISOString();
        } else {
          failed += 1;
        }

        newLogs.push({
          id: nodeCrypto.randomUUID(),
          phone: c.phone,
          recipientName: `${c.name} (Luna Prospecção)`,
          preview: messageText.slice(0, 120),
          status: result.ok ? 'sent' : 'failed',
          messageId: result.messageId,
          error: result.error,
          createdAt: new Date().toISOString()
        });

        if (i < selected.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
        }
      }

      const [logs, savedContacts] = await Promise.all([
        appendAffiliateEvoLogs(req.affiliate.id, newLogs, 'prospecting'),
        saveAffiliateEvoContacts(req.affiliate.id, contacts)
      ]);

      res.json({
        success: true,
        total: selected.length,
        sent,
        failed,
        contacts: savedContacts,
        logs
      });
    } catch (e: any) {
      console.error('[AFFILIATE_EVO_LUNA_OUTREACH_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao disparar contatos pela Luna'));
    } finally {
      if (affId) affiliateOutreachInFlight.delete(affId);
    }
  });

  // --- WHATSAPP #2: CENTRAL LUNA <-> MUSE (REPORTS, COACHING & COMMANDS) ---
  api.get('/affiliate/me/evolution/coaching', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.query?.origin === 'string' ? req.query.origin : undefined;
      const [coaching, reportSnapshot] = await Promise.all([
        getAffiliateCoachingConfig(req.affiliate.id),
        buildMuseReportSnapshotForAffiliate(req.affiliate, origin)
      ]);
      res.json({
        coaching,
        reportSnapshot,
        reportText: buildMuseLiveReport(reportSnapshot)
      });
    } catch (e: any) {
      console.error('[AFFILIATE_COACHING_GET_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar central de relatórios e treinamento da Luna'));
    }
  });

  api.put('/affiliate/me/evolution/coaching', authenticateAffiliate, async (req: any, res) => {
    try {
      const current = await getAffiliateCoachingConfig(req.affiliate.id);
      const nextComm =
        req.body?.defaultSubAffiliateCommission !== undefined
          ? clampSubAffiliateCommission(req.body.defaultSubAffiliateCommission, current.defaultSubAffiliateCommission)
          : current.defaultSubAffiliateCommission;

      const saved = await saveAffiliateCoachingConfig(req.affiliate.id, {
        ...current,
        museReportPhone:
          typeof req.body?.museReportPhone === 'string'
            ? normalizeWhatsAppNumber(req.body.museReportPhone)
            : current.museReportPhone,
        autoReplyCoaching:
          typeof req.body?.autoReplyCoaching === 'boolean'
            ? req.body.autoReplyCoaching
            : current.autoReplyCoaching,
        autoCreateAffiliatesByLuna:
          typeof req.body?.autoCreateAffiliatesByLuna === 'boolean'
            ? req.body.autoCreateAffiliatesByLuna
            : current.autoCreateAffiliatesByLuna,
        defaultSubAffiliateCommission: nextComm
      });

      res.json({ success: true, coaching: saved });
    } catch (e: any) {
      console.error('[AFFILIATE_COACHING_PUT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar configurações do canal Luna ↔ Muse'));
    }
  });

  api.post('/affiliate/me/evolution/coaching/train', authenticateAffiliate, async (req: any, res) => {
    try {
      const instruction = sanitizePlainText(String(req.body?.instruction || ''), 800);
      if (!instruction || instruction.length < 4) {
        return res.status(400).json({ error: 'Escreva uma orientação com pelo menos 4 caracteres para treinar a Luna.' });
      }
      const current = await getAffiliateCoachingConfig(req.affiliate.id);
      const newNote: LunaTrainingNote = {
        id: nodeCrypto.randomUUID(),
        instruction,
        source: req.body?.source === 'whatsapp' ? 'whatsapp' : 'panel',
        createdAt: new Date().toISOString()
      };
      const saved = await saveAffiliateCoachingConfig(req.affiliate.id, {
        ...current,
        trainingNotes: [...current.trainingNotes, newNote]
      });

      res.json({ success: true, note: newNote, coaching: saved });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao adicionar treinamento da Luna'));
    }
  });

  api.delete('/affiliate/me/evolution/coaching/training/:noteId', authenticateAffiliate, async (req: any, res) => {
    try {
      const noteId = String(req.params.noteId || '');
      const current = await getAffiliateCoachingConfig(req.affiliate.id);
      const saved = await saveAffiliateCoachingConfig(req.affiliate.id, {
        ...current,
        trainingNotes: current.trainingNotes.filter((n) => n.id !== noteId)
      });
      res.json({ success: true, coaching: saved });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao remover regra de treinamento'));
    }
  });

  api.post('/affiliate/me/evolution/coaching/send-report', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const [coaching, reportSnapshot, coachingRuntime] = await Promise.all([
        getAffiliateCoachingConfig(req.affiliate.id),
        buildMuseReportSnapshotForAffiliate(req.affiliate, origin),
        resolveAffiliateEvoRuntime(req.affiliate, 'coaching')
      ]);

      const reportText = buildMuseLiveReport(reportSnapshot);
      const targetPhone = normalizeWhatsAppNumber(
        String(req.body?.phone || coaching.museReportPhone || req.affiliate.phone_whatsapp || '')
      );

      let sentViaWhatsApp = false;
      let sendError: string | null = null;

      if (
        targetPhone &&
        targetPhone.length >= 10 &&
        coachingRuntime.runtimeConfig.apiUrl &&
        coachingRuntime.runtimeConfig.apiKey &&
        coachingRuntime.instanceName
      ) {
        const sendRes = await sendEvolutionTextMessage(
          coachingRuntime.runtimeConfig,
          coachingRuntime.instanceName,
          targetPhone,
          reportText
        );
        sentViaWhatsApp = sendRes.ok;
        sendError = sendRes.ok ? null : sendRes.error || 'Não foi possível enviar no WhatsApp 2.';
        await appendAffiliateEvoLogs(
          req.affiliate.id,
          [
            {
              id: nodeCrypto.randomUUID(),
              phone: targetPhone,
              recipientName: 'Relatório Luna → Muse',
              preview: reportText.slice(0, 120),
              status: sendRes.ok ? 'sent' : 'failed',
              messageId: sendRes.messageId,
              error: sendRes.error,
              createdAt: new Date().toISOString()
            }
          ],
          'coaching'
        );
      } else if (req.body?.requireWhatsApp) {
        return res.status(400).json({
          error: 'Conecte o WhatsApp 2 e informe o número de destino para enviar o relatório pelo WhatsApp.'
        });
      }

      const savedCoaching = await saveAffiliateCoachingConfig(req.affiliate.id, {
        ...coaching,
        museReportPhone: targetPhone || coaching.museReportPhone,
        reportsHistory: [
          {
            id: nodeCrypto.randomUUID(),
            text: reportText,
            sentToPhone: targetPhone || null,
            sentViaWhatsApp,
            createdAt: new Date().toISOString()
          },
          ...coaching.reportsHistory
        ]
      });

      res.json({
        success: true,
        sentViaWhatsApp,
        sendError,
        reportText,
        reportSnapshot,
        coaching: savedCoaching
      });
    } catch (e: any) {
      console.error('[AFFILIATE_COACHING_REPORT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao gerar/enviar relatório da Luna'));
    }
  });

  // Helper to process a Muse message on WhatsApp #2 (Coaching / Report / Create Affiliate)
  const processMuseCoachingMessage = async (params: {
    affiliate: any;
    coaching: AffiliateCoachingConfig;
    museMessage: string;
    history: Array<{ role: 'assistant' | 'user'; text: string }>;
    origin?: string;
    sourcePhone?: string;
  }) => {
    const reportSnapshot = await buildMuseReportSnapshotForAffiliate(params.affiliate, params.origin);
    const decision = await generateLunaCoachingReply({
      museMessage: params.museMessage,
      affiliateName: params.affiliate.name || params.affiliate.code || 'Muse',
      trainingNotes: params.coaching.trainingNotes,
      reportSnapshot,
      defaultCommissionPercent: params.coaching.defaultSubAffiliateCommission,
      history: params.history
    });

    let nextCoaching = { ...params.coaching };
    let finalReply = decision.reply;
    let createdAffiliateResult: any = null;
    let addedNote: LunaTrainingNote | null = null;

    if (decision.intent === 'train_approach' && decision.newTrainingRule) {
      addedNote = {
        id: nodeCrypto.randomUUID(),
        instruction: decision.newTrainingRule,
        source: 'whatsapp',
        createdAt: new Date().toISOString()
      };
      nextCoaching = {
        ...nextCoaching,
        trainingNotes: [...nextCoaching.trainingNotes, addedNote]
      };
    }

    if (decision.intent === 'create_affiliate' && decision.affiliateToCreate?.readyToCreate) {
      const createdRes = await createSubAffiliateForParent(
        params.affiliate,
        {
          name: decision.affiliateToCreate.name,
          email: decision.affiliateToCreate.email,
          phoneWhatsapp: decision.affiliateToCreate.phoneWhatsapp,
          commissionPercent: clampSubAffiliateCommission(
            decision.affiliateToCreate.commissionPercent ?? nextCoaching.defaultSubAffiliateCommission,
            nextCoaching.defaultSubAffiliateCommission
          ),
          code: decision.affiliateToCreate.code,
          niche: decision.affiliateToCreate.niche || DEFAULT_BEAUTY_NICHE,
          pixKey: decision.affiliateToCreate.pixKey,
          sourcePhone: params.sourcePhone || null
        },
        'luna',
        params.origin
      );
      if (createdRes.ok && createdRes.affiliate && createdRes.urls) {
        createdAffiliateResult = createdRes;
        finalReply = `✅ *Novo afiliado criado com sucesso!*\n\n• Nome: *${createdRes.affiliate.name}*\n• E-mail: ${createdRes.affiliate.email}\n• Senha provisória: ${createdRes.temporaryPassword}\n• Comissão recorrente: *${createdRes.affiliate.commissionPercent}%*\n• Nicho: ${createdRes.affiliate.niche || DEFAULT_BEAUTY_NICHE}\n• Link Beleza Feminina: ${createdRes.urls.referralUrl}\n• Link Lash Designers: ${createdRes.urls.lashSalesUrl}\n• Painel: ${createdRes.urls.portalUrl}\n\nEle já aparece na aba *Minha Rede (Afiliados)* com relatório completo!`;
      } else {
        finalReply = `⚠️ Não consegui concluir o cadastro do afiliado: ${createdRes.error || 'verifique os dados e tente novamente.'}`;
      }
    }

    if (decision.shouldSendReport) {
      nextCoaching = {
        ...nextCoaching,
        reportsHistory: [
          {
            id: nodeCrypto.randomUUID(),
            text: finalReply,
            sentToPhone: params.sourcePhone || nextCoaching.museReportPhone || null,
            sentViaWhatsApp: Boolean(params.sourcePhone),
            createdAt: new Date().toISOString()
          },
          ...nextCoaching.reportsHistory
        ]
      };
    }

    const savedCoaching = await saveAffiliateCoachingConfig(params.affiliate.id, nextCoaching);

    return {
      decision: { ...decision, reply: finalReply },
      addedNote,
      createdAffiliate: createdAffiliateResult?.affiliate || null,
      temporaryPassword: createdAffiliateResult?.temporaryPassword || null,
      coaching: savedCoaching
    };
  };

  api.post('/affiliate/me/evolution/coaching/reply', authenticateAffiliate, async (req: any, res) => {
    try {
      const normPhone = normalizeWhatsAppNumber(String(req.body?.phone || ''));
      const sendImmediately = Boolean(req.body?.sendImmediately);
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;

      if (!normPhone || normPhone.length < 10) {
        return res.status(400).json({ error: 'Selecione uma conversa válida no WhatsApp 2.' });
      }

      const [{ runtimeConfig, instanceName }, coaching] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, 'coaching'),
        getAffiliateCoachingConfig(req.affiliate.id)
      ]);

      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.status(400).json({ error: 'Configure e conecte o WhatsApp 2 primeiro.' });
      }

      const fetched = await fetchEvolutionChatMessages(runtimeConfig, instanceName, normPhone, 20);
      const msgs = fetched.messages || [];
      const lastInbound = [...msgs].reverse().find((m) => !m.fromMe);
      const history = msgs
        .filter((m) => m.id !== lastInbound?.id)
        .slice(-12)
        .map((m) => ({
          role: (m.fromMe ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.text
        }));

      const museMessage =
        String(req.body?.overridePrompt || '').trim() ||
        lastInbound?.text ||
        'Me manda um relatório atualizado da prospecção e da rede de afiliados.';

      const result = await processMuseCoachingMessage({
        affiliate: req.affiliate,
        coaching,
        museMessage,
        history,
        origin,
        sourcePhone: normPhone
      });

      let sent = false;
      if (sendImmediately) {
        const sendRes = await sendEvolutionTextMessage(
          runtimeConfig,
          instanceName,
          normPhone,
          result.decision.reply
        );
        await appendAffiliateEvoLogs(
          req.affiliate.id,
          [
            {
              id: nodeCrypto.randomUUID(),
              phone: normPhone,
              recipientName: 'Luna → Muse (WhatsApp 2)',
              preview: result.decision.reply.slice(0, 120),
              status: sendRes.ok ? 'sent' : 'failed',
              messageId: sendRes.messageId,
              error: sendRes.error,
              createdAt: new Date().toISOString()
            }
          ],
          'coaching'
        );
        if (!sendRes.ok) {
          return res.status(502).json({
            error: sendRes.error || 'A Luna gerou a resposta, mas falhou ao enviar no WhatsApp 2.',
            ...result
          });
        }
        sent = true;

        if (lastInbound?.id) {
          await saveAffiliateCoachingConfig(req.affiliate.id, {
            ...result.coaching,
            museReportPhone: result.coaching.museReportPhone || normPhone,
            processedCoachingMessageIds: [...result.coaching.processedCoachingMessageIds, lastInbound.id]
          });
        }
      }

      res.json({
        success: true,
        sent,
        ...result
      });
    } catch (e: any) {
      const mapped = mapGeminiSdkError(e);
      res.status(mapped.statusCode).json({ error: mapped.userMessage, code: mapped.code });
    }
  });

  // Auto-sync incoming messages from Muse on WhatsApp #2 (learns training rules, sends reports, creates affiliates)
  api.post('/affiliate/me/evolution/coaching/sync', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const [{ runtimeConfig, instanceName }, coaching] = await Promise.all([
        resolveAffiliateEvoRuntime(req.affiliate, 'coaching'),
        getAffiliateCoachingConfig(req.affiliate.id)
      ]);

      if (!coaching.autoReplyCoaching) {
        return res.json({ enabled: false, processed: 0, repliedCount: 0, events: [], coaching });
      }
      if (!runtimeConfig.apiUrl || !runtimeConfig.apiKey || !instanceName) {
        return res.json({ enabled: true, processed: 0, repliedCount: 0, events: [], coaching });
      }

      const fetchedChats = await fetchEvolutionChats(runtimeConfig, instanceName, 12);
      if (!fetchedChats.ok) {
        return res.json({
          enabled: true,
          processed: 0,
          repliedCount: 0,
          events: [],
          evolutionError: fetchedChats.error,
          coaching
        });
      }

      const nowMs = Date.now();
      const maxAgeMs = 12 * 60 * 60 * 1000;
      const processedIds = new Set(coaching.processedCoachingMessageIds);
      let currentCoaching = { ...coaching };
      const events: Array<{ phone: string; intent: string; reply: string; createdAffiliateCode?: string }> = [];
      const newLogs: AffiliateEvoDispatchLog[] = [];
      let processed = 0;

      for (const chat of fetchedChats.chats) {
        if (events.length >= 2) break;
        const normPhone = normalizeWhatsAppNumber(chat.phone);
        if (!normPhone || chat.lastMessageFromMe) continue;
        if (!chat.lastMessageId || processedIds.has(chat.lastMessageId)) continue;
        if (chat.lastTimestamp && nowMs - chat.lastTimestamp > maxAgeMs) continue;

        processed += 1;
        const msgRes = await fetchEvolutionChatMessages(runtimeConfig, instanceName, normPhone, 14);
        const msgs = msgRes.messages || [];
        const latestMsg = msgs[msgs.length - 1];
        if (!latestMsg || latestMsg.fromMe || processedIds.has(latestMsg.id)) {
          processedIds.add(chat.lastMessageId);
          continue;
        }

        const history = msgs.slice(0, -1).slice(-10).map((m) => ({
          role: (m.fromMe ? 'assistant' : 'user') as 'assistant' | 'user',
          text: m.text
        }));

        try {
          const result = await processMuseCoachingMessage({
            affiliate: req.affiliate,
            coaching: currentCoaching,
            museMessage: latestMsg.text,
            history,
            origin,
            sourcePhone: normPhone
          });

          const sendRes = await sendEvolutionTextMessage(
            runtimeConfig,
            instanceName,
            normPhone,
            result.decision.reply
          );

          newLogs.push({
            id: nodeCrypto.randomUUID(),
            phone: normPhone,
            recipientName: 'Luna → Muse (Auto WhatsApp 2)',
            preview: result.decision.reply.slice(0, 120),
            status: sendRes.ok ? 'sent' : 'failed',
            messageId: sendRes.messageId,
            error: sendRes.error,
            createdAt: new Date().toISOString()
          });

          if (sendRes.ok) {
            processedIds.add(chat.lastMessageId);
            processedIds.add(latestMsg.id);
            currentCoaching = {
              ...result.coaching,
              museReportPhone: result.coaching.museReportPhone || normPhone,
              processedCoachingMessageIds: Array.from(processedIds)
            };
            events.push({
              phone: normPhone,
              intent: result.decision.intent,
              reply: result.decision.reply,
              createdAffiliateCode: result.createdAffiliate?.code
            });
          }
        } catch (err: any) {
          console.warn('[AFFILIATE_COACHING_SYNC_WARN]', err?.message || err);
        }
      }

      if (newLogs.length > 0) {
        await appendAffiliateEvoLogs(req.affiliate.id, newLogs, 'coaching');
      }

      const savedCoaching = await saveAffiliateCoachingConfig(req.affiliate.id, {
        ...currentCoaching,
        processedCoachingMessageIds: Array.from(processedIds)
      });

      res.json({
        enabled: true,
        processed,
        repliedCount: events.length,
        events,
        coaching: savedCoaching
      });
    } catch (e: any) {
      console.error('[AFFILIATE_COACHING_SYNC_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro na sincronização do WhatsApp 2'));
    }
  });

  // --- SUB-AFFILIATE NETWORK MANAGEMENT & CONSOLIDATED REPORTS (UP TO 40% COMMISSION) ---
  api.get('/affiliate/me/sub-affiliates', authenticateAffiliate, async (req: any, res) => {
    try {
      const allowed = await canAffiliateManageSubAffiliates(req.affiliate);
      if (!allowed) {
        return res.status(403).json({
          error: 'Esta conta não possui permissão de gestão de rede de afiliados.'
        });
      }
      const report = await buildSubAffiliateNetworkReport(req.affiliate);
      res.json({
        maxCommissionPercent: MAX_SUB_AFFILIATE_COMMISSION_PERCENT,
        minCommissionPercent: MIN_SUB_AFFILIATE_COMMISSION_PERCENT,
        ...report
      });
    } catch (e: any) {
      console.error('[AFFILIATE_SUB_LIST_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar relatório da rede de afiliados'));
    }
  });

  api.post('/affiliate/me/sub-affiliates', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const createdBy: 'muse' | 'luna' | 'evolution' =
        req.body?.createdBy === 'luna'
          ? 'luna'
          : req.body?.createdBy === 'evolution'
          ? 'evolution'
          : 'muse';

      const result = await createSubAffiliateForParent(
        req.affiliate,
        {
          name: req.body?.name,
          email: req.body?.email,
          password: req.body?.password,
          phoneWhatsapp: req.body?.phoneWhatsapp,
          pixKey: req.body?.pixKey,
          code: req.body?.code,
          commissionPercent: req.body?.commissionPercent,
          niche: req.body?.niche,
          notes: req.body?.notes,
          sourcePhone: req.body?.sourcePhone || req.body?.phoneWhatsapp || null
        },
        createdBy,
        origin
      );

      if (!result.ok) {
        return res.status(result.statusCode || 400).json({ error: result.error });
      }

      // Optional: Send welcome credentials + affiliate links on WhatsApp #1 right away
      let welcomeSent = false;
      let welcomeError: string | null = null;
      if (req.body?.sendWhatsAppWelcome && result.affiliate?.phoneWhatsapp && result.urls) {
        const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, 'prospecting');
        if (runtimeConfig.apiUrl && runtimeConfig.apiKey && instanceName) {
          const welcomeMsg = `Oi ${result.affiliate.name}! 🎉 Sua conta de parceira(o) DoisemePRO no nicho de *${result.affiliate.niche || DEFAULT_BEAUTY_NICHE}* já está ativa!\n\n💰 Comissão recorrente: *${result.affiliate.commissionPercent}%*\n🔗 Página Beleza Feminina: ${result.urls.referralUrl}\n🔗 Página Lash Designers: ${result.urls.lashSalesUrl}\n🔐 Painel do Afiliado: ${result.urls.portalUrl}\n• E-mail: ${result.affiliate.email}\n• Senha: ${result.temporaryPassword}\n\nQualquer dúvida, pode me chamar por aqui!`;
          const sendRes = await sendEvolutionTextMessage(
            runtimeConfig,
            instanceName,
            result.affiliate.phoneWhatsapp,
            welcomeMsg
          );
          welcomeSent = sendRes.ok;
          welcomeError = sendRes.ok ? null : sendRes.error || 'Falha ao enviar boas-vindas no WhatsApp 1.';
          await appendAffiliateEvoLogs(
            req.affiliate.id,
            [
              {
                id: nodeCrypto.randomUUID(),
                phone: normalizeWhatsAppNumber(result.affiliate.phoneWhatsapp),
                recipientName: `${result.affiliate.name} (Boas-vindas Afiliado)`,
                preview: welcomeMsg.slice(0, 120),
                status: sendRes.ok ? 'sent' : 'failed',
                messageId: sendRes.messageId,
                error: sendRes.error,
                createdAt: new Date().toISOString()
              }
            ],
            'prospecting'
          );
        } else {
          welcomeError = 'WhatsApp 1 não está conectado para envio automático.';
        }
      }

      res.status(201).json({
        success: true,
        affiliate: result.affiliate,
        createdBy: result.createdBy,
        temporaryPassword: result.temporaryPassword,
        urls: result.urls,
        welcomeSent,
        welcomeError
      });
    } catch (e: any) {
      console.error('[AFFILIATE_SUB_CREATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao criar novo afiliado'));
    }
  });

  api.patch('/affiliate/me/sub-affiliates/:id', authenticateAffiliate, async (req: any, res) => {
    try {
      const allowed = await canAffiliateManageSubAffiliates(req.affiliate);
      if (!allowed) {
        return res.status(403).json({ error: 'Sem permissão para editar sub-afiliados.' });
      }

      const childId = String(req.params.id || '');
      const subLinks = await getSubAffiliateLinks(req.affiliate.id);
      const owned = subLinks.some((l) => l.childAffiliateId === childId);
      if (!owned) {
        return res.status(404).json({ error: 'Afiliado não encontrado na sua rede.' });
      }

      const existing = await cloudNicheDb.getAffiliateById(childId);
      if (!existing) {
        return res.status(404).json({ error: 'Afiliado não encontrado.' });
      }

      const updates: Record<string, any> = {};
      if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
        updates.name = sanitizePlainText(req.body.name, 120);
      }
      if (req.body?.phoneWhatsapp !== undefined) {
        updates.phone_whatsapp = req.body.phoneWhatsapp
          ? sanitizePlainText(String(req.body.phoneWhatsapp), 30)
          : null;
      }
      if (req.body?.pixKey !== undefined) {
        updates.pix_key = req.body.pixKey ? sanitizePlainText(String(req.body.pixKey), 150) : null;
      }
      if (req.body?.niche !== undefined) {
        updates.niche = req.body.niche
          ? sanitizePlainText(String(req.body.niche), 80)
          : DEFAULT_BEAUTY_NICHE;
      }
      if (req.body?.notes !== undefined) {
        updates.notes = req.body.notes ? sanitizePlainText(String(req.body.notes), 500, true) : null;
      }
      if (typeof req.body?.active === 'boolean') {
        updates.active = req.body.active ? 1 : 0;
      }
      if (req.body?.commissionPercent !== undefined) {
        const commCheck = validateSubAffiliateCommission(req.body.commissionPercent);
        if (!commCheck.valid) {
          return res.status(400).json({ error: commCheck.error });
        }
        updates.commission_rate = Number((commCheck.commissionPercent / 100).toFixed(4));
      }
      if (typeof req.body?.newPassword === 'string' && req.body.newPassword.trim().length > 0) {
        const pwdCheck = validatePasswordStrength(req.body.newPassword.trim());
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        updates.password_hash = await bcrypt.hash(req.body.newPassword.trim(), 12);
      }

      const updated = await cloudNicheDb.updateAffiliate(childId, updates);
      res.json({
        success: true,
        affiliate: formatSafeAffiliate(updated || existing)
      });
    } catch (e: any) {
      console.error('[AFFILIATE_SUB_UPDATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao atualizar afiliado da rede'));
    }
  });

  // Quick 1-click sub-affiliate creation directly from an Evolution API / WhatsApp conversation
  api.post('/affiliate/me/sub-affiliates/from-evolution', authenticateAffiliate, async (req: any, res) => {
    try {
      const origin = typeof req.body?.origin === 'string' ? req.body.origin : undefined;
      const phone = normalizeWhatsAppNumber(String(req.body?.phone || req.body?.phoneWhatsapp || ''));
      const result = await createSubAffiliateForParent(
        req.affiliate,
        {
          name: req.body?.name,
          email: req.body?.email,
          password: req.body?.password,
          phoneWhatsapp: phone || undefined,
          pixKey: req.body?.pixKey,
          code: req.body?.code,
          commissionPercent: req.body?.commissionPercent,
          niche: req.body?.niche || DEFAULT_BEAUTY_NICHE,
          notes: req.body?.notes || 'Convertida via WhatsApp Evolution API',
          sourcePhone: phone || null
        },
        'evolution',
        origin
      );

      if (!result.ok) {
        return res.status(result.statusCode || 400).json({ error: result.error });
      }

      // Mark chat insight as created so Muse sees badge right inside the conversation
      if (phone) {
        const luna = await getAffiliateEvoLunaConfig(req.affiliate, origin);
        const existingInsight = luna.chatInsights[phone];
        await saveAffiliateEvoLunaConfig(req.affiliate.id, {
          ...luna,
          chatInsights: {
            ...luna.chatInsights,
            [phone]: {
              stage: 'sale_accepted',
              summaryForOwner: `Afiliado criado: /${result.affiliate.code} (${result.affiliate.commissionPercent}%)`,
              handoffToOwner: false,
              proposedAffiliate: null,
              createdAffiliateCode: result.affiliate.code,
              updatedAt: new Date().toISOString(),
              ...(existingInsight ? { handoffToOwner: false } : {})
            }
          }
        });
      }

      let welcomeSent = false;
      let welcomeError: string | null = null;
      if (req.body?.sendWhatsAppWelcome !== false && phone && result.urls) {
        const { runtimeConfig, instanceName } = await resolveAffiliateEvoRuntime(req.affiliate, 'prospecting');
        if (runtimeConfig.apiUrl && runtimeConfig.apiKey && instanceName) {
          const welcomeMsg = `Oi ${result.affiliate.name}! 🎉 Seu cadastro como parceira(o) DoisemePRO no nicho de *${result.affiliate.niche || DEFAULT_BEAUTY_NICHE}* foi ativado!\n\n💰 Comissão recorrente: *${result.affiliate.commissionPercent}%*\n🔗 Página Beleza Feminina: ${result.urls.referralUrl}\n🔗 Página Lash Designers: ${result.urls.lashSalesUrl}\n🔐 Painel do Afiliado: ${result.urls.portalUrl}\n• E-mail: ${result.affiliate.email}\n• Senha: ${result.temporaryPassword}\n\nQualquer dúvida, estou por aqui!`;
          const sendRes = await sendEvolutionTextMessage(runtimeConfig, instanceName, phone, welcomeMsg);
          welcomeSent = sendRes.ok;
          welcomeError = sendRes.ok ? null : sendRes.error || 'Falha ao enviar boas-vindas no WhatsApp 1.';
          await appendAffiliateEvoLogs(
            req.affiliate.id,
            [
              {
                id: nodeCrypto.randomUUID(),
                phone,
                recipientName: `${result.affiliate.name} (Afiliado Evolution)`,
                preview: welcomeMsg.slice(0, 120),
                status: sendRes.ok ? 'sent' : 'failed',
                messageId: sendRes.messageId,
                error: sendRes.error,
                createdAt: new Date().toISOString()
              }
            ],
            'prospecting'
          );
        }
      }

      res.status(201).json({
        success: true,
        affiliate: result.affiliate,
        createdBy: 'evolution',
        temporaryPassword: result.temporaryPassword,
        urls: result.urls,
        welcomeSent,
        welcomeError
      });
    } catch (e: any) {
      console.error('[AFFILIATE_SUB_EVO_CREATE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao criar afiliado pela conversa WhatsApp'));
    }
  });

  // --- WHATSAPP AUTOMATION (PART 6 - EVOLUTION API v2) ---

  // Master Admin: Global Evolution API Server Configuration
  api.get('/admin/master/evolution-config', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const [config, cronSecret] = await Promise.all([resolveEvolutionConfig(), resolveCronSecret()]);
      const maskedKey = config.apiKey
        ? `${config.apiKey.slice(0, 4)}${'•'.repeat(Math.max(4, Math.min(12, config.apiKey.length - 6)))}${config.apiKey.slice(-2)}`
        : '';

      res.json({
        configured: Boolean(config.apiUrl && config.apiKey),
        apiUrl: config.apiUrl,
        apiKeyMasked: maskedKey,
        source: config.source,
        cronSecretConfigured: Boolean(cronSecret),
        cronSecretMasked: cronSecret ? `${cronSecret.slice(0, 3)}••••${cronSecret.slice(-2)}` : ''
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar configuração da Evolution API'));
    }
  });

  api.post('/admin/master/evolution-config', authenticateToken, requireMaster, async (req, res) => {
    try {
      const { apiUrl, apiKey, cronSecret } = req.body || {};
      const cleanUrl = String(apiUrl || '').trim().replace(/\/+$/, '');
      const cleanKey = String(apiKey || '').trim();
      const cleanCron = String(cronSecret || '').trim();

      if (cleanUrl && !/^https?:\/\/.+/i.test(cleanUrl)) {
        return res.status(400).json({ error: 'A URL da Evolution API deve começar com http:// ou https://' });
      }

      if (cleanUrl) {
        await cloudNicheDb.setPlatformSetting('evolution_api_url', cleanUrl);
      } else if (apiUrl === '') {
        await cloudNicheDb.setPlatformSetting('evolution_api_url', '');
      }

      if (cleanKey) {
        await cloudNicheDb.setPlatformSetting('evolution_api_key', cleanKey);
      }

      if (cleanCron) {
        await cloudNicheDb.setPlatformSetting('cron_secret', cleanCron);
      }

      const resolved = await resolveEvolutionConfig();
      setRuntimePlatformEvolutionConfig(
        resolved.source === 'database'
          ? { apiUrl: resolved.apiUrl, apiKey: resolved.apiKey }
          : null
      );
      res.json({
        success: true,
        configured: Boolean(resolved.apiUrl && resolved.apiKey),
        apiUrl: resolved.apiUrl,
        source: resolved.source
      });
    } catch (e: any) {
      console.error('[MASTER_EVOLUTION_SAVE_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar configuração da Evolution API'));
    }
  });

  const evolutionKeepaliveRunner = createEvolutionKeepaliveRunner({
    resolveDbUrl: () => cloudNicheDb.getPlatformSetting('evolution_api_url')
  });

  api.get('/admin/master/evolution-keepalive-status', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const status = await evolutionKeepaliveRunner.getStatus();
      res.json(status);
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao consultar status do keep-alive'));
    }
  });

  api.post('/admin/master/evolution-test', authenticateToken, requireMaster, async (_req, res) => {
    try {
      const config = await resolveEvolutionConfig();
      const result = await testEvolutionServer(config);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (e: any) {
      res.status(500).json({ ok: false, message: e.message || 'Erro ao testar Evolution API' });
    }
  });

  // Shop Owner: WhatsApp Integration & Automation Rules
  api.get('/admin/whatsapp/config', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const [evoConfig, shopRes, existingIntegration, logs] = await Promise.all([
        resolveEvolutionConfig(),
        supabase.from('barbershops').select('id, name, slug').eq('id', shopId).maybeSingle(),
        cloudNicheDb.getWhatsAppIntegration(shopId),
        cloudNicheDb.getWhatsAppLogsByShop(shopId, 25)
      ]);

      const serverConfigured = Boolean(evoConfig.apiUrl && evoConfig.apiKey);
      const instanceName = existingIntegration?.instance_name || buildInstanceName(shopRes.data?.slug, shopId);

      let integration = existingIntegration || {
        barbershop_id: shopId,
        instance_name: instanceName,
        provider: 'evolution',
        connection_status: 'disconnected',
        connected_phone: null,
        auto_confirm_enabled: 0,
        reminder_24h_enabled: 0,
        reminder_2h_enabled: 0,
        auto_cancel_enabled: 0,
        ...DEFAULT_WHATSAPP_TEMPLATES
      };

      let serverReachable = serverConfigured;
      if (serverConfigured && existingIntegration) {
        const liveState = await getEvolutionConnectionState(evoConfig, integration.instance_name);
        serverReachable = liveState.reachable;
        if (liveState.reachable && liveState.connectionStatus !== integration.connection_status) {
          await cloudNicheDb.updateWhatsAppConnection(
            shopId,
            liveState.connectionStatus,
            liveState.connectedPhone ?? integration.connected_phone
          );
          integration = {
            ...integration,
            connection_status: liveState.connectionStatus,
            connected_phone: liveState.connectedPhone ?? integration.connected_phone
          };
        }
      }

      res.json({
        serverConfigured,
        serverReachable,
        shopName: shopRes.data?.name || '',
        integration: {
          ...integration,
          auto_confirm_enabled: Boolean(integration.auto_confirm_enabled),
          reminder_24h_enabled: Boolean(integration.reminder_24h_enabled),
          reminder_2h_enabled: Boolean(integration.reminder_2h_enabled),
          auto_cancel_enabled: Boolean(integration.auto_cancel_enabled)
        },
        defaultTemplates: DEFAULT_WHATSAPP_TEMPLATES,
        logs
      });
    } catch (e: any) {
      console.error('[WHATSAPP_CONFIG_GET_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao carregar configurações de WhatsApp'));
    }
  });

  api.put('/admin/whatsapp/config', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const {
        auto_confirm_enabled,
        reminder_24h_enabled,
        reminder_2h_enabled,
        auto_cancel_enabled,
        template_confirm,
        template_reminder_24h,
        template_reminder_2h,
        template_cancel
      } = req.body || {};

      const [existing, shopRes] = await Promise.all([
        cloudNicheDb.getWhatsAppIntegration(shopId),
        supabase.from('barbershops').select('slug').eq('id', shopId).maybeSingle()
      ]);

      const instanceName = existing?.instance_name || buildInstanceName(shopRes.data?.slug, shopId);
      const saved = await cloudNicheDb.upsertWhatsAppIntegration({
        barbershop_id: shopId,
        instance_name: instanceName,
        provider: 'evolution',
        connection_status: existing?.connection_status || 'disconnected',
        connected_phone: existing?.connected_phone || null,
        auto_confirm_enabled: auto_confirm_enabled ? 1 : 0,
        reminder_24h_enabled: reminder_24h_enabled ? 1 : 0,
        reminder_2h_enabled: reminder_2h_enabled ? 1 : 0,
        auto_cancel_enabled: auto_cancel_enabled ? 1 : 0,
        template_confirm: String(template_confirm || DEFAULT_WHATSAPP_TEMPLATES.template_confirm).trim(),
        template_reminder_24h: String(template_reminder_24h || DEFAULT_WHATSAPP_TEMPLATES.template_reminder_24h).trim(),
        template_reminder_2h: String(template_reminder_2h || DEFAULT_WHATSAPP_TEMPLATES.template_reminder_2h).trim(),
        template_cancel: String(template_cancel || DEFAULT_WHATSAPP_TEMPLATES.template_cancel).trim()
      });

      res.json({
        success: true,
        integration: {
          ...saved,
          auto_confirm_enabled: Boolean(saved.auto_confirm_enabled),
          reminder_24h_enabled: Boolean(saved.reminder_24h_enabled),
          reminder_2h_enabled: Boolean(saved.reminder_2h_enabled),
          auto_cancel_enabled: Boolean(saved.auto_cancel_enabled)
        }
      });
    } catch (e: any) {
      console.error('[WHATSAPP_CONFIG_PUT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao salvar regras e modelos de WhatsApp'));
    }
  });

  api.post('/admin/whatsapp/connect', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const evoConfig = await resolveEvolutionConfig();
      if (!evoConfig.apiUrl || !evoConfig.apiKey) {
        return res.status(412).json({
          code: 'EVOLUTION_NOT_CONFIGURED',
          error: 'Servidor Evolution API ainda não configurado. Defina a URL e API Key no Painel Master ou variáveis de ambiente quando sua VPS estiver ativa.'
        });
      }

      const [existing, shopRes] = await Promise.all([
        cloudNicheDb.getWhatsAppIntegration(shopId),
        supabase.from('barbershops').select('slug').eq('id', shopId).maybeSingle()
      ]);

      const instanceName = existing?.instance_name || buildInstanceName(shopRes.data?.slug, shopId);
      const pairingPhone = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';

      if (!existing) {
        await cloudNicheDb.upsertWhatsAppIntegration({
          barbershop_id: shopId,
          instance_name: instanceName,
          provider: 'evolution',
          connection_status: 'connecting',
          ...DEFAULT_WHATSAPP_TEMPLATES
        });
      }

      const result = await connectEvolutionInstance(evoConfig, instanceName, pairingPhone || undefined);
      if (!result.ok) {
        const isTimeout = /tempo esgotado|timeout/i.test(String(result.error || ''));
        return res
          .status(isTimeout ? 504 : 502)
          .json({ error: result.error || 'Não foi possível gerar conexão na Evolution API.' });
      }

      await cloudNicheDb.updateWhatsAppConnection(
        shopId,
        result.connectionStatus,
        result.connectedPhone ?? existing?.connected_phone ?? null
      );

      res.json({
        success: true,
        instanceName,
        connectionStatus: result.connectionStatus,
        connectedPhone: result.connectedPhone,
        qrBase64: result.qrBase64,
        pairingCode: result.pairingCode
      });
    } catch (e: any) {
      if (e?.name === 'AbortError' || /aborted/i.test(String(e?.message || ''))) {
        return res
          .status(504)
          .json({ error: 'Tempo esgotado ao iniciar conexão do WhatsApp na Evolution API.' });
      }
      console.error('[WHATSAPP_CONNECT_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro ao iniciar conexão do WhatsApp'));
    }
  });

  api.get('/admin/whatsapp/status', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const [evoConfig, existing] = await Promise.all([
        resolveEvolutionConfig(),
        cloudNicheDb.getWhatsAppIntegration(shopId)
      ]);

      if (!existing) {
        return res.json({ serverConfigured: Boolean(evoConfig.apiUrl && evoConfig.apiKey), connectionStatus: 'disconnected', connectedPhone: null });
      }
      if (!evoConfig.apiUrl || !evoConfig.apiKey) {
        return res.json({ serverConfigured: false, connectionStatus: existing.connection_status, connectedPhone: existing.connected_phone });
      }

      const live = await getEvolutionConnectionState(evoConfig, existing.instance_name);
      if (live.reachable && (live.connectionStatus !== existing.connection_status || (live.connectedPhone && live.connectedPhone !== existing.connected_phone))) {
        await cloudNicheDb.updateWhatsAppConnection(
          shopId,
          live.connectionStatus,
          live.connectedPhone ?? existing.connected_phone
        );
      }

      res.json({
        serverConfigured: true,
        serverReachable: live.reachable,
        connectionStatus: live.reachable ? live.connectionStatus : existing.connection_status,
        connectedPhone: live.connectedPhone ?? existing.connected_phone
      });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao consultar status do WhatsApp'));
    }
  });

  api.post('/admin/whatsapp/disconnect', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const [evoConfig, existing] = await Promise.all([
        resolveEvolutionConfig(),
        cloudNicheDb.getWhatsAppIntegration(shopId)
      ]);

      if (existing) {
        if (evoConfig.apiUrl && evoConfig.apiKey) {
          await logoutEvolutionInstance(evoConfig, existing.instance_name);
        }
        await cloudNicheDb.updateWhatsAppConnection(shopId, 'disconnected', null);
      }
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao desconectar WhatsApp'));
    }
  });

  api.post('/admin/whatsapp/test', authenticateToken, requireOwnerOrMaster, async (req: any, res) => {
    try {
      const shopId = req.user.barbershopId;
      const { phone, message } = req.body || {};
      const cleanPhone = String(phone || '').replace(/\D/g, '');
      if (cleanPhone.length < 10) {
        return res.status(400).json({ error: 'Informe um número de WhatsApp válido com DDD.' });
      }

      const [evoConfig, integration, shopRes] = await Promise.all([
        resolveEvolutionConfig(),
        cloudNicheDb.getWhatsAppIntegration(shopId),
        supabase.from('barbershops').select('name').eq('id', shopId).maybeSingle()
      ]);

      if (!evoConfig.apiUrl || !evoConfig.apiKey) {
        return res.status(412).json({
          code: 'EVOLUTION_NOT_CONFIGURED',
          error: 'Configure o servidor Evolution API (URL e Key) quando sua VPS estiver ativa para enviar testes.'
        });
      }
      if (!integration || integration.connection_status !== 'connected') {
        return res.status(400).json({ error: 'Conecte o WhatsApp da loja primeiro para enviar mensagens de teste.' });
      }

      const textToSend =
        String(message || '').trim() ||
        `Teste automático do *DoisemePRO* para *${shopRes.data?.name || 'sua loja'}* ✅\nSua automação de WhatsApp está operando normalmente!`;

      const sendRes = await sendEvolutionTextMessage(evoConfig, integration.instance_name, cleanPhone, textToSend);
      await cloudNicheDb.createWhatsAppLog({
        id: crypto.randomUUID(),
        barbershop_id: shopId,
        event_type: 'test',
        recipient_phone: cleanPhone,
        recipient_name: 'Teste Manual',
        message_text: textToSend,
        status: sendRes.ok ? 'sent' : 'failed',
        error_message: sendRes.ok ? null : (sendRes.error || 'Falha no teste'),
        provider_message_id: sendRes.messageId || null
      });

      if (!sendRes.ok) {
        return res.status(502).json({ error: sendRes.error || 'Falha ao enviar mensagem de teste.' });
      }

      res.json({ success: true, messageId: sendRes.messageId });
    } catch (e: any) {
      res.status(500).json(safeErrorResponse(e, 'Erro ao enviar teste'));
    }
  });

  // Scheduled Reminders Cron Route (Vercel Cron or cron-job.org every 15 min)
  const handleRemindersCron = async (req: any, res: any) => {
    try {
      const configuredSecret = await resolveCronSecret();
      const authHeader = String(req.headers['authorization'] || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const headerSecret = String(req.headers['x-cron-secret'] || bearerToken || '').trim();
      const querySecret = String(req.query?.secret || '').trim();
      const providedSecret = headerSecret || querySecret;

      if (querySecret && !headerSecret) {
        console.warn('[CRON_SECURITY_NOTICE] Segredo recebido via query string (?secret=) em /api/cron/whatsapp-reminders; migre para header x-cron-secret ou Authorization: Bearer.');
      }

      let authorized = false;
      if (configuredSecret && providedSecret) {
        const a = Buffer.from(providedSecret, 'utf8');
        const b = Buffer.from(configuredSecret, 'utf8');
        if (a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) {
          authorized = true;
        }
      } else if (!configuredSecret && req.headers['x-vercel-cron']) {
        authorized = true;
      } else if (bearerToken) {
        try {
          const decoded: any = jwt.verify(bearerToken, JWT_SECRET);
          const email = String(decoded?.email || '').toLowerCase();
          if (decoded?.role === 'master' && AUTHORIZED_MASTER_EMAILS.includes(email)) authorized = true;
        } catch {
          // not a valid master jwt
        }
      }

      if (!authorized) {
        return res.status(401).json({ error: 'Não autorizado para executar rotina de lembretes.' });
      }

      const evoConfig = await resolveEvolutionConfig();
      if (!evoConfig.apiUrl || !evoConfig.apiKey) {
        return res.json({
          ok: true,
          skipped: true,
          reason: 'evolution_not_configured',
          processedShops: 0,
          sent24h: 0,
          sent2h: 0,
          failed: 0
        });
      }

      const activeIntegrations = await cloudNicheDb.getAllActiveWhatsAppReminderIntegrations();
      if (activeIntegrations.length === 0) {
        return res.json({
          ok: true,
          processedShops: 0,
          sent24h: 0,
          sent2h: 0,
          failed: 0
        });
      }

      const spNow = getSaoPauloNow();
      const [spY, spM, spD] = spNow.dateStr.split('-').map(Number);
      const spNowMs = Date.UTC(spY, spM - 1, spD, spNow.hour, spNow.minute, 0);
      const tomorrowDate = new Date(Date.UTC(spY, spM - 1, spD + 1));
      const tomorrowStr = `${tomorrowDate.getUTCFullYear()}-${String(tomorrowDate.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrowDate.getUTCDate()).padStart(2, '0')}`;

      let sent24h = 0;
      let sent2h = 0;
      let failed = 0;

      for (const integ of activeIntegrations) {
        const { data: shopRow } = await supabase
          .from('barbershops')
          .select('id, name, is_blocked, expires_at')
          .eq('id', integ.barbershop_id)
          .maybeSingle();

        if (!shopRow || shopRow.is_blocked) continue;
        if (shopRow.expires_at && new Date(shopRow.expires_at) < new Date()) continue;

        const { data: appts } = await supabase
          .from('appointments')
          .select('id, date, start_time, status, clients(name, phone), barbers(name), services(name)')
          .eq('barbershop_id', integ.barbershop_id)
          .eq('status', 'scheduled')
          .in('date', [spNow.dateStr, tomorrowStr]);

        for (const apt of appts || []) {
          const phone = (apt.clients as any)?.phone;
          if (!phone || !apt.date || !apt.start_time) continue;

          const [ay, am, ad] = String(apt.date).split('-').map(Number);
          const [ah, amin] = String(apt.start_time).split(':').map(Number);
          if ([ay, am, ad, ah, amin].some((n) => Number.isNaN(n))) continue;

          const aptMs = Date.UTC(ay, am - 1, ad, ah, amin, 0);
          const diffMinutes = (aptMs - spNowMs) / 60000;
          if (diffMinutes <= 5) continue;

          if (integ.reminder_2h_enabled && diffMinutes >= 30 && diffMinutes <= 155) {
            const r = await dispatchAppointmentWhatsApp({
              shopId: integ.barbershop_id,
              appointmentId: apt.id,
              eventType: 'reminder_2h',
              clientName: (apt.clients as any)?.name || 'Cliente',
              clientPhone: phone,
              date: apt.date,
              startTime: apt.start_time,
              serviceName: (apt.services as any)?.name || 'Atendimento',
              barberName: (apt.barbers as any)?.name || 'Equipe',
              shopName: shopRow.name
            });
            if (r.sent) sent2h += 1;
            else if (r.sent === false) failed += 1;
          }

          if (integ.reminder_24h_enabled && diffMinutes >= 1080 && diffMinutes <= 1680) {
            const r = await dispatchAppointmentWhatsApp({
              shopId: integ.barbershop_id,
              appointmentId: apt.id,
              eventType: 'reminder_24h',
              clientName: (apt.clients as any)?.name || 'Cliente',
              clientPhone: phone,
              date: apt.date,
              startTime: apt.start_time,
              serviceName: (apt.services as any)?.name || 'Atendimento',
              barberName: (apt.barbers as any)?.name || 'Equipe',
              shopName: shopRow.name
            });
            if (r.sent) sent24h += 1;
            else if (r.sent === false) failed += 1;
          }
        }
      }

      res.json({
        ok: true,
        processedShops: activeIntegrations.length,
        sent24h,
        sent2h,
        failed
      });
    } catch (e: any) {
      console.error('[CRON_WHATSAPP_REMINDERS_ERR]', e);
      res.status(500).json(safeErrorResponse(e, 'Erro na rotina de lembretes WhatsApp'));
    }
  };

  api.get('/cron/whatsapp-reminders', handleRemindersCron);
  api.post('/cron/whatsapp-reminders', handleRemindersCron);

  const runInactiveReengagementTick = async (options: { autoEnqueue: boolean }) => {
    const { data: shops } = await supabase
      .from('barbershops')
      .select('id, name, slug, business_type, is_blocked, expires_at');

    let enqueuedTotal = 0;
    let dispatchedTotal = 0;

    for (const shop of shops || []) {
      if (shop.is_blocked) continue;
      if (shop.expires_at && new Date(shop.expires_at) < new Date()) continue;
      if (await masterProspectingService.isOrganizationDedicatedToProspecting(shop.id)) continue;

      try {
        const rawConfig = await getRawShopConfig(shop.id);
        const cfg = normalizeInactiveWhatsAppConfig(rawConfig?._inactiveWhatsApp);

        if (options.autoEnqueue && cfg.enabled) {
          const { inactive } = await loadInactiveClientsForShop(shop.id);
          if (inactive.length > 0) {
            const batch = await communicationService.enqueueInactiveClientsReengagement({
              organizationId: shop.id,
              businessName: shop.name || 'Estabelecimento',
              shopSlug: shop.slug || null,
              segment: shop.business_type || null,
              clients: inactive,
              config: cfg,
              actorRole: 'automation',
              bypassCooldown: false,
              dispatchFirstImmediately: false
            });
            enqueuedTotal += batch.queuedCount;
          }
        }

        const queueState = await communicationService.getInactiveReengagementQueueState(shop.id);
        if (queueState.pendingCount > 0 && queueState.channelReady) {
          const disp = await communicationService.processNextDueInactiveDispatch({
            organizationId: shop.id,
            actorRole: 'automation'
          });
          if (disp.dispatched) dispatchedTotal += 1;
        }
      } catch (shopErr) {
        console.error(`[INACTIVE_REENG_TICK_SHOP_ERR:${shop.id}]`, shopErr);
      }
    }

    return { enqueuedTotal, dispatchedTotal };
  };

  const handleInactiveClientsCron = async (req: any, res: any) => {
    try {
      const configuredSecret = await resolveCronSecret();
      const authHeader = String(req.headers['authorization'] || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const headerSecret = String(req.headers['x-cron-secret'] || bearerToken || '').trim();
      const querySecret = String(req.query?.secret || '').trim();
      const providedSecret = headerSecret || querySecret;

      if (querySecret && !headerSecret) {
        console.warn('[CRON_SECURITY_NOTICE] Segredo recebido via query string (?secret=) em /api/cron/inactive-clients; migre para header x-cron-secret ou Authorization: Bearer.');
      }

      let authorized = false;
      if (configuredSecret && providedSecret) {
        const a = Buffer.from(providedSecret, 'utf8');
        const b = Buffer.from(configuredSecret, 'utf8');
        if (a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) {
          authorized = true;
        }
      } else if (!configuredSecret && req.headers['x-vercel-cron']) {
        authorized = true;
      } else if (bearerToken) {
        try {
          const decoded: any = jwt.verify(bearerToken, JWT_SECRET);
          const email = String(decoded?.email || '').toLowerCase();
          if (decoded?.role === 'master' && AUTHORIZED_MASTER_EMAILS.includes(email)) authorized = true;
        } catch {
          // ignore
        }
      }

      if (!authorized) {
        return res.status(401).json({ error: 'Não autorizado para executar reengajamento de inativos.' });
      }

      const summary = await runInactiveReengagementTick({ autoEnqueue: true });
      res.json({ ok: true, ...summary });
    } catch (error: any) {
      console.error('[CRON_INACTIVE_CLIENTS_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro na rotina de clientes inativos'));
    }
  };

  api.get('/cron/inactive-clients', handleInactiveClientsCron);
  api.post('/cron/inactive-clients', handleInactiveClientsCron);

  const handleB2bProspectingCron = async (req: any, res: any) => {
    try {
      const configuredSecret = await resolveCronSecret();
      const authHeader = String(req.headers['authorization'] || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const headerSecret = String(req.headers['x-cron-secret'] || bearerToken || '').trim();
      const providedSecret = headerSecret;

      let authorized = false;
      if (configuredSecret && providedSecret) {
        const a = Buffer.from(providedSecret, 'utf8');
        const b = Buffer.from(configuredSecret, 'utf8');
        if (a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) {
          authorized = true;
        }
      } else if (!configuredSecret && req.headers['x-vercel-cron']) {
        authorized = true;
      } else if (bearerToken) {
        try {
          const decoded: any = jwt.verify(bearerToken, JWT_SECRET);
          const email = String(decoded?.email || '').toLowerCase();
          if (decoded?.role === 'master' && AUTHORIZED_MASTER_EMAILS.includes(email)) authorized = true;
        } catch {
          // ignore
        }
      }

      if (!authorized) {
        return res.status(401).json({ error: 'Não autorizado para executar prospecção B2B.' });
      }

      const outcome = await masterProspectingService.runScheduledOutreachTick();
      res.json({ ok: true, ...outcome });
    } catch (error: any) {
      console.error('[CRON_B2B_PROSPECTING_ERR]', error);
      res.status(500).json(safeErrorResponse(error, 'Erro na rotina de prospecção B2B'));
    }
  };

  api.get('/cron/b2b-prospecting', handleB2bProspectingCron);
  api.post('/cron/b2b-prospecting', handleB2bProspectingCron);

  // Silent Evolution API Keep-Alive Route (external 10-min cron on Vercel / protected trigger)
  const handleEvolutionKeepaliveCron = async (req: any, res: any) => {
    try {
      const configuredSecret = await resolveCronSecret();
      const authHeader = String(req.headers['authorization'] || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const providedSecret = String(req.headers['x-cron-secret'] || bearerToken || '').trim();

      let authorized = false;
      if (configuredSecret && providedSecret) {
        const a = Buffer.from(providedSecret, 'utf8');
        const b = Buffer.from(configuredSecret, 'utf8');
        if (a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) {
          authorized = true;
        }
      }

      if (!authorized && bearerToken) {
        try {
          const decoded: any = jwt.verify(bearerToken, JWT_SECRET);
          const email = String(decoded?.email || '').toLowerCase();
          if (decoded?.role === 'master' && AUTHORIZED_MASTER_EMAILS.includes(email)) {
            authorized = true;
          }
        } catch {
          // ignore invalid jwt
        }
      }

      if (!authorized) {
        recordSecurityEvent(req, {
          eventType: 'UNAUTHORIZED_KEEPALIVE_CRON',
          severity: 'high',
          details: 'Tentativa não autorizada de acionar keep-alive da Evolution API'
        });
        return res.status(401).json({ error: 'Não autorizado para executar keep-alive da Evolution API.' });
      }

      const result = await evolutionKeepaliveRunner.runCheck({
        minIntervalMs: EVOLUTION_KEEPALIVE_DEFAULT_COOLDOWN_MS
      });
      return res.json(result);
    } catch (e: any) {
      console.error('[CRON_EVOLUTION_KEEPALIVE_ERR]', e);
      return res.status(500).json(safeErrorResponse(e, 'Erro na checagem keep-alive da Evolution API'));
    }
  };

  api.get('/cron/evolution-keepalive', keepaliveCronLimiter, handleEvolutionKeepaliveCron);
  api.post('/cron/evolution-keepalive', keepaliveCronLimiter, handleEvolutionKeepaliveCron);

  // --- END MASTER ADMIN ROUTES ---

  // Protected Seed Endpoint (Master Admin only; completely disabled in production)
  if (!IS_PRODUCTION) {
    api.post('/seed', authenticateToken, requireMaster, async (req, res) => {
      try {
        console.log('[SEED] Starting database sync...');
        const shopId = 'shop-1';
        const { data: existingShop } = await supabase.from('barbershops').select('*').eq('id', shopId).maybeSingle();
        
        const bootstrapPass =
          process.env.MASTER_BOOTSTRAP_PASSWORD?.trim() || nodeCrypto.randomBytes(24).toString('base64url');
        const hashAdmin = await bcrypt.hash(bootstrapPass, 12);
        const hashMarcus = await bcrypt.hash(bootstrapPass, 12);

        if (!existingShop) {
          await supabase.from('barbershops').insert({
            id: shopId,
            name: 'Doiseme Barber Shop',
            slug: 'doiseme',
            address: 'Rua das Flores, 123 - Centro',
            phone: '11999999999',
            instagram: '@doiseme.barber'
          });
        }

        const usersToSeed = [
          {
            id: 'user-admin',
            barbershop_id: shopId,
            name: 'Admin Doiseme',
            email: 'admin@doiseme.com',
            password_hash: hashAdmin,
            role: 'master'
          },
          {
            id: 'user-marcus',
            barbershop_id: shopId,
            name: 'Marcus Doiseme',
            email: 'marcusdoiseme@doiseme.com',
            password_hash: hashMarcus,
            role: 'master'
          }
        ];

        for (const u of usersToSeed) {
          const { data: ext } = await supabase.from('users').select('id').eq('email', u.email).maybeSingle();
          if (!ext) {
            await supabase.from('users').insert(u);
          } else {
            await supabase.from('users').update({ role: 'master' }).eq('email', u.email);
          }
        }

        // Barbers ensure
        const { count: bCount } = await supabase.from('barbers').select('*', { count: 'exact', head: true });
        if (!bCount) {
          await supabase.from('barbers').insert([
            { id: 'barber-1', barbershop_id: shopId, name: 'João Silva', active: true },
            { id: 'barber-2', barbershop_id: shopId, name: 'Carlos Santos', active: true }
          ]);
        }

        // Services ensure
        const { count: sCount } = await supabase.from('services').select('*', { count: 'exact', head: true });
        if (!sCount) {
          await supabase.from('services').insert([
            { id: 'srv-1', barbershop_id: shopId, name: 'Corte Clássico', duration_minutes: 30, price: 45.00, active: true },
            { id: 'srv-2', barbershop_id: shopId, name: 'Barba Terapia', duration_minutes: 30, price: 35.00, active: true }
          ]);
        }

        res.json({ 
          success: true, 
          message: 'Sistema sincronizado com sucesso!'
        });
      } catch (error: any) {
        console.error('[SEED_ERROR]', error);
        res.status(500).json(safeErrorResponse(error, 'Falha na sincronização inicial'));
      }
    });
  }

  // Communication Hub Foundation Router (Stage 1 — additive, preserves legacy Evolution routes untouched)
  api.use(
    createCommunicationRouter({
      authenticateToken,
      requireMaster,
      recordSecurityEvent: (eventType, req, details) => {
        recordSecurityEvent(req, {
          eventType,
          severity: 'high',
          details: details ? JSON.stringify(details) : undefined
        });
      }
    })
  );

  // API 404 Handler - Prevent falling through to SPA HTML
  api.use((req, res) => {
    console.warn(`[API_404] ${req.method} ${req.originalUrl}`);
    res.status(404).json({ 
      error: 'Rota da API não encontrada',
      path: req.originalUrl 
    });
  });

  // API Global Error Handler (never leaks internal stack or raw error messages in production)
  api.use((err: any, req: any, res: any, _next: any) => {
    if (err?.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any)?.status === 400 && 'body' in err)) {
      return res.status(400).json({ error: 'JSON inválido no corpo da requisição.' });
    }
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({ error: 'Tamanho máximo do payload excedido.' });
    }
    console.error(`[API_ERROR] ${req.method} ${req.originalUrl}:`, err);
    res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 500).json(
      safeErrorResponse(err, 'Erro interno na API')
    );
  });

  app.use('/api', api);

  // Catch-all for unhandled API routes so they return JSON 404 rather than Vite index.html
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `Rota API não encontrada: ${req.method} ${req.originalUrl}` });
  });

  // Static assets & Vite dev middleware (only outside Vercel serverless)
  if (!isVercel) {
    let viteDevServer: any = null;
    if (process.env.NODE_ENV !== 'production') {
      const vitePkg = ['vi', 'te'].join('');
      const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
      const disableHmr =
        process.env.DISABLE_HMR === 'true' ||
        /ais-dev|\.run\.app/i.test(process.env.APP_URL || '');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ...(disableHmr ? { hmr: false, ws: false } : {})
        },
        appType: 'spa',
      });
      viteDevServer = vite;
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(process.cwd(), 'dist');
      app.use(express.static(distPath, { maxAge: '1d' }));
      app.get('*', (req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    app.listen(PORT, '0.0.0.0', async () => {
      console.log(`Server running on http://localhost:${PORT}`);
      if (viteDevServer && process.env.NODE_ENV !== 'test') {
        void viteDevServer.transformRequest('/src/main.tsx').catch(() => {});
        void viteDevServer.transformRequest('/src/App.tsx').catch(() => {});
      }
      await ensureStartupSync();

      if (process.env.NODE_ENV !== 'test') {
        let inactiveTickBusy = false;
        let lastAutoEnqueueAt = 0;
        const timer = setInterval(async () => {
          if (inactiveTickBusy) return;
          inactiveTickBusy = true;
          try {
            const nowMs = Date.now();
            const shouldAutoEnqueue = nowMs - lastAutoEnqueueAt >= 60 * 60 * 1000;
            if (shouldAutoEnqueue) lastAutoEnqueueAt = nowMs;
            await runInactiveReengagementTick({ autoEnqueue: shouldAutoEnqueue });
          } catch (err) {
            console.error('[INACTIVE_REENG_WORKER_ERR]', err);
          } finally {
            inactiveTickBusy = false;
          }
        }, 20_000);
        timer.unref?.();

        const keepaliveTimer = setInterval(async () => {
          try {
            await evolutionKeepaliveRunner.runCheck();
          } catch (err) {
            console.error('[EVOLUTION_KEEPALIVE_WORKER_ERR]', err);
          }
        }, EVOLUTION_KEEPALIVE_INTERVAL_MS);
        keepaliveTimer.unref?.();

        let prospectingTickBusy = false;
        const runProspectingWorkerTick = async () => {
          if (prospectingTickBusy) return;
          prospectingTickBusy = true;
          try {
            await masterProspectingService.runScheduledOutreachTick();
          } catch (err) {
            console.error('[B2B_PROSPECTING_WORKER_ERR]', err);
          } finally {
            prospectingTickBusy = false;
          }
        };
        const initialProspectingTimer = setTimeout(() => {
          void runProspectingWorkerTick();
        }, 4_000);
        initialProspectingTimer.unref?.();

        const prospectingTimer = setInterval(() => {
          void runProspectingWorkerTick();
        }, 10_000);
        prospectingTimer.unref?.();

        let affiliateLunaSyncBusy = false;
        const runAffiliateSingleNumberWorkerTick = async () => {
          if (affiliateLunaSyncBusy) return;
          affiliateLunaSyncBusy = true;
          try {
            const affiliates = await cloudNicheDb.listAffiliates();
            for (const aff of affiliates) {
              if (!aff?.active) continue;
              const rawCfg = await cloudNicheDb.getPlatformSetting(getAffiliateEvoConfigKey(aff.id, 'prospecting'));
              if (!rawCfg) continue;
              await runAffiliateProspectingSync(aff);
            }
          } catch (err) {
            console.error('[AFFILIATE_LUNA_WORKER_ERR]', err);
          } finally {
            affiliateLunaSyncBusy = false;
          }
        };
        const affiliateSyncTimer = setInterval(() => {
          void runAffiliateSingleNumberWorkerTick();
        }, 12_000);
        affiliateSyncTimer.unref?.();
      }
    });
  }
}

export const serverReady = startServer();

export default app;
// end

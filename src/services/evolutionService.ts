import { cloudNicheDb } from '../db/cloudNicheDb.js';

export interface EvolutionServerConfig {
  apiUrl: string;
  apiKey: string;
  source: 'database' | 'env' | 'none';
}

export interface WhatsAppTemplateVars {
  cliente?: string;
  estabelecimento?: string;
  servico?: string;
  profissional?: string;
  data?: string;
  horario?: string;
}

export const DEFAULT_WHATSAPP_TEMPLATES = {
  template_confirm:
    'Olá, {cliente}! Seu agendamento em *{estabelecimento}* está confirmado ✅\n\n📅 Data: {data}\n⏰ Horário: {horario}\n✨ Serviço: {servico}\n👤 Profissional: {profissional}\n\nTe esperamos!',
  template_reminder_24h:
    'Olá, {cliente}! Lembrete do seu horário amanhã em *{estabelecimento}* 📅\n\n• Serviço: {servico}\n• Data: {data} às {horario}\n• Profissional: {profissional}\n\nSe precisar remarcar, avise com antecedência!',
  template_reminder_2h:
    'Oi, {cliente}! Faltam cerca de *2 horas* para o seu atendimento em *{estabelecimento}* ⏰\n\n🗓️ Hoje às {horario}\n✨ {servico} com {profissional}\n\nAté já!',
  template_cancel:
    'Olá, {cliente}. Informamos que o seu agendamento em *{estabelecimento}* para o dia {data} às {horario} ({servico}) foi cancelado.\n\nCaso deseje escolher um novo horário, acesse nossa agenda online.'
};

export function buildInstanceName(slug: string | undefined | null, shopId: string): string {
  const safeSlug = String(slug || 'loja')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14) || 'loja';
  const shortId = String(shopId || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'shop';
  return `doiseme_${safeSlug}_${shortId}`;
}

export function normalizeWhatsAppNumber(phone: string | null | undefined): string {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) {
    digits = digits.slice(1);
  }
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function formatBrDate(isoDate: string): string {
  const parts = String(isoDate || '').split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function renderWhatsAppTemplate(template: string, vars: WhatsAppTemplateVars): string {
  const map: Record<string, string> = {
    '{cliente}': vars.cliente || 'Cliente',
    '{estabelecimento}': vars.estabelecimento || 'Estabelecimento',
    '{servico}': vars.servico || 'Atendimento',
    '{profissional}': vars.profissional || 'Equipe',
    '{data}': vars.data || '',
    '{horario}': vars.horario || ''
  };
  let text = String(template || '');
  for (const [token, val] of Object.entries(map)) {
    text = text.split(token).join(val);
  }
  return text;
}

export async function resolveEvolutionConfig(): Promise<EvolutionServerConfig> {
  try {
    const [dbUrl, dbKey] = await Promise.all([
      cloudNicheDb.getPlatformSetting('evolution_api_url'),
      cloudNicheDb.getPlatformSetting('evolution_api_key')
    ]);

    const cleanDbUrl = String(dbUrl || '').trim().replace(/\/+$/, '');
    const cleanDbKey = String(dbKey || '').trim();
    if (cleanDbUrl && cleanDbKey) {
      return { apiUrl: cleanDbUrl, apiKey: cleanDbKey, source: 'database' };
    }
  } catch (err) {
    console.warn('[EVOLUTION_CONFIG_RESOLVE_WARN]', (err as any)?.message || err);
  }

  const envUrl = String(process.env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, '');
  const envKey = String(process.env.EVOLUTION_API_KEY || '').trim();
  if (envUrl && envKey) {
    return { apiUrl: envUrl, apiKey: envKey, source: 'env' };
  }

  return { apiUrl: '', apiKey: '', source: 'none' };
}

export async function resolveCronSecret(): Promise<string> {
  try {
    const dbSecret = await cloudNicheDb.getPlatformSetting('cron_secret');
    if (dbSecret && dbSecret.trim()) return dbSecret.trim();
  } catch {
    // ignore
  }
  return String(process.env.CRON_SECRET || '').trim();
}

async function evolutionFetch(
  config: EvolutionServerConfig,
  path: string,
  options: RequestInit = {},
  timeoutMs = 12000
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${config.apiUrl}${path.startsWith('/') ? path : `/${path}`}`;
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: config.apiKey,
        ...(options.headers || {})
      }
    });
    const rawText = await res.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function testEvolutionServer(config: EvolutionServerConfig): Promise<{ ok: boolean; message: string; instancesCount?: number }> {
  if (!config.apiUrl || !config.apiKey) {
    return { ok: false, message: 'URL ou API Key da Evolution API não configurada.' };
  }
  try {
    const res = await evolutionFetch(config, '/instance/fetchInstances', { method: 'GET' }, 8000);
    if (!res.ok) {
      return {
        ok: false,
        message: res.data?.message || res.data?.error || `Servidor respondeu HTTP ${res.status}`
      };
    }
    const count = Array.isArray(res.data) ? res.data.length : 0;
    return { ok: true, message: 'Servidor Evolution API online e autenticado.', instancesCount: count };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.name === 'AbortError' ? 'Tempo esgotado ao tentar conectar na VPS.' : (err?.message || 'Erro de rede ao acessar Evolution API.')
    };
  }
}

async function deleteEvolutionInstance(
  config: EvolutionServerConfig,
  instanceName: string
): Promise<void> {
  try {
    await evolutionFetch(
      config,
      `/instance/delete/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE' },
      6000
    );
  } catch (err) {
    console.warn('[EVOLUTION_DELETE_WARN]', (err as any)?.message || err);
  }
}

async function fetchPairingOrQrFromConnect(
  config: EvolutionServerConfig,
  instanceName: string,
  normalizedPhone: string,
  timeoutMs = 15000
): Promise<{
  ok: boolean;
  status: number;
  qrBase64: string | null;
  pairingCode: string | null;
  timedOut?: boolean;
  errorMessage?: string;
}> {
  const connectQuery = normalizedPhone ? `?number=${encodeURIComponent(normalizedPhone)}` : '';
  const connectPath = `/instance/connect/${encodeURIComponent(instanceName)}${connectQuery}`;
  try {
    const connectRes = await evolutionFetch(config, connectPath, { method: 'GET' }, timeoutMs);
    const qrBase64 = connectRes.ok ? extractQrBase64(connectRes.data) : null;
    const pairingCode = connectRes.ok ? extractPairingCode(connectRes.data) : null;

    return {
      ok: connectRes.ok,
      status: connectRes.status,
      qrBase64,
      pairingCode,
      errorMessage:
        connectRes.data?.message ||
        connectRes.data?.error ||
        (connectRes.status === 502 || connectRes.status === 504
          ? `Servidor da Evolution API retornou erro HTTP ${connectRes.status}. Verifique se a VPS está online.`
          : undefined)
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''));
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      qrBase64: null,
      pairingCode: null,
      timedOut: isAbort,
      errorMessage: isAbort
        ? 'Tempo esgotado ao aguardar o código de conexão da Evolution API.'
        : err?.message || 'Erro de rede ao conectar na Evolution API.'
    };
  }
}

export async function connectEvolutionInstance(
  config: EvolutionServerConfig,
  instanceName: string,
  pairingPhone?: string,
  options?: { forceReset?: boolean }
): Promise<{
  ok: boolean;
  connectionStatus: 'connected' | 'connecting' | 'disconnected';
  qrBase64: string | null;
  pairingCode: string | null;
  connectedPhone: string | null;
  pairedNumber?: string | null;
  error?: string;
}> {
  const normalizedPhone = pairingPhone ? normalizeWhatsAppNumber(pairingPhone) : '';

  try {
    // 1. Check current connection state first (never reset an already connected WhatsApp)
    const currentState = await getEvolutionConnectionState(config, instanceName);
    if (currentState.connectionStatus === 'connected') {
      return {
        ok: true,
        connectionStatus: 'connected',
        qrBase64: null,
        pairingCode: null,
        connectedPhone: currentState.connectedPhone,
        pairedNumber: currentState.connectedPhone
      };
    }

    if (!currentState.reachable) {
      return {
        ok: false,
        connectionStatus: 'disconnected',
        qrBase64: null,
        pairingCode: null,
        connectedPhone: null,
        pairedNumber: normalizedPhone || null,
        error:
          'Servidor da Evolution API inacessível no momento (timeout ou HTTP 502). Verifique se a VPS está ligada e tente novamente.'
      };
    }

    // 2. For pairing code mode (or explicit forceReset), ALWAYS delete any stale disconnected/connecting
    // instance first! In Evolution API v2, calling /instance/connect on an existing disconnected instance
    // frequently returns a cached/expired pairingCode that WhatsApp rejects with "Código incorreto".
    if (normalizedPhone || options?.forceReset) {
      await deleteEvolutionInstance(config, instanceName);
      await new Promise((resolve) => setTimeout(resolve, 600));
    }

    const createPayload: Record<string, any> = {
      instanceName,
      integration: 'WHATSAPP-BAILEYS',
      qrcode: true
    };
    if (normalizedPhone) {
      createPayload.number = normalizedPhone;
    }

    let createRes: { ok: boolean; status: number; data: any; rawText: string };
    try {
      createRes = await evolutionFetch(
        config,
        '/instance/create',
        {
          method: 'POST',
          body: JSON.stringify(createPayload)
        },
        22000
      );
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''));
      return {
        ok: false,
        connectionStatus: 'disconnected',
        qrBase64: null,
        pairingCode: null,
        connectedPhone: null,
        pairedNumber: normalizedPhone || null,
        error: isAbort
          ? 'Tempo esgotado ao criar a instância na Evolution API. A VPS demorou para responder — tente novamente em alguns segundos.'
          : err?.message || 'Erro de conexão ao criar instância na Evolution API.'
      };
    }

    if (!createRes.ok && (createRes.status === 502 || createRes.status === 504)) {
      return {
        ok: false,
        connectionStatus: 'disconnected',
        qrBase64: null,
        pairingCode: null,
        connectedPhone: null,
        pairedNumber: normalizedPhone || null,
        error: `Servidor da Evolution API retornou HTTP ${createRes.status} ao iniciar a instância. Verifique se o serviço na VPS está ativo.`
      };
    }

    let qrBase64: string | null = createRes.ok ? extractQrBase64(createRes.data) : null;
    let pairingCode: string | null = createRes.ok ? extractPairingCode(createRes.data) : null;

    // 3. Only call /instance/connect if /instance/create did NOT already return the needed code.
    // Never call /instance/connect after already receiving a pairingCode, as a second call can rotate/invalidate it.
    if (normalizedPhone && !pairingCode) {
      await new Promise((resolve) => setTimeout(resolve, 800));
      const firstConnect = await fetchPairingOrQrFromConnect(config, instanceName, normalizedPhone, 15000);
      if (firstConnect.ok) {
        qrBase64 = firstConnect.qrBase64 || qrBase64;
        pairingCode = firstConnect.pairingCode || pairingCode;
      }

      if (!pairingCode && !firstConnect.timedOut && firstConnect.status !== 502 && firstConnect.status !== 504) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const secondConnect = await fetchPairingOrQrFromConnect(config, instanceName, normalizedPhone, 12000);
        if (secondConnect.ok) {
          qrBase64 = secondConnect.qrBase64 || qrBase64;
          pairingCode = secondConnect.pairingCode || pairingCode;
        }
      }

      if (!firstConnect.ok && !qrBase64 && !pairingCode && (!createRes.ok || firstConnect.timedOut || firstConnect.status >= 500)) {
        return {
          ok: false,
          connectionStatus: 'disconnected',
          qrBase64: null,
          pairingCode: null,
          connectedPhone: null,
          pairedNumber: normalizedPhone,
          error:
            firstConnect.errorMessage ||
            createRes.data?.message ||
            `Evolution API retornou erro HTTP ${firstConnect.status}`
        };
      }
    } else if (!normalizedPhone && !qrBase64 && !pairingCode) {
      const qrConnect = await fetchPairingOrQrFromConnect(config, instanceName, '', 15000);
      if (qrConnect.ok) {
        qrBase64 = qrConnect.qrBase64 || qrBase64;
        pairingCode = qrConnect.pairingCode || pairingCode;
      } else if (!createRes.ok || qrConnect.timedOut || qrConnect.status >= 500) {
        return {
          ok: false,
          connectionStatus: 'disconnected',
          qrBase64: null,
          pairingCode: null,
          connectedPhone: null,
          pairedNumber: null,
          error:
            qrConnect.errorMessage ||
            createRes.data?.message ||
            `Evolution API retornou erro HTTP ${qrConnect.status}`
        };
      }
    }

    return {
      ok: true,
      connectionStatus: 'connecting',
      qrBase64,
      pairingCode,
      connectedPhone: null,
      pairedNumber: normalizedPhone || null
    };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError' || /aborted/i.test(String(err?.message || ''));
    return {
      ok: false,
      connectionStatus: 'disconnected',
      qrBase64: null,
      pairingCode: null,
      connectedPhone: null,
      pairedNumber: normalizedPhone || null,
      error: isAbort
        ? 'Tempo esgotado ao conectar na Evolution API. Tente novamente em alguns segundos.'
        : err?.message || 'Erro ao conectar instância na Evolution API.'
    };
  }
}

export async function getEvolutionConnectionState(
  config: EvolutionServerConfig,
  instanceName: string
): Promise<{
  connectionStatus: 'connected' | 'connecting' | 'disconnected';
  connectedPhone: string | null;
  reachable: boolean;
}> {
  try {
    const res = await evolutionFetch(
      config,
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
      { method: 'GET' },
      7000
    );

    if (!res.ok) {
      return { connectionStatus: 'disconnected', connectedPhone: null, reachable: res.status !== 502 && res.status !== 504 };
    }

    const rawState = String(
      res.data?.instance?.state || res.data?.state || res.data?.connectionStatus || ''
    ).toLowerCase();

    if (rawState === 'open' || rawState === 'connected') {
      let connectedPhone: string | null = null;
      try {
        const listRes = await evolutionFetch(
          config,
          `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
          { method: 'GET' },
          5000
        );
        if (listRes.ok && Array.isArray(listRes.data) && listRes.data.length > 0) {
          const item = listRes.data[0];
          const jid = item?.ownerJid || item?.instance?.owner || item?.number || '';
          const phoneDigits = String(jid).split('@')[0].replace(/\D/g, '');
          if (phoneDigits) connectedPhone = phoneDigits;
        }
      } catch {
        // Optional phone lookup
      }
      return { connectionStatus: 'connected', connectedPhone, reachable: true };
    }

    if (rawState === 'connecting') {
      return { connectionStatus: 'connecting', connectedPhone: null, reachable: true };
    }

    return { connectionStatus: 'disconnected', connectedPhone: null, reachable: true };
  } catch {
    return { connectionStatus: 'disconnected', connectedPhone: null, reachable: false };
  }
}

export async function logoutEvolutionInstance(config: EvolutionServerConfig, instanceName: string): Promise<void> {
  try {
    await evolutionFetch(
      config,
      `/instance/logout/${encodeURIComponent(instanceName)}`,
      { method: 'DELETE' },
      8000
    );
  } catch (err) {
    console.warn('[EVOLUTION_LOGOUT_WARN]', (err as any)?.message || err);
  }
}

export async function sendEvolutionTextMessage(
  config: EvolutionServerConfig,
  instanceName: string,
  recipientPhone: string,
  text: string
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const normalized = normalizeWhatsAppNumber(recipientPhone);
  if (!normalized || normalized.length < 10) {
    return { ok: false, error: 'Número de WhatsApp inválido para envio.' };
  }

  try {
    const res = await evolutionFetch(
      config,
      `/message/sendText/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: JSON.stringify({
          number: normalized,
          text,
          delay: 1000
        })
      },
      10000
    );

    if (!res.ok) {
      const errMsg = res.data?.response?.message?.[0] || res.data?.message || res.data?.error || `HTTP ${res.status}`;
      return { ok: false, error: String(errMsg) };
    }

    const messageId = res.data?.key?.id || res.data?.messageId || res.data?.id || undefined;
    return { ok: true, messageId };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError' ? 'Timeout ao enviar mensagem pela Evolution API.' : (err?.message || 'Erro de conexão com Evolution API.')
    };
  }
}

function extractQrBase64(data: any): string | null {
  if (!data) return null;
  const candidate =
    data?.qrcode?.base64 ||
    data?.base64 ||
    (typeof data?.qrcode === 'string' && data.qrcode.startsWith('data:image') ? data.qrcode : null);
  return candidate ? String(candidate) : null;
}

function extractPairingCode(data: any): string | null {
  if (!data) return null;
  const candidate =
    data?.pairingCode ||
    data?.qrcode?.pairingCode ||
    data?.instance?.pairingCode ||
    data?.data?.pairingCode ||
    null;
  const cleaned = candidate ? String(candidate).trim() : '';
  return cleaned || null;
}

export interface EvolutionChatSummary {
  remoteJid: string;
  phone: string;
  name: string;
  lastMessage: string;
  lastMessageId: string | null;
  lastMessageFromMe: boolean;
  lastTimestamp: number;
  unreadCount: number;
}

export interface EvolutionChatMessage {
  id: string;
  remoteJid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  pushName: string | null;
}

function parseTimestampMs(raw: unknown): number {
  if (raw == null) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string') {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e12 ? asNum : asNum * 1000;
    }
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof raw === 'object' && raw && 'low' in (raw as any)) {
    const low = Number((raw as any).low);
    if (Number.isFinite(low) && low > 0) return low * 1000;
  }
  return 0;
}

export function extractEvolutionMessageText(msgObj: any): string {
  if (!msgObj || typeof msgObj !== 'object') return '';
  const m = msgObj.message && typeof msgObj.message === 'object' ? msgObj.message : msgObj;

  const direct =
    m?.conversation ||
    m?.extendedTextMessage?.text ||
    m?.ephemeralMessage?.message?.extendedTextMessage?.text ||
    m?.ephemeralMessage?.message?.conversation ||
    m?.viewOnceMessage?.message?.imageMessage?.caption ||
    m?.imageMessage?.caption ||
    m?.videoMessage?.caption ||
    m?.documentMessage?.caption ||
    m?.buttonsResponseMessage?.selectedDisplayText ||
    m?.listResponseMessage?.title ||
    m?.templateButtonReplyMessage?.selectedDisplayText ||
    msgObj?.text ||
    msgObj?.body;

  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  if (m?.audioMessage) return '[Áudio]';
  if (m?.imageMessage) return '[Imagem]';
  if (m?.videoMessage) return '[Vídeo]';
  if (m?.documentMessage) return `[Documento: ${m.documentMessage.fileName || 'arquivo'}]`;
  if (m?.stickerMessage) return '[Figurinha]';
  if (m?.contactMessage || m?.contactsArrayMessage) return '[Contato]';
  if (m?.locationMessage) return '[Localização]';
  return '';
}

function isDirectIndividualJid(jid: string): boolean {
  if (!jid) return false;
  const lower = jid.toLowerCase();
  if (
    lower.endsWith('@g.us') ||
    lower.endsWith('@broadcast') ||
    lower.endsWith('@newsletter') ||
    lower === 'status@broadcast'
  ) {
    return false;
  }
  const phonePart = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
  return phonePart.length >= 10 && phonePart.length <= 15;
}

export async function fetchEvolutionChats(
  config: EvolutionServerConfig,
  instanceName: string,
  limit = 45
): Promise<{ ok: boolean; chats: EvolutionChatSummary[]; error?: string }> {
  try {
    const [chatsRes, contactsRes] = await Promise.all([
      evolutionFetch(
        config,
        `/chat/findChats/${encodeURIComponent(instanceName)}`,
        { method: 'POST', body: JSON.stringify({}) },
        12000
      ),
      evolutionFetch(
        config,
        `/chat/findContacts/${encodeURIComponent(instanceName)}`,
        { method: 'POST', body: JSON.stringify({}) },
        8000
      ).catch(() => ({ ok: false, status: 0, data: null }))
    ]);

    if (!chatsRes.ok) {
      return {
        ok: false,
        chats: [],
        error: chatsRes.data?.message || chatsRes.data?.error || `HTTP ${chatsRes.status}`
      };
    }

    const contactNameByJid = new Map<string, string>();
    const rawContacts = Array.isArray(contactsRes.data)
      ? contactsRes.data
      : Array.isArray(contactsRes.data?.records)
      ? contactsRes.data.records
      : [];
    for (const c of rawContacts) {
      const jid = String(c?.remoteJid || c?.id || '').trim();
      const cName = String(c?.pushName || c?.name || c?.verifiedName || '').trim();
      if (jid && cName) {
        contactNameByJid.set(jid, cName);
        const phoneKey = jid.split('@')[0].split(':')[0].replace(/\D/g, '');
        if (phoneKey) contactNameByJid.set(phoneKey, cName);
      }
    }

    const rawList = Array.isArray(chatsRes.data)
      ? chatsRes.data
      : Array.isArray(chatsRes.data?.records)
      ? chatsRes.data.records
      : Array.isArray(chatsRes.data?.chats)
      ? chatsRes.data.chats
      : [];

    const byPhone = new Map<string, EvolutionChatSummary>();

    for (const item of rawList) {
      const remoteJid = String(item?.remoteJid || item?.id || item?.key?.remoteJid || '').trim();
      if (!isDirectIndividualJid(remoteJid)) continue;
      const phone = remoteJid.split('@')[0].split(':')[0].replace(/\D/g, '');
      const lastMsgObj = item?.lastMessage || null;
      const lastText = extractEvolutionMessageText(lastMsgObj) || String(item?.lastMessageText || '').trim();
      const ts = Math.max(
        parseTimestampMs(lastMsgObj?.messageTimestamp),
        parseTimestampMs(item?.updatedAt),
        parseTimestampMs(item?.conversationTimestamp)
      );
      const fromMe = Boolean(lastMsgObj?.key?.fromMe);
      const lastMessageId = lastMsgObj?.key?.id ? String(lastMsgObj.key.id) : null;
      const pushNameCandidate =
        String(item?.name || '').trim() ||
        String(item?.pushName || '').trim() ||
        (!fromMe && lastMsgObj?.pushName ? String(lastMsgObj.pushName).trim() : '') ||
        contactNameByJid.get(remoteJid) ||
        contactNameByJid.get(phone) ||
        phone;

      const summary: EvolutionChatSummary = {
        remoteJid: `${phone}@s.whatsapp.net`,
        phone,
        name: pushNameCandidate,
        lastMessage: lastText,
        lastMessageId,
        lastMessageFromMe: fromMe,
        lastTimestamp: ts,
        unreadCount: Number(item?.unreadCount || 0) || 0
      };

      const existing = byPhone.get(phone);
      if (!existing || summary.lastTimestamp >= existing.lastTimestamp) {
        byPhone.set(phone, {
          ...summary,
          name: summary.name !== phone ? summary.name : existing?.name || phone
        });
      }
    }

    const chats = Array.from(byPhone.values())
      .sort((a, b) => b.lastTimestamp - a.lastTimestamp)
      .slice(0, limit);

    return { ok: true, chats };
  } catch (err: any) {
    return {
      ok: false,
      chats: [],
      error: err?.name === 'AbortError' ? 'Tempo esgotado ao carregar conversas da Evolution API.' : (err?.message || 'Erro ao buscar conversas.')
    };
  }
}

export async function fetchEvolutionChatMessages(
  config: EvolutionServerConfig,
  instanceName: string,
  remoteJidOrPhone: string,
  limit = 50
): Promise<{ ok: boolean; messages: EvolutionChatMessage[]; error?: string }> {
  try {
    const cleanPhone = remoteJidOrPhone.includes('@')
      ? remoteJidOrPhone.split('@')[0].split(':')[0].replace(/\D/g, '')
      : normalizeWhatsAppNumber(remoteJidOrPhone);
    if (!cleanPhone || cleanPhone.length < 10) {
      return { ok: false, messages: [], error: 'Contato inválido.' };
    }

    const remoteJid = remoteJidOrPhone.includes('@')
      ? remoteJidOrPhone
      : `${cleanPhone}@s.whatsapp.net`;

    const res = await evolutionFetch(
      config,
      `/chat/findMessages/${encodeURIComponent(instanceName)}`,
      {
        method: 'POST',
        body: JSON.stringify({
          where: { key: { remoteJid } },
          page: 1,
          offset: limit
        })
      },
      12000
    );

    if (!res.ok) {
      return {
        ok: false,
        messages: [],
        error: res.data?.message || res.data?.error || `HTTP ${res.status}`
      };
    }

    const rawRecords = Array.isArray(res.data?.messages?.records)
      ? res.data.messages.records
      : Array.isArray(res.data?.records)
      ? res.data.records
      : Array.isArray(res.data?.messages)
      ? res.data.messages
      : Array.isArray(res.data)
      ? res.data
      : [];

    const seen = new Set<string>();
    const messages: EvolutionChatMessage[] = [];

    for (const row of rawRecords) {
      const id = String(row?.key?.id || row?.id || '').trim();
      if (!id || seen.has(id)) continue;
      const text = extractEvolutionMessageText(row);
      if (!text) continue;
      seen.add(id);

      messages.push({
        id,
        remoteJid: String(row?.key?.remoteJid || remoteJid),
        fromMe: Boolean(row?.key?.fromMe),
        text,
        timestamp: parseTimestampMs(row?.messageTimestamp || row?.createdAt),
        pushName: row?.pushName ? String(row.pushName).trim() : null
      });
    }

    messages.sort((a, b) => a.timestamp - b.timestamp);
    return { ok: true, messages: messages.slice(-limit) };
  } catch (err: any) {
    return {
      ok: false,
      messages: [],
      error: err?.name === 'AbortError' ? 'Tempo esgotado ao carregar mensagens.' : (err?.message || 'Erro ao buscar mensagens.')
    };
  }
}


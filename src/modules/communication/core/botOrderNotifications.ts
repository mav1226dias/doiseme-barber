import crypto from 'crypto';
import {
  DIGITAL_MENU_PAYMENT_LABELS,
  DIGITAL_MENU_STATUS_LABELS,
  type DigitalMenuOrder,
  type DigitalMenuOrderStatus
} from '../../../lib/digitalMenu.js';
import { formatBRL } from '../../../lib/virtualStore.js';
import {
  resolveChannelEvolutionCredentials,
  resolvePublicWebhookBaseUrl
} from '../adapters/evolutionAdapter.js';
import { resolveMetaChannelCredentials } from '../adapters/metaCloudAdapter.js';
import { getProviderAdapter } from '../adapters/registry.js';
import { commRepository } from '../storage/commRepository.js';
import type {
  CommAuditLog,
  CommChannelRecord,
  CommConversation,
  CommProvider,
  CommSettings
} from '../types.js';
import { normalizePhoneE164 } from './providerCatalog.js';

const META_24H_WINDOW_MS = 24 * 60 * 60 * 1000;

function isWithinMeta24h(lastInboundAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!lastInboundAt) return false;
  const parsedMs = Date.parse(lastInboundAt);
  if (!Number.isFinite(parsedMs)) return false;
  const elapsedMs = nowMs - parsedMs;
  return elapsedMs >= -60_000 && elapsedMs < META_24H_WINDOW_MS;
}

function maxTimestampIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b || null;
  if (!b) return a;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (!Number.isFinite(aMs)) return b;
  if (!Number.isFinite(bMs)) return a;
  return bMs >= aMs ? b : a;
}

function formatShortAddress(order: DigitalMenuOrder): string | null {
  const addr = order.deliveryAddress;
  if (!addr) return null;
  const streetPart = [addr.street, addr.number].filter(Boolean).join(', ');
  const neighborhoodPart = addr.neighborhood ? ` - ${addr.neighborhood}` : '';
  const full = `${streetPart}${neighborhoodPart}`.trim();
  return full || null;
}

function formatOrderItemsSummary(order: DigitalMenuOrder, maxLines = 6): string[] {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return [];
  const lines: string[] = [];
  for (const item of items.slice(0, maxLines)) {
    lines.push(`• ${item.quantity}x ${item.itemName} (${formatBRL(item.subtotal)})`);
  }
  if (items.length > maxLines) {
    lines.push(`• ...e mais ${items.length - maxLines} item(ns)`);
  }
  return lines;
}

function formatPaymentSummary(order: DigitalMenuOrder): string {
  const label = DIGITAL_MENU_PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod || 'A combinar';
  if (order.paymentMethod === 'dinheiro' && order.changeFor && order.changeFor > 0) {
    return `${label} (troco para ${formatBRL(order.changeFor)})`;
  }
  return label;
}

/**
 * Formats an automated WhatsApp update message for every Digital Menu / Delivery phase:
 * pending -> confirmed -> preparing -> out_for_delivery (delivery or pickup ready) -> delivered -> cancelled.
 */
export function buildDigitalMenuOrderPhaseMessage(params: {
  order: DigitalMenuOrder;
  businessName: string;
  shopAddress?: string | null;
  digitalMenuUrl?: string | null;
}): string {
  const { order, businessName } = params;
  const firstName = String(order.customerName || '').trim().split(/\s+/)[0] || '';
  const greetingName = firstName ? `${firstName}, ` : '';
  const isPickup = order.fulfillmentType === 'pickup';
  const addrShort = formatShortAddress(order);
  const paymentLine = formatPaymentSummary(order);
  const itemLines = formatOrderItemsSummary(order, 6);

  const lines: string[] = [];

  switch (order.status) {
    case 'pending': {
      lines.push(`🛎️ *Pedido ${order.orderNumber} recebido!*`);
      lines.push('');
      lines.push(
        `${greetingName ? `Olá, ${firstName}! ` : 'Olá! '}Recebemos seu pedido em *${businessName}* e ele está aguardando confirmação.`
      );
      if (itemLines.length > 0) {
        lines.push('', '*Itens do pedido:*', ...itemLines);
      }
      lines.push('');
      lines.push(
        isPickup
          ? `🛍️ *Tipo:* Retirada no local`
          : `🛵 *Entrega:* ${addrShort || 'Endereço informado no pedido'}`
      );
      lines.push(`💳 *Pagamento:* ${paymentLine}`);
      lines.push(`💰 *Total:* ${formatBRL(order.totalAmount)}`);
      if (order.estimatedDeliveryTime) {
        lines.push(`⏱️ *Previsão:* ${order.estimatedDeliveryTime}`);
      }
      lines.push('', '_Você receberá uma mensagem por aqui a cada atualização do seu pedido._');
      break;
    }

    case 'confirmed': {
      lines.push(`✅ *Pedido ${order.orderNumber} confirmado!*`);
      lines.push('');
      lines.push(
        `${greetingName ? `Olá, ${firstName}! ` : ''}*${businessName}* confirmou o seu pedido.`
      );
      if (order.estimatedDeliveryTime) {
        lines.push(`⏱️ *Previsão estimada:* ${order.estimatedDeliveryTime}`);
      }
      lines.push(
        isPickup
          ? `🛍️ *Modalidade:* Retirada no local`
          : `🛵 *Modalidade:* Delivery${addrShort ? ` (${addrShort})` : ''}`
      );
      lines.push(`💰 *Total:* ${formatBRL(order.totalAmount)} (${paymentLine})`);
      if (itemLines.length > 0) {
        lines.push('', '*Resumo:*', ...itemLines.slice(0, 4));
      }
      lines.push('', '_Avisaremos assim que entrar em produção!_');
      break;
    }

    case 'preparing': {
      lines.push(`👨‍🍳 *Pedido ${order.orderNumber} em produção!*`);
      lines.push('');
      lines.push(
        `${greetingName ? `${firstName}, seu` : 'Seu'} pedido em *${businessName}* já está em produção e sendo preparado com todo cuidado.`
      );
      if (order.estimatedDeliveryTime) {
        lines.push(`⏱️ *Previsão estimada:* ${order.estimatedDeliveryTime}`);
      }
      if (itemLines.length > 0) {
        lines.push('', '*Itens em preparo:*', ...itemLines.slice(0, 4));
      }
      lines.push(
        '',
        isPickup
          ? '_Avisaremos assim que estiver pronto para retirada!_'
          : '_Avisaremos assim que sair para entrega!_'
      );
      break;
    }

    case 'out_for_delivery': {
      if (isPickup) {
        lines.push(`🛍️ *Pedido ${order.orderNumber} pronto para retirada!*`);
        lines.push('');
        lines.push(
          `${greetingName ? `${firstName}, seu` : 'Seu'} pedido já está prontinho aguardando você em *${businessName}*!`
        );
        if (params.shopAddress) {
          lines.push(`📍 *Endereço para retirada:* ${params.shopAddress}`);
        }
      } else {
        lines.push(`🛵 *Pedido ${order.orderNumber} saiu para entrega!*`);
        lines.push('');
        lines.push(
          `${greetingName ? `${firstName}, o` : 'O'} seu pedido de *${businessName}* acabou de sair para entrega${addrShort ? ` para *${addrShort}*` : ''}!`
        );
        lines.push('Fique atento(a) ao recebimento.');
      }
      lines.push(`💰 *Total:* ${formatBRL(order.totalAmount)} · ${paymentLine}`);
      break;
    }

    case 'delivered': {
      lines.push(
        isPickup
          ? `🎉 *Pedido ${order.orderNumber} retirado!*`
          : `🎉 *Pedido ${order.orderNumber} entregue!*`
      );
      lines.push('');
      lines.push(
        `${greetingName ? `Obrigado, ${firstName}! ` : 'Obrigado! '}Seu pedido em *${businessName}* foi concluído.`
      );
      lines.push('Esperamos que aproveite e conte sempre conosco!');
      if (params.digitalMenuUrl) {
        lines.push('', `📋 Cardápio: ${params.digitalMenuUrl}`);
      }
      break;
    }

    case 'cancelled': {
      lines.push(`❌ *Pedido ${order.orderNumber} cancelado*`);
      lines.push('');
      lines.push(
        `${greetingName ? `${firstName}, seu` : 'Seu'} pedido *${order.orderNumber}* em *${businessName}* foi cancelado.`
      );
      lines.push('Se tiver alguma dúvida ou quiser refazer o pedido, responda *atendente*.');
      break;
    }
  }

  return lines.join('\n').trim().slice(0, 4096);
}

/**
 * Formats a customer-initiated WhatsApp order status lookup reply.
 */
export function buildCustomerOrderStatusLookupMessage(params: {
  order: DigitalMenuOrder;
  businessName: string;
  shopAddress?: string | null;
  digitalMenuUrl?: string | null;
}): string {
  const { order, businessName } = params;
  const isPickup = order.fulfillmentType === 'pickup';
  let phaseLabel = DIGITAL_MENU_STATUS_LABELS[order.status] || order.status;
  if (order.status === 'preparing') {
    phaseLabel = 'Pedido em produção';
  } else if (order.status === 'out_for_delivery') {
    phaseLabel = isPickup ? 'Pronto para retirada' : 'Saiu para entrega';
  }

  const lines: string[] = [
    `📦 *Status do Pedido ${order.orderNumber}* — *${businessName}*`,
    '',
    `📌 *Situação atual:* ${phaseLabel}`
  ];
  if (order.estimatedDeliveryTime && order.status !== 'delivered' && order.status !== 'cancelled') {
    lines.push(`⏱️ *Previsão:* ${order.estimatedDeliveryTime}`);
  }
  const addrShort = formatShortAddress(order);
  if (!isPickup && addrShort) {
    lines.push(`🛵 *Entrega:* ${addrShort}`);
  } else if (isPickup && params.shopAddress) {
    lines.push(`🛍️ *Retirada em:* ${params.shopAddress}`);
  }
  const itemLines = formatOrderItemsSummary(order, 5);
  if (itemLines.length > 0) {
    lines.push('', '*Itens:*', ...itemLines);
  }
  lines.push(`💰 *Total:* ${formatBRL(order.totalAmount)} (${formatPaymentSummary(order)})`);
  if (params.digitalMenuUrl) {
    lines.push('', `📋 Cardápio digital: ${params.digitalMenuUrl}`);
  }
  lines.push('', '_Para falar com nossa equipe, responda *atendente*._');
  return lines.join('\n').trim().slice(0, 4096);
}

async function writeOrderBotAudit(params: {
  organizationId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status?: 'success' | 'denied' | 'failed';
  details?: Record<string, unknown>;
  ip?: string | null;
}): Promise<void> {
  const record: CommAuditLog = {
    id: crypto.randomUUID(),
    organization_id: params.organizationId,
    actor_user_id: null,
    actor_role: 'automation',
    action: params.action,
    resource_type: params.resourceType,
    resource_id: params.resourceId,
    status: params.status || 'success',
    details_json: params.details || {},
    ip: params.ip || null,
    created_at: new Date().toISOString()
  };
  await commRepository.insertAuditLog(record);
}

function selectNotificationChannel(
  channels: CommChannelRecord[],
  settings: CommSettings
): CommChannelRecord | null {
  const connected = channels.filter((c) => c.status === 'connected');
  if (connected.length === 0) return null;

  const evo = connected.find((c) => {
    if (c.provider !== 'evolution') return false;
    return resolveChannelEvolutionCredentials(c).ok;
  });
  if (evo) return evo;

  if (settings.official_module_enabled) {
    const meta = connected.find((c) => {
      if (c.provider !== 'meta_cloud') return false;
      return resolveMetaChannelCredentials(c).ok;
    });
    if (meta) return meta;
  }

  return null;
}

export interface OrderPhaseDispatchResult {
  dispatched: boolean;
  duplicate?: boolean;
  provider?: CommProvider;
  messageId?: string;
  skippedReason?: string | null;
}

/**
 * Safely sends a WhatsApp notification to the customer whenever a Digital Menu / Delivery
 * order is created or advances to a new phase (confirmed, preparing, out_for_delivery, delivered, cancelled).
 * Enforces opt-out/suppression, Meta 24h window, self-loop guard, and atomic idempotency per order+phase.
 * Never throws so order creation/updates are never blocked by provider failures.
 */
export async function dispatchDigitalMenuOrderPhaseNotification(params: {
  organizationId: string;
  businessName: string;
  shopSlug?: string | null;
  shopAddress?: string | null;
  order: DigitalMenuOrder;
  previousStatus?: DigitalMenuOrderStatus | null;
  sourceAction?: 'created' | 'status_changed';
  ip?: string | null;
}): Promise<OrderPhaseDispatchResult> {
  const { organizationId, order } = params;

  try {
    if (
      params.sourceAction === 'status_changed' &&
      params.previousStatus &&
      params.previousStatus === order.status
    ) {
      return { dispatched: false, skippedReason: 'STATUS_UNCHANGED' };
    }

    const toPhoneE164 = normalizePhoneE164(order.customerPhone);
    if (!toPhoneE164) {
      return { dispatched: false, skippedReason: 'INVALID_PHONE' };
    }

    const settings: CommSettings =
      (await commRepository.getSettings(organizationId)) || {
        organization_id: organizationId,
        timezone: 'America/Sao_Paulo',
        quiet_hours_enabled: false,
        quiet_hours_start: '22:00',
        quiet_hours_end: '08:00',
        max_automated_messages_per_contact_per_day: 3,
        human_takeover_default_pause_minutes: 60,
        allow_staff_takeover: true,
        auto_resume_bot_after_pause: false,
        official_module_enabled: false,
        official_module_status: 'disabled',
        official_module_updated_by: null,
        official_module_updated_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

    const channels = await commRepository.listChannels(organizationId);
    const channel = selectNotificationChannel(channels, settings);
    if (!channel) {
      return { dispatched: false, skippedReason: 'NO_CONNECTED_CHANNEL' };
    }

    if (channel.phone_e164 && channel.phone_e164 === toPhoneE164) {
      return { dispatched: false, skippedReason: 'SELF_LOOP_PREVENTED' };
    }

    const [existingContact, suppression] = await Promise.all([
      commRepository.getContactByPhone(organizationId, toPhoneE164),
      commRepository.getSuppression(organizationId, toPhoneE164)
    ]);

    const isOptedOut =
      Boolean(suppression) ||
      Boolean(existingContact?.suppressed) ||
      existingContact?.opt_in_status === 'opted_out';
    if (isOptedOut) {
      await writeOrderBotAudit({
        organizationId,
        action: 'comm.bot.order_notification_skipped',
        resourceType: 'digital_menu_order',
        resourceId: order.id,
        status: 'denied',
        details: {
          order_number: order.orderNumber,
          order_status: order.status,
          reason_code: 'CONTACT_OPTED_OUT'
        },
        ip: params.ip
      });
      return { dispatched: false, skippedReason: 'CONTACT_OPTED_OUT' };
    }

    const nowStr = new Date().toISOString();
    const contact = await commRepository.upsertContact({
      id: existingContact?.id || crypto.randomUUID(),
      organization_id: organizationId,
      phone_e164: toPhoneE164,
      name: existingContact?.name || order.customerName || '',
      email: existingContact?.email || null,
      client_id: existingContact?.client_id || null,
      source_product: existingContact?.source_product || 'delivery',
      opt_in_status: existingContact?.opt_in_status || 'unknown',
      consent_source: existingContact?.consent_source || null,
      consent_at: existingContact?.consent_at || null,
      opted_out_at: existingContact?.opted_out_at || null,
      opt_out_reason: existingContact?.opt_out_reason || null,
      suppressed: false,
      suppressed_at: null,
      metadata_json: existingContact?.metadata_json || {},
      created_at: existingContact?.created_at || nowStr,
      updated_at: nowStr
    });

    let conversation: CommConversation | null = await commRepository.findConversationByChannelAndContact(
      organizationId,
      channel.id,
      contact.id
    );
    if (!conversation || conversation.control_state === 'CLOSED') {
      conversation = await commRepository.upsertConversation({
        id: crypto.randomUUID(),
        organization_id: organizationId,
        channel_id: channel.id,
        contact_id: contact.id,
        control_state: 'BOT_ACTIVE',
        assigned_user_id: null,
        human_paused_until: null,
        takeover_reason: null,
        source_product: 'delivery',
        last_inbound_at: null,
        last_outbound_at: null,
        last_message_at: null,
        unread_count: 0,
        created_at: nowStr,
        updated_at: nowStr
      });
    }

    if (channel.provider === 'meta_cloud' && !isWithinMeta24h(conversation.last_inbound_at)) {
      await writeOrderBotAudit({
        organizationId,
        action: 'comm.bot.order_notification_skipped',
        resourceType: 'digital_menu_order',
        resourceId: order.id,
        status: 'denied',
        details: {
          channel_id: channel.id,
          provider: channel.provider,
          order_number: order.orderNumber,
          order_status: order.status,
          reason_code: 'META_OUTSIDE_24H_WINDOW'
        },
        ip: params.ip
      });
      return { dispatched: false, skippedReason: 'META_OUTSIDE_24H_WINDOW' };
    }

    const publicBase = resolvePublicWebhookBaseUrl();
    const cleanSlug = params.shopSlug ? String(params.shopSlug).trim().toLowerCase() : null;
    const digitalMenuUrl =
      publicBase && cleanSlug
        ? `${publicBase.replace(/\/+$/, '')}/b/${encodeURIComponent(cleanSlug)}/cardapio`
        : null;

    const body = buildDigitalMenuOrderPhaseMessage({
      order,
      businessName: params.businessName || 'nosso estabelecimento',
      shopAddress: params.shopAddress,
      digitalMenuUrl
    });

    const idempotencyKey = `menu_order:${order.id}:phase:${order.status}`.slice(0, 160);
    const { created: reserved, message: reservedMsg } = await commRepository.insertMessageIdempotent({
      id: crypto.randomUUID(),
      organization_id: organizationId,
      conversation_id: conversation.id,
      channel_id: channel.id,
      contact_id: contact.id,
      provider: channel.provider,
      external_message_id: null,
      direction: 'outbound',
      message_type: 'text',
      body,
      template_name: null,
      template_category: null,
      status: 'queued',
      error_code: null,
      error_message: null,
      actor_type: 'automation',
      actor_user_id: null,
      idempotency_key: idempotencyKey,
      metadata_json: {
        order_notification: true,
        order_id: order.id,
        order_number: order.orderNumber,
        order_status: order.status,
        dispatch_state: 'in_flight'
      },
      created_at: nowStr,
      updated_at: nowStr
    });

    if (!reserved) {
      return {
        dispatched: false,
        duplicate: true,
        provider: channel.provider,
        messageId: reservedMsg.id,
        skippedReason: 'IDEMPOTENT_DUPLICATE'
      };
    }

    const adapter = getProviderAdapter(channel.provider);
    let sendRes;
    try {
      sendRes = await adapter.sendText({
        channel,
        toPhoneE164,
        body,
        idempotencyKey
      });
    } catch (err: any) {
      sendRes = {
        ok: false,
        code:
          channel.provider === 'meta_cloud'
            ? 'META_UNEXPECTED_SEND_ERROR'
            : 'EVOLUTION_UNEXPECTED_SEND_ERROR',
        userMessage: String(err?.message || 'Falha ao enviar atualização do pedido.')
      };
    }

    const finishedAt = new Date().toISOString();
    const externalMessageId =
      typeof sendRes.details?.externalMessageId === 'string'
        ? sendRes.details.externalMessageId
        : null;

    const updatedMsg =
      (await commRepository.updateMessage(organizationId, reservedMsg.id, {
        external_message_id: externalMessageId,
        status: sendRes.ok ? 'sent' : 'failed',
        error_code: sendRes.ok ? null : sendRes.code,
        error_message: sendRes.ok ? null : sendRes.userMessage,
        metadata_json: {
          order_notification: true,
          order_id: order.id,
          order_number: order.orderNumber,
          order_status: order.status,
          dispatch_state: sendRes.ok
            ? 'sent'
            : sendRes.code === 'EVOLUTION_TIMEOUT' || sendRes.code === 'META_TIMEOUT'
              ? 'timeout_uncertain'
              : 'failed'
        },
        updated_at: finishedAt
      })) || reservedMsg;

    if (sendRes.ok) {
      const latestConv =
        (await commRepository.getConversationById(organizationId, conversation.id)) || conversation;
      await commRepository.upsertConversation({
        ...latestConv,
        last_outbound_at: maxTimestampIso(latestConv.last_outbound_at, finishedAt),
        last_message_at: maxTimestampIso(latestConv.last_message_at, finishedAt),
        updated_at: finishedAt
      });
    }

    await writeOrderBotAudit({
      organizationId,
      action: sendRes.ok
        ? 'comm.bot.order_notification_sent'
        : 'comm.bot.order_notification_failed',
      resourceType: 'comm_message',
      resourceId: updatedMsg.id,
      status: sendRes.ok ? 'success' : 'failed',
      details: {
        channel_id: channel.id,
        conversation_id: conversation.id,
        provider: channel.provider,
        order_id: order.id,
        order_number: order.orderNumber,
        order_status: order.status,
        result_code: sendRes.code
      },
      ip: params.ip
    });

    return {
      dispatched: Boolean(sendRes.ok),
      provider: channel.provider,
      messageId: updatedMsg.id,
      skippedReason: sendRes.ok ? null : sendRes.code
    };
  } catch (err: any) {
    console.warn('[COMM_BOT_ORDER_NOTIFY_WARN]', err?.message || err);
    return {
      dispatched: false,
      skippedReason: 'ORDER_NOTIFICATION_INTERNAL_ERROR'
    };
  }
}

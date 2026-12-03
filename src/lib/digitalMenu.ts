import {
  formatBRL,
  getTodayBrazilDateKey,
  isLightHex,
  normalizeHexColor,
  parseVirtualStoreEnabledShops,
  parseVirtualStoreRolloutFlag,
  toBrazilDateKey,
  toBrazilHour,
  type ShopStoreContext
} from './virtualStore.js';
import { isDeliverySegment } from './segments.js';

export type DigitalMenuPaymentMethod =
  | 'pix'
  | 'cartao_credito'
  | 'cartao_debito'
  | 'dinheiro';

export type DigitalMenuFulfillmentType = 'delivery' | 'pickup';

export type DigitalMenuOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type DigitalMenuDateFilter = 'today' | 'week' | 'month' | 'date' | 'all';

export interface DigitalMenuLayout {
  enabled: boolean;
  showPublicButton: boolean;
  buttonLabel: string;
  menuName: string;
  description: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  primaryColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  whatsappNumber: string;
  address: string;
  openingHoursText: string;
  isOpen: boolean;
  estimatedDeliveryTime: string;
  deliveryFee: number;
  freeDeliveryAbove: number | null;
  minOrderValue: number;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptedPayments: DigitalMenuPaymentMethod[];
  pixKey: string;
}

export interface DigitalMenuCategory {
  id: string;
  name: string;
  description: string;
  active: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface DigitalMenuAddonOption {
  id: string;
  name: string;
  price: number;
  available: boolean;
}

export interface DigitalMenuAddonGroup {
  id: string;
  title: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: DigitalMenuAddonOption[];
}

export interface DigitalMenuItem {
  id: string;
  categoryId: string | null;
  name: string;
  description: string;
  price: number;
  promoPrice: number | null;
  imageUrl: string | null;
  serves: string;
  featured: boolean;
  active: boolean;
  available: boolean;
  addonGroups: DigitalMenuAddonGroup[];
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface DigitalMenuOrderSelectedAddon {
  groupId: string;
  groupTitle: string;
  optionId: string;
  optionName: string;
  price: number;
  quantity: number;
}

export interface DigitalMenuOrderItem {
  itemId: string;
  itemName: string;
  categoryId: string | null;
  categoryName: string;
  quantity: number;
  unitPrice: number;
  addonsTotal: number;
  subtotal: number;
  selectedAddons: DigitalMenuOrderSelectedAddon[];
  notes: string;
}

export interface DigitalMenuDeliveryAddress {
  street: string;
  number: string;
  neighborhood: string;
  complement: string;
  reference: string;
}

export interface DigitalMenuOrder {
  id: string;
  orderNumber: string;
  trackingToken: string;
  customerName: string;
  customerPhone: string;
  fulfillmentType: DigitalMenuFulfillmentType;
  deliveryAddress: DigitalMenuDeliveryAddress | null;
  paymentMethod: DigitalMenuPaymentMethod;
  changeFor: number | null;
  notes: string;
  source: 'cardapio' | 'manual';
  status: DigitalMenuOrderStatus;
  statusHistory: Partial<Record<DigitalMenuOrderStatus, string>>;
  estimatedDeliveryTime: string;
  estimatedDeliveryStart: string | null;
  estimatedDeliveryEnd: string | null;
  items: DigitalMenuOrderItem[];
  itemsCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicTrackedMenuOrder {
  id: string;
  orderNumber: string;
  customerFirstName: string;
  fulfillmentType: DigitalMenuFulfillmentType;
  neighborhood: string;
  paymentMethod: DigitalMenuPaymentMethod;
  status: DigitalMenuOrderStatus;
  statusHistory: Partial<Record<DigitalMenuOrderStatus, string>>;
  estimatedDeliveryTime: string;
  estimatedDeliveryStart: string | null;
  estimatedDeliveryEnd: string | null;
  items: Array<{
    itemName: string;
    quantity: number;
    subtotal: number;
    selectedAddons: Array<{ optionName: string; quantity: number; price: number }>;
    notes: string;
  }>;
  itemsCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DigitalMenuData {
  layout: DigitalMenuLayout;
  categories: DigitalMenuCategory[];
  items: DigitalMenuItem[];
  orders: DigitalMenuOrder[];
  nextOrderSeq: number;
  updatedAt: string | null;
}

export interface PublicDigitalMenuSummary {
  enabled: boolean;
  showPublicButton: boolean;
  buttonLabel: string;
  menuName: string;
  isOpen: boolean;
  activeItemsCount: number;
}

export const DEFAULT_MENU_BUTTON_LABEL = 'Ver cardápio e pedir';

export const DIGITAL_MENU_PAYMENT_LABELS: Record<DigitalMenuPaymentMethod, string> = {
  pix: 'PIX',
  cartao_credito: 'Cartão de Crédito',
  cartao_debito: 'Cartão de Débito',
  dinheiro: 'Dinheiro'
};

export const DIGITAL_MENU_STATUS_LABELS: Record<DigitalMenuOrderStatus, string> = {
  pending: 'Aguardando confirmação',
  confirmed: 'Pedido confirmado',
  preparing: 'Em preparo',
  out_for_delivery: 'Em rota de entrega',
  delivered: 'Entregue',
  cancelled: 'Cancelado'
};

const VALID_PAYMENTS = new Set<DigitalMenuPaymentMethod>([
  'pix',
  'cartao_credito',
  'cartao_debito',
  'dinheiro'
]);

const VALID_STATUSES = new Set<DigitalMenuOrderStatus>([
  'pending',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
  'cancelled'
]);

function sanitizeOptionalUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function genId(prefix: 'mcat' | 'mitem' | 'mgrp' | 'mopt' | 'mord'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function genTrackingToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseEstimatedMinutes(text: string | null | undefined): { min: number; max: number } {
  const clean = String(text || '').toLowerCase().trim();
  if (!clean) return { min: 35, max: 50 };

  // Handle hour formats like "1h - 1h30" or "1h20"
  const hourMatches = Array.from(clean.matchAll(/(\d+)\s*h(?:\s*(\d{1,2}))?/g));
  if (hourMatches.length > 0) {
    const mins = hourMatches.map((m) => Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0));
    const minVal = Math.max(5, Math.min(360, mins[0]));
    const maxVal = Math.max(minVal, Math.min(360, mins[1] ?? minVal + 15));
    return { min: minVal, max: maxVal };
  }

  const nums = (clean.match(/\d+/g) || [])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 5 && n <= 360);

  if (nums.length >= 2) {
    const minVal = Math.min(nums[0], nums[1]);
    const maxVal = Math.max(nums[0], nums[1]);
    return { min: minVal, max: maxVal };
  }
  if (nums.length === 1) {
    return { min: nums[0], max: nums[0] };
  }
  return { min: 35, max: 50 };
}

export function computeEstimatedDeliveryWindow(
  createdAtIso: string,
  estimatedText: string | null | undefined
): { startIso: string; endIso: string } {
  const baseMs = Date.parse(createdAtIso);
  const safeBaseMs = Number.isNaN(baseMs) ? Date.now() : baseMs;
  const { min, max } = parseEstimatedMinutes(estimatedText);
  return {
    startIso: new Date(safeBaseMs + min * 60_000).toISOString(),
    endIso: new Date(safeBaseMs + max * 60_000).toISOString()
  };
}

export function formatBrazilTimeHHMM(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo'
    }).format(new Date(ts));
  } catch {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

export function formatEstimatedDeliveryWindowLabel(order: {
  estimatedDeliveryStart?: string | null;
  estimatedDeliveryEnd?: string | null;
  estimatedDeliveryTime?: string | null;
  createdAt?: string;
}): string {
  let start = order.estimatedDeliveryStart;
  let end = order.estimatedDeliveryEnd;
  if (!start && order.createdAt) {
    const win = computeEstimatedDeliveryWindow(order.createdAt, order.estimatedDeliveryTime);
    start = win.startIso;
    end = win.endIso;
  }
  const startLabel = formatBrazilTimeHHMM(start);
  const endLabel = formatBrazilTimeHHMM(end);
  if (startLabel && endLabel && startLabel !== endLabel) {
    return `${startLabel} – ${endLabel}`;
  }
  return startLabel || endLabel || String(order.estimatedDeliveryTime || '35-50 min');
}

export function getEffectiveMenuItemPrice(item: { price: number; promoPrice?: number | null }): number {
  if (
    typeof item.promoPrice === 'number' &&
    Number.isFinite(item.promoPrice) &&
    item.promoPrice > 0 &&
    item.promoPrice < item.price
  ) {
    return Number(item.promoPrice.toFixed(2));
  }
  return Number((Number.isFinite(item.price) && item.price >= 0 ? item.price : 0).toFixed(2));
}

export function createDefaultDigitalMenu(shop?: ShopStoreContext | null): DigitalMenuData {
  return {
    layout: {
      enabled: false,
      showPublicButton: false,
      buttonLabel: DEFAULT_MENU_BUTTON_LABEL,
      menuName: (shop?.name || '').trim() || 'Cardápio Digital',
      description: 'Faça seu pedido online com praticidade e receba quentinho no seu endereço ou retire no balcão.',
      logoUrl: sanitizeOptionalUrl(shop?.logo_url) || null,
      bannerUrl: null,
      primaryColor: '#EA1D2C',
      backgroundColor: '#F8FAFC',
      surfaceColor: '#FFFFFF',
      textColor: '#111827',
      whatsappNumber: String(shop?.whatsapp || shop?.phone || '').trim(),
      address: '',
      openingHoursText: 'Terça a Domingo · 18h00 às 23h30',
      isOpen: true,
      estimatedDeliveryTime: '35-50 min',
      deliveryFee: 6.0,
      freeDeliveryAbove: 80.0,
      minOrderValue: 20.0,
      acceptsDelivery: true,
      acceptsPickup: true,
      acceptedPayments: ['pix', 'cartao_credito', 'cartao_debito', 'dinheiro'],
      pixKey: ''
    },
    categories: [],
    items: [],
    orders: [],
    nextOrderSeq: 1001,
    updatedAt: null
  };
}

function normalizeAddonGroups(rawGroups: any): DigitalMenuAddonGroup[] {
  if (!Array.isArray(rawGroups)) return [];
  return rawGroups
    .filter((g: any) => g && typeof g === 'object' && typeof g.title === 'string' && g.title.trim())
    .slice(0, 12)
    .map((g: any, gIdx: number) => {
      const options: DigitalMenuAddonOption[] = Array.isArray(g.options)
        ? g.options
            .filter((o: any) => o && typeof o === 'object' && typeof o.name === 'string' && o.name.trim())
            .slice(0, 30)
            .map((o: any, oIdx: number) => {
              const parsedPrice = Number(o.price);
              return {
                id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `mopt_${gIdx + 1}_${oIdx + 1}`,
                name: String(o.name).trim().slice(0, 80),
                price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Number(parsedPrice.toFixed(2)) : 0,
                available: o.available !== false
              };
            })
        : [];
      const required = Boolean(g.required);
      const rawMin = Math.floor(Number(g.minSelect));
      const rawMax = Math.floor(Number(g.maxSelect));
      const minSelect = required
        ? Math.max(1, Number.isFinite(rawMin) ? rawMin : 1)
        : Math.max(0, Number.isFinite(rawMin) ? rawMin : 0);
      const maxSelect = Math.max(
        minSelect,
        Number.isFinite(rawMax) && rawMax > 0 ? Math.min(20, rawMax) : Math.max(1, options.length || 1)
      );
      return {
        id: typeof g.id === 'string' && g.id.trim() ? g.id.trim() : `mgrp_${gIdx + 1}`,
        title: String(g.title).trim().slice(0, 80),
        required,
        minSelect,
        maxSelect,
        options
      };
    });
}

export function normalizeDigitalMenu(
  rawMenu: any,
  shop?: ShopStoreContext | null
): DigitalMenuData {
  const defaults = createDefaultDigitalMenu(shop);
  if (!rawMenu || typeof rawMenu !== 'object') return defaults;

  const rawLayout = rawMenu.layout && typeof rawMenu.layout === 'object' ? rawMenu.layout : {};
  const parsedDeliveryFee = Number(rawLayout.deliveryFee);
  const parsedFreeAbove =
    rawLayout.freeDeliveryAbove === null || rawLayout.freeDeliveryAbove === ''
      ? null
      : Number(rawLayout.freeDeliveryAbove);
  const parsedMinOrder = Number(rawLayout.minOrderValue);

  const rawPayments = Array.isArray(rawLayout.acceptedPayments)
    ? rawLayout.acceptedPayments.filter((p: any) => VALID_PAYMENTS.has(p))
    : defaults.layout.acceptedPayments;

  const layout: DigitalMenuLayout = {
    enabled: Boolean(rawLayout.enabled),
    showPublicButton:
      rawLayout.showPublicButton !== undefined
        ? Boolean(rawLayout.showPublicButton)
        : Boolean(rawLayout.enabled),
    buttonLabel:
      typeof rawLayout.buttonLabel === 'string' && rawLayout.buttonLabel.trim()
        ? rawLayout.buttonLabel.trim().slice(0, 60)
        : DEFAULT_MENU_BUTTON_LABEL,
    menuName:
      typeof rawLayout.menuName === 'string' && rawLayout.menuName.trim()
        ? rawLayout.menuName.trim().slice(0, 80)
        : defaults.layout.menuName,
    description:
      typeof rawLayout.description === 'string'
        ? rawLayout.description.trim().slice(0, 260)
        : defaults.layout.description,
    logoUrl:
      rawLayout.logoUrl !== undefined
        ? sanitizeOptionalUrl(rawLayout.logoUrl)
        : defaults.layout.logoUrl,
    bannerUrl: sanitizeOptionalUrl(rawLayout.bannerUrl),
    primaryColor: normalizeHexColor(rawLayout.primaryColor, defaults.layout.primaryColor),
    backgroundColor: normalizeHexColor(rawLayout.backgroundColor, defaults.layout.backgroundColor),
    surfaceColor: normalizeHexColor(rawLayout.surfaceColor, defaults.layout.surfaceColor),
    textColor: normalizeHexColor(rawLayout.textColor, defaults.layout.textColor),
    whatsappNumber:
      typeof rawLayout.whatsappNumber === 'string'
        ? rawLayout.whatsappNumber.trim().slice(0, 30)
        : defaults.layout.whatsappNumber,
    address:
      typeof rawLayout.address === 'string'
        ? rawLayout.address.trim().slice(0, 180)
        : '',
    openingHoursText:
      typeof rawLayout.openingHoursText === 'string' && rawLayout.openingHoursText.trim()
        ? rawLayout.openingHoursText.trim().slice(0, 120)
        : defaults.layout.openingHoursText,
    isOpen: rawLayout.isOpen !== false,
    estimatedDeliveryTime:
      typeof rawLayout.estimatedDeliveryTime === 'string' && rawLayout.estimatedDeliveryTime.trim()
        ? rawLayout.estimatedDeliveryTime.trim().slice(0, 40)
        : defaults.layout.estimatedDeliveryTime,
    deliveryFee:
      Number.isFinite(parsedDeliveryFee) && parsedDeliveryFee >= 0
        ? Number(parsedDeliveryFee.toFixed(2))
        : defaults.layout.deliveryFee,
    freeDeliveryAbove:
      parsedFreeAbove !== null && Number.isFinite(parsedFreeAbove) && parsedFreeAbove > 0
        ? Number(parsedFreeAbove.toFixed(2))
        : null,
    minOrderValue:
      Number.isFinite(parsedMinOrder) && parsedMinOrder >= 0
        ? Number(parsedMinOrder.toFixed(2))
        : defaults.layout.minOrderValue,
    acceptsDelivery: rawLayout.acceptsDelivery !== false,
    acceptsPickup: rawLayout.acceptsPickup !== false,
    acceptedPayments: rawPayments.length > 0 ? (Array.from(new Set(rawPayments)) as DigitalMenuPaymentMethod[]) : ['pix'],
    pixKey: typeof rawLayout.pixKey === 'string' ? rawLayout.pixKey.trim().slice(0, 120) : ''
  };

  const categories: DigitalMenuCategory[] = Array.isArray(rawMenu.categories)
    ? rawMenu.categories
        .filter((c: any) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim())
        .map((c: any, idx: number) => ({
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `mcat_${idx + 1}`,
          name: String(c.name).trim().slice(0, 80),
          description: typeof c.description === 'string' ? c.description.trim().slice(0, 220) : '',
          active: c.active !== false,
          order: Number.isFinite(Number(c.order)) ? Number(c.order) : idx,
          createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
          updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date().toISOString()
        }))
        .sort((a: DigitalMenuCategory, b: DigitalMenuCategory) => a.order - b.order)
    : [];

  const validCatIds = new Set(categories.map((c) => c.id));

  const items: DigitalMenuItem[] = Array.isArray(rawMenu.items)
    ? rawMenu.items
        .filter((it: any) => it && typeof it === 'object' && typeof it.name === 'string' && it.name.trim())
        .map((it: any, idx: number) => {
          const parsedPrice = Number(it.price);
          const parsedPromo = it.promoPrice !== null && it.promoPrice !== undefined && it.promoPrice !== ''
            ? Number(it.promoPrice)
            : null;
          const safePrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Number(parsedPrice.toFixed(2)) : 0;
          const safePromo =
            parsedPromo !== null && Number.isFinite(parsedPromo) && parsedPromo > 0 && parsedPromo < safePrice
              ? Number(parsedPromo.toFixed(2))
              : null;
          return {
            id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : `mitem_${idx + 1}`,
            categoryId: typeof it.categoryId === 'string' && validCatIds.has(it.categoryId) ? it.categoryId : null,
            name: String(it.name).trim().slice(0, 120),
            description: typeof it.description === 'string' ? it.description.trim().slice(0, 500) : '',
            price: safePrice,
            promoPrice: safePromo,
            imageUrl: sanitizeOptionalUrl(it.imageUrl),
            serves: typeof it.serves === 'string' ? it.serves.trim().slice(0, 50) : '',
            featured: Boolean(it.featured),
            active: it.active !== false,
            available: it.available !== false,
            addonGroups: normalizeAddonGroups(it.addonGroups),
            order: Number.isFinite(Number(it.order)) ? Number(it.order) : idx,
            createdAt: typeof it.createdAt === 'string' ? it.createdAt : new Date().toISOString(),
            updatedAt: typeof it.updatedAt === 'string' ? it.updatedAt : new Date().toISOString()
          };
        })
        .sort((a: DigitalMenuItem, b: DigitalMenuItem) => a.order - b.order)
    : [];

  const orders: DigitalMenuOrder[] = Array.isArray(rawMenu.orders)
    ? rawMenu.orders
        .filter((o: any) => o && typeof o === 'object' && Array.isArray(o.items))
        .map((o: any, idx: number) => {
          const orderItems: DigitalMenuOrderItem[] = o.items
            .filter((it: any) => it && typeof it === 'object')
            .map((it: any) => {
              const qty = Math.max(1, Math.min(99, Math.floor(Number(it.quantity) || 1)));
              const unitPrice = Number.isFinite(Number(it.unitPrice)) && Number(it.unitPrice) >= 0
                ? Number(Number(it.unitPrice).toFixed(2))
                : 0;
              const selectedAddons: DigitalMenuOrderSelectedAddon[] = Array.isArray(it.selectedAddons)
                ? it.selectedAddons
                    .filter((a: any) => a && typeof a === 'object')
                    .map((a: any) => ({
                      groupId: String(a.groupId || ''),
                      groupTitle: String(a.groupTitle || '').slice(0, 80),
                      optionId: String(a.optionId || ''),
                      optionName: String(a.optionName || '').slice(0, 80),
                      price: Number.isFinite(Number(a.price)) && Number(a.price) >= 0 ? Number(Number(a.price).toFixed(2)) : 0,
                      quantity: Math.max(1, Math.min(20, Math.floor(Number(a.quantity) || 1)))
                    }))
                : [];
              const addonsTotal = Number(
                selectedAddons.reduce((s, a) => s + a.price * a.quantity, 0).toFixed(2)
              );
              const subtotal = Number(((unitPrice + addonsTotal) * qty).toFixed(2));
              return {
                itemId: String(it.itemId || ''),
                itemName: String(it.itemName || 'Item').trim().slice(0, 120),
                categoryId: typeof it.categoryId === 'string' && it.categoryId.trim() ? it.categoryId : null,
                categoryName: typeof it.categoryName === 'string' && it.categoryName.trim()
                  ? it.categoryName.trim().slice(0, 80)
                  : 'Cardápio',
                quantity: qty,
                unitPrice,
                addonsTotal,
                subtotal,
                selectedAddons,
                notes: typeof it.notes === 'string' ? it.notes.trim().slice(0, 240) : ''
              };
            });
          const itemsCount = orderItems.reduce((s, it) => s + it.quantity, 0);
          const subtotal = Number(orderItems.reduce((s, it) => s + it.subtotal, 0).toFixed(2));
          const deliveryFee =
            Number.isFinite(Number(o.deliveryFee)) && Number(o.deliveryFee) >= 0
              ? Number(Number(o.deliveryFee).toFixed(2))
              : 0;
          const totalAmount = Number((subtotal + deliveryFee).toFixed(2));
          const rawStatus = String(o.status || 'pending') as DigitalMenuOrderStatus;
          const rawPay = String(o.paymentMethod || 'pix') as DigitalMenuPaymentMethod;
          const createdAt =
            typeof o.createdAt === 'string' && !Number.isNaN(Date.parse(o.createdAt))
              ? o.createdAt
              : new Date().toISOString();
          const addr = o.deliveryAddress && typeof o.deliveryAddress === 'object'
            ? {
                street: String(o.deliveryAddress.street || '').trim().slice(0, 140),
                number: String(o.deliveryAddress.number || '').trim().slice(0, 30),
                neighborhood: String(o.deliveryAddress.neighborhood || '').trim().slice(0, 80),
                complement: String(o.deliveryAddress.complement || '').trim().slice(0, 120),
                reference: String(o.deliveryAddress.reference || '').trim().slice(0, 140)
              }
            : null;
          const parsedChange = o.changeFor !== null && o.changeFor !== undefined && o.changeFor !== ''
            ? Number(o.changeFor)
            : null;
          const safeStatus: DigitalMenuOrderStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'pending';
          const estTime =
            typeof o.estimatedDeliveryTime === 'string' && o.estimatedDeliveryTime.trim()
              ? o.estimatedDeliveryTime.trim().slice(0, 40)
              : layout.estimatedDeliveryTime;
          const computedWin = computeEstimatedDeliveryWindow(createdAt, estTime);
          const estStart =
            typeof o.estimatedDeliveryStart === 'string' && !Number.isNaN(Date.parse(o.estimatedDeliveryStart))
              ? o.estimatedDeliveryStart
              : computedWin.startIso;
          const estEnd =
            typeof o.estimatedDeliveryEnd === 'string' && !Number.isNaN(Date.parse(o.estimatedDeliveryEnd))
              ? o.estimatedDeliveryEnd
              : computedWin.endIso;
          const rawHistory = o.statusHistory && typeof o.statusHistory === 'object' ? o.statusHistory : {};
          const statusHistory: Partial<Record<DigitalMenuOrderStatus, string>> = {};
          for (const st of VALID_STATUSES) {
            if (typeof rawHistory[st] === 'string' && !Number.isNaN(Date.parse(rawHistory[st]))) {
              statusHistory[st] = rawHistory[st];
            }
          }
          if (!statusHistory.pending) {
            statusHistory.pending = createdAt;
          }
          if (!statusHistory[safeStatus]) {
            statusHistory[safeStatus] =
              typeof o.updatedAt === 'string' && !Number.isNaN(Date.parse(o.updatedAt))
                ? o.updatedAt
                : createdAt;
          }
          return {
            id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `mord_${idx + 1}`,
            orderNumber: typeof o.orderNumber === 'string' && o.orderNumber.trim()
              ? o.orderNumber.trim().slice(0, 24)
              : `CD-${1001 + idx}`,
            trackingToken: typeof o.trackingToken === 'string' && o.trackingToken.trim().length >= 8
              ? o.trackingToken.trim().slice(0, 64)
              : '',
            customerName: typeof o.customerName === 'string' && o.customerName.trim()
              ? o.customerName.trim().slice(0, 100)
              : 'Cliente',
            customerPhone: typeof o.customerPhone === 'string' ? o.customerPhone.trim().slice(0, 30) : '',
            fulfillmentType: o.fulfillmentType === 'pickup' ? 'pickup' : 'delivery',
            deliveryAddress: o.fulfillmentType === 'pickup' ? null : addr,
            paymentMethod: VALID_PAYMENTS.has(rawPay) ? rawPay : 'pix',
            changeFor: parsedChange !== null && Number.isFinite(parsedChange) && parsedChange > 0
              ? Number(parsedChange.toFixed(2))
              : null,
            notes: typeof o.notes === 'string' ? o.notes.trim().slice(0, 400) : '',
            source: o.source === 'manual' ? 'manual' : 'cardapio',
            status: safeStatus,
            statusHistory,
            estimatedDeliveryTime: estTime,
            estimatedDeliveryStart: estStart,
            estimatedDeliveryEnd: estEnd,
            items: orderItems,
            itemsCount,
            subtotal,
            deliveryFee,
            totalAmount,
            createdAt,
            updatedAt: typeof o.updatedAt === 'string' && !Number.isNaN(Date.parse(o.updatedAt))
              ? o.updatedAt
              : createdAt
          };
        })
        .sort((a: DigitalMenuOrder, b: DigitalMenuOrder) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : [];

  const parsedSeq = Math.floor(Number(rawMenu.nextOrderSeq));
  const nextOrderSeq = Number.isFinite(parsedSeq) && parsedSeq >= 1001 ? parsedSeq : 1001 + orders.length;

  return {
    layout,
    categories,
    items,
    orders,
    nextOrderSeq,
    updatedAt: typeof rawMenu.updatedAt === 'string' ? rawMenu.updatedAt : null
  };
}

export function getDigitalMenuFromConfig(
  rawConfig?: Record<string, any> | null,
  shop?: ShopStoreContext | null
): DigitalMenuData {
  return normalizeDigitalMenu(rawConfig?._digitalMenu, shop);
}

export function updateDigitalMenuLayout(
  rawConfig: Record<string, any> | null | undefined,
  patch: Partial<DigitalMenuLayout>,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  const nextLayout = normalizeDigitalMenu(
    {
      ...current,
      layout: {
        ...current.layout,
        ...patch
      }
    },
    shop
  ).layout;

  base._digitalMenu = {
    ...current,
    layout: nextLayout,
    updatedAt: nowIso
  };
  return base;
}

export function upsertMenuCategory(
  rawConfig: Record<string, any> | null | undefined,
  input: { name: string; description?: string; active?: boolean; order?: number },
  categoryId?: string | null,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; category: DigitalMenuCategory } {
  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (cleanName.length < 2) {
    throw new Error('O nome da categoria deve ter pelo menos 2 caracteres.');
  }
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  const categories = [...current.categories];

  if (categoryId) {
    const idx = categories.findIndex((c) => c.id === categoryId);
    if (idx === -1) throw new Error('Categoria não encontrada.');
    const existing = categories[idx];
    const updated: DigitalMenuCategory = {
      ...existing,
      name: cleanName.slice(0, 80),
      description: input.description !== undefined ? String(input.description).trim().slice(0, 220) : existing.description,
      active: input.active !== undefined ? Boolean(input.active) : existing.active,
      order: input.order !== undefined && Number.isFinite(Number(input.order)) ? Number(input.order) : existing.order,
      updatedAt: nowIso
    };
    categories[idx] = updated;
    categories.sort((a, b) => a.order - b.order);
    base._digitalMenu = { ...current, categories, updatedAt: nowIso };
    return { nextConfig: base, category: updated };
  }

  const created: DigitalMenuCategory = {
    id: genId('mcat'),
    name: cleanName.slice(0, 80),
    description: typeof input.description === 'string' ? input.description.trim().slice(0, 220) : '',
    active: input.active !== false,
    order: input.order !== undefined && Number.isFinite(Number(input.order)) ? Number(input.order) : categories.length,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  categories.push(created);
  base._digitalMenu = { ...current, categories, updatedAt: nowIso };
  return { nextConfig: base, category: created };
}

export function deleteMenuCategory(
  rawConfig: Record<string, any> | null | undefined,
  categoryId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  if (!current.categories.some((c) => c.id === categoryId)) {
    throw new Error('Categoria não encontrada.');
  }
  const categories = current.categories
    .filter((c) => c.id !== categoryId)
    .map((c, idx) => ({ ...c, order: idx }));
  const items = current.items.map((it) =>
    it.categoryId === categoryId ? { ...it, categoryId: null, updatedAt: nowIso } : it
  );
  base._digitalMenu = { ...current, categories, items, updatedAt: nowIso };
  return base;
}

export interface UpsertMenuItemInput {
  name: string;
  description?: string;
  price: number;
  promoPrice?: number | null;
  imageUrl?: string | null;
  categoryId?: string | null;
  serves?: string;
  featured?: boolean;
  active?: boolean;
  available?: boolean;
  addonGroups?: DigitalMenuAddonGroup[];
  order?: number;
}

export function upsertMenuItem(
  rawConfig: Record<string, any> | null | undefined,
  input: UpsertMenuItemInput,
  itemId?: string | null,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; item: DigitalMenuItem } {
  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (cleanName.length < 2) {
    throw new Error('O nome do item deve ter pelo menos 2 caracteres.');
  }
  const parsedPrice = Number(input.price);
  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    throw new Error('Informe um preço válido maior ou igual a zero.');
  }
  const parsedPromo =
    input.promoPrice !== undefined && input.promoPrice !== null && String(input.promoPrice) !== ''
      ? Number(input.promoPrice)
      : null;
  const safePromo =
    parsedPromo !== null && Number.isFinite(parsedPromo) && parsedPromo > 0 && parsedPromo < parsedPrice
      ? Number(parsedPromo.toFixed(2))
      : null;

  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  const validCatIds = new Set(current.categories.map((c) => c.id));
  const resolvedCatId =
    typeof input.categoryId === 'string' && validCatIds.has(input.categoryId) ? input.categoryId : null;
  const items = [...current.items];

  if (itemId) {
    const idx = items.findIndex((it) => it.id === itemId);
    if (idx === -1) throw new Error('Item do cardápio não encontrado.');
    const existing = items[idx];
    const updated: DigitalMenuItem = {
      ...existing,
      name: cleanName.slice(0, 120),
      description: input.description !== undefined ? String(input.description).trim().slice(0, 500) : existing.description,
      price: Number(parsedPrice.toFixed(2)),
      promoPrice: input.promoPrice !== undefined ? safePromo : existing.promoPrice,
      imageUrl: input.imageUrl !== undefined ? sanitizeOptionalUrl(input.imageUrl) : existing.imageUrl,
      categoryId: input.categoryId !== undefined ? resolvedCatId : existing.categoryId,
      serves: input.serves !== undefined ? String(input.serves).trim().slice(0, 50) : existing.serves,
      featured: input.featured !== undefined ? Boolean(input.featured) : existing.featured,
      active: input.active !== undefined ? Boolean(input.active) : existing.active,
      available: input.available !== undefined ? Boolean(input.available) : existing.available,
      addonGroups:
        input.addonGroups !== undefined ? normalizeAddonGroups(input.addonGroups) : existing.addonGroups,
      order: input.order !== undefined && Number.isFinite(Number(input.order)) ? Number(input.order) : existing.order,
      updatedAt: nowIso
    };
    items[idx] = updated;
    base._digitalMenu = { ...current, items, updatedAt: nowIso };
    return { nextConfig: base, item: updated };
  }

  const created: DigitalMenuItem = {
    id: genId('mitem'),
    categoryId: resolvedCatId,
    name: cleanName.slice(0, 120),
    description: typeof input.description === 'string' ? input.description.trim().slice(0, 500) : '',
    price: Number(parsedPrice.toFixed(2)),
    promoPrice: safePromo,
    imageUrl: sanitizeOptionalUrl(input.imageUrl),
    serves: typeof input.serves === 'string' ? input.serves.trim().slice(0, 50) : '',
    featured: Boolean(input.featured),
    active: input.active !== false,
    available: input.available !== false,
    addonGroups: normalizeAddonGroups(input.addonGroups),
    order: input.order !== undefined && Number.isFinite(Number(input.order)) ? Number(input.order) : items.length,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  items.push(created);
  base._digitalMenu = { ...current, items, updatedAt: nowIso };
  return { nextConfig: base, item: created };
}

export function deleteMenuItem(
  rawConfig: Record<string, any> | null | undefined,
  itemId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  if (!current.items.some((it) => it.id === itemId)) {
    throw new Error('Item do cardápio não encontrado.');
  }
  base._digitalMenu = {
    ...current,
    items: current.items.filter((it) => it.id !== itemId),
    updatedAt: nowIso
  };
  return base;
}

export interface CreateMenuOrderItemInput {
  itemId: string;
  quantity: number;
  selectedAddons?: Array<{ groupId: string; optionId: string; quantity?: number }>;
  notes?: string;
}

export interface CreateDigitalMenuOrderInput {
  customerName: string;
  customerPhone: string;
  fulfillmentType: DigitalMenuFulfillmentType;
  deliveryAddress?: Partial<DigitalMenuDeliveryAddress> | null;
  paymentMethod: DigitalMenuPaymentMethod;
  changeFor?: number | null;
  notes?: string;
  source?: 'cardapio' | 'manual';
  status?: DigitalMenuOrderStatus;
  createdAt?: string;
  items: CreateMenuOrderItemInput[];
}

export function createDigitalMenuOrder(
  rawConfig: Record<string, any> | null | undefined,
  input: CreateDigitalMenuOrderInput,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; order: DigitalMenuOrder } {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Adicione pelo menos um item ao pedido.');
  }
  if (input.items.length > 40) {
    throw new Error('O pedido excede o limite de itens.');
  }

  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  const isManual = input.source === 'manual';

  if (!isManual && !current.layout.isOpen) {
    throw new Error('O cardápio está fechado para novos pedidos no momento.');
  }

  const fulfillmentType: DigitalMenuFulfillmentType =
    input.fulfillmentType === 'pickup' ? 'pickup' : 'delivery';

  if (!isManual) {
    if (fulfillmentType === 'delivery' && !current.layout.acceptsDelivery) {
      throw new Error('A opção de entrega (delivery) está desativada no momento.');
    }
    if (fulfillmentType === 'pickup' && !current.layout.acceptsPickup) {
      throw new Error('A opção de retirada no balcão está desativada no momento.');
    }
  }

  const cleanName = typeof input.customerName === 'string' ? input.customerName.trim().slice(0, 100) : '';
  const cleanPhone = typeof input.customerPhone === 'string' ? input.customerPhone.trim().slice(0, 30) : '';
  if (!isManual && cleanName.length < 2) {
    throw new Error('Informe seu nome para identificar o pedido.');
  }
  if (!isManual && cleanPhone.replace(/\D/g, '').length < 8) {
    throw new Error('Informe um WhatsApp válido com DDD.');
  }

  let deliveryAddress: DigitalMenuDeliveryAddress | null = null;
  if (fulfillmentType === 'delivery') {
    const rawAddr = input.deliveryAddress || {};
    deliveryAddress = {
      street: String(rawAddr.street || '').trim().slice(0, 140),
      number: String(rawAddr.number || '').trim().slice(0, 30),
      neighborhood: String(rawAddr.neighborhood || '').trim().slice(0, 80),
      complement: String(rawAddr.complement || '').trim().slice(0, 120),
      reference: String(rawAddr.reference || '').trim().slice(0, 140)
    };
    if (!isManual && (!deliveryAddress.street || !deliveryAddress.neighborhood)) {
      throw new Error('Informe a rua e o bairro para entrega.');
    }
  }

  const itemById = new Map(current.items.map((it) => [it.id, it]));
  const catNameById = new Map(current.categories.map((c) => [c.id, c.name]));

  const orderItems: DigitalMenuOrderItem[] = [];
  for (const rawLine of input.items) {
    const itemId = typeof rawLine?.itemId === 'string' ? rawLine.itemId.trim() : '';
    const quantity = Math.floor(Number(rawLine?.quantity));
    if (!itemId || !Number.isFinite(quantity) || quantity < 1 || quantity > 50) {
      throw new Error('Quantidade inválida em um dos itens do pedido.');
    }
    const catalogItem = itemById.get(itemId);
    if (!catalogItem || !catalogItem.active || (!isManual && !catalogItem.available)) {
      throw new Error('Um dos itens escolhidos não está disponível no momento.');
    }

    // Validação rigorosa dos grupos de adicionais no servidor
    const rawSelections = Array.isArray(rawLine.selectedAddons) ? rawLine.selectedAddons : [];
    const selectedAddons: DigitalMenuOrderSelectedAddon[] = [];
    const countByGroup = new Map<string, number>();

    for (const sel of rawSelections) {
      const grp = catalogItem.addonGroups.find((g) => g.id === sel.groupId);
      if (!grp) continue;
      const opt = grp.options.find((o) => o.id === sel.optionId && (isManual || o.available));
      if (!opt) continue;
      const optQty = Math.max(1, Math.min(10, Math.floor(Number(sel.quantity) || 1)));
      const prevCount = countByGroup.get(grp.id) || 0;
      if (prevCount + optQty > grp.maxSelect) {
        throw new Error(`Limite de escolhas excedido em "${grp.title}" (${catalogItem.name}).`);
      }
      countByGroup.set(grp.id, prevCount + optQty);
      selectedAddons.push({
        groupId: grp.id,
        groupTitle: grp.title,
        optionId: opt.id,
        optionName: opt.name,
        price: opt.price,
        quantity: optQty
      });
    }

    if (!isManual) {
      for (const grp of catalogItem.addonGroups) {
        const chosen = countByGroup.get(grp.id) || 0;
        if (grp.required && chosen < grp.minSelect) {
          throw new Error(`Selecione pelo menos ${grp.minSelect} opção(ões) obrigatórias em "${grp.title}" (${catalogItem.name}).`);
        }
      }
    }

    const unitPrice = getEffectiveMenuItemPrice(catalogItem);
    const addonsTotal = Number(
      selectedAddons.reduce((s, a) => s + a.price * a.quantity, 0).toFixed(2)
    );
    const subtotal = Number(((unitPrice + addonsTotal) * quantity).toFixed(2));

    orderItems.push({
      itemId: catalogItem.id,
      itemName: catalogItem.name,
      categoryId: catalogItem.categoryId,
      categoryName: (catalogItem.categoryId && catNameById.get(catalogItem.categoryId)) || 'Cardápio',
      quantity,
      unitPrice,
      addonsTotal,
      subtotal,
      selectedAddons,
      notes: typeof rawLine.notes === 'string' ? rawLine.notes.trim().slice(0, 240) : ''
    });
  }

  const itemsCount = orderItems.reduce((s, it) => s + it.quantity, 0);
  const subtotal = Number(orderItems.reduce((s, it) => s + it.subtotal, 0).toFixed(2));

  if (!isManual && fulfillmentType === 'delivery' && current.layout.minOrderValue > 0 && subtotal < current.layout.minOrderValue) {
    throw new Error(`O pedido mínimo para entrega é ${formatBRL(current.layout.minOrderValue)}.`);
  }

  let deliveryFee = 0;
  if (fulfillmentType === 'delivery') {
    const reachedFree =
      current.layout.freeDeliveryAbove !== null &&
      current.layout.freeDeliveryAbove > 0 &&
      subtotal >= current.layout.freeDeliveryAbove;
    deliveryFee = reachedFree ? 0 : current.layout.deliveryFee;
  }
  const totalAmount = Number((subtotal + deliveryFee).toFixed(2));

  const paymentMethod: DigitalMenuPaymentMethod = VALID_PAYMENTS.has(input.paymentMethod)
    ? input.paymentMethod
    : 'pix';

  const parsedChange =
    paymentMethod === 'dinheiro' && input.changeFor !== null && input.changeFor !== undefined && String(input.changeFor) !== ''
      ? Number(input.changeFor)
      : null;
  const changeFor =
    parsedChange !== null && Number.isFinite(parsedChange) && parsedChange > 0
      ? Number(parsedChange.toFixed(2))
      : null;

  const status: DigitalMenuOrderStatus =
    input.status && VALID_STATUSES.has(input.status) ? input.status : 'pending';
  const seq = Math.max(1001, current.nextOrderSeq || 1001);
  const resolvedCreatedAt =
    typeof input.createdAt === 'string' && !Number.isNaN(Date.parse(input.createdAt))
      ? new Date(input.createdAt).toISOString()
      : nowIso;

  const estTime = current.layout.estimatedDeliveryTime || '35-50 min';
  const estWindow = computeEstimatedDeliveryWindow(resolvedCreatedAt, estTime);
  const initialHistory: Partial<Record<DigitalMenuOrderStatus, string>> = {
    pending: resolvedCreatedAt
  };
  if (status !== 'pending') {
    initialHistory[status] = nowIso;
    if (status === 'preparing' || status === 'out_for_delivery' || status === 'delivered') {
      initialHistory.confirmed = initialHistory.confirmed || resolvedCreatedAt;
    }
  }

  const order: DigitalMenuOrder = {
    id: genId('mord'),
    orderNumber: `CD-${seq}`,
    trackingToken: genTrackingToken(),
    customerName: cleanName || 'Cliente',
    customerPhone: cleanPhone,
    fulfillmentType,
    deliveryAddress,
    paymentMethod,
    changeFor,
    notes: typeof input.notes === 'string' ? input.notes.trim().slice(0, 400) : '',
    source: isManual ? 'manual' : 'cardapio',
    status,
    statusHistory: initialHistory,
    estimatedDeliveryTime: estTime,
    estimatedDeliveryStart: estWindow.startIso,
    estimatedDeliveryEnd: estWindow.endIso,
    items: orderItems,
    itemsCount,
    subtotal,
    deliveryFee,
    totalAmount,
    createdAt: resolvedCreatedAt,
    updatedAt: nowIso
  };

  const nextOrders = [order, ...current.orders].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  base._digitalMenu = {
    ...current,
    orders: nextOrders,
    nextOrderSeq: seq + 1,
    updatedAt: nowIso
  };

  return { nextConfig: base, order };
}

export function updateDigitalMenuOrderStatus(
  rawConfig: Record<string, any> | null | undefined,
  orderId: string,
  nextStatus: DigitalMenuOrderStatus,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString(),
  options?: { estimatedDeliveryTime?: string }
): { nextConfig: Record<string, any>; order: DigitalMenuOrder } {
  if (!VALID_STATUSES.has(nextStatus)) {
    throw new Error('Status inválido.');
  }
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  const orders = current.orders.map((o) => ({ ...o, statusHistory: { ...(o.statusHistory || {}) } }));
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) throw new Error('Pedido não encontrado.');

  const existing = orders[idx];
  const nextHistory: Partial<Record<DigitalMenuOrderStatus, string>> = {
    ...(existing.statusHistory || {}),
    [nextStatus]: nowIso
  };
  if (
    (nextStatus === 'preparing' || nextStatus === 'out_for_delivery' || nextStatus === 'delivered') &&
    !nextHistory.confirmed
  ) {
    nextHistory.confirmed = nowIso;
  }
  if ((nextStatus === 'out_for_delivery' || nextStatus === 'delivered') && !nextHistory.preparing) {
    nextHistory.preparing = nowIso;
  }
  if (nextStatus === 'delivered' && !nextHistory.out_for_delivery) {
    nextHistory.out_for_delivery = nowIso;
  }

  let estimatedDeliveryTime = existing.estimatedDeliveryTime;
  let estimatedDeliveryStart = existing.estimatedDeliveryStart;
  let estimatedDeliveryEnd = existing.estimatedDeliveryEnd;

  if (options?.estimatedDeliveryTime && options.estimatedDeliveryTime.trim()) {
    estimatedDeliveryTime = options.estimatedDeliveryTime.trim().slice(0, 40);
    const recalculated = computeEstimatedDeliveryWindow(existing.createdAt, estimatedDeliveryTime);
    estimatedDeliveryStart = recalculated.startIso;
    estimatedDeliveryEnd = recalculated.endIso;
  }

  const updated: DigitalMenuOrder = {
    ...existing,
    status: nextStatus,
    statusHistory: nextHistory,
    estimatedDeliveryTime,
    estimatedDeliveryStart,
    estimatedDeliveryEnd,
    updatedAt: nowIso
  };
  orders[idx] = updated;
  base._digitalMenu = { ...current, orders, updatedAt: nowIso };
  return { nextConfig: base, order: updated };
}

export function getPublicTrackedOrderPayload(order: DigitalMenuOrder): PublicTrackedMenuOrder {
  const firstName = (order.customerName || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerFirstName: firstName,
    fulfillmentType: order.fulfillmentType,
    neighborhood: order.deliveryAddress?.neighborhood || '',
    paymentMethod: order.paymentMethod,
    status: order.status,
    statusHistory: order.statusHistory || {},
    estimatedDeliveryTime: order.estimatedDeliveryTime,
    estimatedDeliveryStart: order.estimatedDeliveryStart,
    estimatedDeliveryEnd: order.estimatedDeliveryEnd,
    items: order.items.map((it) => ({
      itemName: it.itemName,
      quantity: it.quantity,
      subtotal: it.subtotal,
      selectedAddons: it.selectedAddons.map((ad) => ({
        optionName: ad.optionName,
        quantity: ad.quantity,
        price: ad.price
      })),
      notes: it.notes
    })),
    itemsCount: order.itemsCount,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    totalAmount: order.totalAmount,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt
  };
}

export function deleteDigitalMenuOrder(
  rawConfig: Record<string, any> | null | undefined,
  orderId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getDigitalMenuFromConfig(base, shop);
  if (!current.orders.some((o) => o.id === orderId)) {
    throw new Error('Pedido não encontrado.');
  }
  base._digitalMenu = {
    ...current,
    orders: current.orders.filter((o) => o.id !== orderId),
    updatedAt: nowIso
  };
  return base;
}

export function getPublicDigitalMenuSummary(
  rawConfig?: Record<string, any> | null,
  shop?: ShopStoreContext | null
): PublicDigitalMenuSummary {
  const menu = getDigitalMenuFromConfig(rawConfig, shop);
  return {
    enabled: menu.layout.enabled,
    showPublicButton: menu.layout.enabled && menu.layout.showPublicButton,
    buttonLabel: menu.layout.buttonLabel || DEFAULT_MENU_BUTTON_LABEL,
    menuName: menu.layout.menuName,
    isOpen: menu.layout.isOpen,
    activeItemsCount: menu.items.filter((it) => it.active && it.available).length
  };
}

export function getPublicDigitalMenuPayload(
  rawConfig: Record<string, any> | null | undefined,
  shop: ShopStoreContext
) {
  const menu = getDigitalMenuFromConfig(rawConfig, shop);
  const activeCategories = menu.categories.filter((c) => c.active);
  const activeCatIds = new Set(activeCategories.map((c) => c.id));
  const activeItems = menu.items
    .filter((it) => it.active)
    .map((it) => ({
      ...it,
      categoryId: it.categoryId && activeCatIds.has(it.categoryId) ? it.categoryId : null,
      addonGroups: it.addonGroups.map((g) => ({
        ...g,
        options: g.options.filter((o) => o.available)
      }))
    }));

  return {
    shop: {
      id: String(shop.id || ''),
      name: String(shop.name || ''),
      slug: String(shop.slug || ''),
      whatsapp: menu.layout.whatsappNumber || String(shop.whatsapp || shop.phone || '')
    },
    layout: menu.layout,
    categories: activeCategories,
    items: activeItems
  };
}

export function buildAnotaAiWhatsappMessage(order: DigitalMenuOrder, menuName: string): string {
  const lines: string[] = [
    `*NOVO PEDIDO #${order.orderNumber}*`,
    `_${menuName}_`,
    '────────────────────'
  ];

  order.items.forEach((it) => {
    lines.push(`*${it.quantity}x ${it.itemName}* — ${formatBRL(it.subtotal)}`);
    it.selectedAddons.forEach((ad) => {
      const qtyPrefix = ad.quantity > 1 ? `${ad.quantity}x ` : '';
      const priceSuffix = ad.price > 0 ? ` (+${formatBRL(ad.price * ad.quantity)})` : '';
      lines.push(`   • ${qtyPrefix}${ad.optionName}${priceSuffix}`);
    });
    if (it.notes) {
      lines.push(`   _Obs: ${it.notes}_`);
    }
  });

  lines.push('────────────────────');
  lines.push(`*Subtotal:* ${formatBRL(order.subtotal)}`);
  if (order.fulfillmentType === 'delivery') {
    lines.push(`*Taxa de entrega:* ${order.deliveryFee > 0 ? formatBRL(order.deliveryFee) : 'Grátis'}`);
  } else {
    lines.push('*Tipo:* Retirada no balcão');
  }
  lines.push(`*TOTAL: ${formatBRL(order.totalAmount)}*`);
  lines.push('────────────────────');
  lines.push(`*Cliente:* ${order.customerName}`);
  if (order.customerPhone) lines.push(`*WhatsApp:* ${order.customerPhone}`);
  if (order.fulfillmentType === 'delivery' && order.deliveryAddress) {
    const a = order.deliveryAddress;
    const addrParts = [
      a.street + (a.number ? `, ${a.number}` : ''),
      a.neighborhood,
      a.complement
    ].filter(Boolean);
    lines.push(`*Endereço:* ${addrParts.join(' - ')}`);
    if (a.reference) lines.push(`*Referência:* ${a.reference}`);
  }
  const payLabel = DIGITAL_MENU_PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod;
  lines.push(`*Pagamento:* ${payLabel}`);
  if (order.paymentMethod === 'dinheiro' && order.changeFor) {
    const troco = Math.max(0, order.changeFor - order.totalAmount);
    lines.push(`*Troco para:* ${formatBRL(order.changeFor)} (levar ${formatBRL(troco)})`);
  }
  if (order.notes) {
    lines.push(`*Observação geral:* ${order.notes}`);
  }

  return lines.join('\n');
}

export function buildWhatsappMenuOrderUrl(
  order: DigitalMenuOrder,
  menuName: string,
  shopWhatsapp: string
): string {
  const digits = (shopWhatsapp || '').replace(/\D/g, '');
  const fullPhone = digits ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
  const text = encodeURIComponent(buildAnotaAiWhatsappMessage(order, menuName));
  return fullPhone ? `https://wa.me/${fullPhone}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function buildWhatsappCustomMessageUrl(
  shopWhatsapp: string,
  message: string
): string {
  const digits = (shopWhatsapp || '').replace(/\D/g, '');
  const fullPhone = digits ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
  const cleanMsg = String(message || '').trim().slice(0, 1000);
  const text = encodeURIComponent(cleanMsg);
  return fullPhone ? `https://wa.me/${fullPhone}?text=${text}` : `https://wa.me/?text=${text}`;
}

// =========================================================================
// FILTROS E DASHBOARD DO CARDÁPIO VIRTUAL
// =========================================================================

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAY_LABELS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function getWeekBounds(dateKey: string): { start: string; end: string; days: string[] } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(utc);
  monday.setUTCDate(utc.getUTCDate() + diff);
  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(monday);
    cur.setUTCDate(monday.getUTCDate() + i);
    days.push(cur.toISOString().slice(0, 10));
  }
  return { start: days[0], end: days[6], days };
}

function getMonthDays(dateKey: string): string[] {
  const [y, m] = dateKey.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prefix = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
  const days: string[] = [];
  for (let day = 1; day <= total; day += 1) {
    days.push(`${prefix}-${String(day).padStart(2, '0')}`);
  }
  return days;
}

function shortBrDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-');
  return `${d}/${m}`;
}

export function filterDigitalMenuOrders(
  orders: DigitalMenuOrder[],
  options: {
    period?: DigitalMenuDateFilter;
    date?: string | null;
    status?: DigitalMenuOrderStatus | 'all';
    search?: string | null;
    referenceDate?: string | null;
  } = {}
): DigitalMenuOrder[] {
  const period: DigitalMenuDateFilter = options.period || 'today';
  const refDate =
    options.referenceDate && ISO_DATE_REGEX.test(options.referenceDate)
      ? options.referenceDate
      : getTodayBrazilDateKey();
  const specificDate =
    options.date && ISO_DATE_REGEX.test(options.date) ? options.date : refDate;
  const week = getWeekBounds(refDate);
  const monthPrefix = refDate.slice(0, 7);
  const statusFilter = options.status || 'all';
  const query = (options.search || '').trim().toLowerCase();

  return orders.filter((order) => {
    const day = toBrazilDateKey(order.createdAt);
    if (period === 'today' && day !== refDate) return false;
    if (period === 'date' && day !== specificDate) return false;
    if (period === 'week' && (day < week.start || day > week.end)) return false;
    if (period === 'month' && !day.startsWith(monthPrefix)) return false;
    if (statusFilter !== 'all' && order.status !== statusFilter) return false;

    if (query) {
      const hitMeta =
        order.orderNumber.toLowerCase().includes(query) ||
        order.customerName.toLowerCase().includes(query) ||
        order.customerPhone.toLowerCase().includes(query) ||
        (order.deliveryAddress?.neighborhood || '').toLowerCase().includes(query);
      const hitItem = order.items.some((it) => it.itemName.toLowerCase().includes(query));
      if (!hitMeta && !hitItem) return false;
    }
    return true;
  });
}

export interface DigitalMenuChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  revenue: number;
  ordersCount: number;
  itemsSold: number;
}

export interface DigitalMenuDashboardMetrics {
  period: DigitalMenuDateFilter;
  referenceDate: string;
  specificDate: string;
  summary: {
    totalRevenue: number;
    deliveryFeesTotal: number;
    ordersCount: number;
    deliveryCount: number;
    pickupCount: number;
    cancelledCount: number;
    itemsSold: number;
    averageTicket: number;
  };
  statusCounts: Record<DigitalMenuOrderStatus, { count: number; amount: number }>;
  revenueSeries: DigitalMenuChartPoint[];
  categoryBreakdown: Array<{ categoryName: string; revenue: number; unitsSold: number; sharePercent: number }>;
  topItems: Array<{ itemId: string; itemName: string; categoryName: string; unitsSold: number; revenue: number }>;
}

export function computeDigitalMenuDashboardMetrics(
  allOrders: DigitalMenuOrder[],
  options: {
    period?: DigitalMenuDateFilter;
    date?: string | null;
    referenceDate?: string | null;
  } = {}
): DigitalMenuDashboardMetrics {
  const period: DigitalMenuDateFilter = options.period || 'month';
  const referenceDate =
    options.referenceDate && ISO_DATE_REGEX.test(options.referenceDate)
      ? options.referenceDate
      : getTodayBrazilDateKey();
  const specificDate =
    options.date && ISO_DATE_REGEX.test(options.date) ? options.date : referenceDate;

  const periodOrders = filterDigitalMenuOrders(allOrders, {
    period,
    date: specificDate,
    referenceDate,
    status: 'all'
  });

  const statusCounts: Record<DigitalMenuOrderStatus, { count: number; amount: number }> = {
    pending: { count: 0, amount: 0 },
    confirmed: { count: 0, amount: 0 },
    preparing: { count: 0, amount: 0 },
    out_for_delivery: { count: 0, amount: 0 },
    delivered: { count: 0, amount: 0 },
    cancelled: { count: 0, amount: 0 }
  };

  let totalRevenue = 0;
  let deliveryFeesTotal = 0;
  let ordersCount = 0;
  let deliveryCount = 0;
  let pickupCount = 0;
  let cancelledCount = 0;
  let itemsSold = 0;

  const categoryMap = new Map<string, { revenue: number; unitsSold: number }>();
  const itemMap = new Map<
    string,
    { itemId: string; itemName: string; categoryName: string; unitsSold: number; revenue: number }
  >();

  for (const order of periodOrders) {
    statusCounts[order.status].count += 1;
    statusCounts[order.status].amount = Number(
      (statusCounts[order.status].amount + order.totalAmount).toFixed(2)
    );
    if (order.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }

    ordersCount += 1;
    if (order.fulfillmentType === 'delivery') deliveryCount += 1;
    else pickupCount += 1;
    totalRevenue = Number((totalRevenue + order.totalAmount).toFixed(2));
    deliveryFeesTotal = Number((deliveryFeesTotal + order.deliveryFee).toFixed(2));
    itemsSold += order.itemsCount;

    for (const it of order.items) {
      const cat = it.categoryName || 'Cardápio';
      const prevCat = categoryMap.get(cat) || { revenue: 0, unitsSold: 0 };
      categoryMap.set(cat, {
        revenue: Number((prevCat.revenue + it.subtotal).toFixed(2)),
        unitsSold: prevCat.unitsSold + it.quantity
      });

      const key = it.itemId || it.itemName;
      const prevItem = itemMap.get(key) || {
        itemId: it.itemId,
        itemName: it.itemName,
        categoryName: cat,
        unitsSold: 0,
        revenue: 0
      };
      itemMap.set(key, {
        ...prevItem,
        unitsSold: prevItem.unitsSold + it.quantity,
        revenue: Number((prevItem.revenue + it.subtotal).toFixed(2))
      });
    }
  }

  const validOrders = periodOrders.filter((o) => o.status !== 'cancelled');
  const revenueSeries: DigitalMenuChartPoint[] = [];

  if (period === 'today' || period === 'date') {
    const day = period === 'date' ? specificDate : referenceDate;
    const buckets = [
      { label: '00h-11h', start: 0, end: 10 },
      { label: '11h-14h', start: 11, end: 13 },
      { label: '14h-17h', start: 14, end: 16 },
      { label: '17h-19h', start: 17, end: 18 },
      { label: '19h-21h', start: 19, end: 20 },
      { label: '21h-23h', start: 21, end: 22 },
      { label: '23h-24h', start: 23, end: 23 }
    ];
    for (const b of buckets) {
      const m = validOrders.filter((o) => {
        const h = toBrazilHour(o.createdAt);
        return h >= b.start && h <= b.end;
      });
      revenueSeries.push({
        key: `${day}_${b.label}`,
        label: b.label.split('-')[0],
        fullLabel: `${shortBrDate(day)} · ${b.label}`,
        revenue: Number(m.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: m.length,
        itemsSold: m.reduce((s, o) => s + o.itemsCount, 0)
      });
    }
  } else if (period === 'week') {
    const { days } = getWeekBounds(referenceDate);
    days.forEach((dayKey, idx) => {
      const m = validOrders.filter((o) => toBrazilDateKey(o.createdAt) === dayKey);
      revenueSeries.push({
        key: dayKey,
        label: WEEKDAY_LABELS[idx] || shortBrDate(dayKey),
        fullLabel: `${WEEKDAY_LABELS[idx]} · ${shortBrDate(dayKey)}`,
        revenue: Number(m.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: m.length,
        itemsSold: m.reduce((s, o) => s + o.itemsCount, 0)
      });
    });
  } else if (period === 'month') {
    const days = getMonthDays(referenceDate);
    days.forEach((dayKey) => {
      const m = validOrders.filter((o) => toBrazilDateKey(o.createdAt) === dayKey);
      revenueSeries.push({
        key: dayKey,
        label: dayKey.slice(8, 10),
        fullLabel: shortBrDate(dayKey),
        revenue: Number(m.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: m.length,
        itemsSold: m.reduce((s, o) => s + o.itemsCount, 0)
      });
    });
  } else {
    const byMonth = new Map<string, { revenue: number; ordersCount: number; itemsSold: number }>();
    for (const o of validOrders) {
      const mk = toBrazilDateKey(o.createdAt).slice(0, 7);
      const prev = byMonth.get(mk) || { revenue: 0, ordersCount: 0, itemsSold: 0 };
      byMonth.set(mk, {
        revenue: Number((prev.revenue + o.totalAmount).toFixed(2)),
        ordersCount: prev.ordersCount + 1,
        itemsSold: prev.itemsSold + o.itemsCount
      });
    }
    Array.from(byMonth.keys())
      .sort()
      .forEach((mk) => {
        const [y, m] = mk.split('-');
        const val = byMonth.get(mk)!;
        revenueSeries.push({
          key: mk,
          label: `${m}/${y.slice(2)}`,
          fullLabel: `${m}/${y}`,
          revenue: val.revenue,
          ordersCount: val.ordersCount,
          itemsSold: val.itemsSold
        });
      });
  }

  const itemsRevenueTotal = Array.from(categoryMap.values()).reduce((s, c) => s + c.revenue, 0);
  const categoryBreakdown = Array.from(categoryMap.entries())
    .map(([categoryName, st]) => ({
      categoryName,
      revenue: st.revenue,
      unitsSold: st.unitsSold,
      sharePercent: itemsRevenueTotal > 0 ? Math.round((st.revenue / itemsRevenueTotal) * 100) : 0
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const topItems = Array.from(itemMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
    .slice(0, 6);

  return {
    period,
    referenceDate,
    specificDate,
    summary: {
      totalRevenue,
      deliveryFeesTotal,
      ordersCount,
      deliveryCount,
      pickupCount,
      cancelledCount,
      itemsSold,
      averageTicket: ordersCount > 0 ? Number((totalRevenue / ordersCount).toFixed(2)) : 0
    },
    statusCounts,
    revenueSeries,
    categoryBreakdown,
    topItems
  };
}

// =========================================================================
// FEATURE FLAGS — LIBERAÇÃO PELO PAINEL MASTER
// =========================================================================

export const DIGITAL_MENU_PUBLIC_ROLLOUT_KEY = 'digital_menu_public_rollout';
export const DIGITAL_MENU_ENABLED_SHOPS_KEY = 'digital_menu_enabled_shops';

export function parseDigitalMenuRolloutFlag(raw: string | null | undefined): boolean {
  return parseVirtualStoreRolloutFlag(raw);
}

export function parseDigitalMenuEnabledShops(raw: string | null | undefined): string[] {
  return parseVirtualStoreEnabledShops(raw);
}

export function canAccessDigitalMenuPanel(input: {
  role?: string | null;
  barbershopId?: string | null;
  segment?: string | null;
  enabledForAll?: boolean;
  enabledShopIds?: string[] | null;
}): boolean {
  if (input.role === 'master') return true;
  if (input.role !== 'admin') return false;
  if (isDeliverySegment(input.segment)) return true;
  if (input.enabledForAll) return true;
  if (!input.barbershopId || !Array.isArray(input.enabledShopIds)) return false;
  return input.enabledShopIds.includes(String(input.barbershopId));
}

export { formatBRL, isLightHex, getTodayBrazilDateKey };

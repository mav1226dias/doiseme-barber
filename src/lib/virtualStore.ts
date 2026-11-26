export interface VirtualStoreLayout {
  enabled: boolean;
  showPublicButton: boolean;
  buttonLabel: string;
  storeName: string;
  tagline: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  primaryColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  whatsappNumber: string;
}

export interface VirtualStoreCategory {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  active: boolean;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface VirtualStoreProduct {
  id: string;
  categoryId: string | null;
  name: string;
  description: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  active: boolean;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

export type VirtualStoreOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'paid'
  | 'delivered'
  | 'cancelled';

export type VirtualStorePaymentMethod =
  | 'whatsapp'
  | 'pix'
  | 'cartao'
  | 'dinheiro'
  | 'retirada';

export type StoreOrderDateFilter = 'today' | 'week' | 'month' | 'date' | 'all';

export interface VirtualStoreOrderItem {
  productId: string;
  productName: string;
  categoryId: string | null;
  categoryName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface VirtualStoreOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerNotes: string;
  source: 'vitrine' | 'manual';
  paymentMethod: VirtualStorePaymentMethod;
  status: VirtualStoreOrderStatus;
  items: VirtualStoreOrderItem[];
  itemsCount: number;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStorefrontProduct {
  id: string;
  categoryId: string | null;
  name: string;
  description: string;
  price: number;
  inStock: boolean;
  imageUrl: string | null;
  active: boolean;
  featured: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VirtualStoreData {
  layout: VirtualStoreLayout;
  categories: VirtualStoreCategory[];
  products: VirtualStoreProduct[];
  orders: VirtualStoreOrder[];
  nextOrderSeq: number;
  updatedAt: string | null;
}

export interface PublicStoreSummary {
  enabled: boolean;
  showPublicButton: boolean;
  buttonLabel: string;
  storeName: string;
  activeProductsCount: number;
  activeCategoriesCount: number;
}

export interface ShopStoreContext {
  id?: string | null;
  name?: string | null;
  slug?: string | null;
  logo_url?: string | null;
  banner_url?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  whatsapp?: string | null;
  phone?: string | null;
}

export const DEFAULT_STORE_BUTTON_LABEL = 'Acessar a loja virtual';

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_COLOR_REGEX.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function isLightHex(hexColor?: string | null): boolean {
  if (!hexColor) return false;
  const clean = hexColor.replace('#', '').trim();
  if (clean.length !== 6) return false;
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55;
}

export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(safe);
}

function sanitizeOptionalUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function generateItemId(prefix: 'cat' | 'prod' | 'ord'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const VALID_ORDER_STATUSES = new Set<VirtualStoreOrderStatus>([
  'pending',
  'confirmed',
  'paid',
  'delivered',
  'cancelled'
]);

const VALID_PAYMENT_METHODS = new Set<VirtualStorePaymentMethod>([
  'whatsapp',
  'pix',
  'cartao',
  'dinheiro',
  'retirada'
]);

export function createDefaultVirtualStore(shop?: ShopStoreContext | null): VirtualStoreData {
  const primary = normalizeHexColor(shop?.primary_color, '#D4AF37');
  return {
    layout: {
      enabled: false,
      showPublicButton: false,
      buttonLabel: DEFAULT_STORE_BUTTON_LABEL,
      storeName: (shop?.name || '').trim() || 'Loja Virtual',
      tagline: 'Produtos selecionados com retirada no local ou pedido rápido pelo WhatsApp.',
      logoUrl: sanitizeOptionalUrl(shop?.logo_url) || null,
      bannerUrl: null,
      primaryColor: primary,
      backgroundColor: '#FFFFFF',
      surfaceColor: '#F8FAFC',
      textColor: '#111827',
      whatsappNumber: String(shop?.whatsapp || shop?.phone || '').trim()
    },
    categories: [],
    products: [],
    orders: [],
    nextOrderSeq: 1001,
    updatedAt: null
  };
}

export function normalizeVirtualStore(
  rawStore: any,
  shop?: ShopStoreContext | null
): VirtualStoreData {
  const defaults = createDefaultVirtualStore(shop);
  if (!rawStore || typeof rawStore !== 'object') {
    return defaults;
  }

  const rawLayout = rawStore.layout && typeof rawStore.layout === 'object' ? rawStore.layout : {};

  const layout: VirtualStoreLayout = {
    enabled: Boolean(rawLayout.enabled),
    showPublicButton:
      rawLayout.showPublicButton !== undefined
        ? Boolean(rawLayout.showPublicButton)
        : Boolean(rawLayout.enabled),
    buttonLabel:
      typeof rawLayout.buttonLabel === 'string' && rawLayout.buttonLabel.trim().length > 0
        ? rawLayout.buttonLabel.trim().slice(0, 60)
        : DEFAULT_STORE_BUTTON_LABEL,
    storeName:
      typeof rawLayout.storeName === 'string' && rawLayout.storeName.trim().length > 0
        ? rawLayout.storeName.trim().slice(0, 80)
        : defaults.layout.storeName,
    tagline:
      typeof rawLayout.tagline === 'string'
        ? rawLayout.tagline.trim().slice(0, 220)
        : defaults.layout.tagline,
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
        : defaults.layout.whatsappNumber
  };

  const categories: VirtualStoreCategory[] = Array.isArray(rawStore.categories)
    ? rawStore.categories
        .filter((c: any) => c && typeof c === 'object' && typeof c.name === 'string' && c.name.trim())
        .map((c: any, idx: number) => ({
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `cat_${idx + 1}`,
          name: String(c.name).trim().slice(0, 80),
          description: typeof c.description === 'string' ? c.description.trim().slice(0, 240) : '',
          imageUrl: sanitizeOptionalUrl(c.imageUrl),
          active: c.active !== false,
          order: Number.isFinite(Number(c.order)) ? Number(c.order) : idx,
          createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
          updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date().toISOString()
        }))
        .sort((a: VirtualStoreCategory, b: VirtualStoreCategory) => a.order - b.order)
    : [];

  const validCategoryIds = new Set(categories.map((c) => c.id));

  const products: VirtualStoreProduct[] = Array.isArray(rawStore.products)
    ? rawStore.products
        .filter((p: any) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim())
        .map((p: any, idx: number) => {
          const parsedPrice = Number(p.price);
          const parsedStock = Math.floor(Number(p.stock));
          const catId = typeof p.categoryId === 'string' && validCategoryIds.has(p.categoryId) ? p.categoryId : null;
          return {
            id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `prod_${idx + 1}`,
            categoryId: catId,
            name: String(p.name).trim().slice(0, 120),
            description: typeof p.description === 'string' ? p.description.trim().slice(0, 600) : '',
            price: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Number(parsedPrice.toFixed(2)) : 0,
            stock: Number.isFinite(parsedStock) && parsedStock >= 0 ? parsedStock : 0,
            imageUrl: sanitizeOptionalUrl(p.imageUrl),
            active: p.active !== false,
            featured: Boolean(p.featured),
            createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
            updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : new Date().toISOString()
          };
        })
    : [];

  const orders: VirtualStoreOrder[] = Array.isArray(rawStore.orders)
    ? rawStore.orders
        .filter((o: any) => o && typeof o === 'object' && Array.isArray(o.items))
        .map((o: any, idx: number) => {
          const items: VirtualStoreOrderItem[] = o.items
            .filter((it: any) => it && typeof it === 'object')
            .map((it: any) => {
              const qty = Math.max(1, Math.min(999, Math.floor(Number(it.quantity) || 1)));
              const unitPrice = Number.isFinite(Number(it.unitPrice)) && Number(it.unitPrice) >= 0
                ? Number(Number(it.unitPrice).toFixed(2))
                : 0;
              const subtotal = Number((qty * unitPrice).toFixed(2));
              return {
                productId: typeof it.productId === 'string' ? it.productId.trim() : '',
                productName: typeof it.productName === 'string' && it.productName.trim()
                  ? it.productName.trim().slice(0, 120)
                  : 'Produto',
                categoryId: typeof it.categoryId === 'string' && it.categoryId.trim() ? it.categoryId.trim() : null,
                categoryName: typeof it.categoryName === 'string' && it.categoryName.trim()
                  ? it.categoryName.trim().slice(0, 80)
                  : 'Sem categoria',
                quantity: qty,
                unitPrice,
                subtotal
              };
            });
          const itemsCount = items.reduce((sum, it) => sum + it.quantity, 0);
          const totalAmount = Number(items.reduce((sum, it) => sum + it.subtotal, 0).toFixed(2));
          const rawStatus = String(o.status || 'pending') as VirtualStoreOrderStatus;
          const rawPayment = String(o.paymentMethod || 'whatsapp') as VirtualStorePaymentMethod;
          const createdAt = typeof o.createdAt === 'string' && !Number.isNaN(Date.parse(o.createdAt))
            ? o.createdAt
            : new Date().toISOString();
          return {
            id: typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `ord_${idx + 1}`,
            orderNumber: typeof o.orderNumber === 'string' && o.orderNumber.trim()
              ? o.orderNumber.trim().slice(0, 24)
              : `LJ-${1001 + idx}`,
            customerName: typeof o.customerName === 'string' && o.customerName.trim()
              ? o.customerName.trim().slice(0, 100)
              : 'Cliente da Vitrine',
            customerPhone: typeof o.customerPhone === 'string' ? o.customerPhone.trim().slice(0, 30) : '',
            customerNotes: typeof o.customerNotes === 'string' ? o.customerNotes.trim().slice(0, 400) : '',
            source: o.source === 'manual' ? 'manual' : 'vitrine',
            paymentMethod: VALID_PAYMENT_METHODS.has(rawPayment) ? rawPayment : 'whatsapp',
            status: VALID_ORDER_STATUSES.has(rawStatus) ? rawStatus : 'pending',
            items,
            itemsCount,
            totalAmount,
            createdAt,
            updatedAt: typeof o.updatedAt === 'string' && !Number.isNaN(Date.parse(o.updatedAt))
              ? o.updatedAt
              : createdAt
          };
        })
        .sort((a: VirtualStoreOrder, b: VirtualStoreOrder) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : [];

  const parsedSeq = Math.floor(Number(rawStore.nextOrderSeq));
  const nextOrderSeq = Number.isFinite(parsedSeq) && parsedSeq >= 1001
    ? parsedSeq
    : 1001 + orders.length;

  return {
    layout,
    categories,
    products,
    orders,
    nextOrderSeq,
    updatedAt: typeof rawStore.updatedAt === 'string' ? rawStore.updatedAt : null
  };
}

export function getVirtualStoreFromConfig(
  rawConfig?: Record<string, any> | null,
  shop?: ShopStoreContext | null
): VirtualStoreData {
  return normalizeVirtualStore(rawConfig?._virtualStore, shop);
}

export function updateVirtualStoreLayout(
  rawConfig: Record<string, any> | null | undefined,
  patch: Partial<VirtualStoreLayout>,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);

  const nextLayout: VirtualStoreLayout = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.layout.enabled,
    showPublicButton:
      patch.showPublicButton !== undefined
        ? Boolean(patch.showPublicButton)
        : current.layout.showPublicButton,
    buttonLabel:
      patch.buttonLabel !== undefined
        ? (String(patch.buttonLabel).trim().slice(0, 60) || DEFAULT_STORE_BUTTON_LABEL)
        : current.layout.buttonLabel,
    storeName:
      patch.storeName !== undefined
        ? (String(patch.storeName).trim().slice(0, 80) || current.layout.storeName)
        : current.layout.storeName,
    tagline:
      patch.tagline !== undefined
        ? String(patch.tagline).trim().slice(0, 220)
        : current.layout.tagline,
    logoUrl:
      patch.logoUrl !== undefined
        ? sanitizeOptionalUrl(patch.logoUrl)
        : current.layout.logoUrl,
    bannerUrl:
      patch.bannerUrl !== undefined
        ? sanitizeOptionalUrl(patch.bannerUrl)
        : current.layout.bannerUrl,
    primaryColor:
      patch.primaryColor !== undefined
        ? normalizeHexColor(patch.primaryColor, current.layout.primaryColor)
        : current.layout.primaryColor,
    backgroundColor:
      patch.backgroundColor !== undefined
        ? normalizeHexColor(patch.backgroundColor, current.layout.backgroundColor)
        : current.layout.backgroundColor,
    surfaceColor:
      patch.surfaceColor !== undefined
        ? normalizeHexColor(patch.surfaceColor, current.layout.surfaceColor)
        : current.layout.surfaceColor,
    textColor:
      patch.textColor !== undefined
        ? normalizeHexColor(patch.textColor, current.layout.textColor)
        : current.layout.textColor,
    whatsappNumber:
      patch.whatsappNumber !== undefined
        ? String(patch.whatsappNumber).trim().slice(0, 30)
        : current.layout.whatsappNumber
  };

  base._virtualStore = {
    ...current,
    layout: nextLayout,
    updatedAt: nowIso
  };
  return base;
}

export interface UpsertCategoryInput {
  name: string;
  description?: string;
  imageUrl?: string | null;
  active?: boolean;
  order?: number;
}

export function upsertStoreCategory(
  rawConfig: Record<string, any> | null | undefined,
  input: UpsertCategoryInput,
  categoryId?: string | null,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; category: VirtualStoreCategory } {
  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (cleanName.length < 2) {
    throw new Error('O nome da categoria deve ter pelo menos 2 caracteres.');
  }

  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const categories = [...current.categories];

  if (categoryId) {
    const idx = categories.findIndex((c) => c.id === categoryId);
    if (idx === -1) {
      throw new Error('Categoria não encontrada.');
    }
    const existing = categories[idx];
    const updated: VirtualStoreCategory = {
      ...existing,
      name: cleanName.slice(0, 80),
      description:
        input.description !== undefined
          ? String(input.description).trim().slice(0, 240)
          : existing.description,
      imageUrl:
        input.imageUrl !== undefined
          ? sanitizeOptionalUrl(input.imageUrl)
          : existing.imageUrl,
      active: input.active !== undefined ? Boolean(input.active) : existing.active,
      order: input.order !== undefined && Number.isFinite(Number(input.order))
        ? Number(input.order)
        : existing.order,
      updatedAt: nowIso
    };
    categories[idx] = updated;
    base._virtualStore = { ...current, categories, updatedAt: nowIso };
    return { nextConfig: base, category: updated };
  }

  const created: VirtualStoreCategory = {
    id: generateItemId('cat'),
    name: cleanName.slice(0, 80),
    description: typeof input.description === 'string' ? input.description.trim().slice(0, 240) : '',
    imageUrl: sanitizeOptionalUrl(input.imageUrl),
    active: input.active !== false,
    order:
      input.order !== undefined && Number.isFinite(Number(input.order))
        ? Number(input.order)
        : categories.length,
    createdAt: nowIso,
    updatedAt: nowIso
  };

  categories.push(created);
  base._virtualStore = { ...current, categories, updatedAt: nowIso };
  return { nextConfig: base, category: created };
}

export function deleteStoreCategory(
  rawConfig: Record<string, any> | null | undefined,
  categoryId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const exists = current.categories.some((c) => c.id === categoryId);
  if (!exists) {
    throw new Error('Categoria não encontrada.');
  }

  const categories = current.categories
    .filter((c) => c.id !== categoryId)
    .map((c, idx) => ({ ...c, order: idx }));

  const products = current.products.map((p) =>
    p.categoryId === categoryId ? { ...p, categoryId: null, updatedAt: nowIso } : p
  );

  base._virtualStore = {
    ...current,
    categories,
    products,
    updatedAt: nowIso
  };
  return base;
}

export interface UpsertProductInput {
  name: string;
  description?: string;
  price: number;
  stock: number;
  imageUrl?: string | null;
  categoryId?: string | null;
  active?: boolean;
  featured?: boolean;
}

export function upsertStoreProduct(
  rawConfig: Record<string, any> | null | undefined,
  input: UpsertProductInput,
  productId?: string | null,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; product: VirtualStoreProduct } {
  const cleanName = typeof input.name === 'string' ? input.name.trim() : '';
  if (cleanName.length < 2) {
    throw new Error('O nome do produto deve ter pelo menos 2 caracteres.');
  }

  const parsedPrice = Number(input.price);
  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    throw new Error('Informe um preço válido maior ou igual a zero.');
  }

  const parsedStock = Number(input.stock);
  if (!Number.isFinite(parsedStock) || parsedStock < 0 || !Number.isInteger(parsedStock)) {
    throw new Error('Informe uma quantidade de estoque inteira maior ou igual a zero.');
  }

  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const validCategoryIds = new Set(current.categories.map((c) => c.id));
  const resolvedCategoryId =
    typeof input.categoryId === 'string' && validCategoryIds.has(input.categoryId)
      ? input.categoryId
      : null;

  const products = [...current.products];

  if (productId) {
    const idx = products.findIndex((p) => p.id === productId);
    if (idx === -1) {
      throw new Error('Produto não encontrado.');
    }
    const existing = products[idx];
    const updated: VirtualStoreProduct = {
      ...existing,
      name: cleanName.slice(0, 120),
      description:
        input.description !== undefined
          ? String(input.description).trim().slice(0, 600)
          : existing.description,
      price: Number(parsedPrice.toFixed(2)),
      stock: parsedStock,
      imageUrl:
        input.imageUrl !== undefined
          ? sanitizeOptionalUrl(input.imageUrl)
          : existing.imageUrl,
      categoryId: input.categoryId !== undefined ? resolvedCategoryId : existing.categoryId,
      active: input.active !== undefined ? Boolean(input.active) : existing.active,
      featured: input.featured !== undefined ? Boolean(input.featured) : existing.featured,
      updatedAt: nowIso
    };
    products[idx] = updated;
    base._virtualStore = { ...current, products, updatedAt: nowIso };
    return { nextConfig: base, product: updated };
  }

  const created: VirtualStoreProduct = {
    id: generateItemId('prod'),
    categoryId: resolvedCategoryId,
    name: cleanName.slice(0, 120),
    description: typeof input.description === 'string' ? input.description.trim().slice(0, 600) : '',
    price: Number(parsedPrice.toFixed(2)),
    stock: parsedStock,
    imageUrl: sanitizeOptionalUrl(input.imageUrl),
    active: input.active !== false,
    featured: Boolean(input.featured),
    createdAt: nowIso,
    updatedAt: nowIso
  };

  products.unshift(created);
  base._virtualStore = { ...current, products, updatedAt: nowIso };
  return { nextConfig: base, product: created };
}

export function adjustStoreProductStock(
  rawConfig: Record<string, any> | null | undefined,
  productId: string,
  delta: number,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; product: VirtualStoreProduct } {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const products = [...current.products];
  const idx = products.findIndex((p) => p.id === productId);
  if (idx === -1) {
    throw new Error('Produto não encontrado.');
  }

  const safeDelta = Math.trunc(Number(delta) || 0);
  const nextStock = Math.max(0, products[idx].stock + safeDelta);
  const updated: VirtualStoreProduct = {
    ...products[idx],
    stock: nextStock,
    updatedAt: nowIso
  };
  products[idx] = updated;
  base._virtualStore = { ...current, products, updatedAt: nowIso };
  return { nextConfig: base, product: updated };
}

export function deleteStoreProduct(
  rawConfig: Record<string, any> | null | undefined,
  productId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const exists = current.products.some((p) => p.id === productId);
  if (!exists) {
    throw new Error('Produto não encontrado.');
  }

  base._virtualStore = {
    ...current,
    products: current.products.filter((p) => p.id !== productId),
    updatedAt: nowIso
  };
  return base;
}

export function getPublicStoreSummary(
  rawConfig?: Record<string, any> | null,
  shop?: ShopStoreContext | null
): PublicStoreSummary {
  const store = getVirtualStoreFromConfig(rawConfig, shop);
  const activeProductsCount = store.products.filter((p) => p.active).length;
  const activeCategoriesCount = store.categories.filter((c) => c.active).length;

  return {
    enabled: store.layout.enabled,
    showPublicButton: store.layout.enabled && store.layout.showPublicButton,
    buttonLabel: store.layout.buttonLabel || DEFAULT_STORE_BUTTON_LABEL,
    storeName: store.layout.storeName,
    activeProductsCount,
    activeCategoriesCount
  };
}

export function getPublicStorefrontPayload(
  rawConfig: Record<string, any> | null | undefined,
  shop: ShopStoreContext
) {
  const store = getVirtualStoreFromConfig(rawConfig, shop);
  const activeCategories = store.categories.filter((c) => c.active);
  const activeCategoryIds = new Set(activeCategories.map((c) => c.id));
  const activeProducts: PublicStorefrontProduct[] = store.products
    .filter((p) => p.active)
    .map((p) => ({
      id: p.id,
      categoryId: p.categoryId && activeCategoryIds.has(p.categoryId) ? p.categoryId : null,
      name: p.name,
      description: p.description,
      price: p.price,
      inStock: p.stock > 0,
      imageUrl: p.imageUrl,
      active: p.active,
      featured: p.featured,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt
    }));

  return {
    shop: {
      id: String(shop.id || ''),
      name: String(shop.name || ''),
      slug: String(shop.slug || ''),
      whatsapp: store.layout.whatsappNumber || String(shop.whatsapp || shop.phone || '')
    },
    layout: store.layout,
    categories: activeCategories,
    products: activeProducts
  };
}

// =========================================================================
// PEDIDOS & DASHBOARD DA LOJA VIRTUAL
// =========================================================================

export interface CreateStoreOrderInput {
  customerName?: string;
  customerPhone?: string;
  customerNotes?: string;
  paymentMethod?: VirtualStorePaymentMethod;
  source?: 'vitrine' | 'manual';
  status?: VirtualStoreOrderStatus;
  createdAt?: string;
  items: Array<{ productId: string; quantity: number }>;
}

export function createStoreOrder(
  rawConfig: Record<string, any> | null | undefined,
  input: CreateStoreOrderInput,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; order: VirtualStoreOrder } {
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Adicione pelo menos um produto ao pedido.');
  }
  if (input.items.length > 30) {
    throw new Error('O pedido excede o limite de 30 itens diferentes.');
  }

  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const products = current.products.map((p) => ({ ...p }));
  const productById = new Map(products.map((p) => [p.id, p]));
  const categoryNameById = new Map(current.categories.map((c) => [c.id, c.name]));

  // Agrupa quantidades caso o mesmo produto apareça mais de uma vez
  const qtyByProductId = new Map<string, number>();
  for (const rawItem of input.items) {
    const productId = typeof rawItem?.productId === 'string' ? rawItem.productId.trim() : '';
    const quantity = Math.floor(Number(rawItem?.quantity));
    if (!productId) {
      throw new Error('Produto inválido no pedido.');
    }
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 99) {
      throw new Error('Informe uma quantidade entre 1 e 99 unidades por produto.');
    }
    qtyByProductId.set(productId, (qtyByProductId.get(productId) || 0) + quantity);
  }

  const status: VirtualStoreOrderStatus =
    input.status && VALID_ORDER_STATUSES.has(input.status) ? input.status : 'pending';
  const shouldDeductStock = status !== 'cancelled';

  const orderItems: VirtualStoreOrderItem[] = [];
  for (const [productId, quantity] of qtyByProductId.entries()) {
    const prod = productById.get(productId);
    if (!prod || !prod.active) {
      throw new Error('Um dos produtos selecionados não está mais disponível.');
    }
    if (shouldDeductStock && prod.stock < quantity) {
      throw new Error(`Estoque insuficiente para a quantidade solicitada de "${prod.name}".`);
    }
    const subtotal = Number((prod.price * quantity).toFixed(2));
    orderItems.push({
      productId: prod.id,
      productName: prod.name,
      categoryId: prod.categoryId,
      categoryName: (prod.categoryId && categoryNameById.get(prod.categoryId)) || 'Sem categoria',
      quantity,
      unitPrice: prod.price,
      subtotal
    });
  }

  if (shouldDeductStock) {
    for (const item of orderItems) {
      const prod = productById.get(item.productId);
      if (prod) {
        prod.stock = Math.max(0, prod.stock - item.quantity);
        prod.updatedAt = nowIso;
      }
    }
  }

  const itemsCount = orderItems.reduce((sum, it) => sum + it.quantity, 0);
  const totalAmount = Number(orderItems.reduce((sum, it) => sum + it.subtotal, 0).toFixed(2));
  const resolvedCreatedAt =
    typeof input.createdAt === 'string' && !Number.isNaN(Date.parse(input.createdAt))
      ? new Date(input.createdAt).toISOString()
      : nowIso;
  const seq = Math.max(1001, current.nextOrderSeq || 1001);
  const paymentMethod: VirtualStorePaymentMethod =
    input.paymentMethod && VALID_PAYMENT_METHODS.has(input.paymentMethod)
      ? input.paymentMethod
      : 'whatsapp';

  const order: VirtualStoreOrder = {
    id: generateItemId('ord'),
    orderNumber: `LJ-${seq}`,
    customerName:
      typeof input.customerName === 'string' && input.customerName.trim()
        ? input.customerName.trim().slice(0, 100)
        : 'Cliente da Vitrine',
    customerPhone: typeof input.customerPhone === 'string' ? input.customerPhone.trim().slice(0, 30) : '',
    customerNotes: typeof input.customerNotes === 'string' ? input.customerNotes.trim().slice(0, 400) : '',
    source: input.source === 'manual' ? 'manual' : 'vitrine',
    paymentMethod,
    status,
    items: orderItems,
    itemsCount,
    totalAmount,
    createdAt: resolvedCreatedAt,
    updatedAt: nowIso
  };

  const nextOrders = [order, ...current.orders].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  base._virtualStore = {
    ...current,
    products,
    orders: nextOrders,
    nextOrderSeq: seq + 1,
    updatedAt: nowIso
  };

  return { nextConfig: base, order };
}

export function updateStoreOrderStatus(
  rawConfig: Record<string, any> | null | undefined,
  orderId: string,
  nextStatus: VirtualStoreOrderStatus,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): { nextConfig: Record<string, any>; order: VirtualStoreOrder } {
  if (!VALID_ORDER_STATUSES.has(nextStatus)) {
    throw new Error('Status de pedido inválido.');
  }
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const orders = current.orders.map((o) => ({ ...o }));
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    throw new Error('Pedido não encontrado.');
  }

  const existing = orders[idx];
  const products = current.products.map((p) => ({ ...p }));
  const productById = new Map(products.map((p) => [p.id, p]));

  // Restaura estoque ao cancelar; deduz novamente se reativar pedido cancelado
  if (existing.status !== 'cancelled' && nextStatus === 'cancelled') {
    for (const item of existing.items) {
      const prod = productById.get(item.productId);
      if (prod) {
        prod.stock += item.quantity;
        prod.updatedAt = nowIso;
      }
    }
  } else if (existing.status === 'cancelled' && nextStatus !== 'cancelled') {
    for (const item of existing.items) {
      const prod = productById.get(item.productId);
      if (prod && prod.stock < item.quantity) {
        throw new Error(`Estoque insuficiente para reativar "${item.productName}".`);
      }
    }
    for (const item of existing.items) {
      const prod = productById.get(item.productId);
      if (prod) {
        prod.stock = Math.max(0, prod.stock - item.quantity);
        prod.updatedAt = nowIso;
      }
    }
  }

  const updated: VirtualStoreOrder = {
    ...existing,
    status: nextStatus,
    updatedAt: nowIso
  };
  orders[idx] = updated;

  base._virtualStore = {
    ...current,
    products,
    orders,
    updatedAt: nowIso
  };
  return { nextConfig: base, order: updated };
}

export function deleteStoreOrder(
  rawConfig: Record<string, any> | null | undefined,
  orderId: string,
  shop?: ShopStoreContext | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const base = rawConfig && typeof rawConfig === 'object' ? { ...rawConfig } : {};
  const current = getVirtualStoreFromConfig(base, shop);
  const exists = current.orders.some((o) => o.id === orderId);
  if (!exists) {
    throw new Error('Pedido não encontrado.');
  }
  base._virtualStore = {
    ...current,
    orders: current.orders.filter((o) => o.id !== orderId),
    updatedAt: nowIso
  };
  return base;
}

const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function toBrazilDateKey(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(parsed);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const d = parts.find((p) => p.type === 'day')?.value || '';
    return `${y}-${m}-${d}`;
  } catch {
    return parsed.toISOString().slice(0, 10);
  }
}

export function toBrazilHour(isoTimestamp: string): number {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return 0;
  try {
    const hourStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      hour12: false
    }).format(parsed);
    const h = parseInt(hourStr, 10);
    return Number.isFinite(h) ? h % 24 : 0;
  } catch {
    return parsed.getUTCHours();
  }
}

export function getTodayBrazilDateKey(now: Date = new Date()): string {
  return toBrazilDateKey(now.toISOString());
}

function getWeekBoundsFromDateKey(dateKey: string): { start: string; end: string; days: string[] } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = utc.getUTCDay(); // 0=Sun, 1=Mon...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(utc);
  monday.setUTCDate(utc.getUTCDate() + diffToMonday);

  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    const cur = new Date(monday);
    cur.setUTCDate(monday.getUTCDate() + i);
    days.push(cur.toISOString().slice(0, 10));
  }
  return { start: days[0], end: days[6], days };
}

function getMonthDaysFromDateKey(dateKey: string): string[] {
  const [y, m] = dateKey.split('-').map(Number);
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prefix = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
  const days: string[] = [];
  for (let day = 1; day <= totalDays; day += 1) {
    days.push(`${prefix}-${String(day).padStart(2, '0')}`);
  }
  return days;
}

export interface StoreOrderFilterOptions {
  period?: StoreOrderDateFilter;
  date?: string | null;
  status?: VirtualStoreOrderStatus | 'all';
  search?: string | null;
  referenceDate?: string | null;
}

export function filterStoreOrders(
  orders: VirtualStoreOrder[],
  options: StoreOrderFilterOptions = {}
): VirtualStoreOrder[] {
  const period: StoreOrderDateFilter = options.period || 'month';
  const refDate =
    options.referenceDate && ISO_DATE_ONLY_REGEX.test(options.referenceDate)
      ? options.referenceDate
      : getTodayBrazilDateKey();
  const specificDate =
    options.date && ISO_DATE_ONLY_REGEX.test(options.date) ? options.date : refDate;
  const weekBounds = getWeekBoundsFromDateKey(refDate);
  const refMonthPrefix = refDate.slice(0, 7);
  const statusFilter = options.status || 'all';
  const query = (options.search || '').trim().toLowerCase();

  return orders.filter((order) => {
    const orderDay = toBrazilDateKey(order.createdAt);

    if (period === 'today' && orderDay !== refDate) return false;
    if (period === 'date' && orderDay !== specificDate) return false;
    if (period === 'week' && (orderDay < weekBounds.start || orderDay > weekBounds.end)) return false;
    if (period === 'month' && !orderDay.startsWith(refMonthPrefix)) return false;

    if (statusFilter !== 'all' && order.status !== statusFilter) return false;

    if (query) {
      const matchesMeta =
        order.orderNumber.toLowerCase().includes(query) ||
        order.customerName.toLowerCase().includes(query) ||
        order.customerPhone.toLowerCase().includes(query) ||
        order.customerNotes.toLowerCase().includes(query);
      const matchesItems = order.items.some((it) =>
        it.productName.toLowerCase().includes(query)
      );
      if (!matchesMeta && !matchesItems) return false;
    }

    return true;
  });
}

export interface StoreChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  revenue: number;
  ordersCount: number;
  itemsSold: number;
}

export interface StoreCategoryMetric {
  categoryName: string;
  revenue: number;
  unitsSold: number;
  sharePercent: number;
}

export interface StoreTopProductMetric {
  productId: string;
  productName: string;
  categoryName: string;
  unitsSold: number;
  revenue: number;
}

export interface StoreDashboardMetrics {
  period: StoreOrderDateFilter;
  referenceDate: string;
  specificDate: string;
  summary: {
    totalRevenue: number;
    paidRevenue: number;
    pendingRevenue: number;
    ordersCount: number;
    cancelledCount: number;
    itemsSold: number;
    averageTicket: number;
  };
  statusCounts: Record<VirtualStoreOrderStatus, { count: number; amount: number }>;
  revenueSeries: StoreChartPoint[];
  categoryBreakdown: StoreCategoryMetric[];
  topProducts: StoreTopProductMetric[];
}

const WEEKDAY_LABELS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

function formatShortBrDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-');
  return `${d}/${m}`;
}

export function computeStoreDashboardMetrics(
  allOrders: VirtualStoreOrder[],
  options: {
    period?: StoreOrderDateFilter;
    date?: string | null;
    referenceDate?: string | null;
  } = {}
): StoreDashboardMetrics {
  const period: StoreOrderDateFilter = options.period || 'month';
  const referenceDate =
    options.referenceDate && ISO_DATE_ONLY_REGEX.test(options.referenceDate)
      ? options.referenceDate
      : getTodayBrazilDateKey();
  const specificDate =
    options.date && ISO_DATE_ONLY_REGEX.test(options.date) ? options.date : referenceDate;

  const periodOrders = filterStoreOrders(allOrders, {
    period,
    date: specificDate,
    referenceDate,
    status: 'all'
  });

  const statusCounts: Record<VirtualStoreOrderStatus, { count: number; amount: number }> = {
    pending: { count: 0, amount: 0 },
    confirmed: { count: 0, amount: 0 },
    paid: { count: 0, amount: 0 },
    delivered: { count: 0, amount: 0 },
    cancelled: { count: 0, amount: 0 }
  };

  let totalRevenue = 0;
  let paidRevenue = 0;
  let pendingRevenue = 0;
  let ordersCount = 0;
  let cancelledCount = 0;
  let itemsSold = 0;

  const categoryMap = new Map<string, { revenue: number; unitsSold: number }>();
  const productMap = new Map<
    string,
    { productId: string; productName: string; categoryName: string; unitsSold: number; revenue: number }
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
    totalRevenue = Number((totalRevenue + order.totalAmount).toFixed(2));
    itemsSold += order.itemsCount;

    if (order.status === 'paid' || order.status === 'delivered') {
      paidRevenue = Number((paidRevenue + order.totalAmount).toFixed(2));
    } else {
      pendingRevenue = Number((pendingRevenue + order.totalAmount).toFixed(2));
    }

    for (const item of order.items) {
      const catKey = item.categoryName || 'Sem categoria';
      const prevCat = categoryMap.get(catKey) || { revenue: 0, unitsSold: 0 };
      categoryMap.set(catKey, {
        revenue: Number((prevCat.revenue + item.subtotal).toFixed(2)),
        unitsSold: prevCat.unitsSold + item.quantity
      });

      const prodKey = item.productId || item.productName;
      const prevProd = productMap.get(prodKey) || {
        productId: item.productId,
        productName: item.productName,
        categoryName: catKey,
        unitsSold: 0,
        revenue: 0
      };
      productMap.set(prodKey, {
        ...prevProd,
        unitsSold: prevProd.unitsSold + item.quantity,
        revenue: Number((prevProd.revenue + item.subtotal).toFixed(2))
      });
    }
  }

  const validOrders = periodOrders.filter((o) => o.status !== 'cancelled');
  const revenueSeries: StoreChartPoint[] = [];

  if (period === 'today' || period === 'date') {
    const targetDay = period === 'date' ? specificDate : referenceDate;
    const hourBuckets = [
      { label: '00h-08h', start: 0, end: 7 },
      { label: '08h-10h', start: 8, end: 9 },
      { label: '10h-12h', start: 10, end: 11 },
      { label: '12h-14h', start: 12, end: 13 },
      { label: '14h-16h', start: 14, end: 15 },
      { label: '16h-18h', start: 16, end: 17 },
      { label: '18h-20h', start: 18, end: 19 },
      { label: '20h-24h', start: 20, end: 23 }
    ];
    for (const bucket of hourBuckets) {
      const matches = validOrders.filter((o) => {
        const h = toBrazilHour(o.createdAt);
        return h >= bucket.start && h <= bucket.end;
      });
      revenueSeries.push({
        key: `${targetDay}_${bucket.label}`,
        label: bucket.label.split('-')[0],
        fullLabel: `${formatShortBrDate(targetDay)} · ${bucket.label}`,
        revenue: Number(matches.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: matches.length,
        itemsSold: matches.reduce((s, o) => s + o.itemsCount, 0)
      });
    }
  } else if (period === 'week') {
    const { days } = getWeekBoundsFromDateKey(referenceDate);
    days.forEach((dayKey, idx) => {
      const matches = validOrders.filter((o) => toBrazilDateKey(o.createdAt) === dayKey);
      revenueSeries.push({
        key: dayKey,
        label: WEEKDAY_LABELS[idx] || formatShortBrDate(dayKey),
        fullLabel: `${WEEKDAY_LABELS[idx]} · ${formatShortBrDate(dayKey)}`,
        revenue: Number(matches.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: matches.length,
        itemsSold: matches.reduce((s, o) => s + o.itemsCount, 0)
      });
    });
  } else if (period === 'month') {
    const days = getMonthDaysFromDateKey(referenceDate);
    days.forEach((dayKey) => {
      const matches = validOrders.filter((o) => toBrazilDateKey(o.createdAt) === dayKey);
      const dayNum = dayKey.slice(8, 10);
      revenueSeries.push({
        key: dayKey,
        label: dayNum,
        fullLabel: formatShortBrDate(dayKey),
        revenue: Number(matches.reduce((s, o) => s + o.totalAmount, 0).toFixed(2)),
        ordersCount: matches.length,
        itemsSold: matches.reduce((s, o) => s + o.itemsCount, 0)
      });
    });
  } else {
    // 'all': últimos 6 meses ou meses presentes
    const byMonth = new Map<string, { revenue: number; ordersCount: number; itemsSold: number }>();
    for (const o of validOrders) {
      const monthKey = toBrazilDateKey(o.createdAt).slice(0, 7);
      const prev = byMonth.get(monthKey) || { revenue: 0, ordersCount: 0, itemsSold: 0 };
      byMonth.set(monthKey, {
        revenue: Number((prev.revenue + o.totalAmount).toFixed(2)),
        ordersCount: prev.ordersCount + 1,
        itemsSold: prev.itemsSold + o.itemsCount
      });
    }
    const sortedMonths = Array.from(byMonth.keys()).sort();
    for (const mk of sortedMonths) {
      const [y, m] = mk.split('-');
      const data = byMonth.get(mk)!;
      revenueSeries.push({
        key: mk,
        label: `${m}/${y.slice(2)}`,
        fullLabel: `${m}/${y}`,
        revenue: data.revenue,
        ordersCount: data.ordersCount,
        itemsSold: data.itemsSold
      });
    }
  }

  const categoryBreakdown: StoreCategoryMetric[] = Array.from(categoryMap.entries())
    .map(([categoryName, stats]) => ({
      categoryName,
      revenue: stats.revenue,
      unitsSold: stats.unitsSold,
      sharePercent: totalRevenue > 0 ? Math.round((stats.revenue / totalRevenue) * 100) : 0
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const topProducts: StoreTopProductMetric[] = Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold)
    .slice(0, 6);

  return {
    period,
    referenceDate,
    specificDate,
    summary: {
      totalRevenue,
      paidRevenue,
      pendingRevenue,
      ordersCount,
      cancelledCount,
      itemsSold,
      averageTicket: ordersCount > 0 ? Number((totalRevenue / ordersCount).toFixed(2)) : 0
    },
    statusCounts,
    revenueSeries,
    categoryBreakdown,
    topProducts
  };
}

export const VIRTUAL_STORE_PUBLIC_ROLLOUT_KEY = 'virtual_store_public_rollout';
export const VIRTUAL_STORE_ENABLED_SHOPS_KEY = 'virtual_store_enabled_shops';

export function parseVirtualStoreRolloutFlag(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'enabled';
}

export function parseVirtualStoreEnabledShops(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<string>();
    for (const item of parsed) {
      const id = String(item || '').trim();
      if (id) unique.add(id);
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

export function canAccessVirtualStorePanel(input: {
  role?: string | null;
  barbershopId?: string | null;
  enabledForAll?: boolean;
  enabledShopIds?: string[] | null;
}): boolean {
  if (input.role === 'master') return true;
  if (input.role !== 'admin') return false;
  if (input.enabledForAll) return true;
  if (!input.barbershopId || !Array.isArray(input.enabledShopIds)) return false;
  return input.enabledShopIds.includes(String(input.barbershopId));
}



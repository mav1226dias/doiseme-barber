import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Search,
  Clock,
  Bike,
  Store,
  Info,
  X,
  Plus,
  Minus,
  ShoppingBag,
  Trash2,
  MapPin,
  CreditCard,
  CheckCircle2,
  MessageCircle,
  Copy,
  Check,
  UtensilsCrossed,
  ChevronLeft,
  AlertCircle,
  ChefHat,
  RefreshCw,
  Send,
  PackageCheck,
  Receipt
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DIGITAL_MENU_PAYMENT_LABELS,
  DIGITAL_MENU_STATUS_LABELS,
  buildAnotaAiWhatsappMessage,
  buildWhatsappCustomMessageUrl,
  buildWhatsappMenuOrderUrl,
  formatBRL,
  formatBrazilTimeHHMM,
  formatEstimatedDeliveryWindowLabel,
  getEffectiveMenuItemPrice,
  getPublicTrackedOrderPayload,
  isLightHex,
  type DigitalMenuAddonGroup,
  type DigitalMenuCategory,
  type DigitalMenuFulfillmentType,
  type DigitalMenuItem,
  type DigitalMenuLayout,
  type DigitalMenuOrder,
  type DigitalMenuOrderStatus,
  type DigitalMenuPaymentMethod,
  type PublicTrackedMenuOrder
} from '../../lib/digitalMenu';

interface PublicMenuResponse {
  shop: {
    id?: string;
    name: string;
    slug: string;
    whatsapp: string;
  };
  layout: DigitalMenuLayout;
  categories: DigitalMenuCategory[];
  items: DigitalMenuItem[];
}

interface CartAddonEntry {
  groupId: string;
  groupTitle: string;
  optionId: string;
  optionName: string;
  price: number;
  quantity: number;
}

interface CartEntry {
  cartKey: string;
  item: DigitalMenuItem;
  quantity: number;
  selectedAddons: CartAddonEntry[];
  notes: string;
  unitTotal: number;
}

interface StoredOrderRef {
  id: string;
  orderNumber: string;
  trackingToken: string;
  whatsappUrl: string;
  receiptText: string;
  createdAt: string;
}

const ORDER_STEP_INDEX: Record<DigitalMenuOrderStatus, number> = {
  pending: 0,
  confirmed: 1,
  preparing: 2,
  out_for_delivery: 3,
  delivered: 4,
  cancelled: -1
};

export default function DigitalMenu() {
  const { slug } = useParams<{ slug: string }>();

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<PublicMenuResponse | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);

  // Item customization modal
  const [selectedItem, setSelectedItem] = useState<DigitalMenuItem | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalNotes, setModalNotes] = useState('');
  // Map of groupId -> Map of optionId -> quantity
  const [modalAddons, setModalAddons] = useState<Record<string, Record<string, number>>>({});

  // Cart & checkout drawer
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerStep, setDrawerStep] = useState<'cart' | 'checkout' | 'success'>('cart');

  // Checkout form
  const [fulfillmentType, setFulfillmentType] = useState<DigitalMenuFulfillmentType>('delivery');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [street, setStreet] = useState('');
  const [addressNumber, setAddressNumber] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [complement, setComplement] = useState('');
  const [reference, setReference] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<DigitalMenuPaymentMethod>('pix');
  const [changeFor, setChangeFor] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Live order tracking & WhatsApp messaging state
  const [recentOrderRefs, setRecentOrderRefs] = useState<StoredOrderRef[]>([]);
  const [activeOrderRef, setActiveOrderRef] = useState<StoredOrderRef | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<PublicTrackedMenuOrder | null>(null);
  const [refreshingTracking, setRefreshingTracking] = useState(false);
  const [customWhatsappMessage, setCustomWhatsappMessage] = useState('');
  const [copiedOrderText, setCopiedOrderText] = useState(false);
  const [whatsappConfirmModalOpen, setWhatsappConfirmModalOpen] = useState(false);

  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  const storageKey = slug ? `dm_recent_orders_${slug.toLowerCase()}` : '';

  const persistRecentRefs = useCallback(
    (refs: StoredOrderRef[]) => {
      setRecentOrderRefs(refs);
      if (!storageKey) return;
      try {
        localStorage.setItem(storageKey, JSON.stringify(refs.slice(0, 5)));
      } catch {
        // Ignore storage quota errors
      }
    },
    [storageKey]
  );

  // Load saved recent orders for this store (last 24h)
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const valid: StoredOrderRef[] = parsed
        .filter(
          (r: any) =>
            r &&
            typeof r.orderNumber === 'string' &&
            typeof r.trackingToken === 'string' &&
            r.trackingToken.length >= 8 &&
            (!r.createdAt || Date.parse(r.createdAt) >= cutoff)
        )
        .slice(0, 5);
      if (valid.length > 0) {
        setRecentOrderRefs(valid);
        setActiveOrderRef(valid[0]);
      }
    } catch {
      // Ignore malformed storage
    }
  }, [storageKey]);

  const fetchTrackedOrder = useCallback(
    async (refToFetch: StoredOrderRef | null, silent = true) => {
      if (!slug || !refToFetch || !refToFetch.trackingToken) return;
      if (!silent) setRefreshingTracking(true);
      try {
        const res = await fetch(
          `/api/public/shop/${encodeURIComponent(slug)}/menu/orders/${encodeURIComponent(refToFetch.orderNumber)}?token=${encodeURIComponent(refToFetch.trackingToken)}`
        );
        if (!res.ok) {
          if (!silent) toast.error('Não foi possível atualizar o status do pedido.');
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (json?.order) {
          setTrackedOrder(json.order as PublicTrackedMenuOrder);
          if (!silent) toast.success('Status do pedido atualizado!');
        }
      } catch {
        if (!silent) toast.error('Erro de conexão ao atualizar pedido.');
      } finally {
        if (!silent) setRefreshingTracking(false);
      }
    },
    [slug]
  );

  // Initial fetch & automatic live polling every 12s while order is active
  useEffect(() => {
    if (!activeOrderRef) return;
    fetchTrackedOrder(activeOrderRef, true);

    const status = trackedOrder?.status;
    if (status === 'delivered' || status === 'cancelled') {
      return;
    }

    const timer = window.setInterval(() => {
      fetchTrackedOrder(activeOrderRef, true);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [activeOrderRef, trackedOrder?.status, fetchTrackedOrder]);

  // Allow closing WhatsApp confirmation pop-up with Escape
  useEffect(() => {
    if (!whatsappConfirmModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setWhatsappConfirmModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsappConfirmModalOpen]);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    fetch(`/api/public/shop/${encodeURIComponent(slug)}/menu`)
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || 'Cardápio indisponível no momento.');
        }
        return json as PublicMenuResponse;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);
        if (!payload.layout.acceptsDelivery && payload.layout.acceptsPickup) {
          setFulfillmentType('pickup');
        } else {
          setFulfillmentType('delivery');
        }
        if (payload.layout.acceptedPayments.length > 0) {
          setPaymentMethod(payload.layout.acceptedPayments[0]);
        }
        document.title = `${payload.layout.menuName || payload.shop.name} — Cardápio Digital`;
      })
      .catch((err: any) => {
        if (!active) return;
        setErrorMsg(err?.message || 'Não foi possível carregar o cardápio.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  const layout = data?.layout;
  const primaryColor = layout?.primaryColor || '#EA1D2C';
  const bgColor = layout?.backgroundColor || '#F8FAFC';
  const surfaceColor = layout?.surfaceColor || '#FFFFFF';
  const textColor = layout?.textColor || '#111827';
  const isBgLight = isLightHex(bgColor);
  const isSurfaceLight = isLightHex(surfaceColor);
  const primaryBtnText = isLightHex(primaryColor) ? '#111827' : '#FFFFFF';
  const borderColor = isSurfaceLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.12)';
  const subtleTextColor = isSurfaceLight ? 'rgba(17, 24, 39, 0.62)' : 'rgba(255, 255, 255, 0.66)';

  const filteredItems = useMemo(() => {
    const all = data?.items || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q)
    );
  }, [data?.items, searchQuery]);

  const featuredItems = useMemo(() => {
    if (searchQuery.trim()) return [];
    return (data?.items || []).filter((it) => it.featured && it.available);
  }, [data?.items, searchQuery]);

  const categorizedSections = useMemo(() => {
    const categories = data?.categories || [];
    const sections: Array<{ id: string; name: string; description: string; items: DigitalMenuItem[] }> = [];

    for (const cat of categories) {
      const catItems = filteredItems.filter((it) => it.categoryId === cat.id);
      if (catItems.length > 0) {
        sections.push({
          id: cat.id,
          name: cat.name,
          description: cat.description,
          items: catItems
        });
      }
    }

    const uncategorized = filteredItems.filter(
      (it) => !it.categoryId || !categories.some((c) => c.id === it.categoryId)
    );
    if (uncategorized.length > 0) {
      sections.push({
        id: 'outros',
        name: sections.length > 0 ? 'Mais opções' : 'Cardápio',
        description: '',
        items: uncategorized
      });
    }

    return sections;
  }, [data?.categories, filteredItems]);

  const cartItemCountByItemId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const entry of cart) {
      counts[entry.item.id] = (counts[entry.item.id] || 0) + entry.quantity;
    }
    return counts;
  }, [cart]);

  const cartTotals = useMemo(() => {
    const itemsCount = cart.reduce((s, e) => s + e.quantity, 0);
    const subtotal = Number(cart.reduce((s, e) => s + e.unitTotal * e.quantity, 0).toFixed(2));
    let deliveryFee = 0;
    let remainingForFreeDelivery = 0;
    if (layout && fulfillmentType === 'delivery') {
      const freeThreshold = layout.freeDeliveryAbove;
      if (freeThreshold !== null && freeThreshold > 0) {
        if (subtotal >= freeThreshold) {
          deliveryFee = 0;
        } else {
          deliveryFee = layout.deliveryFee;
          remainingForFreeDelivery = Number((freeThreshold - subtotal).toFixed(2));
        }
      } else {
        deliveryFee = layout.deliveryFee;
      }
    }
    const total = Number((subtotal + deliveryFee).toFixed(2));
    const minOrderMissing =
      layout && fulfillmentType === 'delivery' && layout.minOrderValue > 0 && subtotal < layout.minOrderValue
        ? Number((layout.minOrderValue - subtotal).toFixed(2))
        : 0;
    return { itemsCount, subtotal, deliveryFee, total, remainingForFreeDelivery, minOrderMissing };
  }, [cart, layout, fulfillmentType]);

  // Open item customization modal
  const openItemModal = (item: DigitalMenuItem) => {
    if (!item.available) {
      toast.info('Este item está temporariamente indisponível.');
      return;
    }
    setSelectedItem(item);
    setModalQty(1);
    setModalNotes('');
    setModalAddons({});
  };

  const getGroupChosenCount = (groupId: string): number => {
    const map: Record<string, number> = modalAddons[groupId] || {};
    return Object.values(map).reduce<number>((s, q) => s + Number(q || 0), 0);
  };

  const handleRadioSelect = (group: DigitalMenuAddonGroup, optionId: string) => {
    setModalAddons((prev) => {
      const current = prev[group.id] || {};
      if (current[optionId] && !group.required) {
        const next = { ...prev };
        delete next[group.id];
        return next;
      }
      return {
        ...prev,
        [group.id]: { [optionId]: 1 }
      };
    });
  };

  const handleMultiAdjust = (group: DigitalMenuAddonGroup, optionId: string, delta: number) => {
    setModalAddons((prev) => {
      const currentGroup: Record<string, number> = { ...(prev[group.id] || {}) };
      const currentTotal = Object.values(currentGroup).reduce<number>((s, q) => s + Number(q || 0), 0);
      const currentOptQty = Number(currentGroup[optionId] || 0);
      const nextOptQty = currentOptQty + delta;

      if (nextOptQty < 0) return prev;
      if (delta > 0 && currentTotal + delta > group.maxSelect) {
        toast.info(`Você pode escolher no máximo ${group.maxSelect} opção(ões) em "${group.title}".`);
        return prev;
      }

      if (nextOptQty === 0) {
        delete currentGroup[optionId];
      } else {
        currentGroup[optionId] = nextOptQty;
      }
      return {
        ...prev,
        [group.id]: currentGroup
      };
    });
  };

  const modalValidation = useMemo(() => {
    if (!selectedItem) return { valid: false, missingGroups: [] as string[], unitTotal: 0 };
    const missingGroups: string[] = [];
    let addonsSum = 0;

    for (const grp of selectedItem.addonGroups) {
      const chosenMap = modalAddons[grp.id] || {};
      let chosenCount = 0;
      for (const opt of grp.options) {
        const q = chosenMap[opt.id] || 0;
        if (q > 0) {
          chosenCount += q;
          addonsSum += opt.price * q;
        }
      }
      if (grp.required && chosenCount < grp.minSelect) {
        missingGroups.push(grp.title);
      }
    }

    const basePrice = getEffectiveMenuItemPrice(selectedItem);
    const unitTotal = Number((basePrice + addonsSum).toFixed(2));
    return { valid: missingGroups.length === 0, missingGroups, unitTotal };
  }, [selectedItem, modalAddons]);

  const handleAddConfiguredToCart = () => {
    if (!selectedItem) return;
    if (!modalValidation.valid) {
      toast.error(`Selecione as opções obrigatórias: ${modalValidation.missingGroups.join(', ')}`);
      return;
    }

    const selectedAddons: CartAddonEntry[] = [];
    for (const grp of selectedItem.addonGroups) {
      const chosenMap = modalAddons[grp.id] || {};
      for (const opt of grp.options) {
        const q = chosenMap[opt.id] || 0;
        if (q > 0) {
          selectedAddons.push({
            groupId: grp.id,
            groupTitle: grp.title,
            optionId: opt.id,
            optionName: opt.name,
            price: opt.price,
            quantity: q
          });
        }
      }
    }

    const cleanNotes = modalNotes.trim();
    const signature = JSON.stringify({
      id: selectedItem.id,
      addons: selectedAddons.map((a) => `${a.groupId}:${a.optionId}:${a.quantity}`),
      notes: cleanNotes
    });

    setCart((prev) => {
      const existingIdx = prev.findIndex((e) => e.cartKey === signature);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + modalQty
        };
        return next;
      }
      return [
        ...prev,
        {
          cartKey: signature,
          item: selectedItem,
          quantity: modalQty,
          selectedAddons,
          notes: cleanNotes,
          unitTotal: modalValidation.unitTotal
        }
      ];
    });

    toast.success(`${selectedItem.name} adicionado à sacola!`);
    setSelectedItem(null);
  };

  const adjustCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry) =>
          entry.cartKey === cartKey ? { ...entry, quantity: entry.quantity + delta } : entry
        )
        .filter((entry) => entry.quantity > 0)
    );
  };

  const scrollToCategory = (catId: string) => {
    setActiveCategoryId(catId);
    if (catId === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = sectionRefs.current[catId];
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 122;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  };

  const handleCopyPixKey = async () => {
    if (!layout?.pixKey) return;
    try {
      await navigator.clipboard.writeText(layout.pixKey);
      setCopiedPix(true);
      toast.success('Chave PIX copiada!');
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      toast.error('Não foi possível copiar a chave PIX.');
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !data || !layout) return;

    if (!layout.isOpen) {
      toast.error('O estabelecimento está fechado para novos pedidos no momento.');
      return;
    }
    if (cart.length === 0) {
      toast.error('Sua sacola está vazia.');
      return;
    }
    if (cartTotals.minOrderMissing > 0) {
      toast.error(`O pedido mínimo para entrega é ${formatBRL(layout.minOrderValue)}.`);
      return;
    }
    if (customerName.trim().length < 2) {
      toast.error('Informe seu nome para identificar o pedido.');
      return;
    }
    if (customerPhone.replace(/\D/g, '').length < 8) {
      toast.error('Informe seu WhatsApp com DDD.');
      return;
    }
    if (fulfillmentType === 'delivery' && (!street.trim() || !neighborhood.trim())) {
      toast.error('Informe a rua e o bairro para entrega.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/shop/${encodeURIComponent(slug)}/menu/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          fulfillmentType,
          deliveryAddress:
            fulfillmentType === 'delivery'
              ? {
                  street: street.trim(),
                  number: addressNumber.trim(),
                  neighborhood: neighborhood.trim(),
                  complement: complement.trim(),
                  reference: reference.trim()
                }
              : null,
          paymentMethod,
          changeFor: paymentMethod === 'dinheiro' && changeFor.trim() ? Number(changeFor.replace(',', '.')) : null,
          notes: orderNotes.trim(),
          items: cart.map((entry) => ({
            itemId: entry.item.id,
            quantity: entry.quantity,
            selectedAddons: entry.selectedAddons.map((a) => ({
              groupId: a.groupId,
              optionId: a.optionId,
              quantity: a.quantity
            })),
            notes: entry.notes
          }))
        })
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível finalizar o pedido.');
        return;
      }

      const order: DigitalMenuOrder = json.order;
      const whatsappTarget = data.shop.whatsapp || layout.whatsappNumber || '';
      const menuTitle = layout.menuName || data.shop.name;
      const whatsappUrl = buildWhatsappMenuOrderUrl(order, menuTitle, whatsappTarget);
      const receiptText = buildAnotaAiWhatsappMessage(order, menuTitle);

      const newRef: StoredOrderRef = {
        id: order.id,
        orderNumber: order.orderNumber,
        trackingToken: order.trackingToken || '',
        whatsappUrl,
        receiptText,
        createdAt: order.createdAt
      };
      const updatedRefs = [
        newRef,
        ...recentOrderRefs.filter((r) => r.orderNumber !== newRef.orderNumber)
      ].slice(0, 5);
      persistRecentRefs(updatedRefs);
      setActiveOrderRef(newRef);
      setTrackedOrder(getPublicTrackedOrderPayload(order));
      setCustomWhatsappMessage('');
      setCart([]);
      setDrawerStep('success');
      setWhatsappConfirmModalOpen(true);
      toast.success(`Pedido #${order.orderNumber} registrado! Confirme agora pelo WhatsApp.`);
    } catch {
      toast.error('Erro de conexão ao enviar o pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenTrackingDrawer = (refItem?: StoredOrderRef) => {
    const target = refItem || activeOrderRef || recentOrderRefs[0] || null;
    if (!target) return;
    setActiveOrderRef(target);
    setDrawerStep('success');
    setDrawerOpen(true);
    fetchTrackedOrder(target, true);
  };

  const handleCopyOrderSummary = async () => {
    const text = activeOrderRef?.receiptText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOrderText(true);
      toast.success('Resumo do pedido copiado!');
      setTimeout(() => setCopiedOrderText(false), 2000);
    } catch {
      toast.error('Não foi possível copiar o resumo.');
    }
  };

  const getCustomWhatsappLink = (customText?: string): string => {
    const whatsappTarget = data?.shop.whatsapp || layout?.whatsappNumber || '';
    const orderTag = trackedOrder?.orderNumber || activeOrderRef?.orderNumber || '';
    const body = (customText ?? customWhatsappMessage).trim();
    const fullMessage = body
      ? orderTag
        ? `Olá! Sobre o pedido #${orderTag}: ${body}`
        : body
      : orderTag
        ? `Olá! Gostaria de falar sobre o meu pedido #${orderTag}.`
        : 'Olá! Gostaria de falar sobre um pedido no cardápio.';
    return buildWhatsappCustomMessageUrl(whatsappTarget, fullMessage);
  };

  const getStatusDisplayLabel = (status: DigitalMenuOrderStatus, fulfillment: DigitalMenuFulfillmentType) => {
    if (status === 'out_for_delivery' && fulfillment === 'pickup') {
      return 'Pronto para retirada';
    }
    if (status === 'delivered' && fulfillment === 'pickup') {
      return 'Pedido retirado';
    }
    return DIGITAL_MENU_STATUS_LABELS[status] || status;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-gray-500 text-sm">
        Carregando cardápio...
      </div>
    );
  }

  if (errorMsg || !data || !layout) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <UtensilsCrossed className="w-8 h-8 text-gray-400 mx-auto" />
          <h1 className="text-lg font-bold text-gray-900">Cardápio indisponível</h1>
          <p className="text-sm text-gray-500">{errorMsg || 'Este cardápio não está ativo no momento.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen pb-28 transition-colors"
      style={{ backgroundColor: bgColor, color: textColor }}
    >
      {/* Store Banner + Header */}
      <header style={{ backgroundColor: surfaceColor, borderBottom: `1px solid ${borderColor}` }}>
        <div className="max-w-4xl mx-auto">
          <div className="relative w-full aspect-[16/6] sm:aspect-[16/5] overflow-hidden sm:rounded-b-2xl bg-zinc-900">
            {layout.bannerUrl ? (
              <img
                src={layout.bannerUrl}
                alt={layout.menuName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div
                className="w-full h-full"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, #18181B 100%)`
                }}
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
            <div className="absolute top-3 right-3 flex items-center gap-2">
              {recentOrderRefs.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleOpenTrackingDrawer()}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold shadow-md transition-opacity hover:opacity-95 whitespace-nowrap"
                  style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>Acompanhar pedido</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInfoModalOpen(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/65 backdrop-blur-sm text-white text-xs font-semibold hover:bg-black/80 transition-colors whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Informações</span>
              </button>
            </div>
          </div>

          <div className="px-4 sm:px-6 pb-5">
            <div className="flex items-end gap-3.5 -mt-8 sm:-mt-10 relative z-10">
              <div
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 shadow-md flex items-center justify-center"
                style={{
                  backgroundColor: surfaceColor,
                  border: `3px solid ${surfaceColor}`
                }}
              >
                {layout.logoUrl ? (
                  <img
                    src={layout.logoUrl}
                    alt={layout.menuName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center font-bold text-xl"
                    style={{ backgroundColor: `${primaryColor}18`, color: primaryColor }}
                  >
                    {(layout.menuName || data.shop.name).slice(0, 1).toUpperCase()}
                  </div>
                )}
              </div>

              <div className="min-w-0 pb-0.5 pt-8 sm:pt-10">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight truncate">
                  {layout.menuName || data.shop.name}
                </h1>
              </div>
            </div>

            {layout.description && (
              <p className="text-xs sm:text-sm mt-2.5 leading-relaxed max-w-2xl" style={{ color: subtleTextColor }}>
                {layout.description}
              </p>
            )}

            {/* Key Store Metadata Strip (unboxed clean text with · separators) */}
            <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium tabular-nums">
              <span
                className={
                  layout.isOpen
                    ? 'text-emerald-600 font-bold'
                    : 'text-red-600 font-bold'
                }
              >
                {layout.isOpen ? 'Aberto agora' : 'Fechado no momento'}
              </span>
              <span style={{ color: subtleTextColor }} aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1" style={{ color: subtleTextColor }}>
                <Clock className="w-3.5 h-3.5 shrink-0" />
                {layout.estimatedDeliveryTime}
              </span>
              {layout.acceptsDelivery && (
                <>
                  <span style={{ color: subtleTextColor }} aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1" style={{ color: subtleTextColor }}>
                    <Bike className="w-3.5 h-3.5 shrink-0" />
                    {layout.deliveryFee > 0 ? `Entrega ${formatBRL(layout.deliveryFee)}` : 'Entrega grátis'}
                    {layout.freeDeliveryAbove && layout.freeDeliveryAbove > 0
                      ? ` (grátis acima de ${formatBRL(layout.freeDeliveryAbove)})`
                      : ''}
                  </span>
                </>
              )}
              {layout.minOrderValue > 0 && layout.acceptsDelivery && (
                <>
                  <span style={{ color: subtleTextColor }} aria-hidden="true">·</span>
                  <span style={{ color: subtleTextColor }}>
                    Pedido mín. {formatBRL(layout.minOrderValue)}
                  </span>
                </>
              )}
            </div>

            {!layout.isOpen && (
              <div className="mt-3 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-600 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  Estamos fechados no momento ({layout.openingHoursText}). Você pode navegar pelo cardápio normalmente.
                </span>
              </div>
            )}

            {/* Active Customer Order Quick Tracking Strip */}
            {trackedOrder && activeOrderRef && trackedOrder.status !== 'cancelled' && (
              <div
                className="mt-3.5 p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                style={{
                  backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${borderColor}`
                }}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold tabular-nums">
                    <span>Pedido #{trackedOrder.orderNumber}</span>
                    <span style={{ color: subtleTextColor }} aria-hidden="true">·</span>
                    <span style={{ color: primaryColor }}>
                      {getStatusDisplayLabel(trackedOrder.status, trackedOrder.fulfillmentType)}
                    </span>
                  </div>
                  <div className="text-xs tabular-nums" style={{ color: subtleTextColor }}>
                    {trackedOrder.status === 'delivered'
                      ? `${trackedOrder.fulfillmentType === 'delivery' ? 'Entregue' : 'Retirado'} às ${formatBrazilTimeHHMM(trackedOrder.statusHistory.delivered || trackedOrder.updatedAt)}`
                      : `Previsão de ${trackedOrder.fulfillmentType === 'delivery' ? 'entrega' : 'retirada'}: ${formatEstimatedDeliveryWindowLabel(trackedOrder)} (${trackedOrder.estimatedDeliveryTime})`}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={getCustomWhatsappLink()}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleOpenTrackingDrawer(activeOrderRef)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-opacity hover:opacity-90"
                    style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                  >
                    Acompanhar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Sticky Search & Category Tabs */}
      <div
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          backgroundColor: isBgLight ? 'rgba(248, 250, 252, 0.94)' : 'rgba(15, 15, 17, 0.92)',
          borderBottom: `1px solid ${borderColor}`
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-2.5 space-y-2.5">
          <div className="relative">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: subtleTextColor }}
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar lanches, combos, bebidas..."
              className="w-full min-h-[40px] pl-10 pr-4 rounded-xl text-sm outline-none transition-colors"
              style={{
                backgroundColor: surfaceColor,
                border: `1px solid ${borderColor}`,
                color: textColor
              }}
            />
          </div>

          {categorizedSections.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => scrollToCategory('all')}
                className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                style={
                  activeCategoryId === 'all'
                    ? { backgroundColor: primaryColor, color: primaryBtnText }
                    : { backgroundColor: surfaceColor, color: textColor, border: `1px solid ${borderColor}` }
                }
              >
                Todos
              </button>
              {categorizedSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToCategory(sec.id)}
                  className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                  style={
                    activeCategoryId === sec.id
                      ? { backgroundColor: primaryColor, color: primaryBtnText }
                      : { backgroundColor: surfaceColor, color: textColor, border: `1px solid ${borderColor}` }
                  }
                >
                  {sec.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Menu Body */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-5 space-y-8">
        {/* Destaques Row */}
        {featuredItems.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base sm:text-lg font-bold tracking-tight">Destaques</h2>
            <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
              {featuredItems.map((item) => {
                const effectivePrice = getEffectiveMenuItemPrice(item);
                const hasPromo = item.promoPrice !== null && item.promoPrice < item.price;
                const inCartQty = cartItemCountByItemId[item.id] || 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openItemModal(item)}
                    className="w-52 sm:w-56 shrink-0 snap-start rounded-2xl overflow-hidden text-left transition-transform active:scale-[0.99] flex flex-col"
                    style={{
                      backgroundColor: surfaceColor,
                      border: `1px solid ${borderColor}`
                    }}
                  >
                    <div className="relative aspect-[4/3] w-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-400">
                          <UtensilsCrossed className="w-7 h-7" />
                        </div>
                      )}
                      {inCartQty > 0 && (
                        <span
                          className="absolute top-2 right-2 w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shadow tabular-nums"
                          style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                        >
                          {inCartQty}
                        </span>
                      )}
                    </div>
                    <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold leading-snug line-clamp-2">{item.name}</div>
                        {item.serves && (
                          <div className="text-[11px] mt-0.5" style={{ color: subtleTextColor }}>
                            {item.serves}
                          </div>
                        )}
                      </div>
                      <div className="flex items-baseline gap-1.5 tabular-nums">
                        <span className="text-sm font-bold" style={{ color: primaryColor }}>
                          {formatBRL(effectivePrice)}
                        </span>
                        {hasPromo && (
                          <span className="text-xs line-through" style={{ color: subtleTextColor }}>
                            {formatBRL(item.price)}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Categorized Menu Sections (Anota AI horizontal item cards) */}
        {categorizedSections.length === 0 ? (
          <div
            className="rounded-2xl p-10 text-center space-y-2"
            style={{ backgroundColor: surfaceColor, border: `1px solid ${borderColor}` }}
          >
            <UtensilsCrossed className="w-8 h-8 mx-auto opacity-40" />
            <div className="text-sm font-bold">Nenhum item encontrado</div>
            <p className="text-xs" style={{ color: subtleTextColor }}>
              {searchQuery
                ? 'Tente buscar por outro termo ou limpe o filtro.'
                : 'O estabelecimento ainda está montando o cardápio.'}
            </p>
          </div>
        ) : (
          categorizedSections.map((section) => (
            <section
              key={section.id}
              ref={(el) => {
                sectionRefs.current[section.id] = el;
              }}
              className="space-y-3 scroll-mt-32"
            >
              <div>
                <h2 className="text-base sm:text-lg font-bold tracking-tight">{section.name}</h2>
                {section.description && (
                  <p className="text-xs mt-0.5" style={{ color: subtleTextColor }}>
                    {section.description}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {section.items.map((item) => {
                  const effectivePrice = getEffectiveMenuItemPrice(item);
                  const hasPromo = item.promoPrice !== null && item.promoPrice < item.price;
                  const inCartQty = cartItemCountByItemId[item.id] || 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openItemModal(item)}
                      disabled={!item.available}
                      className={`w-full rounded-2xl p-3.5 text-left flex items-stretch justify-between gap-3 transition-colors ${
                        item.available ? 'hover:opacity-95 active:scale-[0.995]' : 'opacity-55 cursor-not-allowed'
                      }`}
                      style={{
                        backgroundColor: surfaceColor,
                        border: `1px solid ${borderColor}`
                      }}
                    >
                      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold leading-snug line-clamp-2">{item.name}</h3>
                          </div>
                          {item.description && (
                            <p
                              className="text-xs leading-relaxed line-clamp-2"
                              style={{ color: subtleTextColor }}
                            >
                              {item.description}
                            </p>
                          )}
                          {item.serves && (
                            <p className="text-[11px] font-medium" style={{ color: subtleTextColor }}>
                              {item.serves}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-baseline gap-2 pt-1 tabular-nums">
                          {item.available ? (
                            <>
                              <span className="text-sm font-bold" style={{ color: hasPromo ? '#15803D' : textColor }}>
                                {formatBRL(effectivePrice)}
                              </span>
                              {hasPromo && (
                                <span className="text-xs line-through" style={{ color: subtleTextColor }}>
                                  {formatBRL(item.price)}
                                </span>
                              )}
                              {item.addonGroups.length > 0 && (
                                <span className="text-[11px]" style={{ color: subtleTextColor }}>
                                  · Personalizável
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-xs font-semibold text-red-600">Indisponível</span>
                          )}
                        </div>
                      </div>

                      <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden shrink-0 bg-zinc-200 dark:bg-zinc-800 self-center">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-400">
                            <UtensilsCrossed className="w-6 h-6" />
                          </div>
                        )}
                        {inCartQty > 0 && (
                          <span
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shadow tabular-nums"
                            style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                          >
                            {inCartQty}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>

      {/* Compact Floating Bottom Cart Bar (<= 15% mobile viewport cap) */}
      {cartTotals.itemsCount > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-40 p-3 pointer-events-none">
          <div className="max-w-4xl mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => {
                setDrawerStep('cart');
                setDrawerOpen(true);
              }}
              className="w-full h-14 px-4 sm:px-5 rounded-2xl shadow-xl flex items-center justify-between gap-3 font-bold transition-transform active:scale-[0.99]"
              style={{ backgroundColor: primaryColor, color: primaryBtnText }}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-black/15 flex items-center justify-center text-xs font-extrabold tabular-nums">
                  {cartTotals.itemsCount}
                </span>
                <span className="text-sm">Ver sacola</span>
              </div>
              <span className="text-sm sm:text-base font-extrabold tabular-nums">
                {formatBRL(cartTotals.subtotal)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Store Information Modal */}
      {infoModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInfoModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
            style={{ backgroundColor: surfaceColor, color: textColor, border: `1px solid ${borderColor}` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-bold">Informações do estabelecimento</h2>
              <button
                type="button"
                onClick={() => setInfoModalOpen(false)}
                aria-label="Fechar informações"
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="space-y-0.5">
                <div className="font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
                  <span>Horário de funcionamento</span>
                </div>
                <p style={{ color: subtleTextColor }}>{layout.openingHoursText}</p>
              </div>

              {layout.address && (
                <div className="space-y-0.5">
                  <div className="font-bold flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
                    <span>Endereço</span>
                  </div>
                  <p style={{ color: subtleTextColor }}>{layout.address}</p>
                </div>
              )}

              <div className="space-y-0.5">
                <div className="font-bold flex items-center gap-1.5">
                  <Bike className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
                  <span>Entrega e retirada</span>
                </div>
                <p style={{ color: subtleTextColor }} className="tabular-nums">
                  {layout.acceptsDelivery
                    ? `Delivery (${layout.estimatedDeliveryTime}) · Taxa: ${
                        layout.deliveryFee > 0 ? formatBRL(layout.deliveryFee) : 'Grátis'
                      }`
                    : 'Apenas retirada no balcão'}
                  {layout.acceptsDelivery && layout.acceptsPickup ? ' · Aceita retirada no balcão' : ''}
                </p>
                {layout.freeDeliveryAbove && layout.freeDeliveryAbove > 0 && layout.acceptsDelivery && (
                  <p className="text-emerald-600 font-semibold tabular-nums">
                    Entrega grátis em pedidos acima de {formatBRL(layout.freeDeliveryAbove)}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
                  <span>Formas de pagamento</span>
                </div>
                <p style={{ color: subtleTextColor }}>
                  {layout.acceptedPayments.map((p) => DIGITAL_MENU_PAYMENT_LABELS[p]).join(' · ')}
                </p>
              </div>

              {layout.pixKey && (
                <div
                  className="p-3 rounded-xl flex items-center justify-between gap-2"
                  style={{ border: `1px solid ${borderColor}` }}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                      Chave PIX
                    </div>
                    <div className="text-xs font-mono truncate">{layout.pixKey}</div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPixKey}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    style={{ backgroundColor: `${primaryColor}16`, color: primaryColor }}
                  >
                    {copiedPix ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedPix ? 'Copiada' : 'Copiar'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Item Customization Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[92vh] rounded-t-3xl sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl"
            style={{ backgroundColor: surfaceColor, color: textColor }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Scrollable Body */}
            <div className="overflow-y-auto flex-1">
              <div className="relative">
                {selectedItem.imageUrl ? (
                  <div className="aspect-[16/9] w-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <img
                      src={selectedItem.imageUrl}
                      alt={selectedItem.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="h-12" />
                )}
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  aria-label="Fechar item"
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/80 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-5">
                <div className="space-y-1.5">
                  <h2 className="text-lg sm:text-xl font-bold leading-snug">{selectedItem.name}</h2>
                  {selectedItem.description && (
                    <p className="text-xs sm:text-sm leading-relaxed" style={{ color: subtleTextColor }}>
                      {selectedItem.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-baseline gap-2 pt-1 tabular-nums">
                    <span className="text-base font-bold" style={{ color: primaryColor }}>
                      {formatBRL(getEffectiveMenuItemPrice(selectedItem))}
                    </span>
                    {selectedItem.promoPrice !== null && selectedItem.promoPrice < selectedItem.price && (
                      <span className="text-xs line-through" style={{ color: subtleTextColor }}>
                        {formatBRL(selectedItem.price)}
                      </span>
                    )}
                    {selectedItem.serves && (
                      <span className="text-xs" style={{ color: subtleTextColor }}>
                        · {selectedItem.serves}
                      </span>
                    )}
                  </div>
                </div>

                {/* Addon Groups */}
                {selectedItem.addonGroups.map((group) => {
                  const chosenCount = getGroupChosenCount(group.id);
                  const isSingle = group.maxSelect === 1;
                  const satisfied = !group.required || chosenCount >= group.minSelect;

                  return (
                    <div
                      key={group.id}
                      className="rounded-xl overflow-hidden"
                      style={{ border: `1px solid ${borderColor}` }}
                    >
                      <div
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.04)',
                          borderBottom: `1px solid ${borderColor}`
                        }}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold">{group.title}</div>
                          <div className="text-[11px] tabular-nums" style={{ color: subtleTextColor }}>
                            {group.required
                              ? `Obrigatório · Escolha ${group.minSelect === group.maxSelect ? group.minSelect : `de ${group.minSelect} até ${group.maxSelect}`}`
                              : `Opcional · Até ${group.maxSelect}`}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold tabular-nums shrink-0 ${
                            satisfied ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          {chosenCount}/{group.maxSelect}
                        </span>
                      </div>

                      <div className="divide-y" style={{ borderColor }}>
                        {group.options.map((opt) => {
                          const optQty = (modalAddons[group.id] || {})[opt.id] || 0;
                          if (isSingle) {
                            const selected = optQty > 0;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleRadioSelect(group, opt.id)}
                                className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors"
                                style={{ borderColor }}
                              >
                                <div className="min-w-0">
                                  <div className="text-sm font-medium">{opt.name}</div>
                                  {opt.price > 0 && (
                                    <div className="text-xs font-semibold tabular-nums" style={{ color: primaryColor }}>
                                      + {formatBRL(opt.price)}
                                    </div>
                                  )}
                                </div>
                                <span
                                  className="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0"
                                  style={{
                                    borderColor: selected ? primaryColor : subtleTextColor
                                  }}
                                >
                                  {selected && (
                                    <span
                                      className="w-2.5 h-2.5 rounded-full"
                                      style={{ backgroundColor: primaryColor }}
                                    />
                                  )}
                                </span>
                              </button>
                            );
                          }

                          return (
                            <div
                              key={opt.id}
                              className="px-3.5 py-3 flex items-center justify-between gap-3"
                              style={{ borderColor }}
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-medium">{opt.name}</div>
                                {opt.price > 0 && (
                                  <div className="text-xs font-semibold tabular-nums" style={{ color: primaryColor }}>
                                    + {formatBRL(opt.price)}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {optQty > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleMultiAdjust(group, opt.id, -1)}
                                      aria-label={`Remover ${opt.name}`}
                                      className="w-8 h-8 rounded-lg flex items-center justify-center"
                                      style={{ border: `1px solid ${borderColor}` }}
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="w-5 text-center text-sm font-bold tabular-nums">
                                      {optQty}
                                    </span>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleMultiAdjust(group, opt.id, 1)}
                                  aria-label={`Adicionar ${opt.name}`}
                                  className="w-8 h-8 rounded-lg flex items-center justify-center font-bold"
                                  style={{ backgroundColor: `${primaryColor}18`, color: primaryColor }}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {/* Item Observation */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold">Alguma observação?</label>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={modalNotes}
                    onChange={(e) => setModalNotes(e.target.value)}
                    placeholder="Ex: tirar cebola, molho à parte, bem passado..."
                    className="w-full rounded-xl p-3 text-sm outline-none resize-none"
                    style={{
                      backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                      border: `1px solid ${borderColor}`,
                      color: textColor
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Modal Sticky Footer */}
            <div
              className="p-4 flex items-center gap-3 shrink-0"
              style={{ borderTop: `1px solid ${borderColor}`, backgroundColor: surfaceColor }}
            >
              <div
                className="flex items-center rounded-xl overflow-hidden shrink-0"
                style={{ border: `1px solid ${borderColor}` }}
              >
                <button
                  type="button"
                  onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                  aria-label="Diminuir quantidade"
                  className="w-10 h-11 flex items-center justify-center hover:opacity-75"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center text-sm font-bold tabular-nums">{modalQty}</span>
                <button
                  type="button"
                  onClick={() => setModalQty((q) => Math.min(50, q + 1))}
                  aria-label="Aumentar quantidade"
                  className="w-10 h-11 flex items-center justify-center hover:opacity-75"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleAddConfiguredToCart}
                disabled={!modalValidation.valid}
                className="flex-1 h-11 px-4 rounded-xl text-sm font-bold flex items-center justify-between gap-2 disabled:opacity-45 transition-opacity tabular-nums"
                style={{ backgroundColor: primaryColor, color: primaryBtnText }}
              >
                <span>Adicionar</span>
                <span>{formatBRL(modalValidation.unitTotal * modalQty)}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart & Checkout Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-md h-full flex flex-col shadow-2xl"
            style={{ backgroundColor: surfaceColor, color: textColor }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div
              className="px-5 py-4 flex items-center justify-between gap-3 shrink-0"
              style={{ borderBottom: `1px solid ${borderColor}` }}
            >
              <div className="flex items-center gap-2">
                {drawerStep === 'checkout' && (
                  <button
                    type="button"
                    onClick={() => setDrawerStep('cart')}
                    aria-label="Voltar para a sacola"
                    className="p-1 rounded-lg hover:opacity-75"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                <h2 className="text-base font-bold">
                  {drawerStep === 'cart' && 'Sua sacola'}
                  {drawerStep === 'checkout' && 'Finalizar pedido'}
                  {drawerStep === 'success' && 'Acompanhar pedido'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar sacola"
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* STEP 1: CART */}
            {drawerStep === 'cart' && (
              <>
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {cart.length === 0 ? (
                    <div className="py-12 text-center space-y-2">
                      <ShoppingBag className="w-9 h-9 mx-auto opacity-30" />
                      <div className="text-sm font-bold">Sua sacola está vazia</div>
                      <p className="text-xs" style={{ color: subtleTextColor }}>
                        Escolha seus itens favoritos no cardápio.
                      </p>
                    </div>
                  ) : (
                    <>
                      {layout.acceptsDelivery &&
                        layout.freeDeliveryAbove &&
                        layout.freeDeliveryAbove > 0 && (
                          <div
                            className="p-3 rounded-xl text-xs font-medium tabular-nums"
                            style={{
                              backgroundColor:
                                cartTotals.remainingForFreeDelivery === 0
                                  ? 'rgba(16, 185, 129, 0.12)'
                                  : `${primaryColor}12`,
                              color: cartTotals.remainingForFreeDelivery === 0 ? '#059669' : textColor
                            }}
                          >
                            {cartTotals.remainingForFreeDelivery === 0
                              ? 'Parabéns! Você ganhou entrega grátis neste pedido.'
                              : `Faltam ${formatBRL(cartTotals.remainingForFreeDelivery)} para você ganhar entrega grátis.`}
                          </div>
                        )}

                      <div className="space-y-3">
                        {cart.map((entry) => (
                          <div
                            key={entry.cartKey}
                            className="p-3.5 rounded-xl space-y-2"
                            style={{ border: `1px solid ${borderColor}` }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-bold leading-snug">
                                  {entry.quantity}x {entry.item.name}
                                </div>
                                {entry.selectedAddons.length > 0 && (
                                  <ul className="mt-1 space-y-0.5 text-xs" style={{ color: subtleTextColor }}>
                                    {entry.selectedAddons.map((ad, i) => (
                                      <li key={`${ad.optionId}-${i}`}>
                                        • {ad.quantity > 1 ? `${ad.quantity}x ` : ''}
                                        {ad.optionName}
                                        {ad.price > 0 ? ` (+${formatBRL(ad.price * ad.quantity)})` : ''}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {entry.notes && (
                                  <div className="mt-1 text-xs italic" style={{ color: subtleTextColor }}>
                                    Obs: {entry.notes}
                                  </div>
                                )}
                              </div>
                              <div className="text-sm font-bold tabular-nums shrink-0">
                                {formatBRL(entry.unitTotal * entry.quantity)}
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => adjustCartQty(entry.cartKey, -1)}
                                aria-label="Diminuir"
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{ border: `1px solid ${borderColor}` }}
                              >
                                {entry.quantity === 1 ? (
                                  <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                ) : (
                                  <Minus className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <span className="w-6 text-center text-xs font-bold tabular-nums">
                                {entry.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustCartQty(entry.cartKey, 1)}
                                aria-label="Aumentar"
                                className="w-7 h-7 rounded-lg flex items-center justify-center"
                                style={{ border: `1px solid ${borderColor}` }}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                {cart.length > 0 && (
                  <div
                    className="p-5 space-y-3 shrink-0"
                    style={{ borderTop: `1px solid ${borderColor}` }}
                  >
                    <div className="space-y-1 text-xs sm:text-sm tabular-nums">
                      <div className="flex justify-between">
                        <span style={{ color: subtleTextColor }}>Subtotal</span>
                        <span className="font-semibold">{formatBRL(cartTotals.subtotal)}</span>
                      </div>
                      {fulfillmentType === 'delivery' && (
                        <div className="flex justify-between">
                          <span style={{ color: subtleTextColor }}>Taxa de entrega</span>
                          <span className="font-semibold">
                            {cartTotals.deliveryFee > 0 ? formatBRL(cartTotals.deliveryFee) : 'Grátis'}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-base font-bold pt-1">
                        <span>Total</span>
                        <span>{formatBRL(cartTotals.total)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setDrawerStep('checkout')}
                      disabled={!layout.isOpen}
                      className="w-full h-12 rounded-xl font-bold text-sm disabled:opacity-50 transition-opacity"
                      style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                    >
                      {layout.isOpen ? 'Continuar para entrega' : 'Estabelecimento fechado'}
                    </button>
                  </div>
                )}
              </>
            )}

            {/* STEP 2: CHECKOUT FORM */}
            {drawerStep === 'checkout' && (
              <form onSubmit={handleSubmitOrder} className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 overflow-y-auto p-5 space-y-4">
                  {/* Delivery vs Pickup Toggle */}
                  {layout.acceptsDelivery && layout.acceptsPickup && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('delivery')}
                        className="min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        style={
                          fulfillmentType === 'delivery'
                            ? { backgroundColor: primaryColor, color: primaryBtnText }
                            : { border: `1px solid ${borderColor}`, color: textColor }
                        }
                      >
                        <Bike className="w-4 h-4" />
                        <span>Entrega</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFulfillmentType('pickup')}
                        className="min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                        style={
                          fulfillmentType === 'pickup'
                            ? { backgroundColor: primaryColor, color: primaryBtnText }
                            : { border: `1px solid ${borderColor}`, color: textColor }
                        }
                      >
                        <Store className="w-4 h-4" />
                        <span>Retirar no local</span>
                      </button>
                    </div>
                  )}

                  {cartTotals.minOrderMissing > 0 && (
                    <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-700 text-xs font-semibold tabular-nums">
                      Pedido mínimo para entrega: {formatBRL(layout.minOrderValue)}. Faltam{' '}
                      {formatBRL(cartTotals.minOrderMissing)} (ou escolha Retirar no local).
                    </div>
                  )}

                  {/* Customer Info */}
                  <div className="space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                      Seus dados
                    </div>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Seu nome completo"
                      className="w-full h-11 px-3.5 rounded-xl text-sm outline-none"
                      style={{
                        backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                        border: `1px solid ${borderColor}`,
                        color: textColor
                      }}
                    />
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="WhatsApp com DDD (ex: 11 99999-9999)"
                      className="w-full h-11 px-3.5 rounded-xl text-sm outline-none"
                      style={{
                        backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                        border: `1px solid ${borderColor}`,
                        color: textColor
                      }}
                    />
                  </div>

                  {/* Delivery Address */}
                  {fulfillmentType === 'delivery' && (
                    <div className="space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                        Endereço de entrega
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          value={street}
                          onChange={(e) => setStreet(e.target.value)}
                          placeholder="Rua / Avenida"
                          className="col-span-2 h-11 px-3.5 rounded-xl text-sm outline-none"
                          style={{
                            backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                            border: `1px solid ${borderColor}`,
                            color: textColor
                          }}
                        />
                        <input
                          type="text"
                          value={addressNumber}
                          onChange={(e) => setAddressNumber(e.target.value)}
                          placeholder="Número"
                          className="h-11 px-3.5 rounded-xl text-sm outline-none"
                          style={{
                            backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                            border: `1px solid ${borderColor}`,
                            color: textColor
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          required
                          value={neighborhood}
                          onChange={(e) => setNeighborhood(e.target.value)}
                          placeholder="Bairro"
                          className="h-11 px-3.5 rounded-xl text-sm outline-none"
                          style={{
                            backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                            border: `1px solid ${borderColor}`,
                            color: textColor
                          }}
                        />
                        <input
                          type="text"
                          value={complement}
                          onChange={(e) => setComplement(e.target.value)}
                          placeholder="Apto / Bloco (opc.)"
                          className="h-11 px-3.5 rounded-xl text-sm outline-none"
                          style={{
                            backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                            border: `1px solid ${borderColor}`,
                            color: textColor
                          }}
                        />
                      </div>
                      <input
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="Ponto de referência (opcional)"
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none"
                        style={{
                          backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                          border: `1px solid ${borderColor}`,
                          color: textColor
                        }}
                      />
                    </div>
                  )}

                  {/* Payment Method */}
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                      Forma de pagamento
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {layout.acceptedPayments.map((method) => {
                        const active = paymentMethod === method;
                        return (
                          <button
                            key={method}
                            type="button"
                            onClick={() => setPaymentMethod(method)}
                            className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold text-center transition-colors"
                            style={
                              active
                                ? { backgroundColor: primaryColor, color: primaryBtnText }
                                : { border: `1px solid ${borderColor}`, color: textColor }
                            }
                          >
                            {DIGITAL_MENU_PAYMENT_LABELS[method]}
                          </button>
                        );
                      })}
                    </div>

                    {paymentMethod === 'dinheiro' && (
                      <input
                        type="number"
                        step="0.01"
                        min={cartTotals.total}
                        value={changeFor}
                        onChange={(e) => setChangeFor(e.target.value)}
                        placeholder="Troco para quanto? Ex: 100 (deixe vazio se não precisar)"
                        className="w-full h-11 px-3.5 rounded-xl text-sm outline-none tabular-nums"
                        style={{
                          backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                          border: `1px solid ${borderColor}`,
                          color: textColor
                        }}
                      />
                    )}

                    {paymentMethod === 'pix' && layout.pixKey && (
                      <div
                        className="p-3 rounded-xl flex items-center justify-between gap-2 text-xs"
                        style={{ border: `1px solid ${borderColor}` }}
                      >
                        <div className="min-w-0">
                          <div style={{ color: subtleTextColor }}>Chave PIX para pagamento:</div>
                          <div className="font-mono font-semibold truncate">{layout.pixKey}</div>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyPixKey}
                          className="px-2.5 py-1.5 rounded-lg font-semibold shrink-0"
                          style={{ backgroundColor: `${primaryColor}16`, color: primaryColor }}
                        >
                          {copiedPix ? 'Copiada' : 'Copiar'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* General Notes */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                      Observação geral (opcional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={350}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Ex: Interfone quebrado, ligar ao chegar..."
                      className="w-full p-3 rounded-xl text-sm outline-none resize-none"
                      style={{
                        backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                        border: `1px solid ${borderColor}`,
                        color: textColor
                      }}
                    />
                  </div>
                </div>

                <div
                  className="p-5 space-y-3 shrink-0"
                  style={{ borderTop: `1px solid ${borderColor}` }}
                >
                  <div className="flex justify-between text-sm font-bold tabular-nums">
                    <span>Total do pedido</span>
                    <span>{formatBRL(cartTotals.total)}</span>
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || cartTotals.minOrderMissing > 0}
                    className="w-full h-12 rounded-xl font-bold text-sm disabled:opacity-50 transition-opacity tabular-nums"
                    style={{ backgroundColor: primaryColor, color: primaryBtnText }}
                  >
                    {submitting ? 'Registrando pedido...' : `Enviar pedido · ${formatBRL(cartTotals.total)}`}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 3: LIVE ORDER TRACKING + WHATSAPP MESSAGING */}
            {drawerStep === 'success' && trackedOrder && activeOrderRef && (
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Recent orders switcher when customer placed multiple orders */}
                {recentOrderRefs.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {recentOrderRefs.map((refItem) => {
                      const active = refItem.orderNumber === activeOrderRef.orderNumber;
                      return (
                        <button
                          key={refItem.orderNumber}
                          type="button"
                          onClick={() => {
                            setActiveOrderRef(refItem);
                            fetchTrackedOrder(refItem, false);
                          }}
                          className="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 tabular-nums transition-colors"
                          style={
                            active
                              ? { backgroundColor: primaryColor, color: primaryBtnText }
                              : { border: `1px solid ${borderColor}`, color: textColor }
                          }
                        >
                          #{refItem.orderNumber}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Order Status & Delivery Time Hero */}
                <div
                  className="rounded-2xl p-4 space-y-3"
                  style={{
                    backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${borderColor}`
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-bold tabular-nums" style={{ color: subtleTextColor }}>
                        Pedido #{trackedOrder.orderNumber} · Feito às {formatBrazilTimeHHMM(trackedOrder.createdAt)}
                      </div>
                      <h3 className="text-lg font-bold leading-snug">
                        {getStatusDisplayLabel(trackedOrder.status, trackedOrder.fulfillmentType)}
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={refreshingTracking}
                      onClick={() => fetchTrackedOrder(activeOrderRef, false)}
                      className="min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-opacity hover:opacity-80 disabled:opacity-50"
                      style={{ border: `1px solid ${borderColor}`, color: textColor }}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshingTracking ? 'animate-spin' : ''}`} />
                      <span>Atualizar</span>
                    </button>
                  </div>

                  {trackedOrder.status !== 'cancelled' && (
                    <div
                      className="pt-3 flex items-center justify-between gap-3"
                      style={{ borderTop: `1px solid ${borderColor}` }}
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium" style={{ color: subtleTextColor }}>
                          {trackedOrder.status === 'delivered'
                            ? trackedOrder.fulfillmentType === 'delivery'
                              ? 'Entregue às'
                              : 'Retirado às'
                            : trackedOrder.fulfillmentType === 'delivery'
                              ? 'Previsão de entrega'
                              : 'Previsão de retirada'}
                        </div>
                        <div className="text-xl font-extrabold tabular-nums" style={{ color: primaryColor }}>
                          {trackedOrder.status === 'delivered'
                            ? formatBrazilTimeHHMM(trackedOrder.statusHistory.delivered || trackedOrder.updatedAt)
                            : formatEstimatedDeliveryWindowLabel(trackedOrder)}
                        </div>
                      </div>
                      <div className="text-right space-y-0.5 text-xs tabular-nums">
                        <div className="font-semibold">
                          {trackedOrder.fulfillmentType === 'delivery' ? 'Entrega' : 'Retirada no local'}
                        </div>
                        <div style={{ color: subtleTextColor }}>
                          {trackedOrder.estimatedDeliveryTime}
                          {trackedOrder.neighborhood ? ` · ${trackedOrder.neighborhood}` : ''}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Situação do Pedido — 4-Step Vertical Progress Tracker */}
                {trackedOrder.status === 'cancelled' ? (
                  <div className="rounded-xl p-4 bg-red-500/10 border border-red-500/25 text-red-600 text-xs space-y-1">
                    <div className="font-bold text-sm">Este pedido foi cancelado</div>
                    <p>
                      Caso tenha dúvidas, envie uma mensagem pelo WhatsApp do estabelecimento abaixo.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="text-xs font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                      Situação do pedido
                    </div>

                    {(() => {
                      const currentIdx = ORDER_STEP_INDEX[trackedOrder.status] ?? 0;
                      const isPickup = trackedOrder.fulfillmentType === 'pickup';
                      const steps: Array<{
                        key: DigitalMenuOrderStatus;
                        stepIndex: number;
                        title: string;
                        subtitle: string;
                        pendingSubtitle?: string;
                        icon: React.ReactNode;
                      }> = [
                        {
                          key: 'confirmed',
                          stepIndex: 1,
                          title: 'Pedido confirmado',
                          subtitle: 'Estabelecimento confirmou o recebimento do seu pedido.',
                          pendingSubtitle: 'Pedido recebido — aguardando confirmação da loja.',
                          icon: <CheckCircle2 className="w-4 h-4" />
                        },
                        {
                          key: 'preparing',
                          stepIndex: 2,
                          title: 'Em preparo',
                          subtitle: 'Sua refeição está sendo preparada na cozinha.',
                          icon: <ChefHat className="w-4 h-4" />
                        },
                        {
                          key: 'out_for_delivery',
                          stepIndex: 3,
                          title: isPickup ? 'Pronto para retirada' : 'Em rota de entrega',
                          subtitle: isPickup
                            ? 'Seu pedido já está pronto para retirada no balcão.'
                            : 'O entregador já saiu com o seu pedido.',
                          icon: isPickup ? <Store className="w-4 h-4" /> : <Bike className="w-4 h-4" />
                        },
                        {
                          key: 'delivered',
                          stepIndex: 4,
                          title: isPickup ? 'Pedido retirado' : 'Pedido entregue',
                          subtitle: 'Pedido finalizado com sucesso. Bom apetite!',
                          icon: <PackageCheck className="w-4 h-4" />
                        }
                      ];

                      return (
                        <div className="space-y-0">
                          {steps.map((st, idx) => {
                            const reached = currentIdx >= st.stepIndex;
                            const isCurrent =
                              currentIdx === st.stepIndex ||
                              (currentIdx === 0 && st.stepIndex === 1);
                            const stepTime = trackedOrder.statusHistory[st.key];
                            const isLast = idx === steps.length - 1;
                            return (
                              <div key={st.key} className="flex items-start gap-3">
                                <div className="flex flex-col items-center shrink-0">
                                  <div
                                    className="w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                                    style={
                                      reached
                                        ? { backgroundColor: primaryColor, color: primaryBtnText }
                                        : isCurrent
                                          ? {
                                              backgroundColor: `${primaryColor}18`,
                                              color: primaryColor,
                                              border: `1.5px solid ${primaryColor}`
                                            }
                                          : {
                                              backgroundColor: isSurfaceLight ? '#F1F5F9' : 'rgba(255,255,255,0.06)',
                                              color: subtleTextColor,
                                              border: `1px solid ${borderColor}`
                                            }
                                    }
                                  >
                                    {st.icon}
                                  </div>
                                  {!isLast && (
                                    <div
                                      className="w-0.5 h-8 my-1 rounded-full"
                                      style={{
                                        backgroundColor:
                                          currentIdx > st.stepIndex
                                            ? primaryColor
                                            : borderColor
                                      }}
                                    />
                                  )}
                                </div>

                                <div className={`flex-1 min-w-0 ${isLast ? 'pb-0' : 'pb-4'}`}>
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span
                                      className={`text-sm ${
                                        reached || isCurrent ? 'font-bold' : 'font-semibold opacity-60'
                                      }`}
                                    >
                                      {st.title}
                                    </span>
                                    {stepTime && (
                                      <span
                                        className="text-xs font-semibold tabular-nums shrink-0"
                                        style={{ color: subtleTextColor }}
                                      >
                                        {formatBrazilTimeHHMM(stepTime)}
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    className="text-xs mt-0.5 leading-relaxed"
                                    style={{
                                      color: subtleTextColor,
                                      opacity: reached || isCurrent ? 1 : 0.7
                                    }}
                                  >
                                    {currentIdx === 0 && st.pendingSubtitle ? st.pendingSubtitle : st.subtitle}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* WhatsApp Actions: Full Order + Direct Custom Message */}
                <div
                  className="rounded-2xl p-4 space-y-3"
                  style={{ border: `1px solid ${borderColor}` }}
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Falar no WhatsApp</span>
                    </div>
                    <p className="text-xs" style={{ color: subtleTextColor }}>
                      Envie a comanda completa para agilizar o preparo ou mande uma mensagem direta para a loja.
                    </p>
                  </div>

                  <a
                    href={activeOrderRef.whatsappUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Enviar pedido completo no WhatsApp</span>
                  </a>

                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Qual a previsão de entrega?',
                        'Quero alterar uma observação',
                        'Preciso falar com um atendente'
                      ].map((quickText) => (
                        <button
                          key={quickText}
                          type="button"
                          onClick={() => setCustomWhatsappMessage(quickText)}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors hover:opacity-85"
                          style={{
                            backgroundColor: isSurfaceLight ? '#F1F5F9' : 'rgba(255,255,255,0.07)',
                            color: textColor
                          }}
                        >
                          {quickText}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={customWhatsappMessage}
                        onChange={(e) => setCustomWhatsappMessage(e.target.value)}
                        placeholder="Escreva uma mensagem para a loja..."
                        className="flex-1 h-10 px-3 rounded-xl text-xs outline-none"
                        style={{
                          backgroundColor: isSurfaceLight ? '#F8FAFC' : 'rgba(255,255,255,0.05)',
                          border: `1px solid ${borderColor}`,
                          color: textColor
                        }}
                      />
                      <a
                        href={getCustomWhatsappLink()}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Enviar mensagem no WhatsApp"
                        className="h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Enviar</span>
                      </a>
                    </div>
                  </div>
                </div>

                {/* Order Items Summary */}
                <div
                  className="rounded-2xl p-4 text-left space-y-2 text-xs tabular-nums"
                  style={{ border: `1px solid ${borderColor}` }}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: subtleTextColor }}>
                    Resumo do pedido
                  </div>
                  {trackedOrder.items.map((it, idx) => (
                    <div key={idx} className="space-y-0.5">
                      <div className="flex justify-between gap-2">
                        <span>
                          <strong>{it.quantity}x</strong> {it.itemName}
                        </span>
                        <span className="font-semibold shrink-0">{formatBRL(it.subtotal)}</span>
                      </div>
                      {it.selectedAddons.length > 0 && (
                        <div className="pl-3 text-[11px]" style={{ color: subtleTextColor }}>
                          {it.selectedAddons
                            .map((ad) => `${ad.quantity > 1 ? `${ad.quantity}x ` : ''}${ad.optionName}`)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                  <div
                    className="pt-2 mt-2 space-y-1"
                    style={{ borderTop: `1px solid ${borderColor}` }}
                  >
                    <div className="flex justify-between" style={{ color: subtleTextColor }}>
                      <span>Subtotal</span>
                      <span>{formatBRL(trackedOrder.subtotal)}</span>
                    </div>
                    {trackedOrder.fulfillmentType === 'delivery' && (
                      <div className="flex justify-between" style={{ color: subtleTextColor }}>
                        <span>Taxa de entrega</span>
                        <span>{trackedOrder.deliveryFee > 0 ? formatBRL(trackedOrder.deliveryFee) : 'Grátis'}</span>
                      </div>
                    )}
                    <div className="flex justify-between" style={{ color: subtleTextColor }}>
                      <span>Pagamento</span>
                      <span>{DIGITAL_MENU_PAYMENT_LABELS[trackedOrder.paymentMethod]}</span>
                    </div>
                    <div className="flex justify-between font-bold text-sm pt-1">
                      <span>Total</span>
                      <span>{formatBRL(trackedOrder.totalAmount)}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  {activeOrderRef.receiptText && (
                    <button
                      type="button"
                      onClick={handleCopyOrderSummary}
                      className="h-11 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      style={{ border: `1px solid ${borderColor}`, color: textColor }}
                    >
                      {copiedOrderText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedOrderText ? 'Copiado' : 'Copiar resumo'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setDrawerStep('cart');
                    }}
                    className={`h-11 rounded-xl text-xs font-semibold ${activeOrderRef.receiptText ? '' : 'col-span-2'}`}
                    style={{ border: `1px solid ${borderColor}`, color: textColor }}
                  >
                    Voltar ao cardápio
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* POST-CHECKOUT WHATSAPP CONFIRMATION POP-UP */}
      {whatsappConfirmModalOpen && trackedOrder && activeOrderRef && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="whatsapp-confirm-modal-title"
          onClick={() => setWhatsappConfirmModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl"
            style={{
              backgroundColor: surfaceColor,
              color: textColor,
              border: `1px solid ${borderColor}`
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="p-6 pb-4 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-emerald-600/12 text-emerald-600 flex items-center justify-center shrink-0">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h2
                    id="whatsapp-confirm-modal-title"
                    className="text-lg font-bold tracking-tight leading-snug"
                    style={{ textWrap: 'balance' }}
                  >
                    Confirme seu pedido no WhatsApp
                  </h2>
                  <div
                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium tabular-nums"
                    style={{ color: subtleTextColor }}
                  >
                    <span>Pedido #{trackedOrder.orderNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBRL(trackedOrder.totalAmount)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatEstimatedDeliveryWindowLabel(trackedOrder)}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWhatsappConfirmModalOpen(false)}
                aria-label="Fechar janela de confirmação"
                className="w-10 h-10 -mr-2 -mt-1 rounded-xl flex items-center justify-center shrink-0 transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                style={{ color: subtleTextColor }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="px-6 pb-6 space-y-5">
              <p className="text-sm leading-relaxed" style={{ color: subtleTextColor }}>
                Seu pedido já foi registrado! Toque no botão abaixo para enviar a confirmação no WhatsApp de{' '}
                <strong style={{ color: textColor }}>{layout.menuName || data.shop.name}</strong> — assim seu preparo é
                liberado mais rápido e você recebe avisos do andamento direto por lá.
              </p>

              {/* Compact Order Preview */}
              <div
                className="py-3.5 space-y-2 text-xs tabular-nums"
                style={{
                  borderTop: `1px solid ${borderColor}`,
                  borderBottom: `1px solid ${borderColor}`
                }}
              >
                <div className="flex items-center justify-between gap-2" style={{ color: subtleTextColor }}>
                  <span>
                    {trackedOrder.itemsCount}{' '}
                    {trackedOrder.itemsCount === 1 ? 'item' : 'itens'} ·{' '}
                    {trackedOrder.fulfillmentType === 'delivery' ? 'Entrega' : 'Retirada no balcão'}
                  </span>
                  <span className="font-semibold" style={{ color: textColor }}>
                    {DIGITAL_MENU_PAYMENT_LABELS[trackedOrder.paymentMethod]}
                  </span>
                </div>
                <div className="space-y-1">
                  {trackedOrder.items.slice(0, 3).map((it, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3">
                      <span className="truncate">
                        <strong>{it.quantity}x</strong> {it.itemName}
                      </span>
                      <span className="font-semibold shrink-0">{formatBRL(it.subtotal)}</span>
                    </div>
                  ))}
                  {trackedOrder.items.length > 3 && (
                    <div className="text-[11px]" style={{ color: subtleTextColor }}>
                      + {trackedOrder.items.length - 3}{' '}
                      {trackedOrder.items.length - 3 === 1 ? 'outro item' : 'outros itens'}
                    </div>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="space-y-2.5">
                <a
                  href={activeOrderRef.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setWhatsappConfirmModalOpen(false);
                    toast.success('Abrindo WhatsApp — toque em enviar para confirmar seu pedido!');
                  }}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Confirmar pedido no WhatsApp</span>
                </a>

                <p className="text-[11px] text-center leading-relaxed" style={{ color: subtleTextColor }}>
                  A mensagem já abre preenchida com todos os itens — basta tocar em enviar.
                </p>

                <button
                  type="button"
                  onClick={() => setWhatsappConfirmModalOpen(false)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 whitespace-nowrap"
                  style={{ border: `1px solid ${borderColor}`, color: subtleTextColor }}
                >
                  Acompanhar pedido sem enviar agora
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

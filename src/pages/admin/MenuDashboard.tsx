import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Trash2,
  Eye,
  X,
  MessageCircle,
  Bike,
  Store,
  Calendar,
  TrendingUp,
  Receipt,
  ShoppingBag,
  UtensilsCrossed,
  Copy,
  Check,
  Power,
  ArrowRight
} from 'lucide-react';
import { toast } from 'sonner';
import MenuAdminHeader from '../../components/MenuAdminHeader';
import ConfirmModal from '../../components/ConfirmModal';
import {
  DIGITAL_MENU_PAYMENT_LABELS,
  DIGITAL_MENU_STATUS_LABELS,
  buildAnotaAiWhatsappMessage,
  buildWhatsappMenuOrderUrl,
  formatBRL,
  formatEstimatedDeliveryWindowLabel,
  getEffectiveMenuItemPrice,
  getTodayBrazilDateKey,
  type DigitalMenuDashboardMetrics,
  type DigitalMenuDateFilter,
  type DigitalMenuFulfillmentType,
  type DigitalMenuItem,
  type DigitalMenuLayout,
  type DigitalMenuOrder,
  type DigitalMenuOrderStatus,
  type DigitalMenuPaymentMethod
} from '../../lib/digitalMenu';

interface DashboardPayload {
  shop: { id: string; name: string; slug: string; whatsapp: string };
  layout: DigitalMenuLayout;
  metrics: DigitalMenuDashboardMetrics;
  orders: DigitalMenuOrder[];
  totalOrdersAllTime: number;
  items: DigitalMenuItem[];
}

const PERIOD_OPTIONS: Array<{ id: DigitalMenuDateFilter; label: string }> = [
  { id: 'today', label: 'Hoje' },
  { id: 'week', label: 'Esta semana' },
  { id: 'month', label: 'Este mês' },
  { id: 'date', label: 'Data específica' },
  { id: 'all', label: 'Todo período' }
];

const STATUS_OPTIONS: Array<{ id: 'all' | DigitalMenuOrderStatus; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'pending', label: 'Aguardando' },
  { id: 'confirmed', label: 'Confirmados' },
  { id: 'preparing', label: 'Em preparo' },
  { id: 'out_for_delivery', label: 'Em rota de entrega' },
  { id: 'delivered', label: 'Entregues' },
  { id: 'cancelled', label: 'Cancelados' }
];

const STATUS_TEXT_CLASS: Record<DigitalMenuOrderStatus, string> = {
  pending: 'text-amber-700 dark:text-amber-400',
  confirmed: 'text-teal-700 dark:text-teal-400',
  preparing: 'text-blue-700 dark:text-blue-400',
  out_for_delivery: 'text-violet-700 dark:text-violet-400',
  delivered: 'text-emerald-700 dark:text-emerald-400',
  cancelled: 'text-red-600 dark:text-red-400'
};

const NEXT_STATUS_ACTION: Partial<
  Record<DigitalMenuOrderStatus, { next: DigitalMenuOrderStatus; label: string }>
> = {
  pending: { next: 'confirmed', label: 'Confirmar pedido' },
  confirmed: { next: 'preparing', label: 'Iniciar preparo' },
  preparing: { next: 'out_for_delivery', label: 'Enviar p/ entrega' },
  out_for_delivery: { next: 'delivered', label: 'Marcar entregue' }
};

export default function MenuDashboard() {
  const [period, setPeriod] = useState<DigitalMenuDateFilter>('today');
  const [specificDate, setSpecificDate] = useState<string>(getTodayBrazilDateKey());
  const [statusFilter, setStatusFilter] = useState<'all' | DigitalMenuOrderStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('revenue');

  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [togglingKitchen, setTogglingKitchen] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<DigitalMenuOrder | null>(null);
  const [detailEstimateDraft, setDetailEstimateDraft] = useState('');
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<DigitalMenuOrder | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Manual order modal state
  const [manualOpen, setManualOpen] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualOrderDate, setManualOrderDate] = useState(getTodayBrazilDateKey());
  const [manualFulfillment, setManualFulfillment] = useState<DigitalMenuFulfillmentType>('delivery');
  const [manualStreet, setManualStreet] = useState('');
  const [manualNumber, setManualNumber] = useState('');
  const [manualNeighborhood, setManualNeighborhood] = useState('');
  const [manualPayment, setManualPayment] = useState<DigitalMenuPaymentMethod>('pix');
  const [manualChangeFor, setManualChangeFor] = useState('');
  const [manualStatus, setManualStatus] = useState<DigitalMenuOrderStatus>('preparing');
  const [manualNotes, setManualNotes] = useState('');
  const [manualLines, setManualLines] = useState<Array<{ itemId: string; quantity: number }>>([]);
  const [savingManual, setSavingManual] = useState(false);

  const loadDashboard = useCallback(async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    try {
      const params = new URLSearchParams({ period, status: statusFilter });
      if (period === 'date' && specificDate) params.set('date', specificDate);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const res = await fetch(`/api/admin/menu/dashboard?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível carregar o dashboard do cardápio.');
        return;
      }
      setPayload(json);
    } catch {
      toast.error('Erro de conexão ao carregar dashboard do cardápio.');
    } finally {
      setLoading(false);
    }
  }, [period, specificDate, statusFilter, searchQuery]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleToggleKitchenOpen = async () => {
    if (!payload?.layout) return;
    const token = localStorage.getItem('token');
    const nextOpen = !payload.layout.isOpen;
    setTogglingKitchen(true);
    try {
      const res = await fetch('/api/admin/menu/layout', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ isOpen: nextOpen })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível alterar o status da cozinha.');
        return;
      }
      setPayload((prev) => (prev ? { ...prev, layout: json.layout || { ...prev.layout, isOpen: nextOpen } } : prev));
      toast.success(nextOpen ? 'Cardápio aberto para receber pedidos!' : 'Cardápio pausado (fechado para novos pedidos).');
    } catch {
      toast.error('Erro de conexão ao atualizar status.');
    } finally {
      setTogglingKitchen(false);
    }
  };

  const handleStatusChange = async (
    orderId: string,
    nextStatus: DigitalMenuOrderStatus,
    estimatedDeliveryTime?: string
  ) => {
    const token = localStorage.getItem('token');
    setUpdatingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/menu/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          status: nextStatus,
          ...(estimatedDeliveryTime ? { estimatedDeliveryTime } : {})
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível atualizar o status do pedido.');
        return;
      }
      const whatsappNote = json?.whatsappNotification?.dispatched
        ? ' · Cliente avisado no WhatsApp'
        : '';
      toast.success(
        estimatedDeliveryTime
          ? `Previsão atualizada (${estimatedDeliveryTime}) · ${DIGITAL_MENU_STATUS_LABELS[nextStatus]}${whatsappNote}.`
          : `Status atualizado para "${DIGITAL_MENU_STATUS_LABELS[nextStatus]}"${whatsappNote}.`
      );
      if (selectedOrder && selectedOrder.id === orderId) {
        setSelectedOrder(json.order);
        setDetailEstimateDraft(json.order?.estimatedDeliveryTime || '');
      }
      loadDashboard();
    } catch {
      toast.error('Erro de conexão ao atualizar pedido.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleCopyReceipt = async (order: DigitalMenuOrder) => {
    try {
      const text = buildAnotaAiWhatsappMessage(
        order,
        payload?.layout?.menuName || payload?.shop?.name || 'Cardápio'
      );
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
      toast.success('Comanda copiada para a área de transferência!');
      setTimeout(() => setCopiedReceipt(false), 2000);
    } catch {
      toast.error('Não foi possível copiar a comanda.');
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deletingOrder) return;
    const token = localStorage.getItem('token');
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/admin/menu/orders/${encodeURIComponent(deletingOrder.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível excluir o pedido.');
        return;
      }
      toast.success(`Pedido #${deletingOrder.orderNumber} excluído.`);
      if (selectedOrder?.id === deletingOrder.id) setSelectedOrder(null);
      setDeletingOrder(null);
      loadDashboard();
    } catch {
      toast.error('Erro de conexão ao excluir pedido.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const openManualModal = () => {
    const firstItem = payload?.items?.[0];
    setManualName('');
    setManualPhone('');
    setManualOrderDate(getTodayBrazilDateKey());
    setManualFulfillment('delivery');
    setManualStreet('');
    setManualNumber('');
    setManualNeighborhood('');
    setManualPayment('pix');
    setManualChangeFor('');
    setManualStatus('preparing');
    setManualNotes('');
    setManualLines(firstItem ? [{ itemId: firstItem.id, quantity: 1 }] : []);
    setManualOpen(true);
  };

  const manualTotalPreview = useMemo(() => {
    const itemsMap = new Map<string, DigitalMenuItem>(
      (payload?.items || []).map((it) => [it.id, it])
    );
    const subtotal = manualLines.reduce((sum, line) => {
      const item = itemsMap.get(line.itemId);
      if (!item) return sum;
      return sum + getEffectiveMenuItemPrice(item) * Math.max(1, line.quantity);
    }, 0);
    const fee =
      manualFulfillment === 'delivery' && payload?.layout
        ? payload.layout.freeDeliveryAbove && subtotal >= payload.layout.freeDeliveryAbove
          ? 0
          : payload.layout.deliveryFee
        : 0;
    return Number((subtotal + fee).toFixed(2));
  }, [manualLines, manualFulfillment, payload]);

  const handleSaveManualOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = manualLines.filter((l) => l.itemId && l.quantity > 0);
    if (validLines.length === 0) {
      toast.error('Selecione pelo menos um item do cardápio.');
      return;
    }
    const token = localStorage.getItem('token');
    setSavingManual(true);
    try {
      const res = await fetch('/api/admin/menu/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          customerName: manualName.trim() || 'Pedido Balcão/WhatsApp',
          customerPhone: manualPhone.trim(),
          orderDate: manualOrderDate || undefined,
          fulfillmentType: manualFulfillment,
          deliveryAddress:
            manualFulfillment === 'delivery'
              ? {
                  street: manualStreet.trim(),
                  number: manualNumber.trim(),
                  neighborhood: manualNeighborhood.trim(),
                  complement: '',
                  reference: ''
                }
              : null,
          paymentMethod: manualPayment,
          changeFor:
            manualPayment === 'dinheiro' && manualChangeFor.trim()
              ? Number(manualChangeFor.replace(',', '.'))
              : null,
          status: manualStatus,
          notes: manualNotes.trim(),
          items: validLines
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível registrar o pedido.');
        return;
      }
      toast.success(`Pedido #${json.order?.orderNumber} registrado!`);
      setManualOpen(false);
      loadDashboard();
    } catch {
      toast.error('Erro de conexão ao registrar pedido.');
    } finally {
      setSavingManual(false);
    }
  };

  const metrics = payload?.metrics;
  const series = metrics?.revenueSeries || [];
  const maxChartValue = useMemo(() => {
    const vals = series.map((pt) => (chartMetric === 'revenue' ? pt.revenue : pt.ordersCount));
    return Math.max(1, ...vals);
  }, [series, chartMetric]);

  return (
    <div className="space-y-6 pb-10">
      <MenuAdminHeader
        shopSlug={payload?.shop?.slug}
        menuEnabled={payload?.layout?.enabled}
        isOpen={payload?.layout?.isOpen}
        title="Dashboard & Pedidos do Cardápio"
        description="Acompanhe vendas, ticket médio e gerencie a fila de pedidos do cardápio virtual em tempo real."
      />

      {/* Filter Bar + Quick Open/Close Kitchen Toggle */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  period === opt.id
                    ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                    : 'bg-gray-100 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-700'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {period === 'date' && (
              <div className="inline-flex items-center gap-1.5 bg-gray-100 dark:bg-zinc-800 rounded-lg px-2.5 py-1">
                <Calendar className="w-3.5 h-3.5 text-gray-500" />
                <input
                  type="date"
                  value={specificDate}
                  onChange={(e) => setSpecificDate(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-gray-900 dark:text-white outline-none tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {payload?.layout && (
              <button
                type="button"
                disabled={togglingKitchen}
                onClick={handleToggleKitchenOpen}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  payload.layout.isOpen
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                    : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-950/50'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>
                  {togglingKitchen
                    ? 'Alterando...'
                    : payload.layout.isOpen
                      ? 'Loja Aberta (Pausar)'
                      : 'Loja Fechada (Abrir)'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={openManualModal}
              disabled={!payload?.items?.length}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo pedido manual</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-zinc-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_OPTIONS.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === st.id
                    ? 'bg-gray-900 text-white dark:bg-zinc-100 dark:text-black'
                    : 'text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nº pedido, cliente, bairro..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-gray-50 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 text-xs outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-zinc-400">
            <span>Faturamento no período</span>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {formatBRL(metrics?.summary.totalRevenue || 0)}
          </div>
          <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
            Taxas de entrega: {formatBRL(metrics?.summary.deliveryFeesTotal || 0)}
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-zinc-400">
            <span>Pedidos válidos</span>
            <Receipt className="w-4 h-4 text-[#B8901F] dark:text-[#D4AF37]" />
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {metrics?.summary.ordersCount || 0}
          </div>
          <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
            {metrics?.summary.itemsSold || 0} itens · {metrics?.summary.cancelledCount || 0} cancelados
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-zinc-400">
            <span>Ticket médio</span>
            <ShoppingBag className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {formatBRL(metrics?.summary.averageTicket || 0)}
          </div>
          <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
            Total histórico: {payload?.totalOrdersAllTime || 0} pedidos
          </div>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-gray-500 dark:text-zinc-400">
            <span>Delivery vs Retirada</span>
            <Bike className="w-4 h-4 text-violet-600 dark:text-violet-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white tabular-nums">
            {metrics?.summary.deliveryCount || 0} / {metrics?.summary.pickupCount || 0}
          </div>
          <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
            {metrics?.statusCounts.pending.count || 0} novos · {metrics?.statusCounts.preparing.count || 0} em preparo
          </div>
        </div>
      </div>

      {/* Chart + Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                Evolução de vendas do cardápio
              </h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Valores e volume de pedidos confirmados no recorte selecionado.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-gray-100 dark:bg-zinc-800 rounded-lg">
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  chartMetric === 'revenue'
                    ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-zinc-400'
                }`}
              >
                Valores (R$)
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  chartMetric === 'orders'
                    ? 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-zinc-400'
                }`}
              >
                Pedidos
              </button>
            </div>
          </div>

          {series.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-gray-400">
              Sem vendas registradas neste período.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <div className="min-w-[420px] h-56 flex items-end gap-1.5 pt-6 pb-2">
                {series.map((pt) => {
                  const rawVal = chartMetric === 'revenue' ? pt.revenue : pt.ordersCount;
                  const pct = Math.max(rawVal > 0 ? 8 : 2, Math.round((rawVal / maxChartValue) * 100));
                  return (
                    <div
                      key={pt.key}
                      className="flex-1 min-w-[20px] flex flex-col items-center gap-1.5 group h-full justify-end"
                      title={`${pt.fullLabel}: ${formatBRL(pt.revenue)} (${pt.ordersCount} pedidos)`}
                    >
                      <span className="text-[10px] font-semibold text-gray-500 dark:text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity tabular-nums whitespace-nowrap">
                        {chartMetric === 'revenue' ? formatBRL(pt.revenue) : `${pt.ordersCount}x`}
                      </span>
                      <div className="w-full max-w-[34px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            rawVal > 0
                              ? 'bg-[#EA1D2C] dark:bg-[#D4AF37] group-hover:opacity-90'
                              : 'bg-gray-200 dark:bg-zinc-800'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-medium text-gray-500 dark:text-zinc-400 tabular-nums truncate max-w-full">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Top Items & Categories */}
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-5">
          <div className="space-y-3">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">
              Mais pedidos no período
            </h2>
            {!metrics?.topItems?.length ? (
              <p className="text-xs text-gray-400">Nenhum item vendido neste período.</p>
            ) : (
              <div className="space-y-2.5">
                {metrics.topItems.slice(0, 5).map((item) => (
                  <div key={item.itemId || item.itemName} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-gray-900 dark:text-white truncate">{item.itemName}</div>
                      <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                        {item.unitsSold} un. · {item.categoryName}
                      </div>
                    </div>
                    <span className="font-bold text-gray-900 dark:text-white tabular-nums shrink-0">
                      {formatBRL(item.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {metrics && metrics.categoryBreakdown.length > 0 && (
            <div className="space-y-2.5 pt-4 border-t border-gray-100 dark:border-zinc-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Por categoria
              </h3>
              {metrics.categoryBreakdown.slice(0, 4).map((cat) => (
                <div key={cat.categoryName} className="space-y-1">
                  <div className="flex justify-between text-xs tabular-nums">
                    <span className="font-medium text-gray-700 dark:text-zinc-300 truncate">{cat.categoryName}</span>
                    <span className="font-semibold text-gray-900 dark:text-white shrink-0">
                      {formatBRL(cat.revenue)} ({cat.sharePercent}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-black dark:bg-[#D4AF37]"
                      style={{ width: `${Math.max(4, cat.sharePercent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Orders Queue */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">
              Fila de pedidos ({payload?.orders?.length || 0})
            </h2>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Avance o estágio de preparo com um clique e acompanhe endereço, adicionais e pagamento.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-gray-400">Carregando pedidos...</div>
        ) : !payload?.orders?.length ? (
          <div className="p-10 text-center space-y-2">
            <UtensilsCrossed className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto" />
            <div className="text-sm font-bold text-gray-700 dark:text-zinc-300">
              Nenhum pedido encontrado neste filtro
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Faça um pedido pelo cardápio público ou clique em &ldquo;Novo pedido manual&rdquo; acima para testar a fila.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {payload.orders.map((order) => {
              const quickStep = NEXT_STATUS_ACTION[order.status];
              return (
                <div
                  key={order.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-gray-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
                      <span className="font-extrabold text-gray-900 dark:text-white">
                        #{order.orderNumber}
                      </span>
                      <span className="text-gray-400">·</span>
                      <span className="font-semibold text-gray-800 dark:text-zinc-200">
                        {order.customerName}
                      </span>
                      <span className="text-gray-400">·</span>
                      <span className={`font-bold ${STATUS_TEXT_CLASS[order.status]}`}>
                        {DIGITAL_MENU_STATUS_LABELS[order.status]}
                      </span>
                      <span className="text-gray-400">·</span>
                      <span className="text-gray-500 dark:text-zinc-400">
                        {new Date(order.createdAt).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>

                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {order.items.map((it) => `${it.quantity}x ${it.itemName}`).join(', ')}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-gray-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-medium">
                        {order.fulfillmentType === 'delivery' ? (
                          <>
                            <Bike className="w-3.5 h-3.5" />
                            <span>
                              Delivery
                              {order.deliveryAddress?.neighborhood
                                ? ` · ${order.deliveryAddress.neighborhood}`
                                : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <Store className="w-3.5 h-3.5" />
                            <span>Retirada no local</span>
                          </>
                        )}
                      </span>
                      <span>·</span>
                      <span>{DIGITAL_MENU_PAYMENT_LABELS[order.paymentMethod]}</span>
                      {order.status !== 'delivered' && order.status !== 'cancelled' && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums font-medium">
                            Previsão: {formatEstimatedDeliveryWindowLabel(order)}
                          </span>
                        </>
                      )}
                      {order.paymentMethod === 'dinheiro' && order.changeFor && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">Troco p/ {formatBRL(order.changeFor)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="text-sm font-extrabold text-gray-900 dark:text-white tabular-nums mr-1">
                      {formatBRL(order.totalAmount)}
                    </div>

                    {quickStep && (
                      <button
                        type="button"
                        disabled={updatingOrderId === order.id}
                        onClick={() => handleStatusChange(order.id, quickStep.next)}
                        className="h-9 px-3 rounded-lg bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>{quickStep.label}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <select
                      aria-label={`Alterar status do pedido ${order.orderNumber}`}
                      value={order.status}
                      disabled={updatingOrderId === order.id}
                      onChange={(e) =>
                        handleStatusChange(order.id, e.target.value as DigitalMenuOrderStatus)
                      }
                      className="h-9 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2.5 text-xs font-semibold text-gray-800 dark:text-zinc-100 outline-none focus:border-[#D4AF37]"
                    >
                      {(Object.keys(DIGITAL_MENU_STATUS_LABELS) as DigitalMenuOrderStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {DIGITAL_MENU_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrder(order);
                        setDetailEstimateDraft(order.estimatedDeliveryTime || '');
                      }}
                      className="h-9 px-3 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detalhes</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeletingOrder(order)}
                      aria-label={`Excluir pedido ${order.orderNumber}`}
                      className="h-9 w-9 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-gray-500 dark:text-zinc-400 tabular-nums">
                  #{selectedOrder.orderNumber} ·{' '}
                  {new Date(selectedOrder.createdAt).toLocaleString('pt-BR')}
                </div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                  {selectedOrder.customerName}
                </h3>
                {selectedOrder.customerPhone && (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    WhatsApp: {selectedOrder.customerPhone}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Fechar detalhes"
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live tracking status & delivery time estimate control */}
            <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-gray-900 dark:text-white">
                    Acompanhamento do cliente
                  </div>
                  <div className="text-gray-500 dark:text-zinc-400 tabular-nums">
                    Previsão atual: <strong>{formatEstimatedDeliveryWindowLabel(selectedOrder)}</strong> ({selectedOrder.estimatedDeliveryTime})
                  </div>
                </div>
                <span className={`font-bold ${STATUS_TEXT_CLASS[selectedOrder.status]}`}>
                  {DIGITAL_MENU_STATUS_LABELS[selectedOrder.status]}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={detailEstimateDraft}
                  onChange={(e) => setDetailEstimateDraft(e.target.value)}
                  placeholder="Ex: 30-45 min"
                  className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 text-xs outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="button"
                  disabled={updatingOrderId === selectedOrder.id || !detailEstimateDraft.trim()}
                  onClick={() =>
                    handleStatusChange(selectedOrder.id, selectedOrder.status, detailEstimateDraft.trim())
                  }
                  className="h-9 px-3 rounded-lg bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-45 whitespace-nowrap"
                >
                  Atualizar previsão
                </button>
              </div>
            </div>

            {selectedOrder.fulfillmentType === 'delivery' && selectedOrder.deliveryAddress && (
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 text-xs space-y-0.5">
                <div className="font-bold text-gray-900 dark:text-white">Endereço de entrega</div>
                <div className="text-gray-700 dark:text-zinc-300">
                  {selectedOrder.deliveryAddress.street}
                  {selectedOrder.deliveryAddress.number ? `, ${selectedOrder.deliveryAddress.number}` : ''} —{' '}
                  {selectedOrder.deliveryAddress.neighborhood}
                </div>
                {selectedOrder.deliveryAddress.complement && (
                  <div className="text-gray-500 dark:text-zinc-400">
                    Comp.: {selectedOrder.deliveryAddress.complement}
                  </div>
                )}
                {selectedOrder.deliveryAddress.reference && (
                  <div className="text-gray-500 dark:text-zinc-400">
                    Ref.: {selectedOrder.deliveryAddress.reference}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-gray-400">Itens do pedido</div>
              {selectedOrder.items.map((it, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-gray-100 dark:border-zinc-800 space-y-1 text-xs"
                >
                  <div className="flex justify-between gap-2 font-bold text-gray-900 dark:text-white">
                    <span>
                      {it.quantity}x {it.itemName}
                    </span>
                    <span className="tabular-nums shrink-0">{formatBRL(it.subtotal)}</span>
                  </div>
                  {it.selectedAddons.length > 0 && (
                    <ul className="space-y-0.5 text-gray-500 dark:text-zinc-400">
                      {it.selectedAddons.map((ad, aIdx) => (
                        <li key={aIdx}>
                          • {ad.quantity > 1 ? `${ad.quantity}x ` : ''}
                          {ad.optionName}
                          {ad.price > 0 ? ` (+${formatBRL(ad.price * ad.quantity)})` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  {it.notes && (
                    <div className="italic text-amber-700 dark:text-amber-400">Obs: {it.notes}</div>
                  )}
                </div>
              ))}
            </div>

            {selectedOrder.notes && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300">
                <strong>Observação geral:</strong> {selectedOrder.notes}
              </div>
            )}

            <div className="pt-3 border-t border-gray-100 dark:border-zinc-800 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-gray-600 dark:text-zinc-400">
                <span>Subtotal</span>
                <span>{formatBRL(selectedOrder.subtotal)}</span>
              </div>
              <div className="flex justify-between text-gray-600 dark:text-zinc-400">
                <span>Taxa de entrega</span>
                <span>{selectedOrder.deliveryFee > 0 ? formatBRL(selectedOrder.deliveryFee) : 'Grátis'}</span>
              </div>
              <div className="flex justify-between text-gray-600 dark:text-zinc-400">
                <span>Pagamento</span>
                <span>
                  {DIGITAL_MENU_PAYMENT_LABELS[selectedOrder.paymentMethod]}
                  {selectedOrder.changeFor ? ` (troco p/ ${formatBRL(selectedOrder.changeFor)})` : ''}
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-gray-900 dark:text-white pt-1">
                <span>Total</span>
                <span>{formatBRL(selectedOrder.totalAmount)}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleCopyReceipt(selectedOrder)}
                className="flex-1 h-11 rounded-xl border border-gray-200 dark:border-zinc-700 text-xs font-bold text-gray-800 dark:text-zinc-100 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center gap-2 transition-colors"
              >
                {copiedReceipt ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedReceipt ? 'Comanda copiada' : 'Copiar comanda'}</span>
              </button>

              {selectedOrder.customerPhone && (
                <a
                  href={buildWhatsappMenuOrderUrl(
                    selectedOrder,
                    payload?.layout?.menuName || payload?.shop?.name || 'Cardápio',
                    selectedOrder.customerPhone
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Enviar no WhatsApp</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manual Order Modal */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setManualOpen(false)}
        >
          <form
            onSubmit={handleSaveManualOrder}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Registrar pedido manual
              </h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-800 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Nome do cliente"
                className="sm:col-span-2 h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs outline-none focus:border-[#D4AF37]"
              />
              <input
                type="date"
                value={manualOrderDate}
                onChange={(e) => setManualOrderDate(e.target.value)}
                className="h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs tabular-nums"
              />
            </div>

            <input
              type="tel"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              placeholder="WhatsApp do cliente (opcional)"
              className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs outline-none focus:border-[#D4AF37]"
            />

            <div className="grid grid-cols-3 gap-2">
              <select
                value={manualFulfillment}
                onChange={(e) => setManualFulfillment(e.target.value as DigitalMenuFulfillmentType)}
                className="h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
              >
                <option value="delivery">Delivery</option>
                <option value="pickup">Retirada</option>
              </select>
              <select
                value={manualPayment}
                onChange={(e) => setManualPayment(e.target.value as DigitalMenuPaymentMethod)}
                className="h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
              >
                {(Object.keys(DIGITAL_MENU_PAYMENT_LABELS) as DigitalMenuPaymentMethod[]).map((p) => (
                  <option key={p} value={p}>
                    {DIGITAL_MENU_PAYMENT_LABELS[p]}
                  </option>
                ))}
              </select>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as DigitalMenuOrderStatus)}
                className="h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
              >
                {(Object.keys(DIGITAL_MENU_STATUS_LABELS) as DigitalMenuOrderStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {DIGITAL_MENU_STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>

            {manualPayment === 'dinheiro' && (
              <input
                type="number"
                step="0.01"
                min={0}
                value={manualChangeFor}
                onChange={(e) => setManualChangeFor(e.target.value)}
                placeholder="Troco para quanto? (opcional)"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs tabular-nums"
              />
            )}

            {manualFulfillment === 'delivery' && (
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={manualStreet}
                  onChange={(e) => setManualStreet(e.target.value)}
                  placeholder="Rua"
                  className="col-span-2 h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                />
                <input
                  type="text"
                  value={manualNumber}
                  onChange={(e) => setManualNumber(e.target.value)}
                  placeholder="Nº"
                  className="h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                />
                <input
                  type="text"
                  value={manualNeighborhood}
                  onChange={(e) => setManualNeighborhood(e.target.value)}
                  placeholder="Bairro"
                  className="col-span-3 h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                />
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-gray-700 dark:text-zinc-300">Itens</span>
                <button
                  type="button"
                  onClick={() =>
                    setManualLines((prev) => [
                      ...prev,
                      { itemId: payload?.items?.[0]?.id || '', quantity: 1 }
                    ])
                  }
                  className="text-xs font-semibold text-[#B8901F] dark:text-[#D4AF37] hover:underline"
                >
                  + Adicionar item
                </button>
              </div>
              {manualLines.map((line, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={line.itemId}
                    onChange={(e) =>
                      setManualLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, itemId: e.target.value } : l))
                      )
                    }
                    className="flex-1 h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                  >
                    {(payload?.items || []).map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} — {formatBRL(getEffectiveMenuItemPrice(it))}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={line.quantity}
                    onChange={(e) =>
                      setManualLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) } : l
                        )
                      )
                    }
                    className="w-16 h-10 px-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs text-center tabular-nums"
                  />
                  {manualLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setManualLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <textarea
              rows={2}
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Observações (opcional)"
              className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs resize-none"
            />

            <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-zinc-800">
              <div className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                Total: {formatBRL(manualTotalPreview)}
              </div>
              <button
                type="submit"
                disabled={savingManual}
                className="h-10 px-5 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {savingManual ? 'Salvando...' : 'Registrar pedido'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deletingOrder)}
        title="Excluir pedido do cardápio?"
        description={
          deletingOrder
            ? `Tem certeza que deseja excluir o pedido #${deletingOrder.orderNumber} (${deletingOrder.customerName})? Esta ação não pode ser desfeita.`
            : ''
        }
        confirmLabel="Excluir pedido"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deletingBusy}
        onConfirm={handleConfirmDeleteOrder}
        onCancel={() => setDeletingOrder(null)}
      />
    </div>
  );
}

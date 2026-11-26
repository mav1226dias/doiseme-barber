import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Eye,
  Loader2,
  MessageCircle,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import StoreAdminHeader from '../../components/StoreAdminHeader';
import ConfirmModal from '../../components/ConfirmModal';
import {
  formatBRL,
  getTodayBrazilDateKey,
  type StoreDashboardMetrics,
  type StoreOrderDateFilter,
  type VirtualStoreCategory,
  type VirtualStoreLayout,
  type VirtualStoreOrder,
  type VirtualStoreOrderStatus,
  type VirtualStorePaymentMethod,
  type VirtualStoreProduct
} from '../../lib/virtualStore';

interface StoreDashboardResponse {
  shop: {
    id: string;
    name: string;
    slug: string;
    whatsapp: string;
  };
  layout: VirtualStoreLayout;
  categories: VirtualStoreCategory[];
  products: VirtualStoreProduct[];
  metrics: StoreDashboardMetrics;
  orders: VirtualStoreOrder[];
  totalOrdersAllTime: number;
}

const PERIOD_OPTIONS: Array<{ id: StoreOrderDateFilter; label: string }> = [
  { id: 'today', label: 'Hoje' },
  { id: 'week', label: 'Esta semana' },
  { id: 'month', label: 'Este mês' },
  { id: 'date', label: 'Data específica' },
  { id: 'all', label: 'Todo período' }
];

const STATUS_META: Record<
  VirtualStoreOrderStatus,
  { label: string; textClass: string; dotClass: string }
> = {
  pending: {
    label: 'Pendente',
    textClass: 'text-amber-700 dark:text-amber-400',
    dotClass: 'bg-amber-500'
  },
  confirmed: {
    label: 'Confirmado',
    textClass: 'text-sky-700 dark:text-sky-400',
    dotClass: 'bg-sky-500'
  },
  paid: {
    label: 'Pago',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500'
  },
  delivered: {
    label: 'Entregue',
    textClass: 'text-emerald-800 dark:text-emerald-300',
    dotClass: 'bg-emerald-600'
  },
  cancelled: {
    label: 'Cancelado',
    textClass: 'text-red-700 dark:text-red-400',
    dotClass: 'bg-red-500'
  }
};

const PAYMENT_LABELS: Record<VirtualStorePaymentMethod, string> = {
  whatsapp: 'WhatsApp',
  pix: 'PIX',
  cartao: 'Cartão',
  dinheiro: 'Dinheiro',
  retirada: 'Pagamento na retirada'
};

function formatDateTimeBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  } catch {
    return date.toLocaleString('pt-BR');
  }
}

function formatCompactCurrency(val: number): string {
  if (val >= 1000) {
    return `R$ ${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`;
  }
  return `R$ ${Math.round(val)}`;
}

function buildCustomerWhatsappUrl(order: VirtualStoreOrder, storeName: string): string | null {
  const digits = (order.customerPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  const phone = digits.startsWith('55') ? digits : `55${digits}`;
  const msg = encodeURIComponent(
    `Olá ${order.customerName}! Estamos entrando em contato sobre o seu pedido #${order.orderNumber} (${formatBRL(order.totalAmount)}) na loja ${storeName}.`
  );
  return `https://wa.me/${phone}?text=${msg}`;
}

export default function StoreDashboard() {
  const todayKey = useMemo(() => getTodayBrazilDateKey(), []);

  const [period, setPeriod] = useState<StoreOrderDateFilter>('month');
  const [specificDate, setSpecificDate] = useState<string>(todayKey);
  const [statusFilter, setStatusFilter] = useState<VirtualStoreOrderStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [chartMode, setChartMode] = useState<'revenue' | 'orders'>('revenue');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [data, setData] = useState<StoreDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<VirtualStoreOrder | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VirtualStoreOrder | null>(null);

  // Modal de registro manual de pedido
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCustomerName, setManualCustomerName] = useState('');
  const [manualCustomerPhone, setManualCustomerPhone] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [manualPayment, setManualPayment] = useState<VirtualStorePaymentMethod>('pix');
  const [manualStatus, setManualStatus] = useState<VirtualStoreOrderStatus>('paid');
  const [manualDate, setManualDate] = useState<string>(todayKey);
  const [manualItems, setManualItems] = useState<Array<{ productId: string; quantity: number }>>([]);
  const [manualProductPick, setManualProductPick] = useState('');
  const [manualSaving, setManualSaving] = useState(false);

  const fetchDashboard = useCallback(
    async (silent = false) => {
      const token = localStorage.getItem('token');
      if (!token) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams();
        params.set('period', period);
        params.set('refDate', todayKey);
        if (period === 'date' && specificDate) {
          params.set('date', specificDate);
        }
        if (statusFilter !== 'all') {
          params.set('status', statusFilter);
        }
        if (searchQuery.trim()) {
          params.set('search', searchQuery.trim());
        }

        const res = await fetch(`/api/admin/store/dashboard?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(json?.error || 'Não foi possível carregar o dashboard da loja virtual.');
        }
        setData(json as StoreDashboardResponse);
      } catch (err: any) {
        setError(err?.message || 'Erro de conexão ao carregar o dashboard da loja.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, specificDate, statusFilter, searchQuery, todayKey]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDashboard(Boolean(data));
    }, searchQuery ? 200 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, specificDate, statusFilter, searchQuery]);

  const handleStatusChange = async (orderId: string, nextStatus: VirtualStoreOrderStatus) => {
    const token = localStorage.getItem('token');
    if (!token) return;
    setUpdatingOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/store/orders/${orderId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: nextStatus })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Erro ao atualizar status do pedido.');
      }
      toast.success(`Pedido atualizado para "${STATUS_META[nextStatus].label}".`);
      if (selectedOrder && selectedOrder.id === orderId && json?.order) {
        setSelectedOrder(json.order as VirtualStoreOrder);
      }
      await fetchDashboard(true);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível atualizar o pedido.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/store/orders/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Erro ao excluir pedido.');
      }
      toast.success(`Pedido #${deleteTarget.orderNumber} excluído.`);
      if (selectedOrder?.id === deleteTarget.id) {
        setSelectedOrder(null);
      }
      setDeleteTarget(null);
      await fetchDashboard(true);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível excluir o pedido.');
    }
  };

  const activeCatalogProducts = useMemo(
    () => (data?.products || []).filter((p) => p.active && p.stock > 0),
    [data?.products]
  );

  const openManualModal = () => {
    setManualCustomerName('');
    setManualCustomerPhone('');
    setManualNotes('');
    setManualPayment('pix');
    setManualStatus('paid');
    setManualDate(period === 'date' ? specificDate : todayKey);
    const firstProd = activeCatalogProducts[0];
    setManualItems(firstProd ? [{ productId: firstProd.id, quantity: 1 }] : []);
    setManualProductPick(firstProd ? firstProd.id : '');
    setManualOpen(true);
  };

  const addManualProductLine = () => {
    if (!manualProductPick) return;
    setManualItems((prev) => {
      const existing = prev.find((i) => i.productId === manualProductPick);
      if (existing) {
        return prev.map((i) =>
          i.productId === manualProductPick ? { ...i, quantity: Math.min(99, i.quantity + 1) } : i
        );
      }
      return [...prev, { productId: manualProductPick, quantity: 1 }];
    });
  };

  const manualTotalPreview = useMemo(() => {
    const map = new Map<string, VirtualStoreProduct>(
      (data?.products || []).map((p) => [p.id, p])
    );
    return manualItems.reduce((sum, item) => {
      const prod = map.get(item.productId);
      return sum + (prod ? prod.price * item.quantity : 0);
    }, 0);
  }, [manualItems, data?.products]);

  const handleSaveManualOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (manualItems.length === 0) {
      toast.error('Adicione pelo menos um produto ao pedido.');
      return;
    }
    const token = localStorage.getItem('token');
    if (!token) return;
    setManualSaving(true);
    try {
      const res = await fetch('/api/admin/store/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          customerName: manualCustomerName.trim() || 'Venda no balcão',
          customerPhone: manualCustomerPhone.trim(),
          customerNotes: manualNotes.trim(),
          paymentMethod: manualPayment,
          status: manualStatus,
          orderDate: manualDate,
          items: manualItems
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Erro ao registrar pedido.');
      }
      toast.success(`Pedido #${json.order?.orderNumber || ''} registrado com sucesso!`);
      setManualOpen(false);
      await fetchDashboard(true);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível registrar o pedido.');
    } finally {
      setManualSaving(false);
    }
  };

  const metrics = data?.metrics;
  const orders = data?.orders || [];
  const series = metrics?.revenueSeries || [];

  const maxChartValue = useMemo(() => {
    const values = series.map((pt) => (chartMode === 'revenue' ? pt.revenue : pt.ordersCount));
    const max = Math.max(0, ...values);
    return max > 0 ? max : 1;
  }, [series, chartMode]);

  const activePoint =
    hoveredIdx !== null && series[hoveredIdx]
      ? series[hoveredIdx]
      : series.reduce((best, pt) => {
          const curVal = chartMode === 'revenue' ? pt.revenue : pt.ordersCount;
          const bestVal = best ? (chartMode === 'revenue' ? best.revenue : best.ordersCount) : -1;
          return curVal > bestVal ? pt : best;
        }, null as StoreDashboardMetrics['revenueSeries'][number] | null);

  const periodSubtitle = useMemo(() => {
    if (period === 'today') return 'Vendas e pedidos realizados hoje';
    if (period === 'week') return 'Acumulado da semana atual (segunda a domingo)';
    if (period === 'month') return 'Desempenho do mês atual';
    if (period === 'date') {
      const [y, m, d] = specificDate.split('-');
      return `Movimento do dia ${d}/${m}/${y}`;
    }
    return 'Histórico completo da loja virtual';
  }, [period, specificDate]);

  return (
    <div className="space-y-8 pb-12">
      <StoreAdminHeader
        shopSlug={data?.shop.slug}
        storeEnabled={data?.layout.enabled}
        title="Dashboard da Loja Virtual"
        description="Acompanhe gráficos de vendas, faturamento por categoria e gerencie todos os pedidos da sua vitrine em um painel dedicado."
      />

      {/* Barra de Filtros de Período + Ação Principal */}
      <section
        aria-label="Filtros de período da loja virtual"
        className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-gray-100 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-xl">
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm'
                      : 'text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 px-3 min-h-[40px] rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-xs text-gray-600 dark:text-zinc-300">
            <Calendar className="w-4 h-4 text-[#B8901F] dark:text-[#D4AF37] shrink-0" />
            <span className="sr-only">Selecionar data específica</span>
            <input
              type="date"
              value={specificDate}
              onChange={(e) => {
                setSpecificDate(e.target.value);
                setPeriod('date');
              }}
              className="bg-transparent outline-none text-xs font-semibold text-gray-900 dark:text-white tabular-nums"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => fetchDashboard(true)}
            disabled={refreshing}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={openManualModal}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar pedido</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-red-700 dark:text-red-300 font-medium">{error}</p>
          <button
            type="button"
            onClick={() => fetchDashboard(false)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 whitespace-nowrap"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 rounded-2xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 animate-pulse p-5"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 h-80 rounded-2xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 animate-pulse" />
            <div className="lg:col-span-4 h-80 rounded-2xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 animate-pulse" />
          </div>
        </div>
      ) : (
        <>
          {/* 4-Column KPI Strip */}
          <section aria-label="Resumo financeiro da loja virtual" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <article className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-medium text-gray-500 dark:text-zinc-400">
                <span>Faturamento no período</span>
                <DollarSign className="w-4 h-4 text-[#B8901F] dark:text-[#D4AF37]" />
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                {formatBRL(metrics?.summary.totalRevenue || 0)}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                {metrics?.summary.ordersCount || 0}{' '}
                {(metrics?.summary.ordersCount || 0) === 1 ? 'pedido válido' : 'pedidos válidos'} ·{' '}
                {metrics?.summary.itemsSold || 0}{' '}
                {(metrics?.summary.itemsSold || 0) === 1 ? 'item' : 'itens'}
              </div>
            </article>

            <article className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-medium text-gray-500 dark:text-zinc-400">
                <span>Receita paga / entregue</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                {formatBRL(metrics?.summary.paidRevenue || 0)}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                Aguardando pagamento: {formatBRL(metrics?.summary.pendingRevenue || 0)}
              </div>
            </article>

            <article className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-medium text-gray-500 dark:text-zinc-400">
                <span>Ticket médio</span>
                <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                {formatBRL(metrics?.summary.averageTicket || 0)}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Valor médio por venda concluída
              </div>
            </article>

            <article className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-medium text-gray-500 dark:text-zinc-400">
                <span>Pedidos no período</span>
                <ShoppingBag className="w-4 h-4 text-gray-500 dark:text-zinc-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white font-mono tabular-nums">
                {metrics?.summary.ordersCount || 0}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                {metrics?.statusCounts.pending.count || 0} pend. ·{' '}
                {metrics?.statusCounts.delivered.count || 0} entreg. ·{' '}
                {metrics?.summary.cancelledCount || 0} canc.
              </div>
            </article>
          </section>

          {/* Gráficos de Vendas e Valores + Breakdown por Categoria */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Gráfico Principal de Evolução */}
            <div className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white font-serif">
                    Gráfico de vendas e valores
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                    {periodSubtitle}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 w-fit">
                  <button
                    type="button"
                    onClick={() => setChartMode('revenue')}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      chartMode === 'revenue'
                        ? 'bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm'
                        : 'text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    Valores (R$)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('orders')}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      chartMode === 'orders'
                        ? 'bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm'
                        : 'text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    Qtd. de vendas
                  </button>
                </div>
              </div>

              {/* Barra de leitura dinâmica do ponto selecionado/ativo */}
              {series.length > 0 && activePoint && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 text-xs">
                  <div className="flex items-center gap-2 text-gray-600 dark:text-zinc-300 font-medium">
                    <BarChart3 className="w-4 h-4 text-[#B8901F] dark:text-[#D4AF37]" />
                    <span>{hoveredIdx !== null ? 'Detalhe selecionado' : 'Pico do período'}:</span>
                    <strong className="text-gray-900 dark:text-white">{activePoint.fullLabel}</strong>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums text-gray-700 dark:text-zinc-200">
                    <span className="font-bold text-[#9A7410] dark:text-[#D4AF37]">
                      {formatBRL(activePoint.revenue)}
                    </span>
                    <span aria-hidden="true" className="text-gray-300 dark:text-zinc-700">·</span>
                    <span>
                      {activePoint.ordersCount}{' '}
                      {activePoint.ordersCount === 1 ? 'pedido' : 'pedidos'}
                    </span>
                    <span aria-hidden="true" className="text-gray-300 dark:text-zinc-700">·</span>
                    <span>
                      {activePoint.itemsSold}{' '}
                      {activePoint.itemsSold === 1 ? 'un.' : 'uns.'}
                    </span>
                  </div>
                </div>
              )}

              {series.length === 0 || (metrics?.summary.ordersCount || 0) === 0 ? (
                <div className="py-12 px-4 text-center border border-dashed border-gray-200 dark:border-zinc-800 rounded-xl space-y-3">
                  <BarChart3 className="w-8 h-8 mx-auto text-gray-400 dark:text-zinc-600" />
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                      Nenhuma venda registrada neste período
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-md mx-auto">
                      Assim que um cliente finalizar um pedido na sua vitrine ou você lançar uma venda manual, o gráfico será atualizado automaticamente.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openManualModal}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Registrar primeira venda</span>
                  </button>
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <div className="min-w-[460px]">
                    <svg
                      viewBox="0 0 680 240"
                      className="w-full h-56 sm:h-64 overflow-visible"
                      role="img"
                      aria-label="Gráfico de barras de vendas e valores da loja virtual"
                    >
                      {/* Linhas horizontais de referência */}
                      {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                        const y = 200 - ratio * 172;
                        const tickVal = maxChartValue * ratio;
                        return (
                          <g key={ratio}>
                            <line
                              x1="56"
                              x2="668"
                              y1={y}
                              y2={y}
                              stroke="currentColor"
                              className="text-gray-200 dark:text-zinc-800"
                              strokeDasharray={ratio === 0 ? undefined : '3 3'}
                            />
                            <text
                              x="48"
                              y={y + 4}
                              textAnchor="end"
                              className="fill-gray-400 dark:fill-zinc-500 text-[10px] font-mono"
                            >
                              {chartMode === 'revenue'
                                ? formatCompactCurrency(tickVal)
                                : Math.round(tickVal)}
                            </text>
                          </g>
                        );
                      })}

                      {/* Barras interativas */}
                      {series.map((pt, idx) => {
                        const plotWidth = 604;
                        const slotWidth = plotWidth / Math.max(1, series.length);
                        const barWidth = Math.max(6, Math.min(34, slotWidth * 0.62));
                        const x = 60 + idx * slotWidth + (slotWidth - barWidth) / 2;
                        const value = chartMode === 'revenue' ? pt.revenue : pt.ordersCount;
                        const barHeight = value > 0 ? Math.max(4, (value / maxChartValue) * 172) : 2;
                        const y = 200 - barHeight;
                        const isHovered = hoveredIdx === idx;
                        const showLabel =
                          series.length <= 12 ||
                          idx === 0 ||
                          idx === series.length - 1 ||
                          idx % Math.ceil(series.length / 10) === 0;

                        return (
                          <g
                            key={pt.key}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                            onClick={() => setHoveredIdx(idx)}
                          >
                            {/* Área clicável invisível para facilitar hover/toque */}
                            <rect
                              x={60 + idx * slotWidth}
                              y={20}
                              width={slotWidth}
                              height={196}
                              fill="transparent"
                            />
                            <rect
                              x={x}
                              y={y}
                              width={barWidth}
                              height={barHeight}
                              rx={Math.min(5, barWidth / 2)}
                              className={
                                value === 0
                                  ? 'fill-gray-200 dark:fill-zinc-800'
                                  : isHovered
                                    ? 'fill-[#B8901F] dark:fill-[#F3CE56] transition-opacity'
                                    : 'fill-gray-900 dark:fill-[#D4AF37] transition-opacity'
                              }
                              opacity={hoveredIdx !== null && !isHovered && value > 0 ? 0.55 : 1}
                            />
                            {showLabel && (
                              <text
                                x={x + barWidth / 2}
                                y={220}
                                textAnchor="middle"
                                className="fill-gray-500 dark:fill-zinc-400 text-[10px] font-mono"
                              >
                                {pt.label}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>
              )}
            </div>

            {/* Coluna Lateral: Vendas por Categoria + Produtos Mais Vendidos */}
            <div className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-6">
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-bold text-gray-900 dark:text-white font-serif">
                    Valores por categoria
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    Participação nas vendas do período
                  </p>
                </div>

                {!metrics || metrics.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-zinc-400 py-4">
                    Sem vendas por categoria neste recorte.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {metrics.categoryBreakdown.slice(0, 5).map((cat) => (
                      <div key={cat.categoryName} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-gray-800 dark:text-zinc-200 truncate">
                            {cat.categoryName}
                          </span>
                          <span className="font-mono tabular-nums text-gray-600 dark:text-zinc-300 shrink-0">
                            {formatBRL(cat.revenue)} · {cat.sharePercent}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-gray-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gray-900 dark:bg-[#D4AF37]"
                            style={{ width: `${Math.max(4, cat.sharePercent)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800 pt-5 space-y-3">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white font-serif">
                  Produtos mais vendidos
                </h3>
                {!metrics || metrics.topProducts.length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    Os produtos mais pedidos aparecerão aqui.
                  </p>
                ) : (
                  <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
                    {metrics.topProducts.slice(0, 5).map((prod, idx) => (
                      <li key={`${prod.productId}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                            {prod.productName}
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                            {prod.unitsSold} {prod.unitsSold === 1 ? 'unidade' : 'unidades'} · {prod.categoryName}
                          </div>
                        </div>
                        <div className="text-xs font-bold font-mono tabular-nums text-gray-900 dark:text-white shrink-0">
                          {formatBRL(prod.revenue)}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Sistema de Pedidos da Loja Virtual */}
          <section
            aria-label="Gestão de pedidos da loja virtual"
            className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl overflow-hidden"
          >
            <div className="p-5 sm:p-6 border-b border-gray-200 dark:border-zinc-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-white font-serif">
                    Pedidos da loja virtual
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                    {orders.length} {orders.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'} · {periodSubtitle}
                  </p>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar #pedido, cliente ou item..."
                    className="w-full min-h-[40px] pl-10 pr-3.5 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-gray-400 dark:focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              {/* Filtro por Status */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'pending', label: 'Pendentes' },
                    { id: 'confirmed', label: 'Confirmados' },
                    { id: 'paid', label: 'Pagos' },
                    { id: 'delivered', label: 'Entregues' },
                    { id: 'cancelled', label: 'Cancelados' }
                  ] as Array<{ id: VirtualStoreOrderStatus | 'all'; label: string }>
                ).map((st) => {
                  const active = statusFilter === st.id;
                  const count =
                    st.id === 'all'
                      ? (metrics?.summary.ordersCount || 0) + (metrics?.summary.cancelledCount || 0)
                      : metrics?.statusCounts[st.id].count || 0;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStatusFilter(st.id)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                        active
                          ? 'bg-gray-900 text-white dark:bg-[#D4AF37] dark:text-black'
                          : 'bg-gray-100 dark:bg-zinc-950 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      {st.label} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {orders.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <Package className="w-8 h-8 mx-auto text-gray-400 dark:text-zinc-600" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                    Nenhum pedido para o filtro atual
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-sm mx-auto">
                    Altere o período selecionado (Hoje, Esta semana, Este mês ou Data específica) ou registre um pedido manual para começar.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Tabela Desktop */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-zinc-800 text-[11px] font-semibold text-gray-500 dark:text-zinc-400 bg-gray-50/70 dark:bg-zinc-950/60">
                        <th className="py-3 px-5">Pedido & Data</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Itens</th>
                        <th className="py-3 px-4 text-right">Valor</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-zinc-800 text-xs">
                      {orders.map((order) => {
                        const stMeta = STATUS_META[order.status];
                        const waUrl = buildCustomerWhatsappUrl(order, data?.layout.storeName || data?.shop.name || 'Loja Virtual');
                        return (
                          <tr
                            key={order.id}
                            className="hover:bg-gray-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                          >
                            <td className="py-3.5 px-5 align-middle">
                              <div className="font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                                #{order.orderNumber}
                              </div>
                              <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums mt-0.5">
                                {formatDateTimeBR(order.createdAt)}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 align-middle">
                              <div className="font-semibold text-gray-900 dark:text-white">
                                {order.customerName}
                              </div>
                              <div className="text-[11px] text-gray-500 dark:text-zinc-400">
                                {order.customerPhone || (order.source === 'manual' ? 'Venda manual' : 'Via vitrine')} ·{' '}
                                {PAYMENT_LABELS[order.paymentMethod]}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 align-middle max-w-[260px]">
                              <div className="text-gray-800 dark:text-zinc-200 truncate">
                                {order.items.map((it) => `${it.quantity}x ${it.productName}`).join(', ')}
                              </div>
                              <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                                {order.itemsCount} {order.itemsCount === 1 ? 'unidade' : 'unidades'}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 align-middle text-right font-bold font-mono tabular-nums text-gray-900 dark:text-white whitespace-nowrap">
                              {formatBRL(order.totalAmount)}
                            </td>
                            <td className="py-3.5 px-4 align-middle">
                              <div className="inline-flex items-center gap-2">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${stMeta.dotClass}`} aria-hidden="true" />
                                <select
                                  aria-label={`Status do pedido ${order.orderNumber}`}
                                  value={order.status}
                                  disabled={updatingOrderId === order.id}
                                  onChange={(e) =>
                                    handleStatusChange(order.id, e.target.value as VirtualStoreOrderStatus)
                                  }
                                  className={`bg-transparent font-semibold text-xs focus:outline-none cursor-pointer ${stMeta.textClass}`}
                                >
                                  {(Object.keys(STATUS_META) as VirtualStoreOrderStatus[]).map((key) => (
                                    <option key={key} value={key} className="text-gray-900 bg-white dark:text-white dark:bg-zinc-900">
                                      {STATUS_META[key].label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>
                            <td className="py-3.5 px-5 align-middle">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedOrder(order)}
                                  aria-label={`Ver detalhes do pedido ${order.orderNumber}`}
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Falar com ${order.customerName} no WhatsApp`}
                                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-zinc-700 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(order)}
                                  aria-label={`Excluir pedido ${order.orderNumber}`}
                                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-zinc-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Cards Mobile */}
                <div className="md:hidden divide-y divide-gray-200 dark:divide-zinc-800">
                  {orders.map((order) => {
                    const stMeta = STATUS_META[order.status];
                    return (
                      <div key={order.id} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                              #{order.orderNumber} · {order.customerName}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums mt-0.5">
                              {formatDateTimeBR(order.createdAt)} · {PAYMENT_LABELS[order.paymentMethod]}
                            </div>
                          </div>
                          <div className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                            {formatBRL(order.totalAmount)}
                          </div>
                        </div>

                        <p className="text-xs text-gray-600 dark:text-zinc-300 line-clamp-2">
                          {order.items.map((it) => `${it.quantity}x ${it.productName}`).join(', ')}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="inline-flex items-center gap-2">
                            <span className={`w-2 h-2 rounded-full ${stMeta.dotClass}`} aria-hidden="true" />
                            <select
                              aria-label={`Status do pedido ${order.orderNumber}`}
                              value={order.status}
                              disabled={updatingOrderId === order.id}
                              onChange={(e) =>
                                handleStatusChange(order.id, e.target.value as VirtualStoreOrderStatus)
                              }
                              className={`bg-transparent font-semibold text-xs focus:outline-none ${stMeta.textClass}`}
                            >
                              {(Object.keys(STATUS_META) as VirtualStoreOrderStatus[]).map((key) => (
                                <option key={key} value={key} className="text-gray-900 bg-white dark:text-white dark:bg-zinc-900">
                                  {STATUS_META[key].label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200"
                            >
                              Detalhes
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(order)}
                              aria-label={`Excluir pedido ${order.orderNumber}`}
                              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-zinc-700 text-red-600 dark:text-red-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Modal de Detalhes do Pedido */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <div className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                  Pedido #{selectedOrder.orderNumber} · {formatDateTimeBR(selectedOrder.createdAt)}
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white font-serif">
                  {selectedOrder.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Fechar detalhes do pedido"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              <div className="grid grid-cols-2 gap-3 text-gray-600 dark:text-zinc-300">
                <div>
                  <span className="text-gray-400 dark:text-zinc-500 block">Origem</span>
                  <strong className="text-gray-900 dark:text-white">
                    {selectedOrder.source === 'manual' ? 'Registro manual' : 'Vitrine online'}
                  </strong>
                </div>
                <div>
                  <span className="text-gray-400 dark:text-zinc-500 block">Pagamento</span>
                  <strong className="text-gray-900 dark:text-white">
                    {PAYMENT_LABELS[selectedOrder.paymentMethod]}
                  </strong>
                </div>
                {selectedOrder.customerPhone && (
                  <div className="col-span-2">
                    <span className="text-gray-400 dark:text-zinc-500 block">WhatsApp / Telefone</span>
                    <strong className="text-gray-900 dark:text-white tabular-nums">
                      {selectedOrder.customerPhone}
                    </strong>
                  </div>
                )}
                {selectedOrder.customerNotes && (
                  <div className="col-span-2">
                    <span className="text-gray-400 dark:text-zinc-500 block">Observações</span>
                    <p className="text-gray-800 dark:text-zinc-200 mt-0.5 leading-relaxed">
                      {selectedOrder.customerNotes}
                    </p>
                  </div>
                )}
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800 pt-4 space-y-2.5">
                <div className="font-bold text-gray-900 dark:text-white">Itens do pedido</div>
                <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {selectedOrder.items.map((item, idx) => (
                    <li key={`${item.productId}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-900 dark:text-white">
                          {item.quantity}x {item.productName}
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                          {formatBRL(item.unitPrice)} un. · {item.categoryName}
                        </div>
                      </div>
                      <div className="font-bold font-mono tabular-nums text-gray-900 dark:text-white shrink-0">
                        {formatBRL(item.subtotal)}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-gray-200 dark:border-zinc-800 pt-3 flex items-center justify-between text-sm font-bold text-gray-900 dark:text-white">
                  <span>Total do pedido</span>
                  <span className="font-mono tabular-nums">{formatBRL(selectedOrder.totalAmount)}</span>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800 pt-4 space-y-2">
                <div className="font-bold text-gray-900 dark:text-white">Atualizar status</div>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(STATUS_META) as VirtualStoreOrderStatus[]).map((st) => {
                    const isCurrent = selectedOrder.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingOrderId === selectedOrder.id || isCurrent}
                        onClick={() => handleStatusChange(selectedOrder.id, st)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                          isCurrent
                            ? 'bg-gray-900 text-white border-gray-900 dark:bg-[#D4AF37] dark:text-black dark:border-[#D4AF37]'
                            : 'border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {STATUS_META[st].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              {(() => {
                const waUrl = buildCustomerWhatsappUrl(
                  selectedOrder,
                  data?.layout.storeName || data?.shop.name || 'Loja Virtual'
                );
                return waUrl ? (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Chamar cliente no WhatsApp</span>
                  </a>
                ) : (
                  <span className="text-xs text-gray-400 dark:text-zinc-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Sem telefone informado
                  </span>
                );
              })()}
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Registro Manual de Pedido */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveManualOrder}
            className="w-full max-w-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white font-serif">
                  Registrar pedido da loja
                </h3>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Lance uma venda do balcão ou WhatsApp diretamente no painel da loja.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Fechar formulário"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                    Nome do cliente
                  </label>
                  <input
                    type="text"
                    value={manualCustomerName}
                    onChange={(e) => setManualCustomerName(e.target.value)}
                    placeholder="Ex: Carlos Mendes"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                    WhatsApp (opcional)
                  </label>
                  <input
                    type="tel"
                    value={manualCustomerPhone}
                    onChange={(e) => setManualCustomerPhone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                    Data do pedido
                  </label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white tabular-nums focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                    Forma de pagamento
                  </label>
                  <select
                    value={manualPayment}
                    onChange={(e) => setManualPayment(e.target.value as VirtualStorePaymentMethod)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                  >
                    {(Object.keys(PAYMENT_LABELS) as VirtualStorePaymentMethod[]).map((pm) => (
                      <option key={pm} value={pm}>
                        {PAYMENT_LABELS[pm]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                    Status inicial
                  </label>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as VirtualStoreOrderStatus)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                  >
                    {(Object.keys(STATUS_META) as VirtualStoreOrderStatus[])
                      .filter((st) => st !== 'cancelled')
                      .map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st].label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Seleção de Produtos */}
              <div className="space-y-2.5 pt-1">
                <label className="block font-semibold text-gray-700 dark:text-zinc-300">
                  Produtos do pedido
                </label>
                {activeCatalogProducts.length === 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Nenhum produto ativo com estoque disponível. Cadastre produtos em "Estoque e Valores".
                  </p>
                ) : (
                  <div className="flex items-center gap-2">
                    <select
                      value={manualProductPick}
                      onChange={(e) => setManualProductPick(e.target.value)}
                      className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                    >
                      {activeCatalogProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {formatBRL(p.price)} (estoque: {p.stock})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={addManualProductLine}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gray-900 dark:bg-zinc-800 text-white text-xs font-semibold hover:opacity-90 whitespace-nowrap"
                    >
                      + Adicionar
                    </button>
                  </div>
                )}

                {manualItems.length > 0 && (
                  <ul className="divide-y divide-gray-100 dark:divide-zinc-800 border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                    {manualItems.map((line) => {
                      const prod = (data?.products || []).find((p) => p.id === line.productId);
                      if (!prod) return null;
                      return (
                        <li key={line.productId} className="p-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-gray-900 dark:text-white truncate">
                              {prod.name}
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                              {formatBRL(prod.price)} un.
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="number"
                              min={1}
                              max={prod.stock}
                              value={line.quantity}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(prod.stock, Number(e.target.value) || 1));
                                setManualItems((prev) =>
                                  prev.map((i) =>
                                    i.productId === line.productId ? { ...i, quantity: val } : i
                                  )
                                );
                              }}
                              className="w-16 min-h-[34px] px-2 py-1 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-center font-mono tabular-nums"
                            />
                            <span className="w-20 text-right font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                              {formatBRL(prod.price * line.quantity)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setManualItems((prev) =>
                                  prev.filter((i) => i.productId !== line.productId)
                                )
                              }
                              aria-label={`Remover ${prod.name}`}
                              className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div>
                <label className="block font-semibold text-gray-700 dark:text-zinc-300 mb-1">
                  Observações (opcional)
                </label>
                <textarea
                  rows={2}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Ex: Retirada no balcão após o atendimento"
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <span className="text-[11px] text-gray-500 dark:text-zinc-400 block">Total do pedido</span>
                <span className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                  {formatBRL(manualTotalPreview)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={manualSaving || manualItems.length === 0}
                  className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {manualSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Salvar pedido</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Excluir pedido da loja"
        description={
          deleteTarget
            ? `Tem certeza que deseja excluir o pedido #${deleteTarget.orderNumber} de ${deleteTarget.customerName} (${formatBRL(deleteTarget.totalAmount)})? Esta ação não pode ser desfeita.`
            : ''
        }
        confirmLabel="Excluir pedido"
        cancelLabel="Cancelar"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

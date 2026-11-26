import React, { useEffect, useState } from 'react';
import { Save, Upload, Sparkles, Check, Trash2, Clock, Bike } from 'lucide-react';
import { toast } from 'sonner';
import MenuAdminHeader, { uploadMenuImage } from '../../components/MenuAdminHeader';
import {
  DIGITAL_MENU_PAYMENT_LABELS,
  formatBRL,
  isLightHex,
  type DigitalMenuLayout,
  type DigitalMenuPaymentMethod
} from '../../lib/digitalMenu';

const THEME_PRESETS = [
  {
    name: 'Anota AI Clássico',
    primaryColor: '#EA1D2C',
    backgroundColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#111827'
  },
  {
    name: 'Burger Artesanal Dark',
    primaryColor: '#F59E0B',
    backgroundColor: '#111113',
    surfaceColor: '#1B1B1F',
    textColor: '#F9FAFB'
  },
  {
    name: 'Pizzaria & Trattoria',
    primaryColor: '#15803D',
    backgroundColor: '#FAF8F5',
    surfaceColor: '#FFFFFF',
    textColor: '#1C1917'
  }
];

const ALL_PAYMENTS: DigitalMenuPaymentMethod[] = [
  'pix',
  'cartao_credito',
  'cartao_debito',
  'dinheiro'
];

export default function MenuLayoutConfig() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [uploadingField, setUploadingField] = useState<'logo' | 'banner' | null>(null);

  const [shopId, setShopId] = useState('');
  const [shopSlug, setShopSlug] = useState('');
  const [layout, setLayout] = useState<DigitalMenuLayout | null>(null);
  const [categoriesCount, setCategoriesCount] = useState(0);
  const [itemsCount, setItemsCount] = useState(0);

  const loadMenu = async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/menu', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível carregar o cardápio.');
        return;
      }
      const resolvedLayout = json.menu?.layout || json.layout || null;
      const resolvedCats = json.menu?.categories || json.categories || [];
      const resolvedItems = json.menu?.items || json.items || [];
      setShopId(json.shop?.id || '');
      setShopSlug(json.shop?.slug || '');
      setLayout(resolvedLayout);
      setCategoriesCount(Array.isArray(resolvedCats) ? resolvedCats.length : 0);
      setItemsCount(Array.isArray(resolvedItems) ? resolvedItems.length : 0);
    } catch {
      toast.error('Erro de conexão ao carregar configurações.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMenu();
  }, []);

  const handleUpload = async (file: File, field: 'logo' | 'banner') => {
    if (!shopId || !layout) return;
    setUploadingField(field);
    try {
      const url = await uploadMenuImage(file, field, shopId);
      setLayout({
        ...layout,
        [field === 'logo' ? 'logoUrl' : 'bannerUrl']: url
      });
      toast.success(field === 'logo' ? 'Logo enviada!' : 'Banner enviado!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao enviar imagem.');
    } finally {
      setUploadingField(null);
    }
  };

  const togglePayment = (method: DigitalMenuPaymentMethod) => {
    if (!layout) return;
    const exists = layout.acceptedPayments.includes(method);
    const next = exists
      ? layout.acceptedPayments.filter((p) => p !== method)
      : [...layout.acceptedPayments, method];
    if (next.length === 0) {
      toast.info('Mantenha pelo menos uma forma de pagamento ativa.');
      return;
    }
    setLayout({ ...layout, acceptedPayments: next });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!layout) return;
    const token = localStorage.getItem('token');
    setSaving(true);
    try {
      const res = await fetch('/api/admin/menu/layout', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(layout)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível salvar o layout.');
        return;
      }
      setLayout(json.layout || layout);
      toast.success('Configurações do cardápio salvas!');
    } catch {
      toast.error('Erro de conexão ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemo = async () => {
    const token = localStorage.getItem('token');
    setSeeding(true);
    try {
      const res = await fetch('/api/admin/menu/seed-demo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ overwrite: false })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível carregar o cardápio de exemplo.');
        return;
      }
      const nextLayout = json.menu?.layout || json.layout || layout;
      const cats = json.categoriesCount ?? json.categories?.length ?? 0;
      const items = json.itemsCount ?? json.items?.length ?? 0;
      setLayout(nextLayout);
      setCategoriesCount(cats);
      setItemsCount(items);
      toast.success(`Cardápio de exemplo pronto (${cats} categorias e ${items} itens)!`);
    } catch {
      toast.error('Erro de conexão ao carregar exemplo.');
    } finally {
      setSeeding(false);
    }
  };

  if (loading || !layout) {
    return (
      <div className="space-y-6">
        <MenuAdminHeader
          title="Layout & Entrega"
          description="Carregando configurações do cardápio virtual..."
        />
        <div className="p-10 text-center text-xs text-gray-400">Carregando...</div>
      </div>
    );
  }

  const previewIsSurfaceLight = isLightHex(layout.surfaceColor);
  const previewSubtle = previewIsSurfaceLight ? 'rgba(17,24,39,0.62)' : 'rgba(255,255,255,0.68)';

  return (
    <div className="space-y-6 pb-10">
      <MenuAdminHeader
        shopSlug={shopSlug}
        menuEnabled={layout.enabled}
        isOpen={layout.isOpen}
        title="Layout, Entrega & Pagamento"
        description="Configure a identidade visual, horário de funcionamento, taxas de entrega, formas de pagamento e WhatsApp de recebimento."
      />

      {/* Quick Demo Seeder Banner */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#B8901F] dark:text-[#D4AF37]" />
            <span>Cardápio de exemplo pronto para testar</span>
          </div>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {itemsCount > 0
              ? `Você tem ${categoriesCount} categorias e ${itemsCount} itens cadastrados. Este botão completa itens de demonstração faltantes (combos, hambúrgueres, hot dogs, porções, sobremesas e bebidas com adicionais) sem apagar os seus.`
              : 'Carregue automaticamente 6 categorias e 18 itens completos com fotos, promoções e grupos de adicionais no estilo Anota AI.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleSeedDemo}
          disabled={seeding}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-gray-300 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs font-bold text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {seeding ? 'Carregando...' : 'Carregar cardápio de exemplo'}
        </button>
      </div>

      {/* Live Mini Preview of the Storefront Header */}
      <div className="rounded-2xl overflow-hidden border border-gray-200 dark:border-zinc-800 shadow-sm">
        <div
          className="p-4 sm:p-5"
          style={{ backgroundColor: layout.backgroundColor, color: layout.textColor }}
        >
          <div
            className="max-w-xl mx-auto rounded-2xl overflow-hidden shadow-sm"
            style={{
              backgroundColor: layout.surfaceColor,
              border: `1px solid ${previewIsSurfaceLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.12)'}`
            }}
          >
            <div className="h-24 sm:h-28 w-full relative overflow-hidden bg-zinc-900">
              {layout.bannerUrl ? (
                <img
                  src={layout.bannerUrl}
                  alt="Prévia da capa"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full"
                  style={{
                    background: `linear-gradient(135deg, ${layout.primaryColor} 0%, #18181B 100%)`
                  }}
                />
              )}
              <span className="absolute top-2 left-2.5 text-[10px] font-bold uppercase tracking-wider text-white/90 bg-black/55 px-2 py-0.5 rounded">
                Prévia ao vivo
              </span>
            </div>

            <div className="px-4 pb-4">
              <div className="flex items-end gap-3 -mt-7 relative z-10">
                <div
                  className="w-14 h-14 rounded-xl overflow-hidden shrink-0 shadow flex items-center justify-center"
                  style={{
                    backgroundColor: layout.surfaceColor,
                    border: `3px solid ${layout.surfaceColor}`
                  }}
                >
                  {layout.logoUrl ? (
                    <img
                      src={layout.logoUrl}
                      alt="Prévia da logo"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span
                      className="w-full h-full flex items-center justify-center font-bold text-lg"
                      style={{ backgroundColor: `${layout.primaryColor}18`, color: layout.primaryColor }}
                    >
                      {(layout.menuName || 'C').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-0 pt-7">
                  <div className="text-base font-bold truncate">{layout.menuName || 'Seu Cardápio'}</div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium tabular-nums">
                <span className={layout.isOpen ? 'text-emerald-600 font-bold' : 'text-red-600 font-bold'}>
                  {layout.isOpen ? 'Aberto agora' : 'Fechado no momento'}
                </span>
                <span style={{ color: previewSubtle }}>·</span>
                <span className="inline-flex items-center gap-1" style={{ color: previewSubtle }}>
                  <Clock className="w-3 h-3" /> {layout.estimatedDeliveryTime}
                </span>
                <span style={{ color: previewSubtle }}>·</span>
                <span className="inline-flex items-center gap-1" style={{ color: previewSubtle }}>
                  <Bike className="w-3 h-3" />{' '}
                  {layout.deliveryFee > 0 ? `Entrega ${formatBRL(layout.deliveryFee)}` : 'Entrega grátis'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Status & Visibility */}
        <section className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-4">
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">
            Publicação e Status da Cozinha
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-gray-900 dark:text-white">Ativar Cardápio Virtual</div>
                <div className="text-[11px] text-gray-500 dark:text-zinc-400">Libera o link público /b/{shopSlug}/cardapio</div>
              </div>
              <input
                type="checkbox"
                checked={layout.enabled}
                onChange={(e) => setLayout({ ...layout, enabled: e.target.checked })}
                className="w-4 h-4 accent-[#D4AF37]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-gray-900 dark:text-white">Aberto para pedidos</div>
                <div className="text-[11px] text-gray-500 dark:text-zinc-400">Desligue para pausar novos pedidos</div>
              </div>
              <input
                type="checkbox"
                checked={layout.isOpen}
                onChange={(e) => setLayout({ ...layout, isOpen: e.target.checked })}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-gray-900 dark:text-white">Botão na página inicial</div>
                <div className="text-[11px] text-gray-500 dark:text-zinc-400">Mostra atalho abaixo do agendamento</div>
              </div>
              <input
                type="checkbox"
                checked={layout.showPublicButton}
                onChange={(e) => setLayout({ ...layout, showPublicButton: e.target.checked })}
                className="w-4 h-4 accent-[#D4AF37]"
              />
            </label>
          </div>
        </section>

        {/* Identity & Contact */}
        <section className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-4">
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">
            Identidade, Horário e WhatsApp
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Nome exibido no cardápio
              </label>
              <input
                type="text"
                value={layout.menuName}
                onChange={(e) => setLayout({ ...layout, menuName: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                WhatsApp para receber pedidos (com DDD)
              </label>
              <input
                type="tel"
                value={layout.whatsappNumber}
                onChange={(e) => setLayout({ ...layout, whatsappNumber: e.target.value })}
                placeholder="Ex: 5511999999999"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="md:col-span-2 space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Descrição curta da casa
              </label>
              <textarea
                rows={2}
                value={layout.description}
                onChange={(e) => setLayout({ ...layout, description: e.target.value })}
                className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37] resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Horário de funcionamento
              </label>
              <input
                type="text"
                value={layout.openingHoursText}
                onChange={(e) => setLayout({ ...layout, openingHoursText: e.target.value })}
                placeholder="Terça a Domingo · 18h às 23h30"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Endereço (exibido em Informações)
              </label>
              <input
                type="text"
                value={layout.address}
                onChange={(e) => setLayout({ ...layout, address: e.target.value })}
                placeholder="Rua Exemplo, 123 - Centro"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Texto do botão na página principal
              </label>
              <input
                type="text"
                value={layout.buttonLabel}
                onChange={(e) => setLayout({ ...layout, buttonLabel: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>

          {/* Logo & Banner */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-14 h-14 rounded-xl bg-gray-100 dark:bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {layout.logoUrl ? (
                    <img src={layout.logoUrl} alt="Logo" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[11px] text-gray-400">Logo</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-900 dark:text-white">Logo do cardápio</div>
                  <div className="text-[11px] text-gray-500 dark:text-zinc-400">Quadrada 1:1</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {layout.logoUrl && (
                  <button
                    type="button"
                    onClick={() => setLayout({ ...layout, logoUrl: null })}
                    aria-label="Remover logo"
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <label className="cursor-pointer px-3 py-2 rounded-lg bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingField === 'logo' ? 'Enviando...' : 'Enviar'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUpload(f, 'logo');
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-24 h-14 rounded-xl bg-gray-100 dark:bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {layout.bannerUrl ? (
                    <img src={layout.bannerUrl} alt="Banner" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[11px] text-gray-400">Banner</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-900 dark:text-white">Capa do topo</div>
                  <div className="text-[11px] text-gray-500 dark:text-zinc-400">Horizontal 16:9</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {layout.bannerUrl && (
                  <button
                    type="button"
                    onClick={() => setLayout({ ...layout, bannerUrl: null })}
                    aria-label="Remover banner"
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <label className="cursor-pointer px-3 py-2 rounded-lg bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingField === 'banner' ? 'Enviando...' : 'Enviar'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUpload(f, 'banner');
                    }}
                  />
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Delivery & Payment */}
        <section className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-4">
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">
            Entrega, Retirada e Formas de Pagamento
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Tempo estimado
              </label>
              <input
                type="text"
                value={layout.estimatedDeliveryTime}
                onChange={(e) => setLayout({ ...layout, estimatedDeliveryTime: e.target.value })}
                placeholder="35-50 min"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Taxa de entrega (R$)
              </label>
              <input
                type="number"
                min={0}
                step="0.50"
                value={layout.deliveryFee}
                onChange={(e) => setLayout({ ...layout, deliveryFee: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37] tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Entrega grátis acima de (R$)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                value={layout.freeDeliveryAbove ?? ''}
                onChange={(e) =>
                  setLayout({
                    ...layout,
                    freeDeliveryAbove: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0)
                  })
                }
                placeholder="Opcional"
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37] tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Pedido mínimo delivery (R$)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                value={layout.minOrderValue}
                onChange={(e) => setLayout({ ...layout, minOrderValue: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37] tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={layout.acceptsDelivery}
                onChange={(e) => setLayout({ ...layout, acceptsDelivery: e.target.checked })}
                className="w-4 h-4 accent-[#D4AF37]"
              />
              <span>Aceita entrega (Delivery)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={layout.acceptsPickup}
                onChange={(e) => setLayout({ ...layout, acceptsPickup: e.target.checked })}
                className="w-4 h-4 accent-[#D4AF37]"
              />
              <span>Aceita retirada no balcão</span>
            </label>
          </div>

          <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-zinc-800">
            <div className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
              Formas de pagamento aceitas
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_PAYMENTS.map((method) => {
                const active = layout.acceptedPayments.includes(method);
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => togglePayment(method)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                      active
                        ? 'bg-black text-white border-black dark:bg-[#D4AF37] dark:text-black dark:border-[#D4AF37]'
                        : 'bg-gray-50 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 border-gray-200 dark:border-zinc-700'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    <span>{DIGITAL_MENU_PAYMENT_LABELS[method]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
              Chave PIX (exibida no checkout quando cliente escolhe PIX)
            </label>
            <input
              type="text"
              value={layout.pixKey}
              onChange={(e) => setLayout({ ...layout, pixKey: e.target.value })}
              placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
              className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
            />
          </div>
        </section>

        {/* Colors */}
        <section className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-gray-900 dark:text-white">Cores da vitrine</h2>
            <div className="flex flex-wrap gap-1.5">
              {THEME_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    setLayout({
                      ...layout,
                      primaryColor: preset.primaryColor,
                      backgroundColor: preset.backgroundColor,
                      surfaceColor: preset.surfaceColor,
                      textColor: preset.textColor
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { key: 'primaryColor' as const, label: 'Cor principal (CTA)' },
              { key: 'backgroundColor' as const, label: 'Fundo da página' },
              { key: 'surfaceColor' as const, label: 'Fundo dos cartões' },
              { key: 'textColor' as const, label: 'Cor do texto' }
            ].map((c) => (
              <label
                key={c.key}
                className="flex items-center gap-2.5 p-2.5 rounded-xl border border-gray-200 dark:border-zinc-800 cursor-pointer"
              >
                <input
                  type="color"
                  value={layout[c.key]}
                  onChange={(e) => setLayout({ ...layout, [c.key]: e.target.value })}
                  className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                />
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-gray-700 dark:text-zinc-300 truncate">{c.label}</div>
                  <div className="text-[11px] font-mono text-gray-400 uppercase">{layout[c.key]}</div>
                </div>
              </label>
            ))}
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Salvando...' : 'Salvar configurações'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

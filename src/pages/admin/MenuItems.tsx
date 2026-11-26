import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Upload,
  Search,
  UtensilsCrossed,
  Star,
  Copy,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import { toast } from 'sonner';
import MenuAdminHeader, { uploadMenuImage } from '../../components/MenuAdminHeader';
import ConfirmModal from '../../components/ConfirmModal';
import {
  formatBRL,
  type DigitalMenuAddonGroup,
  type DigitalMenuCategory,
  type DigitalMenuItem,
  type DigitalMenuLayout
} from '../../lib/digitalMenu';

const ADDON_PRESETS: Record<'ponto' | 'pao' | 'extras' | 'molhos' | 'bebida', () => DigitalMenuAddonGroup> = {
  ponto: () => ({
    id: `mgrp_${Date.now()}_ponto`,
    title: 'Ponto da carne',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: `mopt_${Date.now()}_1`, name: 'Ao ponto (recomendado)', price: 0, available: true },
      { id: `mopt_${Date.now()}_2`, name: 'Mal passado', price: 0, available: true },
      { id: `mopt_${Date.now()}_3`, name: 'Bem passado', price: 0, available: true }
    ]
  }),
  pao: () => ({
    id: `mgrp_${Date.now()}_pao`,
    title: 'Escolha o pão',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: `mopt_${Date.now()}_p1`, name: 'Pão Brioche na manteiga', price: 0, available: true },
      { id: `mopt_${Date.now()}_p2`, name: 'Pão Australiano', price: 2.0, available: true },
      { id: `mopt_${Date.now()}_p3`, name: 'Pão Tradicional com gergelim', price: 0, available: true }
    ]
  }),
  extras: () => ({
    id: `mgrp_${Date.now()}_extras`,
    title: 'Turbine seu lanche',
    required: false,
    minSelect: 0,
    maxSelect: 5,
    options: [
      { id: `mopt_${Date.now()}_e1`, name: 'Bacon crocante extra', price: 6.0, available: true },
      { id: `mopt_${Date.now()}_e2`, name: 'Queijo cheddar extra', price: 5.5, available: true },
      { id: `mopt_${Date.now()}_e3`, name: 'Hambúrguer extra 150g', price: 11.0, available: true },
      { id: `mopt_${Date.now()}_e4`, name: 'Cebola caramelizada', price: 4.0, available: true }
    ]
  }),
  molhos: () => ({
    id: `mgrp_${Date.now()}_molhos`,
    title: 'Molhos extras',
    required: false,
    minSelect: 0,
    maxSelect: 3,
    options: [
      { id: `mopt_${Date.now()}_m1`, name: 'Maionese verde da casa', price: 3.0, available: true },
      { id: `mopt_${Date.now()}_m2`, name: 'Barbecue defumado', price: 3.0, available: true },
      { id: `mopt_${Date.now()}_m3`, name: 'Cheddar cremoso', price: 4.5, available: true }
    ]
  }),
  bebida: () => ({
    id: `mgrp_${Date.now()}_bebida`,
    title: 'Escolha sua bebida do combo',
    required: true,
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: `mopt_${Date.now()}_b1`, name: 'Refrigerante Cola Lata 350ml', price: 0, available: true },
      { id: `mopt_${Date.now()}_b2`, name: 'Refrigerante Cola Zero 350ml', price: 0, available: true },
      { id: `mopt_${Date.now()}_b3`, name: 'Guaraná Lata 350ml', price: 0, available: true },
      { id: `mopt_${Date.now()}_b4`, name: 'Suco Natural de Laranja 400ml', price: 3.5, available: true }
    ]
  })
};

export default function MenuItems() {
  const [loading, setLoading] = useState(true);
  const [shopId, setShopId] = useState('');
  const [shopSlug, setShopSlug] = useState('');
  const [layout, setLayout] = useState<DigitalMenuLayout | null>(null);
  const [categories, setCategories] = useState<DigitalMenuCategory[]>([]);
  const [items, setItems] = useState<DigitalMenuItem[]>([]);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [filterCat, setFilterCat] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DigitalMenuItem | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [price, setPrice] = useState('');
  const [promoPrice, setPromoPrice] = useState('');
  const [serves, setServes] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [featured, setFeatured] = useState(false);
  const [available, setAvailable] = useState(true);
  const [active, setActive] = useState(true);
  const [addonGroups, setAddonGroups] = useState<DigitalMenuAddonGroup[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<DigitalMenuItem | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadData = async () => {
    const token = localStorage.getItem('token');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/menu', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível carregar os itens do cardápio.');
        return;
      }
      setShopId(json.shop?.id || '');
      setShopSlug(json.shop?.slug || '');
      setLayout(json.menu?.layout || json.layout || null);
      setCategories(json.menu?.categories || json.categories || []);
      setItems(json.menu?.items || json.items || []);
    } catch {
      toast.error('Erro de conexão ao carregar itens.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const catNameById = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filterCat !== 'all' && it.categoryId !== filterCat) return false;
      if (q && !it.name.toLowerCase().includes(q) && !it.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, filterCat, search]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setCategoryId(categories[0]?.id || '');
    setPrice('');
    setPromoPrice('');
    setServes('');
    setImageUrl(null);
    setFeatured(false);
    setAvailable(true);
    setActive(true);
    setAddonGroups([]);
    setModalOpen(true);
  };

  const openEdit = (it: DigitalMenuItem) => {
    setEditing(it);
    setName(it.name);
    setDescription(it.description);
    setCategoryId(it.categoryId || '');
    setPrice(String(it.price));
    setPromoPrice(it.promoPrice !== null ? String(it.promoPrice) : '');
    setServes(it.serves);
    setImageUrl(it.imageUrl);
    setFeatured(it.featured);
    setAvailable(it.available);
    setActive(it.active);
    setAddonGroups(JSON.parse(JSON.stringify(it.addonGroups || [])));
    setModalOpen(true);
  };

  const handlePhotoUpload = async (file: File) => {
    if (!shopId) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadMenuImage(file, 'item', shopId);
      setImageUrl(url);
      toast.success('Foto enviada!');
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao enviar foto.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleQuickPatch = async (
    it: DigitalMenuItem,
    patch: { available?: boolean; featured?: boolean },
    successMsg: string
  ) => {
    const token = localStorage.getItem('token');
    setBusyItemId(it.id);
    try {
      const res = await fetch(`/api/admin/menu/items/${encodeURIComponent(it.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: it.name,
          price: it.price,
          ...patch
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível atualizar o item.');
        return;
      }
      toast.success(successMsg);
      if (Array.isArray(json.items)) setItems(json.items);
      else loadData();
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDuplicateItem = async (it: DigitalMenuItem) => {
    const token = localStorage.getItem('token');
    setBusyItemId(it.id);
    try {
      const res = await fetch('/api/admin/menu/items', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: `${it.name} (Cópia)`,
          description: it.description,
          categoryId: it.categoryId,
          price: it.price,
          promoPrice: it.promoPrice,
          serves: it.serves,
          imageUrl: it.imageUrl,
          featured: false,
          available: it.available,
          active: it.active,
          addonGroups: it.addonGroups
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível duplicar o item.');
        return;
      }
      toast.success(`"${it.name}" duplicado com todos os adicionais!`);
      if (Array.isArray(json.items)) setItems(json.items);
      else loadData();
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setBusyItemId(null);
    }
  };

  const addEmptyGroup = () => {
    setAddonGroups((prev) => [
      ...prev,
      {
        id: `mgrp_${Date.now()}_${prev.length + 1}`,
        title: 'Novo grupo de adicionais',
        required: false,
        minSelect: 0,
        maxSelect: 3,
        options: [
          { id: `mopt_${Date.now()}_1`, name: 'Opção 1', price: 0, available: true }
        ]
      }
    ]);
  };

  const moveGroup = (gIdx: number, direction: -1 | 1) => {
    const target = gIdx + direction;
    if (target < 0 || target >= addonGroups.length) return;
    setAddonGroups((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(gIdx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const updateGroup = (idx: number, patch: Partial<DigitalMenuAddonGroup>) => {
    setAddonGroups((prev) =>
      prev.map((g, i) => {
        if (i !== idx) return g;
        const next = { ...g, ...patch };
        if (next.required && next.minSelect < 1) next.minSelect = 1;
        if (next.maxSelect < next.minSelect) next.maxSelect = Math.max(1, next.minSelect);
        return next;
      })
    );
  };

  const removeGroup = (idx: number) => {
    setAddonGroups((prev) => prev.filter((_, i) => i !== idx));
  };

  const addOptionToGroup = (gIdx: number) => {
    setAddonGroups((prev) =>
      prev.map((g, i) =>
        i === gIdx
          ? {
              ...g,
              options: [
                ...g.options,
                { id: `mopt_${Date.now()}_${g.options.length + 1}`, name: '', price: 0, available: true }
              ]
            }
          : g
      )
    );
  };

  const updateOptionInGroup = (
    gIdx: number,
    oIdx: number,
    patch: { name?: string; price?: number; available?: boolean }
  ) => {
    setAddonGroups((prev) =>
      prev.map((g, i) =>
        i === gIdx
          ? {
              ...g,
              options: g.options.map((o, j) => (j === oIdx ? { ...o, ...patch } : o))
            }
          : g
      )
    );
  };

  const removeOptionFromGroup = (gIdx: number, oIdx: number) => {
    setAddonGroups((prev) =>
      prev.map((g, i) =>
        i === gIdx ? { ...g, options: g.options.filter((_, j) => j !== oIdx) } : g
      )
    );
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = Number(String(price).replace(',', '.'));
    const parsedPromo = promoPrice.trim() ? Number(String(promoPrice).replace(',', '.')) : null;

    if (name.trim().length < 2) {
      toast.error('Informe o nome do item.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.error('Informe um preço válido.');
      return;
    }

    const token = localStorage.getItem('token');
    setSaving(true);
    try {
      const url = editing
        ? `/api/admin/menu/items/${encodeURIComponent(editing.id)}`
        : '/api/admin/menu/items';
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          categoryId: categoryId || null,
          price: parsedPrice,
          promoPrice: parsedPromo,
          serves: serves.trim(),
          imageUrl,
          featured,
          available,
          active,
          addonGroups
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível salvar o item.');
        return;
      }
      toast.success(editing ? 'Item atualizado!' : 'Item criado no cardápio!');
      setModalOpen(false);
      if (Array.isArray(json.items)) setItems(json.items);
      else loadData();
    } catch {
      toast.error('Erro de conexão ao salvar item.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!deleting) return;
    const token = localStorage.getItem('token');
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/admin/menu/items/${encodeURIComponent(deleting.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível excluir o item.');
        return;
      }
      toast.success('Item removido do cardápio.');
      setDeleting(null);
      if (Array.isArray(json.items)) setItems(json.items);
      else loadData();
    } catch {
      toast.error('Erro de conexão ao excluir item.');
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      <MenuAdminHeader
        shopSlug={shopSlug}
        menuEnabled={layout?.enabled}
        isOpen={layout?.isOpen}
        title="Itens & Grupos de Adicionais"
        description="Cadastre lanches, combos, bebidas e personalize grupos de adicionais obrigatórios ou opcionais como no Anota AI."
      />

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar item..."
              className="w-full h-10 pl-8 pr-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs outline-none focus:border-[#D4AF37]"
            />
          </div>
          <select
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value)}
            className="h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold outline-none focus:border-[#D4AF37]"
          >
            <option value="all">Todas categorias ({items.length})</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({items.filter((it) => it.categoryId === c.id).length})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 transition-opacity whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Novo item</span>
        </button>
      </div>

      {/* Items List */}
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-gray-400">Carregando itens...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <UtensilsCrossed className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto" />
            <div className="text-sm font-bold text-gray-800 dark:text-zinc-200">
              Nenhum item encontrado
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Cadastre seu primeiro item ou carregue o cardápio de exemplo na aba Layout &amp; Entrega.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {filteredItems.map((it) => {
              const isBusy = busyItemId === it.id;
              return (
                <div
                  key={it.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div className="w-16 h-16 rounded-xl bg-gray-100 dark:bg-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                      {it.imageUrl ? (
                        <img
                          src={it.imageUrl}
                          alt={it.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UtensilsCrossed className="w-5 h-5 text-gray-400" />
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
                          {it.name}
                        </span>
                        {it.featured && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#B8901F] dark:text-[#D4AF37]">
                            <Star className="w-3 h-3 fill-current" /> Destaque
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                        <span>{(it.categoryId && catNameById.get(it.categoryId)) || 'Sem categoria'}</span>
                        <span>·</span>
                        <span className="font-bold text-gray-900 dark:text-white">
                          {formatBRL(it.promoPrice ?? it.price)}
                        </span>
                        {it.promoPrice !== null && (
                          <span className="line-through text-gray-400">{formatBRL(it.price)}</span>
                        )}
                        {it.serves && (
                          <>
                            <span>·</span>
                            <span>{it.serves}</span>
                          </>
                        )}
                      </div>
                      {it.addonGroups.length > 0 && (
                        <div className="text-[11px] text-gray-500 dark:text-zinc-400 truncate">
                          Adicionais: {it.addonGroups.map((g) => g.title).join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleQuickPatch(
                          it,
                          { featured: !it.featured },
                          !it.featured ? `${it.name} marcado como destaque!` : `${it.name} removido dos destaques.`
                        )
                      }
                      title={it.featured ? 'Remover dos destaques' : 'Destacar no topo do cardápio'}
                      aria-label={`Destacar ${it.name}`}
                      className={`h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors disabled:opacity-50 ${
                        it.featured
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#9A7410] dark:text-[#D4AF37]'
                          : 'border-gray-200 dark:border-zinc-700 text-gray-400 hover:text-gray-700 dark:hover:text-white'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${it.featured ? 'fill-current' : ''}`} />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleQuickPatch(
                          it,
                          { available: !it.available },
                          !it.available ? `${it.name} disponível novamente.` : `${it.name} pausado no cardápio.`
                        )
                      }
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-50 ${
                        it.available
                          ? 'border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30'
                          : 'border-amber-200 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30'
                      }`}
                    >
                      {it.available ? 'Disponível' : 'Pausado'}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDuplicateItem(it)}
                      title="Duplicar item com seus grupos de adicionais"
                      aria-label={`Duplicar ${it.name}`}
                      className="h-9 w-9 rounded-lg border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center disabled:opacity-50"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openEdit(it)}
                      className="h-9 px-3 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleting(it)}
                      aria-label={`Excluir ${it.name}`}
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

      {/* Create / Edit Item Modal + Addon Groups Builder */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveItem}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 sm:p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                {editing ? 'Editar item do cardápio' : 'Novo item do cardápio'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Photo + Basic Info */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-2">
                <div className="aspect-[4/3] w-full rounded-xl bg-gray-100 dark:bg-zinc-800 overflow-hidden flex items-center justify-center border border-gray-200 dark:border-zinc-700">
                  {imageUrl ? (
                    <img src={imageUrl} alt="Foto" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    <UtensilsCrossed className="w-7 h-7 text-gray-400" />
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="flex-1 cursor-pointer h-9 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-gray-100 dark:hover:bg-zinc-700">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingPhoto ? 'Enviando...' : 'Enviar foto'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handlePhotoUpload(f);
                      }}
                    />
                  </label>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl(null)}
                      aria-label="Remover foto do item"
                      className="h-9 w-9 rounded-xl border border-red-200 dark:border-red-900/50 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                    Nome do item
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Smash Duplo Cheddar & Bacon"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      Categoria
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                    >
                      <option value="">Sem categoria</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      Serve / Porção (opc.)
                    </label>
                    <input
                      type="text"
                      value={serves}
                      onChange={(e) => setServes(e.target.value)}
                      placeholder="Ex: Serve 1 pessoa"
                      className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      Preço normal (R$)
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      step="0.01"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      placeholder="32.90"
                      className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                      Preço promocional (opc.)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={promoPrice}
                      onChange={(e) => setPromoPrice(e.target.value)}
                      placeholder="27.90"
                      className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                Descrição e ingredientes
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Pão brioche selado na manteiga, 2 blends 100g, cheddar cremoso, bacon crocante..."
                className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm resize-none"
              />
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37]"
                />
                <span>Destacar no topo</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={available}
                  onChange={(e) => setAvailable(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                <span>Disponível hoje</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37]"
                />
                <span>Ativo no cardápio</span>
              </label>
            </div>

            {/* Addon Groups Builder */}
            <div className="space-y-3 pt-3 border-t border-gray-100 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-zinc-300">
                    Grupos de Adicionais &amp; Complementos ({addonGroups.length})
                  </h4>
                  <p className="text-[11px] text-gray-500 dark:text-zinc-400">
                    Crie grupos obrigatórios (ex: ponto da carne, pão, bebida) ou opcionais pagos.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddonGroups((p) => [...p, ADDON_PRESETS.ponto()])}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-zinc-800 text-[11px] font-semibold hover:bg-gray-200 dark:hover:bg-zinc-700"
                  >
                    + Ponto da carne
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddonGroups((p) => [...p, ADDON_PRESETS.pao()])}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-zinc-800 text-[11px] font-semibold hover:bg-gray-200 dark:hover:bg-zinc-700"
                  >
                    + Tipo de pão
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddonGroups((p) => [...p, ADDON_PRESETS.extras()])}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-zinc-800 text-[11px] font-semibold hover:bg-gray-200 dark:hover:bg-zinc-700"
                  >
                    + Adicionais
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddonGroups((p) => [...p, ADDON_PRESETS.molhos()])}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-zinc-800 text-[11px] font-semibold hover:bg-gray-200 dark:hover:bg-zinc-700"
                  >
                    + Molhos
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddonGroups((p) => [...p, ADDON_PRESETS.bebida()])}
                    className="px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-zinc-800 text-[11px] font-semibold hover:bg-gray-200 dark:hover:bg-zinc-700"
                  >
                    + Bebida
                  </button>
                  <button
                    type="button"
                    onClick={addEmptyGroup}
                    className="px-2.5 py-1 rounded-lg bg-black dark:bg-[#D4AF37] text-white dark:text-black text-[11px] font-bold"
                  >
                    + Grupo vazio
                  </button>
                </div>
              </div>

              {addonGroups.map((grp, gIdx) => (
                <div
                  key={grp.id}
                  className="p-3.5 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50/70 dark:bg-zinc-800/40 space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={grp.title}
                      onChange={(e) => updateGroup(gIdx, { title: e.target.value })}
                      placeholder="Título do grupo"
                      className="flex-1 min-w-[160px] h-9 px-2.5 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold"
                    />
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={grp.required}
                        onChange={(e) => updateGroup(gIdx, { required: e.target.checked })}
                        className="w-3.5 h-3.5 accent-[#D4AF37]"
                      />
                      <span>Obrigatório</span>
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px]">
                      <span>Mín</span>
                      <input
                        type="number"
                        min={grp.required ? 1 : 0}
                        max={20}
                        value={grp.minSelect}
                        onChange={(e) =>
                          updateGroup(gIdx, { minSelect: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-12 h-8 px-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center tabular-nums"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px]">
                      <span>Máx</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={grp.maxSelect}
                        onChange={(e) =>
                          updateGroup(gIdx, { maxSelect: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-12 h-8 px-1.5 rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-center tabular-nums"
                      />
                    </label>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={gIdx === 0}
                        onClick={() => moveGroup(gIdx, -1)}
                        aria-label="Mover grupo para cima"
                        className="p-1.5 text-gray-500 hover:bg-gray-200/70 dark:hover:bg-zinc-700 rounded disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={gIdx === addonGroups.length - 1}
                        onClick={() => moveGroup(gIdx, 1)}
                        aria-label="Mover grupo para baixo"
                        className="p-1.5 text-gray-500 hover:bg-gray-200/70 dark:hover:bg-zinc-700 rounded disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeGroup(gIdx)}
                        aria-label="Remover grupo"
                        className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    {grp.options.map((opt, oIdx) => (
                      <div key={opt.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={opt.available !== false}
                          title={opt.available !== false ? 'Opção disponível' : 'Opção pausada'}
                          onChange={(e) =>
                            updateOptionInGroup(gIdx, oIdx, { available: e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-emerald-600 shrink-0"
                        />
                        <input
                          type="text"
                          value={opt.name}
                          onChange={(e) =>
                            updateOptionInGroup(gIdx, oIdx, { name: e.target.value })
                          }
                          placeholder="Nome da opção (ex: Bacon extra)"
                          className="flex-1 h-8 px-2.5 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.50"
                          value={opt.price}
                          onChange={(e) =>
                            updateOptionInGroup(gIdx, oIdx, {
                              price: Math.max(0, Number(e.target.value) || 0)
                            })
                          }
                          placeholder="R$ 0,00"
                          className="w-24 h-8 px-2 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => removeOptionFromGroup(gIdx, oIdx)}
                          aria-label="Remover opção"
                          className="p-1 text-gray-400 hover:text-red-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => addOptionToGroup(gIdx)}
                      className="text-[11px] font-semibold text-[#B8901F] dark:text-[#D4AF37] hover:underline pt-1"
                    >
                      + Adicionar opção neste grupo
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-10 px-4 rounded-xl border border-gray-200 dark:border-zinc-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar item'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleting)}
        title="Excluir item do cardápio?"
        description={
          deleting
            ? `Tem certeza que deseja excluir "${deleting.name}" do cardápio virtual?`
            : ''
        }
        confirmLabel="Excluir item"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deletingBusy}
        onConfirm={handleDeleteItem}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

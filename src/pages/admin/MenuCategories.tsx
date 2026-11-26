import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, X, Layers, ArrowUp, ArrowDown, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import MenuAdminHeader from '../../components/MenuAdminHeader';
import ConfirmModal from '../../components/ConfirmModal';
import type { DigitalMenuCategory, DigitalMenuItem, DigitalMenuLayout } from '../../lib/digitalMenu';

export default function MenuCategories() {
  const [loading, setLoading] = useState(true);
  const [shopSlug, setShopSlug] = useState('');
  const [layout, setLayout] = useState<DigitalMenuLayout | null>(null);
  const [categories, setCategories] = useState<DigitalMenuCategory[]>([]);
  const [items, setItems] = useState<DigitalMenuItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DigitalMenuCategory | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [order, setOrder] = useState(0);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<DigitalMenuCategory | null>(null);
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
        toast.error(json?.error || 'Não foi possível carregar as categorias.');
        return;
      }
      setShopSlug(json.shop?.slug || '');
      setLayout(json.menu?.layout || json.layout || null);
      setCategories(json.menu?.categories || json.categories || []);
      setItems(json.menu?.items || json.items || []);
    } catch {
      toast.error('Erro de conexão ao carregar categorias.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setOrder(categories.length);
    setActive(true);
    setModalOpen(true);
  };

  const openEdit = (cat: DigitalMenuCategory) => {
    setEditing(cat);
    setName(cat.name);
    setDescription(cat.description);
    setOrder(cat.order);
    setActive(cat.active);
    setModalOpen(true);
  };

  const handleToggleActive = async (cat: DigitalMenuCategory) => {
    const token = localStorage.getItem('token');
    setBusyId(cat.id);
    try {
      const res = await fetch(`/api/admin/menu/categories/${encodeURIComponent(cat.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ name: cat.name, active: !cat.active })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível alterar a visibilidade.');
        return;
      }
      if (Array.isArray(json.categories)) setCategories(json.categories);
      else loadData();
      toast.success(!cat.active ? `"${cat.name}" agora está visível.` : `"${cat.name}" ocultada do cardápio.`);
    } catch {
      toast.error('Erro de conexão.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMoveOrder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const current = categories[index];
    const swapWith = categories[targetIdx];
    const token = localStorage.getItem('token');
    setBusyId(current.id);
    try {
      await fetch(`/api/admin/menu/categories/${encodeURIComponent(current.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: current.name, order: targetIdx })
      });
      const res = await fetch(`/api/admin/menu/categories/${encodeURIComponent(swapWith.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: swapWith.name, order: index })
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.categories)) {
        setCategories(json.categories);
      } else {
        loadData();
      }
    } catch {
      toast.error('Não foi possível reordenar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    const token = localStorage.getItem('token');
    setSaving(true);
    try {
      const url = editing
        ? `/api/admin/menu/categories/${encodeURIComponent(editing.id)}`
        : '/api/admin/menu/categories';
      const res = await fetch(url, {
        method: editing ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          order: Number(order) || 0,
          active
        })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível salvar a categoria.');
        return;
      }
      toast.success(editing ? 'Categoria atualizada!' : 'Categoria criada!');
      setModalOpen(false);
      if (Array.isArray(json.categories)) setCategories(json.categories);
      else loadData();
    } catch {
      toast.error('Erro de conexão ao salvar categoria.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    const token = localStorage.getItem('token');
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/admin/menu/categories/${encodeURIComponent(deleting.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Não foi possível excluir a categoria.');
        return;
      }
      toast.success('Categoria removida.');
      setDeleting(null);
      if (Array.isArray(json.categories)) {
        setCategories(json.categories);
        if (Array.isArray(json.items)) setItems(json.items);
      } else {
        loadData();
      }
    } catch {
      toast.error('Erro de conexão ao excluir categoria.');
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
        title="Categorias do Cardápio"
        description="Organize a ordem e visibilidade das seções do seu cardápio virtual (ex: Combos, Lanches Artesanais, Porções, Sobremesas e Bebidas)."
      />

      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-semibold text-gray-500 dark:text-zinc-400 tabular-nums">
          {categories.length} {categories.length === 1 ? 'categoria cadastrada' : 'categorias cadastradas'}
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          <span>Nova categoria</span>
        </button>
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-gray-400">Carregando categorias...</div>
        ) : categories.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Layers className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto" />
            <div className="text-sm font-bold text-gray-800 dark:text-zinc-200">
              Nenhuma categoria cadastrada
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Crie categorias ou carregue o cardápio de exemplo na aba Layout &amp; Entrega.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {categories.map((cat, idx) => {
              const count = items.filter((it) => it.categoryId === cat.id).length;
              const isBusy = busyId === cat.id;
              return (
                <div
                  key={cat.id}
                  className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-sm font-bold text-gray-900 dark:text-white">{cat.name}</span>
                      <span className="text-gray-400">·</span>
                      <span className="text-gray-500 dark:text-zinc-400 tabular-nums">
                        {count} {count === 1 ? 'item' : 'itens'}
                      </span>
                      <span className="text-gray-400">·</span>
                      <span
                        className={
                          cat.active
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-gray-400 font-semibold'
                        }
                      >
                        {cat.active ? 'Visível' : 'Oculta'}
                      </span>
                    </div>
                    {cat.description && (
                      <p className="text-xs text-gray-500 dark:text-zinc-400">{cat.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || isBusy}
                      onClick={() => handleMoveOrder(idx, -1)}
                      aria-label={`Mover ${cat.name} para cima`}
                      className="h-9 w-9 rounded-lg border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 disabled:opacity-35 inline-flex items-center justify-center"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === categories.length - 1 || isBusy}
                      onClick={() => handleMoveOrder(idx, 1)}
                      aria-label={`Mover ${cat.name} para baixo`}
                      className="h-9 w-9 rounded-lg border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 disabled:opacity-35 inline-flex items-center justify-center"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleActive(cat)}
                      className="h-9 px-3 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {cat.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{cat.active ? 'Ocultar' : 'Mostrar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(cat)}
                      className="h-9 px-3 rounded-lg border border-gray-200 dark:border-zinc-700 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(cat)}
                      aria-label={`Excluir categoria ${cat.name}`}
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

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-2xl border border-gray-200 dark:border-zinc-800 p-5 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                {editing ? 'Editar categoria' : 'Nova categoria'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">Nome</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Hambúrgueres Artesanais"
                  className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">
                  Subtítulo / Descrição (opcional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex: Blend 160g grelhado na brasa no pão brioche"
                  className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm outline-none focus:border-[#D4AF37] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-600 dark:text-zinc-400">Ordem</label>
                  <input
                    type="number"
                    min={0}
                    value={order}
                    onChange={(e) => setOrder(Number(e.target.value) || 0)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 text-sm tabular-nums"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-zinc-300 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="w-4 h-4 accent-[#D4AF37]"
                  />
                  <span>Visível no cardápio</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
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
                {saving ? 'Salvando...' : 'Salvar categoria'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleting)}
        title="Excluir categoria?"
        description={
          deleting
            ? `Tem certeza que deseja excluir "${deleting.name}"? Os itens desta categoria permanecerão cadastrados sem categoria.`
            : ''
        }
        confirmLabel="Excluir"
        cancelLabel="Cancelar"
        variant="danger"
        loading={deletingBusy}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

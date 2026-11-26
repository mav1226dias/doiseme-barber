import { Link, useLocation } from 'react-router-dom';
import {
  BarChart3,
  SlidersHorizontal,
  Layers,
  UtensilsCrossed,
  ExternalLink,
  Copy,
  Check
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

interface MenuAdminHeaderProps {
  shopSlug?: string;
  menuEnabled?: boolean;
  isOpen?: boolean;
  title: string;
  description: string;
}

const MENU_TABS = [
  { path: '/admin/cardapio/dashboard', label: 'Dashboard & Pedidos', icon: BarChart3 },
  { path: '/admin/cardapio/layout', label: 'Layout & Entrega', icon: SlidersHorizontal },
  { path: '/admin/cardapio/categorias', label: 'Categorias', icon: Layers },
  { path: '/admin/cardapio/itens', label: 'Itens & Adicionais', icon: UtensilsCrossed }
];

export async function uploadMenuImage(
  file: File,
  folder: 'logo' | 'banner' | 'item',
  shopId: string
): Promise<string> {
  const token = localStorage.getItem('token');
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const safeExt = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext) ? ext : 'png';
  const filePath = `shops/${shopId}/menu-${folder}-${Date.now()}.${safeExt}`;

  const base64Content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const parts = result.split(',');
      if (parts.length < 2) {
        reject(new Error('Não foi possível ler a imagem selecionada.'));
        return;
      }
      resolve(parts[1]);
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const res = await fetch('/api/admin/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      filePath,
      content: base64Content,
      contentType: file.type
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.publicUrl) {
    throw new Error(data?.error || 'Não foi possível enviar a imagem.');
  }
  return data.publicUrl;
}

export default function MenuAdminHeader({
  shopSlug,
  menuEnabled,
  isOpen,
  title,
  description
}: MenuAdminHeaderProps) {
  const location = useLocation();
  const [copied, setCopied] = useState(false);

  const menuPath = shopSlug ? `/b/${shopSlug}/cardapio` : '';

  const handleCopyLink = async () => {
    if (!menuPath) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${menuPath}`);
      setCopied(true);
      toast.success('Link do cardápio virtual copiado!');
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error('Não foi possível copiar o link.');
    }
  };

  return (
    <header className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-gray-500 dark:text-zinc-400">
            <span className="font-semibold text-[#9A7410] dark:text-[#D4AF37]">Cardápio Virtual</span>
            {menuEnabled !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    menuEnabled
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-gray-500 dark:text-zinc-400'
                  }
                >
                  {menuEnabled ? 'Publicado' : 'Desativado'}
                </span>
              </>
            )}
            {menuEnabled && isOpen !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    isOpen
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-red-600 dark:text-red-400 font-semibold'
                  }
                >
                  {isOpen ? 'Aberto para pedidos' : 'Fechado no momento'}
                </span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white font-serif">
            {title}
          </h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 max-w-2xl">
            {description}
          </p>
        </div>

        {menuPath && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#B8901F] dark:text-[#D4AF37]" />
              )}
              <span>{copied ? 'Link copiado' : `Copiar ${menuPath}`}</span>
            </button>
            <a
              href={menuPath}
              target="_blank"
              rel="noreferrer"
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <span>Abrir cardápio</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      <nav
        aria-label="Abas do Cardápio Virtual"
        className="flex flex-wrap items-center gap-1.5 p-1 bg-gray-100 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl w-fit max-w-full"
      >
        {MENU_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = location.pathname === tab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              aria-current={active ? 'page' : undefined}
              className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-zinc-800 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#B8901F] dark:text-[#D4AF37]' : ''}`} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

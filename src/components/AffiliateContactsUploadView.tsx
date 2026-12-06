import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Download,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Users
} from 'lucide-react';
import { toast } from 'sonner';

export interface AffiliateContactRecord {
  id: string;
  name: string;
  phone: string;
  city: string;
  notes: string;
  status: 'pending' | 'sent' | 'replied' | 'paused' | 'opted_out';
  lastSentAt: string | null;
  createdAt: string;
}

interface AffiliateContactsUploadViewProps {
  token: string;
  affiliateCode: string;
  lashSalesUrl: string;
  isConnected: boolean;
  lunaEnabled: boolean;
  onEnableLuna: () => Promise<void>;
  onOpenChat: (phone: string, name: string) => void;
  onLogsUpdated?: (logs: any[]) => void;
}

function parseVcfContacts(text: string): Array<{ name: string; phone: string; city?: string; notes?: string }> {
  const cards = text.split(/BEGIN:VCARD/i).slice(1);
  const results: Array<{ name: string; phone: string; city?: string; notes?: string }> = [];
  for (const card of cards) {
    const fnMatch = card.match(/^FN[^:]*:(.+)$/im) || card.match(/^N[^:]*:([^;]+);?([^;]*)/im);
    const telMatch = card.match(/^TEL[^:]*:(.+)$/im);
    const noteMatch = card.match(/^NOTE[^:]*:(.+)$/im);
    if (!telMatch) continue;
    const phone = telMatch[1].replace(/\D/g, '');
    if (phone.length < 10) continue;
    const name = (fnMatch?.[1] || '').replace(/[\r\n]/g, '').trim() || phone;
    results.push({
      name,
      phone,
      notes: noteMatch?.[1]?.trim() || ''
    });
  }
  return results;
}

function parseDelimitedContacts(
  text: string
): Array<{ name: string; phone: string; city?: string; notes?: string }> {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: Array<{ name: string; phone: string; city?: string; notes?: string }> = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    // Split by semicolon, comma, tab or pipe respecting quoted fields
    const delimiter = line.includes(';') ? ';' : line.includes('\t') ? '\t' : ',';
    const cols = line
      .split(delimiter)
      .map((c) => c.trim().replace(/^["']|["']$/g, '').trim());

    // Skip obvious CSV header row
    const lowerJoined = cols.join(' ').toLowerCase();
    if (
      idx === 0 &&
      (lowerJoined.includes('telefone') ||
        lowerJoined.includes('whatsapp') ||
        lowerJoined.includes('celular') ||
        lowerJoined.includes('phone')) &&
      cols.every((c) => c.replace(/\D/g, '').length < 10)
    ) {
      continue;
    }

    // Find which column holds the phone number (10+ digits)
    const phoneColIdx = cols.findIndex((c) => {
      const digits = c.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15;
    });

    if (phoneColIdx === -1) continue;

    const phone = cols[phoneColIdx].replace(/\D/g, '');
    const remaining = cols.filter((_, i) => i !== phoneColIdx).filter(Boolean);
    const name = remaining[0] || phone;
    const city = remaining[1] || '';
    const notes = remaining.slice(2).join(' · ') || '';

    results.push({ name, phone, city, notes });
  }

  return results;
}

function statusBadge(status: AffiliateContactRecord['status']) {
  switch (status) {
    case 'sent':
      return { label: 'Enviado', cls: 'text-sky-300' };
    case 'replied':
      return { label: 'Respondido', cls: 'text-emerald-400' };
    case 'paused':
      return { label: 'Pausado', cls: 'text-amber-300' };
    case 'opted_out':
      return { label: 'Opt-out', cls: 'text-red-400' };
    default:
      return { label: 'Pendente', cls: 'text-zinc-400' };
  }
}

export default function AffiliateContactsUploadView({
  token,
  affiliateCode,
  lashSalesUrl,
  isConnected,
  lunaEnabled,
  onEnableLuna,
  onOpenChat,
  onLogsUpdated
}: AffiliateContactsUploadViewProps) {
  const [contacts, setContacts] = useState<AffiliateContactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Quick add form
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualCity, setManualCity] = useState('');

  // Dispatch mode (Luna AI vs Manual template)
  const [dispatchMode, setDispatchMode] = useState<'luna' | 'manual'>('luna');
  const [lunaTemplate, setLunaTemplate] = useState(
    'Oi {nome}, tudo bem? Sou a Luna, assistente do Marcus 😊 Vi seu trabalho com cílios e fiquei curiosa: quando alguma cliente chama no WhatsApp à noite ou enquanto você está atendendo com as mãos ocupadas na pinça, quem consegue responder por aí?'
  );
  const [manualTemplate, setManualTemplate] = useState(
    `Oi {nome}! Tudo bem? Vi seu trabalho como lash designer e queria te mostrar o DoisemePRO: agenda online 24h sem app e sem senha, confirmação automática no WhatsApp e alerta quando a cliente passa 20 dias sem voltar pra manutenção.\n\nDá para testar 7 dias grátis aqui:\n{link}`
  );
  const [dispatching, setDispatching] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/contacts', {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.contacts)) {
        setContacts(data.contacts);
      }
    } catch {
      toast.error('Erro ao carregar lista de contatos.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  const importParsedList = async (
    list: Array<{ name: string; phone: string; city?: string; notes?: string }>,
    sourceLabel: string
  ) => {
    if (list.length === 0) {
      toast.error('Nenhum número de WhatsApp válido com DDD encontrado no arquivo.');
      return;
    }
    setImporting(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/contacts/import', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ contacts: list })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Falha ao salvar contatos importados.');
        return;
      }
      setContacts(data.contacts || []);
      toast.success(
        `${sourceLabel}: ${data.added} contato(s) novo(s)${data.updated ? ` e ${data.updated} atualizado(s)` : ''}!`
      );
    } catch {
      toast.error('Erro de conexão ao importar contatos.');
    } finally {
      setImporting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Arquivo muito grande (máximo 2 MB).');
      return;
    }
    try {
      const text = await file.text();
      const lowerName = file.name.toLowerCase();
      const parsed =
        lowerName.endsWith('.vcf') || text.includes('BEGIN:VCARD')
          ? parseVcfContacts(text)
          : parseDelimitedContacts(text);
      await importParsedList(parsed, file.name);
    } catch {
      toast.error('Não foi possível ler o arquivo selecionado.');
    }
  };

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = manualPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      toast.error('Digite um WhatsApp válido com DDD.');
      return;
    }
    await importParsedList(
      [{ name: manualName.trim() || digits, phone: digits, city: manualCity.trim() }],
      'Contato adicionado'
    );
    setManualName('');
    setManualPhone('');
    setManualCity('');
  };

  const handleDeleteContact = async (id: string) => {
    try {
      const res = await fetch(`/api/affiliate/me/evolution/contacts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders
      });
      const data = await res.json();
      if (res.ok) {
        setContacts(data.contacts || []);
        setSelectedIds((prev) => prev.filter((x) => x !== id));
      }
    } catch {
      toast.error('Erro ao remover contato.');
    }
  };

  const handleClearAll = async () => {
    try {
      const res = await fetch('/api/affiliate/me/evolution/contacts', {
        method: 'DELETE',
        headers: authHeaders
      });
      if (res.ok) {
        setContacts([]);
        setSelectedIds([]);
        toast.success('Lista de contatos limpa.');
      }
    } catch {
      toast.error('Erro ao limpar contatos.');
    }
  };

  const handleDownloadSampleCsv = () => {
    const csv = [
      'nome,whatsapp,cidade,observacoes',
      'Ana Studio Lash,11999998888,São Paulo,Volume Russo',
      'Camila Cílios,21988887777,Rio de Janeiro,Lash Designer solo',
      'Júlia Beauty,31977776666,Belo Horizonte,Extensão e manutenção'
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'contatos-lash-modelo.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectPending = () => {
    setSelectedIds(contacts.filter((c) => c.status === 'pending').slice(0, 15).map((c) => c.id));
  };

  const handleDispatch = async () => {
    if (!isConnected) {
      toast.error('Conecte o WhatsApp na aba Conexão primeiro.');
      return;
    }
    const targetIds =
      selectedIds.length > 0
        ? selectedIds
        : contacts.filter((c) => c.status === 'pending').slice(0, 15).map((c) => c.id);

    if (targetIds.length === 0) {
      toast.error('Selecione ao menos 1 contato ou carregue contatos pendentes.');
      return;
    }

    if (dispatchMode === 'luna' && !lunaEnabled) {
      toast.error('Ative a IA Luna no topo do painel antes de disparar pela Luna.');
      return;
    }

    setDispatching(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      if (dispatchMode === 'luna') {
        const res = await fetch('/api/affiliate/me/evolution/luna/outreach', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            contactIds: targetIds.slice(0, 15),
            template: lunaTemplate.trim(),
            origin
          })
        });
        const data = await res.json();
        if (!res.ok) {
          toast.error(data.error || 'Erro ao disparar pela Luna.');
          return;
        }
        if (Array.isArray(data.contacts)) setContacts(data.contacts);
        if (Array.isArray(data.logs)) onLogsUpdated?.(data.logs);
        setSelectedIds([]);
        toast.success(`Luna disparou para ${data.sent} contato(s) (${data.failed} falha(s))!`);
      } else {
        const selectedContacts = contacts
          .filter((c) => targetIds.includes(c.id))
          .slice(0, 25)
          .map((c) => ({ name: c.name.split(/\s+/)[0] || c.name, phone: c.phone }));
        const res = await fetch('/api/affiliate/me/evolution/send-batch', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            contacts: selectedContacts,
            template: manualTemplate.trim(),
            origin
          })
        });
        const data = await res.json();
        if (!res.ok) {
          toast.error(data.error || 'Erro no envio em lote.');
          return;
        }
        if (Array.isArray(data.logs)) onLogsUpdated?.(data.logs);
        setSelectedIds([]);
        toast.success(`Envio manual concluído: ${data.sent} enviada(s), ${data.failed} falha(s).`);
      }
    } catch {
      toast.error('Erro de conexão durante o disparo.');
    } finally {
      setDispatching(false);
    }
  };

  const pendingCount = contacts.filter((c) => c.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Top 2-column grid: File Upload + Dispatch Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Upload File & Quick Add */}
        <div className="lg:col-span-5 bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-white">Carregar Contatos via Arquivo</h3>
            </div>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4AF37] hover:underline"
            >
              <Download className="w-3 h-3" />
              Modelo CSV
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt,.vcf,text/csv,text/plain,text/vcard"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="w-full border border-dashed border-[#D4AF37]/40 hover:border-[#D4AF37] bg-black/40 hover:bg-black/60 rounded-xl p-5 flex flex-col items-center justify-center gap-2 text-center transition-colors disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
            ) : (
              <Upload className="w-6 h-6 text-[#D4AF37]" />
            )}
            <span className="text-xs font-bold text-white">
              {importing ? 'Importando contatos...' : 'Selecionar arquivo (.CSV, .TXT ou .VCF)'}
            </span>
            <span className="text-[11px] text-zinc-400">
              Aceita planilhas salvas em CSV, listas em TXT ou contatos exportados do celular (.vcf)
            </span>
          </button>

          {/* Add Single Contact */}
          <form onSubmit={handleAddSingle} className="pt-3 border-t border-white/10 space-y-2.5">
            <p className="text-xs font-semibold text-zinc-300">Ou adicionar contato manual</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Nome / Studio Lash"
                className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37]"
              />
              <input
                type="tel"
                required
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="WhatsApp c/ DDD"
                className="bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37] tabular-nums"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCity}
                onChange={(e) => setManualCity(e.target.value)}
                placeholder="Cidade (opcional)"
                className="flex-1 bg-black/50 border border-white/10 rounded-xl px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                disabled={importing}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar
              </button>
            </div>
          </form>
        </div>

        {/* Right: Dispatch with Luna AI or Manual Template */}
        <div className="lg:col-span-7 bg-[#121212] border border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">Enviar para os Contatos Carregados</h3>
            <div className="inline-flex items-center bg-black/50 border border-white/10 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setDispatchMode('luna')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  dispatchMode === 'luna' ? 'bg-[#D4AF37] text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Disparar com Luna IA
              </button>
              <button
                type="button"
                onClick={() => setDispatchMode('manual')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  dispatchMode === 'manual' ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                Envio Manual
              </button>
            </div>
          </div>

          {dispatchMode === 'luna' && !lunaEnabled && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
              <span>A IA Luna está desligada no momento. Ative para disparar e responder automaticamente.</span>
              <button
                type="button"
                onClick={onEnableLuna}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-500 whitespace-nowrap"
              >
                Ativar Luna agora
              </button>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
              <label>
                {dispatchMode === 'luna'
                  ? 'Mensagem inicial da Luna (ela continua a conversa automaticamente quando responderem):'
                  : 'Mensagem em lote (use {nome} e {link}):'}
              </label>
              <span className="text-[11px] font-mono text-[#D4AF37]">/lash/{affiliateCode}</span>
            </div>
            <textarea
              rows={5}
              value={dispatchMode === 'luna' ? lunaTemplate : manualTemplate}
              onChange={(e) =>
                dispatchMode === 'luna'
                  ? setLunaTemplate(e.target.value)
                  : setManualTemplate(e.target.value)
              }
              className="w-full bg-black/50 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white focus:border-[#D4AF37] outline-none leading-relaxed"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Variáveis disponíveis: <code className="text-zinc-300">{'{nome}'}</code>,{' '}
              <code className="text-zinc-300">{'{cidade}'}</code> e{' '}
              <code className="text-zinc-300">{'{link}'}</code> ({lashSalesUrl}).
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-zinc-400 tabular-nums">
              {selectedIds.length > 0
                ? `${selectedIds.length} contato(s) selecionado(s)`
                : `${Math.min(15, pendingCount)} pendente(s) prontos para envio`}
            </span>
            <button
              type="button"
              onClick={handleDispatch}
              disabled={
                dispatching ||
                !isConnected ||
                (selectedIds.length === 0 && pendingCount === 0) ||
                (dispatchMode === 'luna' && !lunaEnabled)
              }
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-50"
            >
              {dispatching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : dispatchMode === 'luna' ? (
                <Sparkles className="w-4 h-4" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {dispatching
                ? 'Enviando com intervalo de segurança...'
                : dispatchMode === 'luna'
                ? 'Iniciar Prospecção com Luna'
                : 'Enviar Mensagens Agora'}
            </button>
          </div>
        </div>
      </div>

      {/* Saved Contacts Table */}
      <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="text-sm font-bold text-white">Contatos Carregados ({contacts.length})</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={selectPending}
                className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-zinc-200 hover:bg-white/10 font-semibold"
              >
                Selecionar pendentes ({Math.min(15, pendingCount)})
              </button>
            )}
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-3 py-1.5 rounded-lg text-zinc-400 hover:text-white"
              >
                Limpar seleção
              </button>
            )}
            {contacts.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-red-400 hover:bg-red-500/10 font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar lista
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-3 px-4 w-10">Sel.</th>
                <th className="py-3 px-4">Contato</th>
                <th className="py-3 px-4">WhatsApp</th>
                <th className="py-3 px-4">Cidade / Obs</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-400">
                    Carregando contatos...
                  </td>
                </tr>
              ) : contacts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-500">
                    Nenhum contato carregado ainda. Envie um arquivo CSV, TXT ou VCF acima para começar.
                  </td>
                </tr>
              ) : (
                contacts.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  const badge = statusBadge(c.status);
                  return (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => toggleSelect(c.id)}
                          className={`w-4 h-4 rounded border flex items-center justify-center ${
                            checked
                              ? 'bg-[#D4AF37] border-[#D4AF37] text-black'
                              : 'border-white/25 bg-black/40 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-3 px-4 font-semibold text-white">{c.name}</td>
                      <td className="py-3 px-4 font-mono text-zinc-300">+{c.phone}</td>
                      <td className="py-3 px-4 text-zinc-400 max-w-xs truncate">
                        {[c.city, c.notes].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className={`py-3 px-4 font-semibold ${badge.cls}`}>{badge.label}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenChat(c.phone, c.name)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30 font-semibold"
                          >
                            <MessageCircle className="w-3 h-3" />
                            Chat
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteContact(c.id)}
                            className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10"
                            title="Remover contato"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

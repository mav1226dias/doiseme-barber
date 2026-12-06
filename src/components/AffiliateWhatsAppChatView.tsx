import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Loader2,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  User
} from 'lucide-react';
import { toast } from 'sonner';

export interface AffiliateChatSummary {
  remoteJid: string;
  phone: string;
  name: string;
  lastMessage: string;
  lastMessageId: string | null;
  lastMessageFromMe: boolean;
  lastTimestamp: number;
  unreadCount: number;
  lunaPaused: boolean;
  lunaInsight: {
    stage: string;
    summaryForOwner: string;
    handoffToOwner: boolean;
    updatedAt: string;
  } | null;
}

export interface AffiliateChatMessage {
  id: string;
  remoteJid: string;
  fromMe: boolean;
  text: string;
  timestamp: number;
  pushName: string | null;
}

export interface AffiliateLunaConfig {
  enabled: boolean;
  autoReplyIncoming: boolean;
  offerUrl: string;
  businessType: string;
  customInstructions: string;
  pausedPhones: string[];
  chatInsights: Record<
    string,
    {
      stage: string;
      summaryForOwner: string;
      handoffToOwner: boolean;
      updatedAt: string;
    }
  >;
  updatedAt: string;
}

interface AffiliateWhatsAppChatViewProps {
  token: string;
  isConnected: boolean;
  luna: AffiliateLunaConfig | null;
  onLunaUpdated: (next: AffiliateLunaConfig) => void;
  initialPhoneToOpen?: { phone: string; name: string } | null;
  onClearInitialPhone?: () => void;
  onGoToConnection: () => void;
}

function formatChatTime(ts?: number) {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  if (sameDay) {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function stageLabel(stage?: string) {
  switch (stage) {
    case 'qualifying':
      return 'Qualificando';
    case 'pitching':
      return 'Apresentando';
    case 'negotiating':
      return 'Negociando';
    case 'sale_accepted':
      return 'Aceitou testar/fechar';
    case 'hot_handoff':
      return 'Lead quente (humano)';
    case 'gatekeeper':
      return 'Recepção';
    case 'opted_out':
      return 'Opt-out';
    case 'not_interested':
      return 'Sem interesse';
    default:
      return stage || '';
  }
}

export default function AffiliateWhatsAppChatView({
  token,
  isConnected,
  luna,
  onLunaUpdated,
  initialPhoneToOpen,
  onClearInitialPhone,
  onGoToConnection
}: AffiliateWhatsAppChatViewProps) {
  const [chats, setChats] = useState<AffiliateChatSummary[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedChat, setSelectedChat] = useState<AffiliateChatSummary | null>(null);
  const [messages, setMessages] = useState<AffiliateChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [composeText, setComposeText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  // Quick new conversation composer
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');

  // Luna actions
  const [generatingLuna, setGeneratingLuna] = useState(false);
  const [syncingLuna, setSyncingLuna] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  const loadChats = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingChats(true);
      try {
        const res = await fetch('/api/affiliate/me/evolution/chats', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest'
          }
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) setChatsError(data.error || 'Erro ao buscar conversas.');
          return;
        }
        setChatsError(data.evolutionError || null);
        const list: AffiliateChatSummary[] = Array.isArray(data.chats) ? data.chats : [];
        setChats(list);
        if (data.luna) {
          onLunaUpdated(data.luna);
        }
        setSelectedChat((prev) => {
          if (!prev) return null;
          const refreshed = list.find((c) => c.phone === prev.phone);
          return refreshed ? { ...prev, ...refreshed } : prev;
        });
      } catch {
        if (!silent) setChatsError('Erro de conexão ao listar conversas.');
      } finally {
        if (!silent) setLoadingChats(false);
      }
    },
    [token, onLunaUpdated]
  );

  const loadMessages = useCallback(
    async (phone: string, silent = false) => {
      if (!phone) return;
      if (!silent) setLoadingMessages(true);
      try {
        const res = await fetch(`/api/affiliate/me/evolution/chats/${encodeURIComponent(phone)}/messages`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Requested-With': 'XMLHttpRequest'
          }
        });
        const data = await res.json();
        if (!res.ok) {
          if (!silent) toast.error(data.error || 'Não foi possível carregar as mensagens.');
          return;
        }
        setMessages(Array.isArray(data.messages) ? data.messages : []);
      } catch {
        if (!silent) toast.error('Erro de rede ao carregar mensagens.');
      } finally {
        if (!silent) setLoadingMessages(false);
      }
    },
    [token]
  );

  useEffect(() => {
    loadChats(false);
  }, [loadChats]);

  // Open chat triggered from Contacts tab
  useEffect(() => {
    if (!initialPhoneToOpen?.phone) return;
    const cleanPhone = initialPhoneToOpen.phone.replace(/\D/g, '');
    const existing = chats.find((c) => c.phone === cleanPhone);
    const target: AffiliateChatSummary = existing || {
      remoteJid: `${cleanPhone}@s.whatsapp.net`,
      phone: cleanPhone,
      name: initialPhoneToOpen.name || cleanPhone,
      lastMessage: '',
      lastMessageId: null,
      lastMessageFromMe: true,
      lastTimestamp: Date.now(),
      unreadCount: 0,
      lunaPaused: Boolean(luna?.pausedPhones?.includes(cleanPhone)),
      lunaInsight: luna?.chatInsights?.[cleanPhone] || null
    };
    setSelectedChat(target);
    loadMessages(cleanPhone, false);
    onClearInitialPhone?.();
  }, [initialPhoneToOpen, chats, luna, loadMessages, onClearInitialPhone]);

  // Auto-refresh active chat & inbox every 10s while connected
  useEffect(() => {
    if (!isConnected) return;
    const timer = setInterval(() => {
      loadChats(true);
      if (selectedChat?.phone) {
        loadMessages(selectedChat.phone, true);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [isConnected, selectedChat?.phone, loadChats, loadMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedChat?.phone]);

  const handleSelectChat = (chat: AffiliateChatSummary) => {
    setSelectedChat(chat);
    setMessages([]);
    loadMessages(chat.phone, false);
  };

  const handleStartNewChat = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = newChatPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      toast.error('Informe um WhatsApp válido com DDD.');
      return;
    }
    const normalized = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
    const existing = chats.find((c) => c.phone === normalized);
    const target: AffiliateChatSummary = existing || {
      remoteJid: `${normalized}@s.whatsapp.net`,
      phone: normalized,
      name: newChatName.trim() || normalized,
      lastMessage: '',
      lastMessageId: null,
      lastMessageFromMe: true,
      lastTimestamp: Date.now(),
      unreadCount: 0,
      lunaPaused: Boolean(luna?.pausedPhones?.includes(normalized)),
      lunaInsight: luna?.chatInsights?.[normalized] || null
    };
    if (!existing) {
      setChats((prev) => [target, ...prev]);
    }
    setSelectedChat(target);
    setShowNewChat(false);
    setNewChatPhone('');
    setNewChatName('');
    loadMessages(normalized, false);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat || !composeText.trim()) return;
    const textToSend = composeText.trim();
    setSendingMsg(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/send', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: selectedChat.phone,
          recipientName: selectedChat.name,
          message: textToSend
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Falha ao enviar mensagem.');
        return;
      }
      setComposeText('');
      setMessages((prev) => [
        ...prev,
        {
          id: data.messageId || `local-${Date.now()}`,
          remoteJid: selectedChat.remoteJid,
          fromMe: true,
          text: textToSend,
          timestamp: Date.now(),
          pushName: null
        }
      ]);
      loadChats(true);
    } catch {
      toast.error('Erro de conexão ao enviar mensagem.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleLunaReply = async (sendImmediately: boolean) => {
    if (!selectedChat) return;
    setGeneratingLuna(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/luna/reply', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: selectedChat.phone,
          contactName: selectedChat.name,
          sendImmediately,
          origin: typeof window !== 'undefined' ? window.location.origin : ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Não foi possível gerar resposta com a Luna.');
        return;
      }
      if (data.luna) {
        onLunaUpdated(data.luna);
      }
      if (sendImmediately && data.sent) {
        toast.success('Luna respondeu a cliente no WhatsApp!');
        setMessages((prev) => [
          ...prev,
          {
            id: `luna-${Date.now()}`,
            remoteJid: selectedChat.remoteJid,
            fromMe: true,
            text: data.decision?.reply || '',
            timestamp: Date.now(),
            pushName: 'Luna'
          }
        ]);
        loadChats(true);
      } else if (data.decision?.reply) {
        setComposeText(data.decision.reply);
        toast.success('Sugestão da Luna pronta! Revise e toque em enviar.');
      }
    } catch {
      toast.error('Erro de conexão ao acionar a Luna.');
    } finally {
      setGeneratingLuna(false);
    }
  };

  const handleToggleChatLunaPause = async () => {
    if (!selectedChat) return;
    const nextPaused = !selectedChat.lunaPaused;
    setTogglingPause(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/luna', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({
          togglePhonePause: {
            phone: selectedChat.phone,
            paused: nextPaused
          },
          origin: typeof window !== 'undefined' ? window.location.origin : ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao atualizar status da Luna nesta conversa.');
        return;
      }
      if (data.luna) onLunaUpdated(data.luna);
      setSelectedChat((prev) => (prev ? { ...prev, lunaPaused: nextPaused } : null));
      setChats((prev) =>
        prev.map((c) => (c.phone === selectedChat.phone ? { ...c, lunaPaused: nextPaused } : c))
      );
      toast.success(nextPaused ? 'Luna pausada nesta conversa.' : 'Luna reativada nesta conversa!');
    } catch {
      toast.error('Erro de rede ao alternar Luna nesta conversa.');
    } finally {
      setTogglingPause(false);
    }
  };

  const handleRunLunaSyncNow = async () => {
    setSyncingLuna(true);
    try {
      const res = await fetch('/api/affiliate/me/evolution/luna/sync', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          origin: typeof window !== 'undefined' ? window.location.origin : ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Falha ao sincronizar respostas da Luna.');
        return;
      }
      if (data.luna) onLunaUpdated(data.luna);
      if (data.repliedCount > 0) {
        toast.success(`Luna respondeu ${data.repliedCount} conversa(s) automaticamente!`);
        loadChats(true);
        if (selectedChat?.phone) loadMessages(selectedChat.phone, true);
      } else {
        toast.info('Nenhuma nova mensagem pendente para a Luna responder agora.');
      }
    } catch {
      toast.error('Erro de conexão ao verificar novas mensagens.');
    } finally {
      setSyncingLuna(false);
    }
  };

  const filteredChats = useMemo(() => {
    if (!searchQuery.trim()) return chats;
    const q = searchQuery.trim().toLowerCase();
    return chats.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.lastMessage.toLowerCase().includes(q)
    );
  }, [chats, searchQuery]);

  if (!isConnected) {
    return (
      <div className="bg-[#121212] border border-white/10 rounded-2xl p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-zinc-400">
          <MessageCircle className="w-6 h-6" />
        </div>
        <div className="max-w-md mx-auto space-y-1.5">
          <h3 className="text-base font-bold text-white">Conecte seu WhatsApp primeiro</h3>
          <p className="text-xs sm:text-sm text-zinc-400">
            Para visualizar as mensagens recebidas, responder clientes por aqui e ativar a IA Luna, conecte sua instância na aba <strong>Conexão (Evolution API)</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToConnection}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D4AF37] text-black text-xs font-bold hover:bg-[#e2be4a] transition-colors"
        >
          Ir para Conexão Evolution API
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#121212] border border-white/10 rounded-2xl overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[560px]">
        {/* Left Pane: Conversations List */}
        <div
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col ${
            selectedChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white">Conversas ({chats.length})</h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowNewChat((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] text-black hover:bg-[#e2be4a]"
                  title="Iniciar nova conversa"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nova
                </button>
                <button
                  type="button"
                  onClick={() => loadChats(false)}
                  disabled={loadingChats}
                  className="p-1.5 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5"
                  title="Atualizar conversas"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingChats ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {showNewChat && (
              <form
                onSubmit={handleStartNewChat}
                className="p-3 rounded-xl bg-black/50 border border-[#D4AF37]/30 space-y-2"
              >
                <input
                  type="tel"
                  required
                  value={newChatPhone}
                  onChange={(e) => setNewChatPhone(e.target.value)}
                  placeholder="WhatsApp com DDD (ex: 11999998888)"
                  className="w-full bg-black/60 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37] tabular-nums"
                />
                <input
                  type="text"
                  value={newChatName}
                  onChange={(e) => setNewChatName(e.target.value)}
                  placeholder="Nome da cliente (opcional)"
                  className="w-full bg-black/60 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewChat(false)}
                    className="px-2.5 py-1 text-xs text-zinc-400 hover:text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
                  >
                    Abrir chat
                  </button>
                </div>
              </form>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar conversa ou número..."
                className="w-full bg-black/50 border border-white/10 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#D4AF37]"
              />
            </div>

            {luna?.enabled && luna.autoReplyIncoming && (
              <button
                type="button"
                onClick={handleRunLunaSyncNow}
                disabled={syncingLuna}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold hover:bg-emerald-600/25 transition-colors disabled:opacity-50"
              >
                {syncingLuna ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {syncingLuna ? 'Luna verificando novas mensagens...' : 'Luna: verificar e responder agora'}
              </button>
            )}
          </div>

          {chatsError && (
            <div className="px-3.5 py-2 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-200">
              {chatsError}
            </div>
          )}

          <div className="flex-1 overflow-y-auto max-h-[520px] divide-y divide-white/5">
            {loadingChats && chats.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37]" />
                Carregando conversas do WhatsApp...
              </div>
            ) : filteredChats.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500 space-y-2">
                <p>Nenhuma conversa encontrada ainda.</p>
                <p>Clique em <strong>Nova</strong> acima ou importe contatos na aba <strong>Contatos (Arquivo)</strong>.</p>
              </div>
            ) : (
              filteredChats.map((chat) => {
                const isActive = selectedChat?.phone === chat.phone;
                return (
                  <button
                    key={chat.phone}
                    type="button"
                    onClick={() => handleSelectChat(chat)}
                    className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors ${
                      isActive ? 'bg-white/10' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center shrink-0 text-zinc-300 mt-0.5">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">{chat.name}</span>
                        <span className="text-[10px] text-zinc-400 shrink-0 tabular-nums">
                          {formatChatTime(chat.lastTimestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {chat.lastMessageFromMe ? 'Você: ' : ''}
                        {chat.lastMessage || `+${chat.phone}`}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        {chat.lunaInsight?.stage && (
                          <span className="text-[10px] font-semibold text-[#D4AF37]">
                            {stageLabel(chat.lunaInsight.stage)}
                          </span>
                        )}
                        {chat.lunaPaused && (
                          <span className="text-[10px] font-medium text-amber-300">Luna pausada</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Message Thread */}
        <div
          className={`lg:col-span-8 flex flex-col bg-[#0C0C0C] ${
            selectedChat ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2 text-zinc-400">
              <MessageCircle className="w-8 h-8 text-zinc-600" />
              <p className="text-sm font-semibold text-zinc-300">Selecione uma conversa ao lado</p>
              <p className="text-xs text-zinc-500 max-w-sm">
                Veja todas as mensagens do WhatsApp conectado, responda manualmente ou use a IA Luna para responder com um clique.
              </p>
            </div>
          ) : (
            <>
              {/* Active Chat Header */}
              <div className="px-4 py-3 border-b border-white/10 bg-[#121212] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedChat(null)}
                    className="lg:hidden p-1.5 rounded-lg text-zinc-300 hover:bg-white/10"
                    aria-label="Voltar às conversas"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{selectedChat.name}</div>
                    <div className="text-[11px] font-mono text-zinc-400">+{selectedChat.phone}</div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleChatLunaPause}
                    disabled={togglingPause}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      selectedChat.lunaPaused
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                    }`}
                  >
                    {selectedChat.lunaPaused ? (
                      <>
                        <PlayCircle className="w-3.5 h-3.5" />
                        Reativar Luna aqui
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5" />
                        Pausar Luna aqui
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => loadMessages(selectedChat.phone, false)}
                    disabled={loadingMessages}
                    className="p-1.5 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5"
                    title="Recarregar mensagens"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Luna Insight Strip */}
              {selectedChat.lunaInsight && (
                <div className="px-4 py-2 bg-[#D4AF37]/10 border-b border-[#D4AF37]/25 text-xs text-zinc-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#D4AF37]">Luna ({stageLabel(selectedChat.lunaInsight.stage)}):</strong>{' '}
                    {selectedChat.lunaInsight.summaryForOwner}
                  </div>
                  {selectedChat.lunaInsight.handoffToOwner && (
                    <span className="text-[11px] font-bold text-emerald-300">Pronto para atendimento humano</span>
                  )}
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[400px] min-h-[300px]">
                {loadingMessages && messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-zinc-400 py-12">
                    <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37]" />
                    Carregando mensagens...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="text-center text-xs text-zinc-500 py-12">
                    Nenhuma mensagem carregada nesta conversa ainda. Envie a primeira mensagem abaixo!
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.fromMe ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          msg.fromMe
                            ? 'bg-emerald-700/80 text-white rounded-br-sm'
                            : 'bg-[#1D1D1D] border border-white/10 text-zinc-100 rounded-bl-sm'
                        }`}
                      >
                        <p>{msg.text}</p>
                        <div className="text-[10px] opacity-70 text-right mt-1 tabular-nums">
                          {formatChatTime(msg.timestamp)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Luna Quick Actions + Manual Message Composer */}
              <div className="p-3.5 border-t border-white/10 bg-[#121212] space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLunaReply(false)}
                    disabled={generatingLuna}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 border border-white/15 text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    {generatingLuna ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5 text-[#D4AF37]" />}
                    Sugerir resposta com Luna
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLunaReply(true)}
                    disabled={generatingLuna}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/25 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Responder agora com Luna
                  </button>
                </div>

                <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={composeText}
                    onChange={(e) => setComposeText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (composeText.trim() && !sendingMsg) {
                          void handleSendMessage(e as any);
                        }
                      }
                    }}
                    placeholder="Digite uma mensagem ou peça uma sugestão da Luna acima..."
                    className="flex-1 bg-black/60 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#D4AF37] outline-none resize-none"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !composeText.trim()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-50 shrink-0"
                  >
                    {sendingMsg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    Enviar
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

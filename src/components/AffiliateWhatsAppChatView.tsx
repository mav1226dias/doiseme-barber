import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  FileBarChart2,
  Loader2,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  User,
  UserPlus,
  X
} from 'lucide-react';
import { toast } from 'sonner';

export type AffiliateWhatsAppSlot = 'prospecting' | 'coaching';

export interface ProposedAffiliateInsight {
  readyToCreate: boolean;
  name: string;
  email: string;
  phoneWhatsapp?: string;
  commissionPercent?: number;
  code?: string;
  niche?: string;
}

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
    proposedAffiliate?: ProposedAffiliateInsight | null;
    createdAffiliateCode?: string | null;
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
  prospectingMode?: 'micro_influencers_beauty' | 'lash_clients';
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
      proposedAffiliate?: ProposedAffiliateInsight | null;
      createdAffiliateCode?: string | null;
      updatedAt: string;
    }
  >;
  updatedAt: string;
}

interface AffiliateWhatsAppChatViewProps {
  token: string;
  slot?: AffiliateWhatsAppSlot;
  isConnected: boolean;
  luna: AffiliateLunaConfig | null;
  canManageSubAffiliates?: boolean;
  defaultSubAffiliateCommission?: number;
  onLunaUpdated: (next: AffiliateLunaConfig) => void;
  onCoachingUpdated?: (coaching: any) => void;
  onSubAffiliateCreated?: () => void;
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
      return 'Apresentando parceria';
    case 'negotiating':
      return 'Negociando';
    case 'sale_accepted':
      return 'Aceitou parceria';
    case 'hot_handoff':
      return 'Lead quente';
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
  slot = 'prospecting',
  isConnected,
  luna,
  canManageSubAffiliates = false,
  defaultSubAffiliateCommission = 30,
  onLunaUpdated,
  onCoachingUpdated,
  onSubAffiliateCreated,
  initialPhoneToOpen,
  onClearInitialPhone,
  onGoToConnection
}: AffiliateWhatsAppChatViewProps) {
  const isCoachingSlot = slot === 'coaching';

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

  // Quick Create Sub-Affiliate from WhatsApp #1 conversation modal
  const [showCreateAffModal, setShowCreateAffModal] = useState(false);
  const [affName, setAffName] = useState('');
  const [affEmail, setAffEmail] = useState('');
  const [affCode, setAffCode] = useState('');
  const [affCommission, setAffCommission] = useState<number>(defaultSubAffiliateCommission);
  const [affNiche, setAffNiche] = useState('Beleza Feminina (Microinfluenciadora)');
  const [affSendWelcome, setAffSendWelcome] = useState(true);
  const [creatingAff, setCreatingAff] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const authHeaders = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    }),
    [token]
  );

  // Reset selected chat when switching between WhatsApp 1 and WhatsApp 2
  useEffect(() => {
    setSelectedChat(null);
    setMessages([]);
    setComposeText('');
    setShowCreateAffModal(false);
  }, [slot]);

  const loadChats = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingChats(true);
      try {
        const res = await fetch(`/api/affiliate/me/evolution/chats?slot=${encodeURIComponent(slot)}`, {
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
    [token, slot, onLunaUpdated]
  );

  const loadMessages = useCallback(
    async (phone: string, silent = false) => {
      if (!phone) return;
      if (!silent) setLoadingMessages(true);
      try {
        const res = await fetch(
          `/api/affiliate/me/evolution/chats/${encodeURIComponent(phone)}/messages?slot=${encodeURIComponent(slot)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Requested-With': 'XMLHttpRequest'
            }
          }
        );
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
    [token, slot]
  );

  useEffect(() => {
    loadChats(false);
  }, [loadChats]);

  // Open chat triggered from Contacts tab or Network tab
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
      lunaPaused: !isCoachingSlot && Boolean(luna?.pausedPhones?.includes(cleanPhone)),
      lunaInsight: !isCoachingSlot ? luna?.chatInsights?.[cleanPhone] || null : null
    };
    setSelectedChat(target);
    loadMessages(cleanPhone, false);
    onClearInitialPhone?.();
  }, [initialPhoneToOpen, chats, luna, isCoachingSlot, loadMessages, onClearInitialPhone]);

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
      lunaPaused: !isCoachingSlot && Boolean(luna?.pausedPhones?.includes(normalized)),
      lunaInsight: !isCoachingSlot ? luna?.chatInsights?.[normalized] || null : null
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
          slot,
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

  const handleLunaReply = async (sendImmediately: boolean, overridePrompt?: string) => {
    if (!selectedChat) return;
    setGeneratingLuna(true);
    try {
      const endpoint = isCoachingSlot
        ? '/api/affiliate/me/evolution/coaching/reply'
        : '/api/affiliate/me/evolution/luna/reply';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          phone: selectedChat.phone,
          contactName: selectedChat.name,
          sendImmediately,
          overridePrompt: overridePrompt || undefined,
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
      if (data.coaching) {
        onCoachingUpdated?.(data.coaching);
      }
      if (data.createdAffiliate) {
        toast.success(`Luna criou o afiliado ${data.createdAffiliate.name} (${data.createdAffiliate.commissionPercent}%)!`);
        onSubAffiliateCreated?.();
      }
      if (data.addedNote) {
        toast.success('Novo treinamento salvo pela Luna para o WhatsApp 1!');
      }
      if (sendImmediately && data.sent) {
        toast.success(isCoachingSlot ? 'Luna respondeu no WhatsApp 2!' : 'Luna respondeu no WhatsApp 1!');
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
    if (!selectedChat || isCoachingSlot) return;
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

  const handleRunSyncNow = async () => {
    setSyncingLuna(true);
    try {
      const endpoint = isCoachingSlot
        ? '/api/affiliate/me/evolution/coaching/sync'
        : '/api/affiliate/me/evolution/luna/sync';
      const res = await fetch(endpoint, {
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
      if (data.coaching) onCoachingUpdated?.(data.coaching);
      const totalHandled = (Number(data.repliedCount) || 0) + (Number(data.coachingRepliedCount) || 0);
      if (totalHandled > 0) {
        if (isCoachingSlot) {
          toast.success(`Luna processou ${data.repliedCount} comando(s)/treinamento(s) no WhatsApp 2!`);
        } else {
          if (data.coachingRepliedCount > 0) {
            toast.success(`Comando/treinamento via WhatsApp aplicado na Luna (${data.coachingRepliedCount})!`);
          }
          if (data.repliedCount > 0) {
            toast.success(`Luna respondeu ${data.repliedCount} conversa(s) no WhatsApp 1!`);
          }
        }
        loadChats(true);
        if (selectedChat?.phone) loadMessages(selectedChat.phone, true);
        if (
          (Array.isArray(data.replies) && data.replies.some((r: any) => r.createdAffiliateCode)) ||
          (Array.isArray(data.events) && data.events.some((e: any) => e.createdAffiliateCode)) ||
          (Array.isArray(data.coachingEvents) && data.coachingEvents.some((e: any) => e.createdAffiliateCode))
        ) {
          onSubAffiliateCreated?.();
        }
      } else {
        toast.info('Nenhuma nova mensagem pendente para a Luna responder agora.');
      }
    } catch {
      toast.error('Erro de conexão ao verificar novas mensagens.');
    } finally {
      setSyncingLuna(false);
    }
  };

  const openCreateAffiliateModalFromChat = () => {
    if (!selectedChat) return;
    const proposed = selectedChat.lunaInsight?.proposedAffiliate;
    setAffName(proposed?.name || (selectedChat.name !== selectedChat.phone ? selectedChat.name : ''));
    setAffEmail(proposed?.email || '');
    setAffCode(proposed?.code || '');
    setAffCommission(Math.min(40, Math.max(5, proposed?.commissionPercent || defaultSubAffiliateCommission)));
    setAffNiche(proposed?.niche || 'Beleza Feminina (Microinfluenciadora)');
    setAffSendWelcome(true);
    setShowCreateAffModal(true);
  };

  const handleCreateAffiliateFromChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChat) return;
    if (!affName.trim() || !affEmail.trim()) {
      toast.error('Informe o nome e o e-mail da nova afiliada.');
      return;
    }
    if (affCommission < 5 || affCommission > 40) {
      toast.error('A comissão deve ficar entre 5% e 40%.');
      return;
    }
    setCreatingAff(true);
    try {
      const res = await fetch('/api/affiliate/me/sub-affiliates/from-evolution', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: affName.trim(),
          email: affEmail.trim().toLowerCase(),
          phone: selectedChat.phone,
          code: affCode.trim() || undefined,
          commissionPercent: Number(affCommission),
          niche: affNiche.trim() || 'Beleza Feminina (Microinfluenciadora)',
          sendWhatsAppWelcome: affSendWelcome,
          origin: typeof window !== 'undefined' ? window.location.origin : ''
        })
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Erro ao criar afiliado.');
        return;
      }
      toast.success(
        data.welcomeSent
          ? `Afiliado ${data.affiliate.name} (${data.affiliate.commissionPercent}%) criado e acesso enviado no WhatsApp!`
          : `Afiliado ${data.affiliate.name} (${data.affiliate.commissionPercent}%) criado! Senha: ${data.temporaryPassword}`
      );
      setShowCreateAffModal(false);
      onSubAffiliateCreated?.();
      loadChats(true);
      loadMessages(selectedChat.phone, true);
    } catch {
      toast.error('Erro de conexão ao criar afiliado.');
    } finally {
      setCreatingAff(false);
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
          <h3 className="text-base font-bold text-white">
            {isCoachingSlot
              ? 'Conecte o WhatsApp 2 (Luna ↔ Muse) primeiro'
              : 'Conecte o WhatsApp 1 (Prospecção) primeiro'}
          </h3>
          <p className="text-xs sm:text-sm text-zinc-400">
            {isCoachingSlot
              ? 'Conecte o segundo número na aba Conexão & Envios para ler todas as mensagens entre você e a Luna, receber relatórios ao vivo e treinar a abordagem direto pelo navegador ou WhatsApp.'
              : 'Para abrir conversa por conversa, supervisionar a Luna falando com microinfluenciadoras e enviar mensagens por aqui, conecte o WhatsApp 1 na aba Conexão & Envios.'}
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
      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[580px]">
        {/* Left Pane: Conversations List */}
        <div
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/10 flex flex-col ${
            selectedChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-3.5 border-b border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">
                  {isCoachingSlot ? 'WhatsApp 2 · Luna ↔ Muse' : 'WhatsApp 1 · Prospecção'} ({chats.length})
                </h3>
                <p className="text-[11px] text-zinc-400 truncate">
                  {isCoachingSlot
                    ? 'Abra as mensagens para ler relatórios e treinar a Luna'
                    : 'Clique em cada conversa para supervisionar mensagem por mensagem'}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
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
                  placeholder={isCoachingSlot ? 'Nome do contato (ex: Meu WhatsApp)' : 'Nome da microinfluenciadora'}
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

            {(isCoachingSlot || (luna?.enabled && luna.autoReplyIncoming)) && (
              <button
                type="button"
                onClick={handleRunSyncNow}
                disabled={syncingLuna}
                className={`w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 ${
                  isCoachingSlot
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/25'
                    : 'bg-emerald-600/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-600/25'
                }`}
              >
                {syncingLuna ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {syncingLuna
                  ? 'Luna verificando novas mensagens...'
                  : isCoachingSlot
                  ? 'Luna: ler treinamentos e comandos agora'
                  : 'Luna: verificar e responder agora'}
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
                <p>Nenhuma conversa encontrada ainda neste número.</p>
                <p>
                  Clique em <strong>Nova</strong> acima para abrir uma conversa
                  {!isCoachingSlot && (
                    <>
                      {' '}
                      ou importe contatos na aba <strong>Contatos (Arquivo)</strong>
                    </>
                  )}
                  .
                </p>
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
                        {chat.lastMessageFromMe ? 'Enviada: ' : ''}
                        {chat.lastMessage || `+${chat.phone}`}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {chat.lunaInsight?.stage && (
                          <span className="text-[10px] font-semibold text-[#D4AF37]">
                            {stageLabel(chat.lunaInsight.stage)}
                          </span>
                        )}
                        {chat.lunaInsight?.createdAffiliateCode && (
                          <span className="text-[10px] font-bold text-emerald-400">
                            Afiliada /{chat.lunaInsight.createdAffiliateCode}
                          </span>
                        )}
                        {chat.lunaInsight?.proposedAffiliate?.readyToCreate && !chat.lunaInsight?.createdAffiliateCode && (
                          <span className="text-[10px] font-bold text-pink-300">Pronta p/ cadastrar</span>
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
                {isCoachingSlot
                  ? 'Abra sua conversa com a Luna no WhatsApp 2 para ler relatórios completos, enviar regras de treinamento ou criar novos afiliados.'
                  : 'Supervisione mensagem por mensagem o que a Luna conversa com as microinfluenciadoras, responda manualmente ou converta em afiliada com 1 clique.'}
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

                <div className="flex flex-wrap items-center gap-2">
                  {!isCoachingSlot && canManageSubAffiliates && (
                    <button
                      type="button"
                      onClick={openCreateAffiliateModalFromChat}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-pink-500/40 bg-pink-500/15 text-pink-200 hover:bg-pink-500/25 transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Criar Afiliado
                    </button>
                  )}

                  {!isCoachingSlot && (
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
                  )}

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

              {/* Luna Insight Strip (WhatsApp 1) */}
              {!isCoachingSlot && selectedChat.lunaInsight && (
                <div className="px-4 py-2.5 bg-[#D4AF37]/10 border-b border-[#D4AF37]/25 text-xs text-zinc-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-[#D4AF37]">Luna ({stageLabel(selectedChat.lunaInsight.stage)}):</strong>{' '}
                    {selectedChat.lunaInsight.summaryForOwner}
                  </div>
                  <div className="flex items-center gap-2">
                    {selectedChat.lunaInsight.createdAffiliateCode ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Afiliada /{selectedChat.lunaInsight.createdAffiliateCode}
                      </span>
                    ) : selectedChat.lunaInsight.proposedAffiliate?.readyToCreate && canManageSubAffiliates ? (
                      <button
                        type="button"
                        onClick={openCreateAffiliateModalFromChat}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-500 text-white text-[11px] font-bold hover:bg-pink-400"
                      >
                        <UserPlus className="w-3 h-3" />
                        Cadastrar {selectedChat.lunaInsight.proposedAffiliate.name} agora
                      </button>
                    ) : selectedChat.lunaInsight.handoffToOwner ? (
                      <span className="text-[11px] font-bold text-emerald-300">Lead quente</span>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Inline Create Affiliate Drawer inside WhatsApp #1 Chat */}
              {showCreateAffModal && !isCoachingSlot && (
                <form
                  onSubmit={handleCreateAffiliateFromChat}
                  className="p-4 bg-[#171216] border-b border-pink-500/30 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-pink-200">
                      <UserPlus className="w-4 h-4 text-pink-400" />
                      Cadastrar Microinfluenciadora como Afiliada (até 40%)
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateAffModal(false)}
                      className="text-zinc-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={affName}
                      onChange={(e) => setAffName(e.target.value)}
                      placeholder="Nome da microinfluenciadora *"
                      className="bg-black/60 border border-white/15 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-pink-400"
                    />
                    <input
                      type="email"
                      required
                      value={affEmail}
                      onChange={(e) => setAffEmail(e.target.value)}
                      placeholder="E-mail de acesso *"
                      className="bg-black/60 border border-white/15 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-pink-400"
                    />
                    <input
                      type="text"
                      value={affCode}
                      onChange={(e) => setAffCode(e.target.value)}
                      placeholder="Código do link (opcional, ex: ana-lash)"
                      className="bg-black/60 border border-white/15 rounded-lg px-3 py-2 text-xs font-mono text-white placeholder:text-zinc-500 outline-none focus:border-pink-400"
                    />
                    <div className="flex items-center gap-2 bg-black/60 border border-white/15 rounded-lg px-3 py-1.5">
                      <span className="text-[11px] text-zinc-400 whitespace-nowrap">Comissão (5–40%):</span>
                      <input
                        type="number"
                        min={5}
                        max={40}
                        value={affCommission}
                        onChange={(e) => setAffCommission(Math.min(40, Math.max(5, Number(e.target.value) || 5)))}
                        className="w-16 bg-transparent text-xs font-bold text-[#D4AF37] outline-none tabular-nums"
                      />
                      <span className="text-xs font-bold text-[#D4AF37]">%</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={affSendWelcome}
                        onChange={(e) => setAffSendWelcome(e.target.checked)}
                        className="accent-pink-500"
                      />
                      Enviar acesso, senha e links prontos nesta conversa agora
                    </label>
                    <button
                      type="submit"
                      disabled={creatingAff}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {creatingAff ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                      Criar Afiliado Agora
                    </button>
                  </div>
                </form>
              )}

              {/* Messages Feed — Clear Message-by-Message Browser Reading */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-[420px] min-h-[300px]">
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
                        className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          msg.fromMe
                            ? isCoachingSlot
                              ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-white rounded-br-sm'
                              : 'bg-emerald-700/80 text-white rounded-br-sm'
                            : 'bg-[#1D1D1D] border border-white/10 text-zinc-100 rounded-bl-sm'
                        }`}
                      >
                        <div className="text-[10px] font-semibold opacity-75 mb-0.5">
                          {msg.fromMe
                            ? isCoachingSlot
                              ? 'Luna / WhatsApp 2'
                              : 'Luna / Você (WhatsApp 1)'
                            : msg.pushName || selectedChat.name}
                        </div>
                        <p>{msg.text}</p>
                        <div className="text-[10px] opacity-65 text-right mt-1 tabular-nums">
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
                  {isCoachingSlot ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleLunaReply(true, '/relatorio')}
                        disabled={generatingLuna}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/25 disabled:opacity-50"
                      >
                        {generatingLuna ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileBarChart2 className="w-3.5 h-3.5" />
                        )}
                        Luna: Enviar Relatório Aqui
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLunaReply(true)}
                        disabled={generatingLuna}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 border border-white/15 text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                        Luna: Processar Última Msg (Treino/Comando)
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => handleLunaReply(false)}
                        disabled={generatingLuna}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 border border-white/15 text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                      >
                        {generatingLuna ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bot className="w-3.5 h-3.5 text-[#D4AF37]" />
                        )}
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
                    </>
                  )}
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
                    placeholder={
                      isCoachingSlot
                        ? 'Envie mensagem no WhatsApp 2 (ex: treinamento para a Luna, "relatório" ou /criar-afiliado Nome | email@x.com | 30%)...'
                        : 'Digite uma mensagem manual ou peça uma sugestão da Luna acima...'
                    }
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

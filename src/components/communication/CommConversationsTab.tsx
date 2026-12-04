import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  UserCheck,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import {
  communicationApi,
  extractCommApiError,
  formatDateTimePtBr,
  formatPhoneDisplay,
  getProviderShortLabel,
  type AutomationEligibility,
  type CommChannelPublicView,
  type CommContact,
  type CommConversation,
  type CommMessage,
  type CommPermissions,
  type CommSettings
} from '../../lib/communicationHub';

interface CommConversationsTabProps {
  channels: CommChannelPublicView[];
  permissions: CommPermissions;
  settings: CommSettings;
}

const MESSAGE_STATUS_LABELS: Record<string, string> = {
  received: 'Recebida',
  queued: 'Na fila',
  sent: 'Enviada',
  delivered: 'Entregue',
  read: 'Lida',
  failed: 'Falhou',
  blocked: 'Bloqueada'
};

export default function CommConversationsTab({
  channels,
  permissions,
  settings
}: CommConversationsTabProps) {
  const [conversations, setConversations] = useState<CommConversation[]>([]);
  const [contacts, setContacts] = useState<CommContact[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<CommMessage[]>([]);
  const [eligibility, setEligibility] = useState<AutomationEligibility | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [pauseMinutes, setPauseMinutes] = useState<number>(
    settings.human_takeover_default_pause_minutes || 60
  );
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const safeChannels = useMemo(() => (Array.isArray(channels) ? channels : []), [channels]);
  const safeConversations = useMemo(
    () => (Array.isArray(conversations) ? conversations : []),
    [conversations]
  );
  const safeContacts = useMemo(() => (Array.isArray(contacts) ? contacts : []), [contacts]);
  const safeMessages = useMemo(() => (Array.isArray(messages) ? messages : []), [messages]);

  const channelMap = useMemo(() => new Map(safeChannels.map((ch) => [ch.id, ch])), [safeChannels]);
  const contactMap = useMemo(() => new Map(safeContacts.map((c) => [c.id, c])), [safeContacts]);

  const loadConversations = useCallback(async () => {
    setLoadingList(true);
    setErrorMessage(null);
    try {
      const [convList, contactList] = await Promise.all([
        communicationApi.listConversations(100),
        communicationApi.listContacts(300)
      ]);
      setConversations(convList);
      setContacts(contactList);
      if (convList.length > 0) {
        setSelectedConvId((prev) =>
          prev && convList.some((c) => c.id === prev) ? prev : convList[0].id
        );
      } else {
        setSelectedConvId(null);
      }
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível carregar as conversas.');
      setErrorMessage(`${parsed.code}: ${parsed.message}`);
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadConversationDetails = useCallback(async (conversationId: string) => {
    setLoadingMessages(true);
    setMessagesError(null);
    try {
      const [msgs, elig] = await Promise.all([
        communicationApi.listMessages(conversationId, 150),
        communicationApi.checkAutomationEligibility(conversationId)
      ]);
      setMessages(msgs);
      setEligibility(elig);
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível carregar as mensagens da conversa.');
      setMessages([]);
      setEligibility(null);
      setMessagesError(`${parsed.code}: ${parsed.message}`);
      toast.error(parsed.message);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (selectedConvId) {
      void loadConversationDetails(selectedConvId);
    } else {
      setMessages([]);
      setEligibility(null);
      setMessagesError(null);
    }
  }, [selectedConvId, loadConversationDetails]);

  const selectedConv = useMemo(
    () => safeConversations.find((c) => c.id === selectedConvId) || null,
    [safeConversations, selectedConvId]
  );
  const selectedContact = selectedConv ? contactMap.get(selectedConv.contact_id) || null : null;
  const selectedChannel = selectedConv ? channelMap.get(selectedConv.channel_id) || null : null;

  const replaceConversation = (updated: CommConversation) => {
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleTakeover = async () => {
    if (!selectedConv || !permissions.canHandleHumanTakeover) return;
    setBusyAction('takeover');
    try {
      const updated = await communicationApi.takeOverConversation(selectedConv.id, {
        pause_minutes: pauseMinutes,
        reason: 'Atendimento humano assumido via Central de Comunicação'
      });
      replaceConversation(updated);
      await loadConversationDetails(selectedConv.id);
      toast.success(`Atendimento humano ativado (bot pausado por ${pauseMinutes} min).`);
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível assumir a conversa.');
      toast.error(parsed.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRelease = async () => {
    if (!selectedConv || !permissions.canHandleHumanTakeover) return;
    setBusyAction('release');
    try {
      const updated = await communicationApi.releaseConversation(selectedConv.id);
      replaceConversation(updated);
      await loadConversationDetails(selectedConv.id);
      toast.success('Conversa devolvida para o modo automático (BOT_ACTIVE).');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível devolver a conversa ao bot.');
      toast.error(parsed.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlockAi = async () => {
    if (!selectedConv || !permissions.canHandleHumanTakeover) return;
    setBusyAction('unlock-ai');
    try {
      const res = await communicationApi.unlockConversationAi(selectedConv.id);
      replaceConversation(res.conversation);
      await loadConversationDetails(selectedConv.id);
      toast.success(
        res.suppressionRemoved
          ? 'Atendimento por IA desbloqueado (opt-out removido e bot reativado).'
          : 'Atendimento por IA desbloqueado para esta conversa.'
      );
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível desbloquear o atendimento por IA.');
      toast.error(parsed.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClose = async () => {
    if (!selectedConv || !permissions.canHandleHumanTakeover) return;
    setBusyAction('close');
    try {
      const updated = await communicationApi.closeConversation(selectedConv.id);
      replaceConversation(updated);
      await loadConversationDetails(selectedConv.id);
      toast.success('Conversa encerrada.');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível encerrar a conversa.');
      toast.error(parsed.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !selectedChannel || !selectedContact) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;

    setSendingReply(true);
    try {
      const response = await communicationApi.sendManualText(selectedChannel.id, {
        to_phone: selectedContact.phone_e164,
        body: trimmed
      });
      if (response.result.ok) {
        setReplyText('');
        toast.success('Mensagem enviada com sucesso.');
        await loadConversationDetails(selectedConv.id);
      } else {
        toast.error(response.result.userMessage || 'Falha no envio da mensagem.');
      }
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível enviar a mensagem.');
      toast.error(parsed.message);
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">
            Conversas, Histórico de Mensagens &amp; Human Takeover
          </h2>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            Acompanhe mensagens recebidas via webhook, status de entrega e controle quando o atendimento humano pausa automações.
          </p>
        </div>
        <button
          type="button"
          disabled={loadingList}
          onClick={() => void loadConversations()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          <span>Atualizar conversas</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 p-3.5 text-xs text-red-800 dark:text-red-200"
        >
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Conversation List */}
        <section className="lg:col-span-4 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl overflow-hidden flex flex-col max-h-[620px]">
          <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800 text-xs font-bold text-gray-700 dark:text-zinc-300">
            Conversas ({safeConversations.length})
          </div>
          {loadingList ? (
            <div className="p-8 flex items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Carregando...</span>
            </div>
          ) : safeConversations.length === 0 ? (
            <div className="p-6 text-xs text-gray-500 dark:text-zinc-400 text-center space-y-1.5">
              <MessageSquare className="w-5 h-5 mx-auto text-gray-400" />
              <p>Nenhuma conversa registrada ainda.</p>
              <p className="text-[11px]">
                As conversas aparecem automaticamente ao receber webhooks ou realizar envios individuais.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-zinc-800 overflow-y-auto">
              {safeConversations.map((conv) => {
                const contact = contactMap.get(conv.contact_id);
                const channel = channelMap.get(conv.channel_id);
                const active = conv.id === selectedConvId;
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full text-left p-4 transition-colors space-y-1 ${
                      active
                        ? 'bg-amber-50/70 dark:bg-amber-950/25 border-l-2 border-[#D4AF37]'
                        : 'hover:bg-gray-50 dark:hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                        {contact?.name || formatPhoneDisplay(contact?.phone_e164)}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          conv.control_state === 'HUMAN_ACTIVE'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                            : conv.control_state === 'CLOSED'
                              ? 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {conv.control_state === 'HUMAN_ACTIVE'
                          ? 'Humano'
                          : conv.control_state === 'CLOSED'
                            ? 'Encerrada'
                            : 'Bot ativo'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-gray-500 dark:text-zinc-400">
                      {formatPhoneDisplay(contact?.phone_e164)}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-zinc-400">
                      <span className="truncate">
                        {channel ? `${channel.display_name} (${channel.provider === 'meta_cloud' ? 'Oficial' : 'Evolution'})` : 'Canal'}
                      </span>
                      <span className="shrink-0">{formatDateTimePtBr(conv.last_message_at)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Conversation Detail & Messages */}
        <section className="lg:col-span-8 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl overflow-hidden flex flex-col min-h-[460px] max-h-[620px]">
          {!selectedConv ? (
            <div className="flex-1 flex items-center justify-center p-8 text-xs text-gray-500 dark:text-zinc-400">
              Selecione uma conversa à esquerda para visualizar o histórico e controlar o atendimento.
            </div>
          ) : (
            <>
              {/* Conversation Header + Takeover Controls */}
              <div className="p-4 border-b border-gray-100 dark:border-zinc-800 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                      {selectedContact?.name || formatPhoneDisplay(selectedContact?.phone_e164)}
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-zinc-400">
                      {formatPhoneDisplay(selectedContact?.phone_e164)} ·{' '}
                      {selectedChannel
                        ? `${selectedChannel.display_name} · ${getProviderShortLabel(selectedChannel.provider)}`
                        : 'Canal'}
                    </p>
                  </div>

                  {permissions.canHandleHumanTakeover && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedConv.control_state !== 'HUMAN_ACTIVE' && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={1440}
                            value={pauseMinutes}
                            onChange={(e) => setPauseMinutes(Math.max(1, Number(e.target.value) || 60))}
                            aria-label="Minutos de pausa do bot"
                            className="w-16 px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white font-mono"
                          />
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleTakeover()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            {busyAction === 'takeover' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserCheck className="w-3.5 h-3.5" />
                            )}
                            <span>Assumir (min)</span>
                          </button>
                        </div>
                      )}

                      {selectedConv.control_state !== 'BOT_ACTIVE' &&
                        eligibility?.reasonCode !== 'OPTED_OUT' && (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => void handleRelease()}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {busyAction === 'release' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Bot className="w-3.5 h-3.5" />
                            )}
                            <span>Devolver ao bot</span>
                          </button>
                        )}

                      {eligibility?.reasonCode === 'OPTED_OUT' && permissions.canManageConsentAndOptOut && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleUnlockAi()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {busyAction === 'unlock-ai' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Bot className="w-3.5 h-3.5" />
                          )}
                          <span>Desbloquear IA</span>
                        </button>
                      )}

                      {selectedConv.control_state !== 'CLOSED' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleClose()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Encerrar</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {eligibility && (
                  <div
                    className={`rounded-lg px-3 py-2 text-[11px] flex flex-wrap items-center gap-2 ${
                      eligibility.allowed
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-300'
                    }`}
                  >
                    {eligibility.allowed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {eligibility.allowed
                        ? 'Elegível para automações (sem opt-out e bot ativo).'
                        : eligibility.reasonMessage || `Automação bloqueada (${eligibility.reasonCode}).`}
                    </span>
                    {!eligibility.allowed &&
                      permissions.canHandleHumanTakeover &&
                      (eligibility.reasonCode !== 'OPTED_OUT' || permissions.canManageConsentAndOptOut) &&
                      eligibility.reasonCode !== 'PROSPECTING_CHANNEL' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleUnlockAi()}
                          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Bot className="w-3 h-3" />
                          <span>Desbloquear IA</span>
                        </button>
                      )}
                    {selectedConv.human_paused_until && selectedConv.control_state === 'HUMAN_ACTIVE' && (
                      <span className="ml-auto inline-flex items-center gap-1 font-mono shrink-0">
                        <Clock className="w-3 h-3" />
                        Pausa até {formatDateTimePtBr(selectedConv.human_paused_until)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Messages Timeline */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50/50 dark:bg-zinc-950/40">
                {loadingMessages ? (
                  <div className="py-12 flex items-center justify-center gap-2 text-xs text-gray-500">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Carregando histórico...</span>
                  </div>
                ) : messagesError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 p-4 text-xs text-red-800 dark:text-red-200 space-y-2.5"
                  >
                    <p>{messagesError}</p>
                    <button
                      type="button"
                      onClick={() => void loadConversationDetails(selectedConv.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Tentar novamente</span>
                    </button>
                  </div>
                ) : safeMessages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-gray-500 dark:text-zinc-400">
                    Nenhuma mensagem registrada nesta conversa.
                  </div>
                ) : (
                  safeMessages.map((msg) => {
                    const isOutbound = msg.direction === 'outbound';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs space-y-1 border ${
                            isOutbound
                              ? 'bg-zinc-900 text-white dark:bg-zinc-800 border-zinc-800 dark:border-zinc-700'
                              : 'bg-white dark:bg-zinc-900 text-gray-900 dark:text-white border-gray-200 dark:border-zinc-800'
                          }`}
                        >
                          {msg.template_name && (
                            <div className="text-[10px] font-mono opacity-80">
                              Template: {msg.template_name} ({msg.template_category || 'UTILITY'})
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>
                          {msg.error_message && (
                            <p className="text-[11px] text-red-400">
                              Erro ({msg.error_code || 'PROVIDER'}): {msg.error_message}
                            </p>
                          )}
                          <div className="flex items-center justify-between gap-3 text-[10px] opacity-70 pt-0.5">
                            <span>
                              {msg.actor_type} · {MESSAGE_STATUS_LABELS[msg.status] || msg.status}
                            </span>
                            <span className="font-mono">{formatDateTimePtBr(msg.created_at)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Manual Reply Bar (only if channel connected and user can manage channels) */}
              {selectedChannel?.status === 'connected' && selectedContact && permissions.canManageChannels && (
                <form
                  onSubmit={handleQuickReply}
                  className="p-3 border-t border-gray-100 dark:border-zinc-800 flex items-center gap-2 bg-white dark:bg-zinc-900"
                >
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    maxLength={4096}
                    placeholder={
                      selectedChannel.provider === 'meta_cloud'
                        ? 'Responder (texto livre exige janela de 24h aberta na Meta)...'
                        : 'Digite uma resposta manual individual...'
                    }
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 disabled:opacity-45"
                  >
                    {sendingReply ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Enviar</span>
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

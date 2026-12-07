import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Loader2,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Trash2,
  Unplug,
  X,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatDateTimePtBr,
  formatPhoneDisplay,
  resolveChannelDisplayState,
  type CommChannelPublicView,
  type CommPermissions,
  type CreateEvolutionChannelPayload,
  type EphemeralEvolutionConnectState,
  type EvolutionChannelDiagnostics,
  type EvolutionTermsAcceptanceStatus,
  type ProviderOverviewItem,
  type SendManualTextPayload,
  type StorageBackendStatus
} from '../../lib/communicationHub';

interface EvolutionConnectionTabProps {
  organizationName: string;
  providerInfo: ProviderOverviewItem | null;
  channels: CommChannelPublicView[];
  permissions: CommPermissions;
  storage: StorageBackendStatus;
  termsAcceptance: EvolutionTermsAcceptanceStatus | null;
  busyActionKey: string | null;
  ephemeralConnectByChannel: Record<string, EphemeralEvolutionConnectState>;
  diagnosticsByChannel: Record<string, EvolutionChannelDiagnostics>;
  onClearEphemeralConnect: (channelId: string) => void;
  onClearDiagnostics: (channelId: string) => void;
  onAcceptTerms: () => Promise<boolean>;
  onQuickConnectNewChannel: (payload: CreateEvolutionChannelPayload) => Promise<boolean>;
  onCreateChannel: (payload: CreateEvolutionChannelPayload) => Promise<boolean>;
  onConnectChannel: (channelId: string) => Promise<void>;
  onReconnectChannel: (channelId: string) => Promise<void>;
  onDiagnoseChannel: (channelId: string) => Promise<void>;
  onCheckStatus: (channelId: string) => Promise<void>;
  onSendManualText: (channelId: string, payload: SendManualTextPayload) => Promise<boolean>;
  onRequestDisconnect: (channel: CommChannelPublicView) => void;
  onRequestDelete: (channel: CommChannelPublicView) => void;
}

export default function EvolutionConnectionTab({
  organizationName,
  providerInfo,
  channels,
  permissions,
  termsAcceptance,
  busyActionKey,
  ephemeralConnectByChannel,
  diagnosticsByChannel,
  onClearEphemeralConnect,
  onClearDiagnostics,
  onAcceptTerms,
  onQuickConnectNewChannel,
  onCreateChannel,
  onConnectChannel,
  onReconnectChannel,
  onDiagnoseChannel,
  onCheckStatus,
  onSendManualText,
  onRequestDisconnect,
  onRequestDelete
}: EvolutionConnectionTabProps) {
  const [termsChecked, setTermsChecked] = useState(false);
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [externalInstanceId, setExternalInstanceId] = useState('');
  const [showAdvancedCreate, setShowAdvancedCreate] = useState(false);
  const [showAddAnother, setShowAddAnother] = useState(false);
  const [expandedOptionsByChannel, setExpandedOptionsByChannel] = useState<Record<string, boolean>>({});
  const [copiedCodeChannelId, setCopiedCodeChannelId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sendFormByChannel, setSendFormByChannel] = useState<
    Record<string, { toPhone: string; body: string; idempotencyKey: string; error: string | null }>
  >({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const hasActiveQrPanel = Object.values(ephemeralConnectByChannel).some(
    (entry) => Boolean(entry.qrDataUrl || entry.pairingCode)
  );

  useEffect(() => {
    if (!hasActiveQrPanel) return;
    setNowMs(Date.now());
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasActiveQrPanel]);

  const generateDraftIdempotencyKey = (channelId: string) => {
    const suffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    return `ui-manual:${channelId.slice(0, 16)}:${suffix}`;
  };

  const safeChannels = Array.isArray(channels) ? channels : [];
  const termsAccepted = Boolean(termsAcceptance?.accepted);
  const isAcceptingTerms = busyActionKey === 'accept-terms:evolution';
  const isCreating = busyActionKey === 'create:evolution' || busyActionKey === 'quick-connect:evolution';

  const handleStartTool = async () => {
    if (!termsChecked || isAcceptingTerms) return;
    await onAcceptTerms();
  };

  const handleQuickStartSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const resolvedName =
      displayName.trim() ||
      (organizationName ? `WhatsApp ${organizationName}` : 'WhatsApp Principal');

    const ok = await onQuickConnectNewChannel({
      provider: 'evolution',
      display_name: resolvedName,
      phone: phone.trim() ? phone.trim() : null,
      external_instance_id: externalInstanceId.trim() ? externalInstanceId.trim() : null
    });

    if (ok) {
      setDisplayName('');
      setPhone('');
      setExternalInstanceId('');
      setShowAdvancedCreate(false);
      setShowAddAnother(false);
    }
  };

  const handleAddAnotherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const resolvedName =
      displayName.trim() || `WhatsApp ${safeChannels.length + 1}`;

    const ok = await onCreateChannel({
      provider: 'evolution',
      display_name: resolvedName,
      phone: phone.trim() ? phone.trim() : null,
      external_instance_id: externalInstanceId.trim() ? externalInstanceId.trim() : null
    });

    if (ok) {
      setDisplayName('');
      setPhone('');
      setExternalInstanceId('');
      setShowAdvancedCreate(false);
      setShowAddAnother(false);
    }
  };

  const handleCopyPairingCode = async (channelId: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCodeChannelId(channelId);
      toast.success('Código copiado!');
      window.setTimeout(() => {
        setCopiedCodeChannelId((prev) => (prev === channelId ? null : prev));
      }, 2500);
    } catch {
      toast.info('Selecione o código acima para copiar.');
    }
  };

  const getSendFormState = (channelId: string) =>
    sendFormByChannel[channelId] || {
      toPhone: '',
      body: '',
      idempotencyKey: '',
      error: null
    };

  const updateSendFormState = (
    channelId: string,
    patch: Partial<{ toPhone: string; body: string; idempotencyKey: string; error: string | null }>
  ) => {
    setSendFormByChannel((prev) => {
      const existing = prev[channelId] || {
        toPhone: '',
        body: '',
        idempotencyKey: generateDraftIdempotencyKey(channelId),
        error: null
      };
      const contentChanged =
        (patch.toPhone !== undefined && patch.toPhone !== existing.toPhone) ||
        (patch.body !== undefined && patch.body !== existing.body);
      return {
        ...prev,
        [channelId]: {
          ...existing,
          ...patch,
          idempotencyKey:
            patch.idempotencyKey !== undefined
              ? patch.idempotencyKey
              : contentChanged || !existing.idempotencyKey
                ? generateDraftIdempotencyKey(channelId)
                : existing.idempotencyKey
        }
      };
    });
  };

  const handleManualSendSubmit = async (e: React.FormEvent, channelId: string) => {
    e.preventDefault();
    const current = getSendFormState(channelId);
    const toPhone = current.toPhone.trim();
    const body = current.body.trim();

    if (!toPhone || toPhone.replace(/\D/g, '').length < 10) {
      updateSendFormState(channelId, {
        error: 'Informe um número válido com DDD (ex.: 11999998888).'
      });
      return;
    }
    if (!body) {
      updateSendFormState(channelId, {
        error: 'Digite a mensagem antes de enviar.'
      });
      return;
    }

    const stableKey = current.idempotencyKey || generateDraftIdempotencyKey(channelId);
    updateSendFormState(channelId, { idempotencyKey: stableKey, error: null });
    const ok = await onSendManualText(channelId, {
      to_phone: toPhone,
      body,
      idempotency_key: stableKey
    });
    if (ok) {
      updateSendFormState(channelId, {
        body: '',
        idempotencyKey: generateDraftIdempotencyKey(channelId),
        error: null
      });
    }
  };

  // Pre-start Terms of Use gate (before starting the Evolution API tool)
  if (!termsAccepted) {
    return (
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto space-y-6">
        <div className="space-y-3 text-center">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <MessageCircle className="w-6 h-6" />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
            Conectar WhatsApp
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
            Conecte o WhatsApp da sua empresa em poucos segundos para responder clientes, confirmar agendamentos e acompanhar conversas em um só lugar.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl bg-gray-50 dark:bg-zinc-950/60 border border-gray-100 dark:border-zinc-800 p-3.5 space-y-1">
            <span className="font-bold text-gray-900 dark:text-white">1. Inicie</span>
            <p className="text-gray-600 dark:text-zinc-400">
              Confirme abaixo para liberar a ferramenta na sua conta.
            </p>
          </div>
          <div className="rounded-xl bg-gray-50 dark:bg-zinc-950/60 border border-gray-100 dark:border-zinc-800 p-3.5 space-y-1">
            <span className="font-bold text-gray-900 dark:text-white">2. Conecte</span>
            <p className="text-gray-600 dark:text-zinc-400">
              Escaneie o QR Code ou digite o código no seu WhatsApp.
            </p>
          </div>
          <div className="rounded-xl bg-gray-50 dark:bg-zinc-950/60 border border-gray-100 dark:border-zinc-800 p-3.5 space-y-1">
            <span className="font-bold text-gray-900 dark:text-white">3. Pronto</span>
            <p className="text-gray-600 dark:text-zinc-400">
              Comece a enviar e acompanhar mensagens diretamente pelo painel.
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-gray-100 dark:border-zinc-800 space-y-3">
          <div className="space-y-2">
            <div>
              <Link
                to="/termos-comunicacao"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-gray-600 dark:text-zinc-400 hover:underline transition-opacity"
              >
                termos de uso
              </Link>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer text-sm text-gray-700 dark:text-zinc-300 select-none">
              <input
                type="checkbox"
                checked={termsChecked}
                disabled={isAcceptingTerms}
                onChange={(e) => setTermsChecked(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 dark:border-zinc-700 text-black focus:ring-[#D4AF37]"
              />
              <span>Aceito os termos de uso</span>
            </label>
          </div>

          <button
            type="button"
            disabled={!termsChecked || isAcceptingTerms}
            onClick={() => void handleStartTool()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isAcceptingTerms ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Iniciando ferramenta...</span>
              </>
            ) : (
              <span>Iniciar ferramenta</span>
            )}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Ultra-simple 1-step setup when no WhatsApp channel is connected yet */}
      {safeChannels.length === 0 ? (
        <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
          <div className="space-y-1.5 text-center">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-2">
              <Smartphone className="w-5 h-5" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">
              Conecte seu WhatsApp
            </h2>
            <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-md mx-auto">
              Clique no botão abaixo para gerar seu QR Code e código de pareamento na hora.
            </p>
          </div>

          {!permissions.canManageChannels ? (
            <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-4 text-sm text-gray-600 dark:text-zinc-400 text-center">
              Assim que o administrador conectar o WhatsApp da empresa, o status e as conversas aparecerão aqui automaticamente.
            </div>
          ) : (
            <form onSubmit={handleQuickStartSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="evo-quick-phone"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Número do WhatsApp com DDD (opcional — recomendado para parear no celular)
                </label>
                <input
                  id="evo-quick-phone"
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex.: 11999998888"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedCreate((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400 hover:text-gray-800 dark:hover:text-zinc-200 transition-colors"
                >
                  {showAdvancedCreate ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>Personalizar nome do canal (opcional)</span>
                </button>

                {showAdvancedCreate && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="evo-display-name"
                        className="block text-xs font-medium text-gray-700 dark:text-zinc-300"
                      >
                        Nome do canal
                      </label>
                      <input
                        id="evo-display-name"
                        type="text"
                        maxLength={120}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={
                          organizationName ? `WhatsApp ${organizationName}` : 'WhatsApp Principal'
                        }
                        className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="evo-instance-id"
                        className="block text-xs font-medium text-gray-700 dark:text-zinc-300"
                      >
                        Identificador personalizado (opcional)
                      </label>
                      <input
                        id="evo-instance-id"
                        type="text"
                        maxLength={64}
                        value={externalInstanceId}
                        onChange={(e) => setExternalInstanceId(e.target.value)}
                        placeholder="Gerado automaticamente"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                      />
                    </div>
                  </div>
                )}
              </div>

              {formError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
              )}

              <button
                type="submit"
                disabled={isCreating}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparando conexão...</span>
                  </>
                ) : (
                  <>
                    <QrCode className="w-4 h-4" />
                    <span>Conectar WhatsApp</span>
                  </>
                )}
              </button>
            </form>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {safeChannels.map((channel) => {
            const displayState = resolveChannelDisplayState(channel, providerInfo);
            const isConnecting = busyActionKey === `connect:${channel.id}`;
            const isReconnecting = busyActionKey === `reconnect:${channel.id}`;
            const isDiagnosing = busyActionKey === `diagnose:${channel.id}`;
            const isChecking = busyActionKey === `status:${channel.id}`;
            const isDisconnecting = busyActionKey === `disconnect:${channel.id}`;
            const isDeleting = busyActionKey === `delete:${channel.id}`;
            const isSendingManual = busyActionKey === `send-text:${channel.id}`;
            const anyChannelBusy =
              isConnecting ||
              isReconnecting ||
              isDiagnosing ||
              isChecking ||
              isDisconnecting ||
              isDeleting ||
              isSendingManual;

            const ephemeral = ephemeralConnectByChannel[channel.id];
            const diagnostics = diagnosticsByChannel[channel.id];
            const showPairingPanel =
              Boolean(ephemeral) &&
              channel.status !== 'connected' &&
              Boolean(ephemeral.qrDataUrl || ephemeral.pairingCode || ephemeral.webhookNotice);
            const sendForm = getSendFormState(channel.id);
            const optionsExpanded = Boolean(expandedOptionsByChannel[channel.id]);

            return (
              <section
                key={channel.id}
                className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                {/* Clean Header + Primary Action */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-bold text-gray-900 dark:text-white truncate">
                        {channel.display_name}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                          displayState.state === 'connected'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : displayState.state === 'connecting'
                              ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                              : displayState.state === 'error'
                                ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                : 'bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {displayState.state === 'connected' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : displayState.state === 'connecting' ? (
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                        ) : displayState.state === 'error' ? (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Smartphone className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {displayState.state === 'connected'
                            ? 'Conectado'
                            : displayState.state === 'connecting'
                              ? 'Aguardando conexão'
                              : displayState.state === 'error'
                                ? 'Desconectado'
                                : 'Desconectado'}
                        </span>
                      </span>
                    </div>

                    <p className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                      {channel.phone_e164
                        ? formatPhoneDisplay(channel.phone_e164)
                        : 'Número será identificado automaticamente ao conectar'}
                    </p>
                  </div>

                  {/* Primary Simple Buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {permissions.canManageChannels && channel.status !== 'connected' && (
                      <button
                        type="button"
                        disabled={anyChannelBusy}
                        onClick={() => onConnectChannel(channel.id)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-45 whitespace-nowrap shrink-0"
                      >
                        {isConnecting ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <QrCode className="w-4 h-4" />
                        )}
                        <span>
                          {isConnecting
                            ? 'Gerando...'
                            : channel.status === 'connecting'
                              ? 'Atualizar QR'
                              : 'Conectar WhatsApp'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={anyChannelBusy}
                      onClick={() => onCheckStatus(channel.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isChecking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Atualizar status</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOptionsByChannel((prev) => ({
                          ...prev,
                          [channel.id]: !prev[channel.id]
                        }))
                      }
                      className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-medium text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Mais opções</span>
                      {optionsExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Collapsible Secondary Controls */}
                {optionsExpanded && (
                  <div className="rounded-xl bg-gray-50 dark:bg-zinc-950/60 border border-gray-200/80 dark:border-zinc-800 p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                      <span>Última verificação: {formatDateTimePtBr(channel.last_checked_at)}</span>
                      {channel.external_instance_id && (
                        <span className="font-mono">Instância: {channel.external_instance_id}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {permissions.canManageChannels && (
                        <button
                          type="button"
                          disabled={anyChannelBusy}
                          onClick={() => onReconnectChannel(channel.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-45"
                        >
                          {isReconnecting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>{isReconnecting ? 'Reconectando...' : 'Reconectar'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={anyChannelBusy}
                        onClick={() => onDiagnoseChannel(channel.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50"
                      >
                        {isDiagnosing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Activity className="w-3.5 h-3.5" />
                        )}
                        <span>{isDiagnosing ? 'Diagnosticando...' : 'Diagnosticar'}</span>
                      </button>

                      {permissions.canManageChannels && (
                        <>
                          <button
                            type="button"
                            disabled={anyChannelBusy}
                            onClick={() => onRequestDisconnect(channel)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50"
                          >
                            {isDisconnecting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Unplug className="w-3.5 h-3.5" />
                            )}
                            <span>Desconectar</span>
                          </button>

                          <button
                            type="button"
                            disabled={anyChannelBusy}
                            onClick={() => onRequestDelete(channel)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-red-200 dark:border-red-900/60 bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50"
                          >
                            {isDeleting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Remover canal</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* QR Code & Pairing Code Panel */}
                {showPairingPanel && ephemeral && (() => {
                  const remainingSeconds = Math.max(
                    0,
                    Math.ceil((ephemeral.expiresAt - nowMs) / 1000)
                  );
                  const isQrExpired =
                    Boolean(ephemeral.qrDataUrl || ephemeral.pairingCode) &&
                    remainingSeconds <= 0;

                  return (
                    <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                            <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span>Conecte seu WhatsApp agora</span>
                          </h4>
                          <p className="text-xs text-gray-600 dark:text-zinc-400 tabular-nums">
                            {isQrExpired
                              ? 'O código expirou. Clique em "Gerar novo QR" para continuar.'
                              : `Atualiza automaticamente quando você confirmar no celular (${remainingSeconds}s).`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onClearEphemeralConnect(channel.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-200 whitespace-nowrap shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Ocultar</span>
                        </button>
                      </div>

                      {isQrExpired ? (
                        <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-gray-700 dark:text-zinc-300">
                          <p>
                            O código anterior expirou. Clique ao lado para gerar um novo QR Code.
                          </p>
                          <button
                            type="button"
                            disabled={!permissions.canManageChannels || anyChannelBusy}
                            onClick={() => onConnectChannel(channel.id)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Gerar novo QR</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row items-start gap-5">
                          {ephemeral.qrDataUrl && (
                            <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm shrink-0">
                              <img
                                src={ephemeral.qrDataUrl}
                                alt="QR Code para conectar o WhatsApp"
                                className="w-52 h-52 object-contain"
                              />
                            </div>
                          )}

                          <div className="space-y-3 text-xs text-gray-700 dark:text-zinc-300 flex-1 min-w-0">
                            {ephemeral.pairingCode && (
                              <div className="rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 p-3.5 flex items-center justify-between gap-3">
                                <div className="space-y-0.5">
                                  <p className="text-[11px] font-semibold text-gray-500 dark:text-zinc-400">
                                    Código de pareamento (para conectar pelo celular)
                                  </p>
                                  <p className="text-lg font-mono font-bold tracking-widest text-gray-900 dark:text-white">
                                    {ephemeral.pairingCode}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyPairingCode(channel.id, ephemeral.pairingCode!)
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
                                >
                                  {copiedCodeChannelId === channel.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}

                            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                              <li>
                                Abra o <strong>WhatsApp</strong> no seu celular.
                              </li>
                              <li>
                                Toque em <strong>Dispositivos conectados</strong> e depois em{' '}
                                <strong>Conectar dispositivo</strong>.
                              </li>
                              <li>
                                Aponte a câmera para o QR Code ao lado (ou toque em{' '}
                                <strong>Conectar com número de telefone</strong> para digitar o código).
                              </li>
                            </ol>

                            {ephemeral.webhookNotice && (
                              <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 text-gray-600 dark:text-zinc-400 flex items-start gap-2">
                                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                                <p className="leading-relaxed">{ephemeral.webhookNotice}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Quick Send Message Form (ONLY when connected) */}
                {channel.status === 'connected' && permissions.canManageChannels && (
                  <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 sm:p-5 space-y-3">
                    <h4 className="text-xs font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 shrink-0" />
                      <span>Enviar mensagem rápida</span>
                    </h4>

                    <form
                      onSubmit={(e) => void handleManualSendSubmit(e, channel.id)}
                      className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                    >
                      <div className="md:col-span-4 space-y-1">
                        <label
                          htmlFor={`send-phone-${channel.id}`}
                          className="block text-[11px] font-semibold text-gray-700 dark:text-zinc-300"
                        >
                          WhatsApp do cliente (com DDD)
                        </label>
                        <input
                          id={`send-phone-${channel.id}`}
                          type="tel"
                          maxLength={32}
                          value={sendForm.toPhone}
                          onChange={(e) =>
                            updateSendFormState(channel.id, { toPhone: e.target.value, error: null })
                          }
                          placeholder="Ex.: 11999998888"
                          className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                      </div>

                      <div className="md:col-span-6 space-y-1">
                        <label
                          htmlFor={`send-body-${channel.id}`}
                          className="block text-[11px] font-semibold text-gray-700 dark:text-zinc-300"
                        >
                          Mensagem
                        </label>
                        <input
                          id={`send-body-${channel.id}`}
                          type="text"
                          maxLength={4096}
                          value={sendForm.body}
                          onChange={(e) =>
                            updateSendFormState(channel.id, { body: e.target.value, error: null })
                          }
                          placeholder="Digite sua mensagem..."
                          className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <button
                          type="submit"
                          disabled={anyChannelBusy}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {isSendingManual ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>{isSendingManual ? 'Enviando...' : 'Enviar'}</span>
                        </button>
                      </div>
                    </form>

                    {sendForm.error && (
                      <p className="text-xs font-medium text-red-600 dark:text-red-400">
                        {sendForm.error}
                      </p>
                    )}
                  </div>
                )}

                {/* Diagnostics Checklist Panel (shown only when user clicks Diagnosticar) */}
                {diagnostics && Array.isArray(diagnostics.checks) && (
                  <div className="rounded-2xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Activity className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37] shrink-0" />
                          <h5 className="text-xs font-bold text-gray-900 dark:text-white">
                            Diagnóstico da conexão
                          </h5>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                              diagnostics.overallStatus === 'healthy'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : diagnostics.overallStatus === 'degraded'
                                  ? 'bg-gray-200 text-gray-800 dark:bg-zinc-800 dark:text-zinc-300'
                                  : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                            }`}
                          >
                            {diagnostics.overallStatus === 'healthy'
                              ? 'Saudável'
                              : diagnostics.overallStatus === 'degraded'
                                ? 'Atenção'
                                : 'Falha detectada'}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-zinc-400 tabular-nums">
                          Verificado em {formatDateTimePtBr(diagnostics.checkedAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onClearDiagnostics(channel.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-200 whitespace-nowrap shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Fechar</span>
                      </button>
                    </div>

                    {diagnostics.recommendedAction && (
                      <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">
                        <strong>Sugestão:</strong> {diagnostics.recommendedAction}
                      </p>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {diagnostics.checks.map((item) => (
                        <div
                          key={item.key}
                          className="rounded-xl border border-gray-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3 flex items-start gap-2.5 text-xs"
                        >
                          {item.status === 'ok' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          ) : item.status === 'warning' ? (
                            <Info className="w-4 h-4 text-gray-500 dark:text-zinc-400 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-semibold text-gray-900 dark:text-white">
                              {item.label}
                            </p>
                            <p className="text-gray-600 dark:text-zinc-400 leading-relaxed">
                              {item.message}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Backend Error Feedback (if any) */}
                {channel.last_error_message && (
                  <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 p-3.5 text-xs text-red-800 dark:text-red-300 flex items-start gap-2.5">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                    <p className="leading-relaxed">{channel.last_error_message}</p>
                  </div>
                )}
              </section>
            );
          })}

          {/* Optional Add Another Number (collapsible so the screen stays super clean) */}
          {permissions.canManageChannels && (
            <div className="space-y-3">
              {!showAddAnother ? (
                <button
                  type="button"
                  onClick={() => setShowAddAnother(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar outro número de WhatsApp</span>
                </button>
              ) : (
                <form
                  onSubmit={handleAddAnotherSubmit}
                  className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                      Novo número de WhatsApp
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowAddAnother(false)}
                      className="text-xs text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="evo-extra-name"
                        className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                      >
                        Nome do canal
                      </label>
                      <input
                        id="evo-extra-name"
                        type="text"
                        maxLength={120}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder={`WhatsApp ${safeChannels.length + 1}`}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="evo-extra-phone"
                        className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                      >
                        Número com DDD (opcional)
                      </label>
                      <input
                        id="evo-extra-phone"
                        type="tel"
                        maxLength={32}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Ex.: 11999998888"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isCreating}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      {isCreating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{isCreating ? 'Adicionando...' : 'Adicionar número'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* Discrete Terms Reference Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-gray-500 dark:text-zinc-400">
        <Link
          to="/termos-comunicacao"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-gray-600 dark:text-zinc-400 hover:underline"
        >
          termos de uso
        </Link>
        {termsAcceptance?.acceptedAt && (
          <span className="tabular-nums">
            Aceito em {formatDateTimePtBr(termsAcceptance.acceptedAt)}
          </span>
        )}
      </div>
    </div>
  );
}

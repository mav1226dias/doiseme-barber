import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  Unplug,
  X,
  XCircle
} from 'lucide-react';
import {
  formatDateTimePtBr,
  formatPhoneDisplay,
  resolveChannelDisplayState,
  resolveProviderTabSummary,
  type CommChannelPublicView,
  type CommPermissions,
  type CreateEvolutionChannelPayload,
  type EphemeralEvolutionConnectState,
  type EvolutionChannelDiagnostics,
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
  busyActionKey: string | null;
  ephemeralConnectByChannel: Record<string, EphemeralEvolutionConnectState>;
  diagnosticsByChannel: Record<string, EvolutionChannelDiagnostics>;
  onClearEphemeralConnect: (channelId: string) => void;
  onClearDiagnostics: (channelId: string) => void;
  onCreateChannel: (payload: CreateEvolutionChannelPayload) => Promise<boolean>;
  onAcceptRisk: (channelId: string) => Promise<void>;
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
  storage,
  busyActionKey,
  ephemeralConnectByChannel,
  diagnosticsByChannel,
  onClearEphemeralConnect,
  onClearDiagnostics,
  onCreateChannel,
  onAcceptRisk,
  onConnectChannel,
  onReconnectChannel,
  onDiagnoseChannel,
  onCheckStatus,
  onSendManualText,
  onRequestDisconnect,
  onRequestDelete
}: EvolutionConnectionTabProps) {
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [externalInstanceId, setExternalInstanceId] = useState('');
  const [riskCheckedByChannel, setRiskCheckedByChannel] = useState<Record<string, boolean>>({});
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
  const missingRequirements = Array.isArray(providerInfo?.missingRequirements)
    ? providerInfo.missingRequirements
    : [];
  const catalog = providerInfo?.catalog;
  const tabSummary = resolveProviderTabSummary({
    provider: 'evolution',
    providerInfo,
    channels: safeChannels,
    storage
  });

  const isCreating = busyActionKey === 'create:evolution';

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Informe um nome de identificação para o canal.');
      return;
    }

    const ok = await onCreateChannel({
      provider: 'evolution',
      display_name: trimmedName,
      phone: phone.trim() ? phone.trim() : null,
      external_instance_id: externalInstanceId.trim() ? externalInstanceId.trim() : null
    });

    if (ok) {
      setDisplayName('');
      setPhone('');
      setExternalInstanceId('');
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
        error: 'Informe um número de destino válido com DDD (ex.: 11999998888).'
      });
      return;
    }
    if (!body) {
      updateSendFormState(channelId, {
        error: 'Digite o texto da mensagem individual antes de enviar.'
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

  return (
    <div className="space-y-6">
      {/* Classification, Costs & Risk Notice Section */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                {catalog?.classification || 'Conexão não oficial'}
              </span>
              <span aria-hidden="true">·</span>
              <span>Adaptador Evolution API v2</span>
              <span aria-hidden="true">·</span>
              <span>{tabSummary.label}</span>
            </div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">
              Evolution API — Conexão não oficial
            </h2>
            <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-3xl leading-relaxed">
              {catalog?.licenseFeeSummary ||
                'Sem mensalidade adicional de licença de conexão na plataforma.'}{' '}
              {catalog?.infrastructureAndOperationalCostsNotice ||
                'A ausência de mensalidade de licença não significa operação gratuita em todos os aspectos: podem existir custos próprios de infraestrutura, VPS, hospedagem, domínio/SSL e manutenção do servidor da Evolution API.'}
            </p>
          </div>
        </div>

        {/* Highlighted Risk Warning + Secondary Number Recommendation */}
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/25 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-sm">
              <p className="font-semibold text-amber-950 dark:text-amber-200">
                Aviso importante sobre riscos de conexão não oficial
              </p>
              <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                {catalog?.riskDisclaimer ||
                  'Conexão não oficial sujeita a desconexões inesperadas, restrições temporárias ou banimento temporário ou permanente do número pelo WhatsApp.'}
              </p>
              <p className="text-amber-950 dark:text-amber-100 font-medium leading-relaxed">
                {catalog?.secondaryNumberRecommendation ||
                  'Recomenda-se fortemente utilizar um número secundário dedicado e nunca o número principal ou essencial à operação da empresa.'}
              </p>
            </div>
          </div>
        </div>

        {/* Server Configuration Status (Real backend readiness) */}
        <div className="border-t border-gray-100 dark:border-zinc-800 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-gray-600 dark:text-zinc-400">
            <Info className="w-4 h-4 text-gray-400 dark:text-zinc-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-gray-800 dark:text-zinc-200">
                {providerInfo?.adapterConfigured
                  ? 'Variáveis de ambiente da Evolution API v2 detectadas no servidor.'
                  : 'Configuração pendente no servidor para o adaptador da Evolution API v2.'}
              </p>
              {missingRequirements.length > 0 && (
                <p className="text-amber-700 dark:text-amber-400 font-mono">
                  Variáveis pendentes no backend: {missingRequirements.join(', ')}
                </p>
              )}
              <p className="text-gray-500 dark:text-zinc-400">
                Cada canal cadastrado utiliza uma instância isolada (prefixo <span className="font-mono">comm_</span>), preservando integralmente o módulo legado da Evolution API. QR Codes só são exibidos quando retornados pela Evolution API real e nunca são gravados no banco de dados.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Register Evolution Channel Form */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Cadastrar canal Evolution API
          </h3>
          <p className="text-sm text-gray-500 dark:text-zinc-400">
            Cadastre o canal secundário da empresa ({organizationName || 'organização atual'}). O backend valida automaticamente que o mesmo número não esteja em uso em outra modalidade e gera um identificador isolado se deixado em branco.
          </p>
        </div>

        {!permissions.canManageChannels ? (
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-4 text-sm text-gray-600 dark:text-zinc-400">
            Seu perfil atual ({permissions.role}) possui acesso somente para visualização. Apenas administradores podem cadastrar ou gerenciar canais.
          </div>
        ) : (
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="evo-display-name"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Nome do canal *
                </label>
                <input
                  id="evo-display-name"
                  type="text"
                  required
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Atendimento Secundário"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="evo-phone"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Número secundário (opcional)
                </label>
                <input
                  id="evo-phone"
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex.: 11999998888"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="evo-instance-id"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Identificador da instância (opcional)
                </label>
                <input
                  id="evo-instance-id"
                  type="text"
                  maxLength={64}
                  value={externalInstanceId}
                  onChange={(e) => setExternalInstanceId(e.target.value)}
                  placeholder="Automático (comm_...)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
            )}

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={isCreating}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isCreating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>{isCreating ? 'Cadastrando...' : 'Cadastrar canal Evolution'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Registered Evolution Channels List */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              Canais Evolution API cadastrados
            </h3>
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              {safeChannels.length === 0
                ? 'Nenhum canal Evolution cadastrado para esta empresa.'
                : `${safeChannels.length} ${safeChannels.length === 1 ? 'canal cadastrado' : 'canais cadastrados'}`}
            </p>
          </div>
        </div>

        {safeChannels.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-8 text-center space-y-2">
            <Smartphone className="w-8 h-8 text-gray-400 dark:text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">
              Nenhum canal cadastrado na modalidade Evolution API
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-md mx-auto">
              Cadastre um canal acima utilizando um número secundário. Em seguida, registre o aceite do aviso de risco diretamente no backend antes de iniciar a conexão.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {safeChannels.map((channel) => {
              const displayState = resolveChannelDisplayState(channel, providerInfo);
              const riskAccepted = Boolean(channel.risk_ack_accepted_at);
              const localChecked = Boolean(riskCheckedByChannel[channel.id]);
              const isAccepting = busyActionKey === `accept-risk:${channel.id}`;
              const isConnecting = busyActionKey === `connect:${channel.id}`;
              const isReconnecting = busyActionKey === `reconnect:${channel.id}`;
              const isDiagnosing = busyActionKey === `diagnose:${channel.id}`;
              const isChecking = busyActionKey === `status:${channel.id}`;
              const isDisconnecting = busyActionKey === `disconnect:${channel.id}`;
              const isDeleting = busyActionKey === `delete:${channel.id}`;
              const isSendingManual = busyActionKey === `send-text:${channel.id}`;
              const anyChannelBusy =
                isAccepting ||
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

              return (
                <div key={channel.id} className="py-5 first:pt-1 last:pb-1 space-y-4">
                  {/* Channel Header & Metadata */}
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white truncate">
                          {channel.display_name}
                        </h4>
                        <span className="text-xs text-gray-400 dark:text-zinc-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                            displayState.state === 'connected'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : displayState.state === 'connecting'
                                ? 'text-blue-700 dark:text-blue-400'
                                : displayState.state === 'error'
                                  ? 'text-red-700 dark:text-red-400'
                                  : displayState.state === 'configuration_pending'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-gray-700 dark:text-zinc-300'
                          }`}
                        >
                          {displayState.state === 'connected' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : displayState.state === 'connecting' ? (
                            <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                          ) : displayState.state === 'error' ? (
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{displayState.label}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                        <span>
                          Empresa:{' '}
                          <strong className="font-medium text-gray-700 dark:text-zinc-200">
                            {organizationName || 'Atual'}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Número:{' '}
                          <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">
                            {formatPhoneDisplay(channel.phone_e164)}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Modalidade: Conexão não oficial (Evolution API)</span>
                        {channel.external_instance_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Instância:{' '}
                              <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">
                                {channel.external_instance_id}
                              </strong>
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Última verificação: {formatDateTimePtBr(channel.last_checked_at)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Aceite de risco:{' '}
                          {riskAccepted
                            ? `Registrado em ${formatDateTimePtBr(channel.risk_ack_accepted_at)}`
                            : 'Pendente (obrigatório antes de conectar)'}
                        </span>
                        {channel.has_webhook_secret && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              Webhook autenticado ativo
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons — Strictly Real Backend Routes */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!permissions.canManageChannels || !riskAccepted || anyChannelBusy}
                        onClick={() => onConnectChannel(channel.id)}
                        title={
                          !riskAccepted
                            ? 'Registre o aceite do aviso de risco antes de solicitar conexão.'
                            : 'Criar/conectar instância real na Evolution API v2'
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        {isConnecting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <QrCode className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isConnecting
                            ? 'Conectando...'
                            : channel.status === 'connecting'
                              ? 'Atualizar QR'
                              : channel.status === 'connected'
                                ? 'Verificar / Reconectar'
                                : 'Iniciar conexão'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={anyChannelBusy}
                        onClick={() => onCheckStatus(channel.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        {isChecking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Verificar estado</span>
                      </button>

                      {permissions.canManageChannels && (
                        <button
                          type="button"
                          disabled={!riskAccepted || anyChannelBusy}
                          onClick={() => onReconnectChannel(channel.id)}
                          title={
                            !riskAccepted
                              ? 'Registre o aceite do aviso de risco antes de reconectar.'
                              : 'Reiniciar sessão na Evolution API v2, gerar novo QR se necessário e re-sincronizar webhook'
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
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
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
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
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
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
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {isDeleting ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Remover</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Explicit Risk Acceptance Block when not yet persisted in backend */}
                  {!riskAccepted && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/15 p-4 space-y-3">
                      <label className="flex items-start gap-3 cursor-pointer text-xs text-gray-800 dark:text-zinc-200 leading-relaxed">
                        <input
                          type="checkbox"
                          checked={localChecked}
                          disabled={!permissions.canAcceptRiskNotice || isAccepting}
                          onChange={(e) =>
                            setRiskCheckedByChannel((prev) => ({
                              ...prev,
                              [channel.id]: e.target.checked
                            }))
                          }
                          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-black focus:ring-[#D4AF37]"
                        />
                        <span>
                          Li e concordo que a Evolution API é uma <strong>conexão não oficial</strong>, sujeita a desconexões, restrições ou banimento temporário/permanente do número, que não possui mensalidade adicional de licença no SaaS mas pode envolver custos próprios de VPS, hospedagem e manutenção, e que a recomendação é utilizar um número secundário não essencial.
                        </span>
                      </label>

                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <span className="text-xs text-gray-500 dark:text-zinc-400">
                          O aceite será registrado no backend com usuário, data e versão do termo.
                        </span>
                        <button
                          type="button"
                          disabled={!permissions.canAcceptRiskNotice || !localChecked || isAccepting}
                          onClick={() => onAcceptRisk(channel.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                        >
                          {isAccepting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isAccepting ? 'Registrando aceite...' : 'Registrar aceite do aviso'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Ephemeral Real QR Code / Pairing Code Panel (In-Memory Only, with Expiry Guard) */}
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
                            <h5 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                              <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                              <span>Pareamento real — Evolution API v2</span>
                            </h5>
                            <p className="text-xs text-gray-600 dark:text-zinc-400 tabular-nums">
                              {isQrExpired
                                ? 'QR Code expirado localmente. Solicite um novo QR Code antes de escanear.'
                                : `QR Code retornado pela instância real em memória (não armazenado em banco). Expira em aproximadamente ${remainingSeconds}s.`}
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
                          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-950 dark:text-amber-200">
                            <div className="flex items-start gap-2.5">
                              <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                              <p className="leading-relaxed">
                                <strong>QR Code expirado</strong> — o código anterior foi ocultado para evitar tentativa de leitura inválida. Clique em{' '}
                                <strong>Atualizar QR</strong> para gerar um novo código na Evolution API.
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={!permissions.canManageChannels || anyChannelBusy}
                              onClick={() => onConnectChannel(channel.id)}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-700 text-white hover:bg-amber-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Atualizar QR</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row items-start gap-5">
                            {ephemeral.qrDataUrl && (
                              <div className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm shrink-0">
                                <img
                                  src={ephemeral.qrDataUrl}
                                  alt="QR Code real retornado pela Evolution API para pareamento do WhatsApp"
                                  className="w-52 h-52 object-contain"
                                />
                              </div>
                            )}

                            <div className="space-y-3 text-xs text-gray-700 dark:text-zinc-300 flex-1 min-w-0">
                              {ephemeral.pairingCode && (
                                <div className="rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 p-3 space-y-1">
                                  <p className="text-[11px] font-semibold text-gray-500 dark:text-zinc-400">
                                    Código de pareamento (alternativa ao QR)
                                  </p>
                                  <p className="text-lg font-mono font-bold tracking-widest text-gray-900 dark:text-white">
                                    {ephemeral.pairingCode}
                                  </p>
                                </div>
                              )}

                              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                                <li>
                                  Abra o <strong>WhatsApp</strong> no celular do <strong>número secundário</strong>.
                                </li>
                                <li>
                                  Acesse <strong>Dispositivos conectados</strong> e toque em{' '}
                                  <strong>Conectar dispositivo</strong>.
                                </li>
                                <li>
                                  Escaneie o QR Code ao lado. A tela verifica o estado automaticamente enquanto o canal estiver conectando; se o QR expirar, clique em <strong>Atualizar QR</strong>.
                                </li>
                              </ol>

                              {ephemeral.webhookNotice && (
                                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3 text-amber-900 dark:text-amber-200 flex items-start gap-2">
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

                  {/* Safe Manual Single-Recipient Text Message Form (ONLY when connected) */}
                  {channel.status === 'connected' && permissions.canManageChannels && (
                    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/15 p-4 sm:p-5 space-y-3">
                      <div className="space-y-0.5">
                        <h5 className="text-xs font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          <span>Envio manual individual (teste ou atendimento pontual)</span>
                        </h5>
                        <p className="text-xs text-emerald-900/80 dark:text-emerald-300/80 leading-relaxed">
                          Envia uma única mensagem de texto para um único destinatário por este canal conectado. Contatos em opt-out ou lista de supressão são bloqueados automaticamente pelo backend. Não realiza disparos em massa ou automações.
                        </p>
                      </div>

                      <form
                        onSubmit={(e) => void handleManualSendSubmit(e, channel.id)}
                        className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                      >
                        <div className="md:col-span-4 space-y-1">
                          <label
                            htmlFor={`send-phone-${channel.id}`}
                            className="block text-[11px] font-semibold text-gray-700 dark:text-zinc-300"
                          >
                            Destino (DDD + número)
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
                            Mensagem de texto
                          </label>
                          <input
                            id={`send-body-${channel.id}`}
                            type="text"
                            maxLength={4096}
                            value={sendForm.body}
                            onChange={(e) =>
                              updateSendFormState(channel.id, { body: e.target.value, error: null })
                            }
                            placeholder="Digite uma mensagem individual..."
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

                  {/* Diagnostics Checklist Panel */}
                  {diagnostics && Array.isArray(diagnostics.checks) && (
                    <div className="rounded-2xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Activity className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37] shrink-0" />
                            <h5 className="text-xs font-bold text-gray-900 dark:text-white">
                              Diagnóstico da instância Evolution API v2
                            </h5>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                                diagnostics.overallStatus === 'healthy'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : diagnostics.overallStatus === 'degraded'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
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
                            {diagnostics.liveState ? ` · Estado remoto: ${diagnostics.liveState}` : ''}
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
                          <strong>Próximo passo recomendado:</strong> {diagnostics.recommendedAction}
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
                              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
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

                  {/* Honest Backend Message / Error Panel (No Fake QR Code) */}
                  {channel.last_error_message && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                        channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING'
                          ? 'border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 text-gray-700 dark:text-zinc-300'
                          : 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING' ? (
                        <Info className="w-4 h-4 shrink-0 mt-0.5 text-gray-500 dark:text-zinc-400" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                      )}
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          {channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING'
                            ? 'Retorno do backend'
                            : `Erro retornado pelo backend (${channel.last_error_code || 'ERRO'})`}
                        </p>
                        <p className="leading-relaxed">{channel.last_error_message}</p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

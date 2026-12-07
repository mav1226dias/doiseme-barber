import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Building2,
  CheckCircle2,
  Clock,
  KeyRound,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Smartphone,
  Users,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import ConfirmModal from '../../components/ConfirmModal';
import EvolutionConnectionTab from '../../components/communication/EvolutionConnectionTab';
import MetaOfficialConnectionTab from '../../components/communication/MetaOfficialConnectionTab';
import CommContactsTab from '../../components/communication/CommContactsTab';
import CommConversationsTab from '../../components/communication/CommConversationsTab';
import CommSettingsAndLogsTab from '../../components/communication/CommSettingsAndLogsTab';
import BotInternalAccessTab from '../../components/communication/BotInternalAccessTab';
import {
  communicationApi,
  extractCommApiError,
  extractPairingCodeFromResult,
  extractQrTtlMsFromResult,
  extractSafeQrDataUrl,
  extractWebhookNoticeFromResult,
  formatDateTimePtBr,
  formatPhoneDisplay,
  getProviderShortLabel,
  resolveChannelDisplayState,
  resolveProviderTabSummary,
  type CommApiError,
  type CommChannelPublicView,
  type CommProvider,
  type CommSettings,
  type CommunicationOverview,
  type ConfigureMetaChannelPayload,
  type CreateChannelPayload,
  type EphemeralEvolutionConnectState,
  type EvolutionChannelDiagnostics,
  type MetaApprovedTemplate,
  type SendManualTemplatePayload,
  type SendManualTextPayload
} from '../../lib/communicationHub';

type PendingConfirmAction =
  | { type: 'disconnect'; channel: CommChannelPublicView }
  | { type: 'delete'; channel: CommChannelPublicView }
  | null;

type HubSection = 'channels' | 'conversations' | 'contacts' | 'internal_bot' | 'settings';

export default function CommunicationHub() {
  const [activeSection, setActiveSection] = useState<HubSection>('channels');
  const [activeTab, setActiveTab] = useState<CommProvider>('evolution');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState<CommunicationOverview | null>(null);
  const [organizationName, setOrganizationName] = useState('');
  const [loadError, setLoadError] = useState<CommApiError | null>(null);
  const [actionError, setActionError] = useState<CommApiError | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<PendingConfirmAction>(null);
  const [ephemeralConnectByChannel, setEphemeralConnectByChannel] = useState<
    Record<string, EphemeralEvolutionConnectState>
  >({});
  const [diagnosticsByChannel, setDiagnosticsByChannel] = useState<
    Record<string, EvolutionChannelDiagnostics>
  >({});

  const clearEphemeralConnect = useCallback((channelId: string) => {
    setEphemeralConnectByChannel((prev) => {
      if (!(channelId in prev)) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
  }, []);

  const clearDiagnostics = useCallback((channelId: string) => {
    setDiagnosticsByChannel((prev) => {
      if (!(channelId in prev)) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
  }, []);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const [overviewRes, shopNameRes] = await Promise.allSettled([
        communicationApi.fetchOverview(),
        communicationApi.fetchShopName()
      ]);

      if (shopNameRes.status === 'fulfilled' && shopNameRes.value) {
        setOrganizationName(shopNameRes.value);
      }

      if (overviewRes.status === 'fulfilled') {
        setOverview(overviewRes.value);
      } else {
        const parsedErr = extractCommApiError(
          overviewRes.reason,
          'Não foi possível carregar os dados da Central de Comunicação.'
        );
        setLoadError(parsedErr);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const safeProviders = useMemo(
    () => (Array.isArray(overview?.providers) ? overview.providers : []),
    [overview]
  );

  const safeChannels = useMemo(
    () => (Array.isArray(overview?.channels) ? overview.channels : []),
    [overview]
  );

  const evolutionProvider = useMemo(
    () => safeProviders.find((p) => p.provider === 'evolution') || null,
    [safeProviders]
  );

  const metaProvider = useMemo(
    () => safeProviders.find((p) => p.provider === 'meta_cloud') || null,
    [safeProviders]
  );

  const evolutionChannels = useMemo(
    () => safeChannels.filter((ch) => ch.provider === 'evolution'),
    [safeChannels]
  );

  const metaChannels = useMemo(
    () => safeChannels.filter((ch) => ch.provider === 'meta_cloud'),
    [safeChannels]
  );

  const evolutionSummary = useMemo(
    () =>
      resolveProviderTabSummary({
        provider: 'evolution',
        providerInfo: evolutionProvider,
        channels: safeChannels,
        storage: overview?.storage
      }),
    [evolutionProvider, safeChannels, overview?.storage]
  );

  const metaSummary = useMemo(
    () =>
      resolveProviderTabSummary({
        provider: 'meta_cloud',
        providerInfo: metaProvider,
        channels: safeChannels,
        storage: overview?.storage
      }),
    [metaProvider, safeChannels, overview?.storage]
  );

  const pendingStorageTables = useMemo(
    () =>
      (Array.isArray(overview?.storage?.tables) ? overview.storage.tables : []).filter(
        (t) => !t.ready
      ),
    [overview]
  );

  const replaceChannelInState = useCallback((updated: CommChannelPublicView) => {
    setOverview((prev) => {
      if (!prev) return prev;
      const currentChannels = Array.isArray(prev.channels) ? prev.channels : [];
      const exists = currentChannels.some((ch) => ch.id === updated.id);
      const channels = exists
        ? currentChannels.map((ch) => (ch.id === updated.id ? updated : ch))
        : [updated, ...currentChannels];
      return { ...prev, channels };
    });
  }, []);

  const connectingEvolutionChannelIds = useMemo(
    () =>
      evolutionChannels
        .filter((ch) => ch.status === 'connecting')
        .map((ch) => ch.id)
        .join(','),
    [evolutionChannels]
  );

  // Gentle real status polling ONLY while an Evolution channel is actively connecting (with overlap guard)
  useEffect(() => {
    if (!connectingEvolutionChannelIds) return;
    const ids = connectingEvolutionChannelIds.split(',').filter(Boolean);
    if (ids.length === 0) return;

    let cancelled = false;
    let inFlight = false;
    let pollCount = 0;
    const MAX_POLLS = 24; // ~2 minutes at 5s interval

    const timer = window.setInterval(async () => {
      if (cancelled || inFlight) return;
      pollCount += 1;
      if (pollCount > MAX_POLLS) {
        window.clearInterval(timer);
        return;
      }

      inFlight = true;
      try {
        for (const id of ids) {
          if (cancelled) break;
          try {
            const { channel } = await communicationApi.checkStatus(id);
            if (cancelled) break;
            replaceChannelInState(channel);
            if (channel.status === 'connected') {
              clearEphemeralConnect(id);
              toast.success(`Canal "${channel.display_name}" conectado com sucesso.`);
            } else if (channel.status === 'error' || channel.status === 'disconnected') {
              clearEphemeralConnect(id);
            }
          } catch {
            // Silent on background poll; user can still click "Verificar estado" to see details
          }
        }
      } finally {
        inFlight = false;
      }
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connectingEvolutionChannelIds, replaceChannelInState, clearEphemeralConnect]);

  const handleCreateChannel = async (payload: CreateChannelPayload): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey(`create:${payload.provider}`);
    try {
      const created = await communicationApi.createChannel(payload);
      replaceChannelInState(created);
      toast.success(`Canal "${created.display_name}" cadastrado com sucesso.`);
      return true;
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível cadastrar o canal.');
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleAcceptEvolutionTerms = async (): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey('accept-terms:evolution');
    try {
      const terms = await communicationApi.acceptEvolutionTerms();
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              evolutionTermsAcceptance: terms,
              channels: (Array.isArray(prev.channels) ? prev.channels : []).map((ch) =>
                ch.provider === 'evolution' && !ch.risk_ack_accepted_at
                  ? { ...ch, risk_ack_accepted_at: terms.acceptedAt }
                  : ch
              )
            }
          : prev
      );
      toast.success('Ferramenta liberada! Agora você já pode conectar seu WhatsApp.');
      return true;
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível registrar o aceite dos termos de uso.');
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleQuickConnectNewChannel = async (
    payload: CreateChannelPayload
  ): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey('quick-connect:evolution');
    try {
      const created = await communicationApi.createChannel(payload);
      replaceChannelInState(created);

      // Immediately initiate WhatsApp connection so QR Code / Pairing Code appear in 1 click
      const { result, channel } = await communicationApi.initiateConnection(created.id);
      replaceChannelInState(channel);

      if (channel.status === 'connected') {
        clearEphemeralConnect(created.id);
        toast.success(result.userMessage || 'WhatsApp conectado com sucesso.');
      } else if (result.ok) {
        const qrDataUrl = extractSafeQrDataUrl(result);
        const pairingCode = extractPairingCodeFromResult(result);
        const webhookNotice = extractWebhookNoticeFromResult(result);
        const webhookConfigured = Boolean(result.details?.webhookConfigured);
        const qrTtlMs = extractQrTtlMsFromResult(result);
        if (qrDataUrl || pairingCode || webhookNotice) {
          setEphemeralConnectByChannel((prev) => ({
            ...prev,
            [created.id]: {
              qrDataUrl,
              pairingCode,
              webhookConfigured,
              webhookNotice,
              receivedAt: new Date().toISOString(),
              expiresAt: Date.now() + qrTtlMs
            }
          }));
        }
        toast.success('QR Code gerado! Escaneie ou digite o código no seu WhatsApp.');
      } else {
        setActionError({ status: 400, code: result.code, message: result.userMessage });
        toast.error(result.userMessage);
      }
      return true;
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível iniciar a conexão do WhatsApp.');
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleConnectChannel = async (channelId: string) => {
    setActionError(null);
    setBusyActionKey(`connect:${channelId}`);
    try {
      const { result, channel } = await communicationApi.initiateConnection(channelId);
      replaceChannelInState(channel);

      if (channel.status === 'connected') {
        clearEphemeralConnect(channelId);
        toast.success(result.userMessage || 'Canal já está conectado.');
      } else if (result.ok) {
        const qrDataUrl = extractSafeQrDataUrl(result);
        const pairingCode = extractPairingCodeFromResult(result);
        const webhookNotice = extractWebhookNoticeFromResult(result);
        const webhookConfigured = Boolean(result.details?.webhookConfigured);
        const qrTtlMs = extractQrTtlMsFromResult(result);
        if (qrDataUrl || pairingCode || webhookNotice) {
          setEphemeralConnectByChannel((prev) => ({
            ...prev,
            [channelId]: {
              qrDataUrl,
              pairingCode,
              webhookConfigured,
              webhookNotice,
              receivedAt: new Date().toISOString(),
              expiresAt: Date.now() + qrTtlMs
            }
          }));
        } else {
          clearEphemeralConnect(channelId);
        }
        toast.success(result.userMessage);
      } else if (
        result.code === 'ADAPTER_INTEGRATION_PENDING' ||
        result.code === 'META_CONFIG_INCOMPLETE'
      ) {
        clearEphemeralConnect(channelId);
        toast.info(result.userMessage);
      } else {
        clearEphemeralConnect(channelId);
        setActionError({ status: 400, code: result.code, message: result.userMessage });
        toast.error(result.userMessage);
      }
    } catch (err) {
      clearEphemeralConnect(channelId);
      const parsed = extractCommApiError(err, 'Não foi possível iniciar a conexão do canal.');
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleCheckStatus = async (channelId: string) => {
    setActionError(null);
    setBusyActionKey(`status:${channelId}`);
    try {
      const { result, channel } = await communicationApi.checkStatus(channelId);
      replaceChannelInState(channel);
      if (channel.status !== 'connecting') {
        clearEphemeralConnect(channelId);
      }
      if (result.ok) {
        toast.success(result.userMessage);
      } else {
        toast.info(result.userMessage);
      }
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível consultar o estado do canal.');
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleReconnectChannel = async (channelId: string) => {
    setActionError(null);
    setBusyActionKey(`reconnect:${channelId}`);
    try {
      const { result, channel } = await communicationApi.reconnectChannel(channelId);
      replaceChannelInState(channel);

      if (channel.status === 'connected') {
        clearEphemeralConnect(channelId);
        toast.success(result.userMessage || 'Canal reconectado com sucesso.');
      } else if (result.ok) {
        const qrDataUrl = extractSafeQrDataUrl(result);
        const pairingCode = extractPairingCodeFromResult(result);
        const webhookNotice = extractWebhookNoticeFromResult(result);
        const webhookConfigured = Boolean(result.details?.webhookConfigured);
        const qrTtlMs = extractQrTtlMsFromResult(result);
        if (qrDataUrl || pairingCode || webhookNotice) {
          setEphemeralConnectByChannel((prev) => ({
            ...prev,
            [channelId]: {
              qrDataUrl,
              pairingCode,
              webhookConfigured,
              webhookNotice,
              receivedAt: new Date().toISOString(),
              expiresAt: Date.now() + qrTtlMs
            }
          }));
        } else {
          clearEphemeralConnect(channelId);
        }
        toast.success(result.userMessage);
      } else {
        clearEphemeralConnect(channelId);
        setActionError({ status: 400, code: result.code, message: result.userMessage });
        toast.error(result.userMessage);
      }
    } catch (err) {
      clearEphemeralConnect(channelId);
      const parsed = extractCommApiError(err, 'Não foi possível reconectar o canal.');
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleDiagnoseChannel = async (channelId: string) => {
    setActionError(null);
    setBusyActionKey(`diagnose:${channelId}`);
    try {
      const diagnostics = await communicationApi.diagnoseChannel(channelId);
      setDiagnosticsByChannel((prev) => ({ ...prev, [channelId]: diagnostics }));
      if (diagnostics.overallStatus === 'healthy') {
        toast.success('Diagnóstico concluído: canal Evolution API saudável.');
      } else if (diagnostics.overallStatus === 'degraded') {
        toast.info(diagnostics.recommendedAction || 'Diagnóstico concluído com alertas.');
      } else {
        toast.error(diagnostics.recommendedAction || 'Diagnóstico detectou falha no canal.');
      }
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível executar o diagnóstico do canal.');
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleSendManualText = async (
    channelId: string,
    payload: SendManualTextPayload
  ): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey(`send-text:${channelId}`);
    try {
      const response = await communicationApi.sendManualText(channelId, payload);
      if (response.result.ok) {
        toast.success(response.result.userMessage || 'Mensagem individual enviada com sucesso.');
        return true;
      }
      setActionError({
        status: 502,
        code: response.result.code,
        message: response.result.userMessage
      });
      toast.error(response.result.userMessage);
      return false;
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível enviar a mensagem individual.');
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleConfigureMetaChannel = async (
    channelId: string,
    payload: ConfigureMetaChannelPayload
  ): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey(`meta-config:${channelId}`);
    try {
      const updated = await communicationApi.configureMetaChannel(channelId, payload);
      replaceChannelInState(updated);
      toast.success('Configuração do canal WhatsApp Oficial atualizada.');
      return true;
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        'Não foi possível salvar as credenciais do canal WhatsApp Oficial.'
      );
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleLoadMetaTemplates = async (
    channelId: string
  ): Promise<MetaApprovedTemplate[] | null> => {
    setActionError(null);
    setBusyActionKey(`meta-templates:${channelId}`);
    try {
      const response = await communicationApi.listMetaTemplates(channelId);
      if (response.ok) {
        toast.success(response.userMessage);
        return response.templates;
      }
      setActionError({ status: 502, code: response.code, message: response.userMessage });
      toast.error(response.userMessage);
      return null;
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        'Não foi possível consultar templates aprovados na Meta.'
      );
      setActionError(parsed);
      toast.error(parsed.message);
      return null;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleSendManualTemplate = async (
    channelId: string,
    payload: SendManualTemplatePayload
  ): Promise<boolean> => {
    setActionError(null);
    setBusyActionKey(`send-template:${channelId}`);
    try {
      const response = await communicationApi.sendManualTemplate(channelId, payload);
      if (response.result.ok) {
        toast.success(response.result.userMessage || 'Template aprovado enviado com sucesso.');
        return true;
      }
      setActionError({
        status: 502,
        code: response.result.code,
        message: response.result.userMessage
      });
      toast.error(response.result.userMessage);
      return false;
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível enviar o template aprovado.');
      setActionError(parsed);
      toast.error(parsed.message);
      return false;
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { type, channel } = confirmAction;
    setActionError(null);
    setBusyActionKey(`${type}:${channel.id}`);

    try {
      if (type === 'disconnect') {
        const { result, channel: updated } = await communicationApi.disconnectChannel(channel.id);
        replaceChannelInState(updated);
        clearEphemeralConnect(channel.id);
        if (result.ok) {
          toast.success(result.userMessage || 'Canal desconectado.');
        } else {
          setActionError({ status: 400, code: result.code, message: result.userMessage });
          toast.error(result.userMessage);
        }
      } else {
        const res = await communicationApi.deleteChannel(channel.id);
        clearEphemeralConnect(channel.id);
        clearDiagnostics(channel.id);
        setOverview((prev) =>
          prev
            ? {
                ...prev,
                channels: (Array.isArray(prev.channels) ? prev.channels : []).filter(
                  (ch) => ch.id !== channel.id
                )
              }
            : prev
        );
        if (res.remoteResult && !res.remoteResult.ok) {
          toast.info(
            `Canal "${channel.display_name}" removido da Central. Aviso na instância remota: ${res.remoteResult.userMessage}`
          );
        } else {
          toast.success(`Canal "${channel.display_name}" removido.`);
        }
      }
      setConfirmAction(null);
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        type === 'disconnect'
          ? 'Não foi possível desconectar o canal.'
          : 'Não foi possível remover o canal.'
      );
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleSettingsUpdated = (nextSettings: CommSettings) => {
    setOverview((prev) => (prev ? { ...prev, settings: nextSettings } : prev));
  };

  const handleToggleOfficialAccess = async (enabled: boolean) => {
    if (!overview) return;
    setActionError(null);
    setBusyActionKey('official_access');
    try {
      const updatedSettings = await communicationApi.setOfficialModuleAccess(
        overview.organizationId,
        { enabled, status: enabled ? 'enabled' : 'disabled' }
      );
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              settings: updatedSettings,
              providers: (Array.isArray(prev.providers) ? prev.providers : []).map((p) =>
                p.provider === 'meta_cloud'
                  ? {
                      ...p,
                      accessEnabled: updatedSettings.official_module_enabled,
                      officialModuleStatus: updatedSettings.official_module_status
                    }
                  : p
              )
            }
          : prev
      );
      toast.success(
        enabled
          ? 'Módulo WhatsApp Oficial habilitado para esta organização.'
          : 'Módulo WhatsApp Oficial desativado para esta organização.'
      );
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        'Não foi possível atualizar o acesso ao módulo WhatsApp Oficial.'
      );
      setActionError(parsed);
      toast.error(parsed.message);
    } finally {
      setBusyActionKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-gray-700 dark:text-zinc-300">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              {organizationName || 'Sua empresa'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
            Central de Comunicação
          </h1>
          <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-2xl">
            Conecte seu WhatsApp e gerencie mensagens e atendimentos da sua empresa em um só lugar.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || refreshing}
          onClick={() => void loadData(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-800 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Atualizando...' : 'Atualizar dados'}</span>
        </button>
      </header>

      {/* State 1: Loading Skeleton */}
      {loading && (
        <div className="space-y-4" aria-busy="true" aria-label="Carregando Central de Comunicação">
          <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-3 animate-pulse">
            <div className="h-4 w-48 bg-gray-200 dark:bg-zinc-800 rounded" />
            <div className="h-6 w-80 max-w-full bg-gray-200 dark:bg-zinc-800 rounded" />
            <div className="h-4 w-full max-w-xl bg-gray-100 dark:bg-zinc-800/70 rounded" />
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4 animate-pulse">
            <div className="flex gap-3">
              <div className="h-10 w-44 bg-gray-200 dark:bg-zinc-800 rounded-xl" />
              <div className="h-10 w-44 bg-gray-100 dark:bg-zinc-800/70 rounded-xl" />
            </div>
            <div className="h-32 w-full bg-gray-100 dark:bg-zinc-800/60 rounded-xl" />
          </div>
        </div>
      )}

      {/* State 2: Fatal Backend Error (e.g., 503 COMM_MIGRATION_REQUIRED or network error) */}
      {!loading && loadError && (
        <section
          role="alert"
          className="bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-900/60 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-start gap-3">
            {loadError.code === 'COMM_MIGRATION_REQUIRED' ? (
              <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                {loadError.code === 'COMM_MIGRATION_REQUIRED'
                  ? 'Configuração pendente no banco de dados (Supabase)'
                  : 'Erro retornado pelo backend ao carregar a Central'}
              </h2>
              <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">
                {loadError.message}
              </p>
              <p className="text-xs font-mono text-gray-500 dark:text-zinc-400">
                Código: {loadError.code}
                {loadError.status ? ` · HTTP ${loadError.status}` : ''}
              </p>
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void loadData(false)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tentar novamente</span>
            </button>
          </div>
        </section>
      )}

      {/* Loaded Content */}
      {!loading && overview && (
        <>
          {/* Storage Migration Pending Banner (when backend reports missing tables) */}
          {pendingStorageTables.length > 0 && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/25 p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200"
            >
              <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Configuração pendente de tabelas no Supabase</p>
                <p className="leading-relaxed">
                  As seguintes tabelas da Central ainda não estão disponíveis no Supabase:{' '}
                  <span className="font-mono font-semibold">
                    {pendingStorageTables.map((t) => t.table).join(', ')}
                  </span>
                  . Execute os scripts aditivos{' '}
                  <span className="font-mono">supabase_communication_migration.sql</span> e{' '}
                  <span className="font-mono">supabase_communication_stage4_meta_migration.sql</span>{' '}
                  no SQL Editor do Supabase (também disponíveis para cópia no Painel Master).
                </p>
              </div>
            </div>
          )}

          {/* Encryption Key Missing Warning (only relevant for platform master) */}
          {!overview.encryptionKeyConfigured && overview.permissions?.role === 'master' && (
            <div
              role="alert"
              className="rounded-2xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200"
            >
              <KeyRound className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Chave de criptografia de credenciais (COMM_ENCRYPTION_KEY) não configurada
                </p>
                <p className="leading-relaxed">
                  Defina <span className="font-mono font-semibold">COMM_ENCRYPTION_KEY</span> (64
                  caracteres hexadecimais) nas variáveis de ambiente do servidor para criptografar
                  tokens Meta e credenciais de canais em produção.
                </p>
              </div>
            </div>
          )}

          {/* Action-Level Backend Error Banner */}
          {actionError && (
            <div
              role="alert"
              className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/20 p-4 flex items-start justify-between gap-3 text-xs text-red-900 dark:text-red-200"
            >
              <div className="flex items-start gap-2.5">
                <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    Erro retornado pelo backend ({actionError.code})
                  </p>
                  <p className="leading-relaxed">{actionError.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="text-xs font-semibold text-red-700 dark:text-red-300 hover:underline whitespace-nowrap shrink-0"
              >
                Fechar
              </button>
            </div>
          )}

          {/* Section Navigation */}
          <nav
            aria-label="Seções da Central de Comunicação"
            className="flex flex-wrap items-center gap-2 border-b border-gray-200 dark:border-zinc-800 pb-3"
          >
            <button
              type="button"
              onClick={() => setActiveSection('channels')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeSection === 'channels'
                  ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                  : 'bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Canais WhatsApp</span>
            </button>

            {overview.permissions?.canViewConversations && (
              <button
                type="button"
                onClick={() => setActiveSection('conversations')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  activeSection === 'conversations'
                    ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                    : 'bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800'
                }`}
              >
                <MessagesSquare className="w-3.5 h-3.5" />
                <span>Conversas &amp; Takeover</span>
              </button>
            )}

            {overview.permissions?.canManageContacts && (
              <button
                type="button"
                onClick={() => setActiveSection('contacts')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  activeSection === 'contacts'
                    ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                    : 'bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Contatos, Opt-in &amp; Supressão</span>
              </button>
            )}

            {overview.permissions?.canManageSettings && (
              <button
                type="button"
                onClick={() => setActiveSection('internal_bot')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                  activeSection === 'internal_bot'
                    ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                    : 'bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Modo Empresa (Bot)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveSection('settings')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                activeSection === 'settings'
                  ? 'bg-black text-white dark:bg-[#D4AF37] dark:text-black'
                  : 'bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Configurações &amp; Auditoria</span>
            </button>
          </nav>

          {activeSection === 'channels' && (
            <>

          {/* Connected & Registered Channels Overview Table (shown only when at least 1 channel exists) */}
          {safeChannels.length > 0 && (
            <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37] shrink-0" />
                  <h2 className="text-sm font-bold text-gray-900 dark:text-white">
                    Seus números cadastrados
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400 tabular-nums">
                  <span>
                    {safeChannels.length} {safeChannels.length === 1 ? 'canal' : 'canais'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {safeChannels.filter((c) => c.status === 'connected').length} conectado(s)
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-100 dark:border-zinc-800 text-gray-500 dark:text-zinc-400 bg-gray-50/60 dark:bg-zinc-950/40">
                      <th className="py-2.5 px-6 font-semibold">Canal</th>
                      <th className="py-2.5 px-4 font-semibold">Número</th>
                      <th className="py-2.5 px-4 font-semibold">Conexão</th>
                      <th className="py-2.5 px-4 font-semibold">Status</th>
                      <th className="py-2.5 px-6 font-semibold text-right">Última verificação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                    {safeChannels.map((ch) => {
                      const pInfo = ch.provider === 'evolution' ? evolutionProvider : metaProvider;
                      const display = resolveChannelDisplayState(ch, pInfo);
                      return (
                        <tr
                          key={ch.id}
                          className="hover:bg-gray-50/70 dark:hover:bg-zinc-800/30 transition-colors"
                        >
                          <td className="py-3 px-6">
                            <div className="font-semibold text-gray-900 dark:text-white">
                              {ch.display_name}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-gray-700 dark:text-zinc-200 whitespace-nowrap">
                            {formatPhoneDisplay(ch.phone_e164)}
                          </td>
                          <td className="py-3 px-4 text-gray-700 dark:text-zinc-300 whitespace-nowrap">
                            {getProviderShortLabel(ch.provider)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${
                                display.state === 'connected'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : display.state === 'error'
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-gray-700 dark:text-zinc-300'
                              }`}
                            >
                              {display.state === 'connected' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              ) : display.state === 'error' ? (
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{display.label}</span>
                            </span>
                          </td>
                          <td className="py-3 px-6 text-right font-mono tabular-nums text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                            <span className="inline-flex items-center justify-end gap-1">
                              <Clock className="w-3 h-3 shrink-0" />
                              {formatDateTimePtBr(ch.last_checked_at)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Two Connection Tabs */}
          <div className="space-y-5">
            <div
              role="tablist"
              aria-label="Modalidades de conexão WhatsApp"
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              <button
                type="button"
                role="tab"
                id="tab-evolution"
                aria-selected={activeTab === 'evolution'}
                aria-controls="panel-evolution"
                onClick={() => setActiveTab('evolution')}
                className={`text-left p-4 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                  activeTab === 'evolution'
                    ? 'bg-white dark:bg-zinc-900 border-black dark:border-[#D4AF37] shadow-sm'
                    : 'bg-white/70 dark:bg-zinc-900/50 border-gray-200 dark:border-zinc-800 hover:bg-white dark:hover:bg-zinc-900'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Smartphone
                      className={`w-4 h-4 shrink-0 ${
                        activeTab === 'evolution'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-gray-400 dark:text-zinc-500'
                      }`}
                    />
                    <span className="text-sm font-bold text-gray-900 dark:text-white whitespace-nowrap">
                      WhatsApp (Evolution API)
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    Conexão rápida por QR Code ou código · {evolutionSummary.label}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-gray-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                  {evolutionChannels.length} {evolutionChannels.length === 1 ? 'canal' : 'canais'}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                id="tab-meta-official"
                aria-selected={activeTab === 'meta_cloud'}
                aria-controls="panel-meta-official"
                onClick={() => setActiveTab('meta_cloud')}
                className={`text-left p-4 rounded-2xl border transition-all flex items-start justify-between gap-3 ${
                  activeTab === 'meta_cloud'
                    ? 'bg-white dark:bg-zinc-900 border-emerald-600 dark:border-emerald-500 shadow-sm'
                    : 'bg-white/70 dark:bg-zinc-900/50 border-gray-200 dark:border-zinc-800 hover:bg-white dark:hover:bg-zinc-900'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 ${
                        activeTab === 'meta_cloud'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-gray-400 dark:text-zinc-500'
                      }`}
                    />
                    <span className="text-sm font-bold text-gray-900 dark:text-white whitespace-nowrap">
                      WhatsApp Oficial
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    API oficial da Meta · {metaSummary.label}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-gray-500 dark:text-zinc-400 whitespace-nowrap shrink-0">
                  {metaChannels.length} {metaChannels.length === 1 ? 'canal' : 'canais'}
                </span>
              </button>
            </div>

            {activeTab === 'evolution' ? (
              <div role="tabpanel" id="panel-evolution" aria-labelledby="tab-evolution">
                <EvolutionConnectionTab
                  organizationName={organizationName}
                  providerInfo={evolutionProvider}
                  channels={evolutionChannels}
                  permissions={overview.permissions}
                  storage={overview.storage}
                  termsAcceptance={overview.evolutionTermsAcceptance ?? null}
                  busyActionKey={busyActionKey}
                  ephemeralConnectByChannel={ephemeralConnectByChannel}
                  diagnosticsByChannel={diagnosticsByChannel}
                  onClearEphemeralConnect={clearEphemeralConnect}
                  onClearDiagnostics={clearDiagnostics}
                  onAcceptTerms={handleAcceptEvolutionTerms}
                  onQuickConnectNewChannel={handleQuickConnectNewChannel}
                  onCreateChannel={handleCreateChannel}
                  onConnectChannel={handleConnectChannel}
                  onReconnectChannel={handleReconnectChannel}
                  onDiagnoseChannel={handleDiagnoseChannel}
                  onCheckStatus={handleCheckStatus}
                  onSendManualText={handleSendManualText}
                  onRequestDisconnect={(channel) =>
                    setConfirmAction({ type: 'disconnect', channel })
                  }
                  onRequestDelete={(channel) => setConfirmAction({ type: 'delete', channel })}
                />
              </div>
            ) : (
              <div role="tabpanel" id="panel-meta-official" aria-labelledby="tab-meta-official">
                <MetaOfficialConnectionTab
                  organizationName={organizationName}
                  providerInfo={metaProvider}
                  settings={overview.settings}
                  channels={metaChannels}
                  permissions={overview.permissions}
                  storage={overview.storage}
                  busyActionKey={busyActionKey}
                  onCreateChannel={handleCreateChannel}
                  onConfigureMetaChannel={handleConfigureMetaChannel}
                  onConnectChannel={handleConnectChannel}
                  onCheckStatus={handleCheckStatus}
                  onLoadMetaTemplates={handleLoadMetaTemplates}
                  onSendManualText={handleSendManualText}
                  onSendManualTemplate={handleSendManualTemplate}
                  onRequestDisconnect={(channel) =>
                    setConfirmAction({ type: 'disconnect', channel })
                  }
                  onRequestDelete={(channel) => setConfirmAction({ type: 'delete', channel })}
                  onToggleOfficialAccess={
                    overview.permissions?.canManageOfficialModuleAccess
                      ? handleToggleOfficialAccess
                      : undefined
                  }
                />
              </div>
            )}
          </div>
            </>
          )}

          {activeSection === 'conversations' && (
            <CommConversationsTab
              channels={safeChannels}
              permissions={overview.permissions}
              settings={overview.settings}
            />
          )}

          {activeSection === 'contacts' && (
            <CommContactsTab permissions={overview.permissions} />
          )}

          {activeSection === 'internal_bot' && overview.permissions?.canManageSettings && (
            <BotInternalAccessTab permissions={overview.permissions} />
          )}

          {activeSection === 'settings' && (
            <CommSettingsAndLogsTab
              overview={overview}
              onSettingsUpdated={handleSettingsUpdated}
            />
          )}
        </>
      )}

      {/* Reusable Confirmation Modal for Disconnect / Delete */}
      <ConfirmModal
        open={Boolean(confirmAction)}
        variant={confirmAction?.type === 'delete' ? 'danger' : 'warning'}
        title={
          confirmAction?.type === 'delete'
            ? 'Remover canal cadastrado'
            : 'Desconectar canal'
        }
        description={
          confirmAction?.type === 'delete'
            ? `Tem certeza que deseja remover o canal "${confirmAction.channel.display_name}"? Esta ação encerra e remove a instância associada na Evolution API (quando aplicável) e exclui o registro na Central de Comunicação.`
            : `Deseja desconectar o canal "${confirmAction?.channel.display_name || ''}"? O sistema solicitará o encerramento da sessão no provedor e atualizará o estado para desconectado.`
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Remover canal' : 'Desconectar'}
        loading={Boolean(
          confirmAction && busyActionKey === `${confirmAction.type}:${confirmAction.channel.id}`
        )}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

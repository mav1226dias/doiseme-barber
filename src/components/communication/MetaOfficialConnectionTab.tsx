import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Unplug,
  Webhook,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import {
  canCreateOfficialMetaChannel,
  formatDateTimePtBr,
  formatPhoneDisplay,
  resolveChannelDisplayState,
  resolveProviderTabSummary,
  type CommChannelPublicView,
  type CommPermissions,
  type CommSettings,
  type ConfigureMetaChannelPayload,
  type CreateMetaCloudChannelPayload,
  type MetaApprovedTemplate,
  type ProviderOverviewItem,
  type SendManualTemplatePayload,
  type SendManualTextPayload,
  type StorageBackendStatus
} from '../../lib/communicationHub';

interface MetaOfficialConnectionTabProps {
  organizationName: string;
  providerInfo: ProviderOverviewItem | null;
  settings: CommSettings;
  channels: CommChannelPublicView[];
  permissions: CommPermissions;
  storage: StorageBackendStatus;
  busyActionKey: string | null;
  onCreateChannel: (payload: CreateMetaCloudChannelPayload) => Promise<boolean>;
  onConfigureMetaChannel: (
    channelId: string,
    payload: ConfigureMetaChannelPayload
  ) => Promise<boolean>;
  onConnectChannel: (channelId: string) => Promise<void>;
  onCheckStatus: (channelId: string) => Promise<void>;
  onLoadMetaTemplates: (channelId: string) => Promise<MetaApprovedTemplate[] | null>;
  onSendManualText: (channelId: string, payload: SendManualTextPayload) => Promise<boolean>;
  onSendManualTemplate: (
    channelId: string,
    payload: SendManualTemplatePayload
  ) => Promise<boolean>;
  onRequestDisconnect: (channel: CommChannelPublicView) => void;
  onRequestDelete: (channel: CommChannelPublicView) => void;
  onToggleOfficialAccess?: (enabled: boolean) => Promise<void>;
}

function makeDraftKey(prefix: string, channelId: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}:${channelId}:${rand}`;
}

export default function MetaOfficialConnectionTab({
  organizationName,
  providerInfo,
  settings,
  channels,
  permissions,
  storage,
  busyActionKey,
  onCreateChannel,
  onConfigureMetaChannel,
  onConnectChannel,
  onCheckStatus,
  onLoadMetaTemplates,
  onSendManualText,
  onSendManualTemplate,
  onRequestDisconnect,
  onRequestDelete,
  onToggleOfficialAccess
}: MetaOfficialConnectionTabProps) {
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [metaWabaId, setMetaWabaId] = useState('');
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Per-channel inline credential editor state
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [editWabaId, setEditWabaId] = useState('');
  const [editPhoneNumberId, setEditPhoneNumberId] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAccessToken, setEditAccessToken] = useState('');

  // Per-channel manual text send state
  const [textDrafts, setTextDrafts] = useState<
    Record<string, { toPhone: string; body: string; idempotencyKey: string }>
  >({});

  // Per-channel templates cache & manual template send state
  const [templatesByChannel, setTemplatesByChannel] = useState<
    Record<string, MetaApprovedTemplate[]>
  >({});
  const [templateDrafts, setTemplateDrafts] = useState<
    Record<
      string,
      {
        toPhone: string;
        templateName: string;
        languageCode: string;
        templateCategory: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
        bodyParamsRaw: string;
        idempotencyKey: string;
      }
    >
  >({});

  const safeChannels = Array.isArray(channels) ? channels : [];
  const catalog = providerInfo?.catalog;
  const tabSummary = resolveProviderTabSummary({
    provider: 'meta_cloud',
    providerInfo,
    channels: safeChannels,
    storage
  });

  const canRegisterOfficial = canCreateOfficialMetaChannel({ settings, permissions });
  const isCreating = busyActionKey === 'create:meta_cloud';
  const missingRequirements = Array.isArray(providerInfo?.missingRequirements)
    ? providerInfo.missingRequirements
    : [];

  const openEditConfig = (channel: CommChannelPublicView) => {
    setEditingChannelId(channel.id);
    setEditWabaId(channel.meta_waba_id || '');
    setEditPhoneNumberId(channel.meta_phone_number_id || '');
    setEditPhone(channel.phone_e164 || '');
    setEditAccessToken('');
  };

  const handleSaveConfig = async (e: React.FormEvent, channelId: string) => {
    e.preventDefault();
    const ok = await onConfigureMetaChannel(channelId, {
      meta_waba_id: editWabaId.trim() || null,
      meta_phone_number_id: editPhoneNumberId.trim() || null,
      phone: editPhone.trim() || null,
      ...(editAccessToken.trim() ? { access_token: editAccessToken.trim() } : {})
    });
    if (ok) {
      setEditAccessToken('');
      setEditingChannelId(null);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!canRegisterOfficial) {
      setFormError(
        'O módulo WhatsApp Oficial precisa estar habilitado no backend para cadastrar canais.'
      );
      return;
    }
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Informe um nome de identificação para o canal oficial.');
      return;
    }

    const trimmedToken = accessToken.trim();
    const ok = await onCreateChannel({
      provider: 'meta_cloud',
      display_name: trimmedName,
      phone: phone.trim() ? phone.trim() : null,
      meta_waba_id: metaWabaId.trim() ? metaWabaId.trim() : null,
      meta_phone_number_id: metaPhoneNumberId.trim() ? metaPhoneNumberId.trim() : null,
      ...(trimmedToken ? { credentials_json: { accessToken: trimmedToken } } : {})
    });

    if (ok) {
      setDisplayName('');
      setPhone('');
      setMetaWabaId('');
      setMetaPhoneNumberId('');
      setAccessToken('');
    }
  };

  const getTextDraft = (channelId: string) =>
    textDrafts[channelId] || {
      toPhone: '',
      body: '',
      idempotencyKey: makeDraftKey('meta-txt', channelId)
    };

  const updateTextDraft = (
    channelId: string,
    patch: Partial<{ toPhone: string; body: string }>
  ) => {
    setTextDrafts((prev) => {
      const current = prev[channelId] || {
        toPhone: '',
        body: '',
        idempotencyKey: makeDraftKey('meta-txt', channelId)
      };
      return {
        ...prev,
        [channelId]: {
          ...current,
          ...patch,
          idempotencyKey: makeDraftKey('meta-txt', channelId)
        }
      };
    });
  };

  const handleSendTextSubmit = async (e: React.FormEvent, channelId: string) => {
    e.preventDefault();
    const draft = getTextDraft(channelId);
    if (!draft.toPhone.trim() || !draft.body.trim()) return;
    if (!textDrafts[channelId]) {
      setTextDrafts((prev) => ({ ...prev, [channelId]: draft }));
    }
    const ok = await onSendManualText(channelId, {
      to_phone: draft.toPhone.trim(),
      body: draft.body.trim(),
      idempotency_key: draft.idempotencyKey
    });
    if (ok) {
      setTextDrafts((prev) => ({
        ...prev,
        [channelId]: {
          toPhone: '',
          body: '',
          idempotencyKey: makeDraftKey('meta-txt', channelId)
        }
      }));
    }
  };

  const getTemplateDraft = (channelId: string) =>
    templateDrafts[channelId] || {
      toPhone: '',
      templateName: '',
      languageCode: 'pt_BR',
      templateCategory: 'UTILITY' as const,
      bodyParamsRaw: '',
      idempotencyKey: makeDraftKey('meta-tpl', channelId)
    };

  const updateTemplateDraft = (
    channelId: string,
    patch: Partial<{
      toPhone: string;
      templateName: string;
      languageCode: string;
      templateCategory: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
      bodyParamsRaw: string;
    }>
  ) => {
    setTemplateDrafts((prev) => {
      const current = prev[channelId] || {
        toPhone: '',
        templateName: '',
        languageCode: 'pt_BR',
        templateCategory: 'UTILITY' as const,
        bodyParamsRaw: '',
        idempotencyKey: makeDraftKey('meta-tpl', channelId)
      };
      return {
        ...prev,
        [channelId]: {
          ...current,
          ...patch,
          idempotencyKey: makeDraftKey('meta-tpl', channelId)
        }
      };
    });
  };

  const handleLoadTemplates = async (channelId: string) => {
    const loaded = await onLoadMetaTemplates(channelId);
    if (loaded) {
      setTemplatesByChannel((prev) => ({ ...prev, [channelId]: loaded }));
      if (loaded.length > 0) {
        const first = loaded[0];
        const cat =
          first.category === 'MARKETING' || first.category === 'AUTHENTICATION'
            ? first.category
            : 'UTILITY';
        updateTemplateDraft(channelId, {
          templateName: first.name,
          languageCode: first.language,
          templateCategory: cat
        });
      }
    }
  };

  const handleSendTemplateSubmit = async (e: React.FormEvent, channelId: string) => {
    e.preventDefault();
    const draft = getTemplateDraft(channelId);
    if (!draft.toPhone.trim() || !draft.templateName.trim() || !draft.languageCode.trim()) return;
    if (!templateDrafts[channelId]) {
      setTemplateDrafts((prev) => ({ ...prev, [channelId]: draft }));
    }
    const bodyParameters = draft.bodyParamsRaw
      .split('|')
      .map((item) => item.trim())
      .filter(Boolean);

    const ok = await onSendManualTemplate(channelId, {
      to_phone: draft.toPhone.trim(),
      template_name: draft.templateName.trim(),
      language_code: draft.languageCode.trim(),
      template_category: draft.templateCategory,
      ...(bodyParameters.length > 0 ? { body_parameters: bodyParameters } : {}),
      idempotency_key: draft.idempotencyKey
    });
    if (ok) {
      setTemplateDrafts((prev) => ({
        ...prev,
        [channelId]: {
          ...draft,
          toPhone: '',
          bodyParamsRaw: '',
          idempotencyKey: makeDraftKey('meta-tpl', channelId)
        }
      }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Official Classification, Billing Separation & Coexistence Notice */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
              {catalog?.classification || 'API oficial da Meta'}
            </span>
            <span aria-hidden="true">·</span>
            <span>WhatsApp Cloud API (Graph API v24.0)</span>
            <span aria-hidden="true">·</span>
            <span>{tabSummary.label}</span>
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">
            WhatsApp Oficial — API oficial da Meta
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-3xl leading-relaxed">
            {catalog?.licenseFeeSummary ||
              'Módulo oficial sujeito à mensalidade própria da plataforma (quando comercializado) e às tarifas de mensagens da Meta cobradas separadamente.'}
          </p>
        </div>

        {/* Transparent Cost & Coexistence Clarifications */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Mensalidade do módulo e tarifas da Meta são separadas</span>
            </div>
            <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
              {catalog?.infrastructureAndOperationalCostsNotice ||
                'A cobrança das conversas/templates da WhatsApp Cloud API ocorre diretamente na conta Meta Business do cliente, de forma independente da assinatura da plataforma.'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-900 dark:text-white">
              <Info className="w-4 h-4 text-gray-500 dark:text-zinc-400 shrink-0" />
              <span>Sobre coexistência com o WhatsApp Business App</span>
            </div>
            <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
              {catalog?.coexistenceNotice ||
                'A coexistência com o aplicativo WhatsApp Business depende da elegibilidade da conta, do número e do fluxo oficial configurado junto à Meta; não é garantida para todos os números.'}
            </p>
          </div>
        </div>

        {/* Real Access, Webhook Instructions & Server Readiness Block */}
        <div className="border-t border-gray-100 dark:border-zinc-800 pt-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-gray-600 dark:text-zinc-400">
            <span>
              Acesso do módulo nesta organização:{' '}
              <strong
                className={
                  settings.official_module_enabled
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {settings.official_module_enabled
                  ? `Habilitado (${settings.official_module_status})`
                  : `Não habilitado (${settings.official_module_status})`}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Variáveis Meta no servidor:{' '}
              <strong
                className={
                  providerInfo?.adapterConfigured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }
              >
                {providerInfo?.adapterConfigured ? 'Configuradas' : 'Configuração pendente'}
              </strong>
            </span>
            {permissions.canManageOfficialModuleAccess && onToggleOfficialAccess && (
              <button
                type="button"
                disabled={busyActionKey === 'official_access'}
                onClick={() => void onToggleOfficialAccess(!settings.official_module_enabled)}
                className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 disabled:opacity-50"
              >
                {busyActionKey === 'official_access' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>
                  {settings.official_module_enabled
                    ? 'Desativar módulo oficial nesta empresa'
                    : 'Habilitar módulo oficial nesta empresa (Master)'}
                </span>
              </button>
            )}
          </div>

          {!settings.official_module_enabled && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold">Módulo oficial não habilitado para esta organização</p>
                <p className="leading-relaxed">
                  O cadastro e uso de canais da API oficial da Meta só são liberados quando o acesso
                  oficial está ativo para a empresa no Painel Master.
                </p>
              </div>
            </div>
          )}

          {missingRequirements.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/15 p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-semibold">Configuração de webhook/app da Meta pendente no servidor</p>
                <p className="leading-relaxed">
                  Faltam variáveis de ambiente do aplicativo Meta no servidor:{' '}
                  <span className="font-mono font-semibold">{missingRequirements.join(', ')}</span>.
                  Sem <span className="font-mono">META_APP_SECRET</span> e{' '}
                  <span className="font-mono">META_WEBHOOK_VERIFY_TOKEN</span>, o recebimento de
                  webhooks permanece bloqueado por segurança.
                </p>
              </div>
            </div>
          )}

          {/* Webhook & Onboarding Honesty Notice */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-3.5 flex items-start justify-between gap-2.5 text-gray-700 dark:text-zinc-300">
              <div className="flex items-start gap-2.5 min-w-0">
                <Webhook className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-white">
                    Endpoint oficial de Webhook da Meta
                  </p>
                  <p className="leading-relaxed break-words">
                    Configure no Meta Developers o Callback URL{' '}
                    <span className="font-mono font-semibold text-gray-900 dark:text-white">
                      {typeof window !== 'undefined'
                        ? `${window.location.origin}/api/comm/webhooks/meta`
                        : '/api/comm/webhooks/meta'}
                    </span>{' '}
                    assinando o campo <span className="font-mono">messages</span>. A verificação usa{' '}
                    <span className="font-mono">META_WEBHOOK_VERIFY_TOKEN</span> e a assinatura{' '}
                    <span className="font-mono">X-Hub-Signature-256</span> via{' '}
                    <span className="font-mono">META_APP_SECRET</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const url =
                    typeof window !== 'undefined'
                      ? `${window.location.origin}/api/comm/webhooks/meta`
                      : '/api/comm/webhooks/meta';
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard
                      .writeText(url)
                      .then(() => toast.success('URL do webhook Meta copiada.'))
                      .catch(() => toast.error('Não foi possível copiar a URL.'));
                  }
                }}
                title="Copiar Callback URL"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-600 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-3.5 flex items-start gap-2.5 text-gray-700 dark:text-zinc-300">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-gray-500 dark:text-zinc-400" />
              <div className="space-y-0.5">
                <p className="font-semibold text-gray-900 dark:text-white">
                  Configuração administrativa via credenciais oficiais
                </p>
                <p className="leading-relaxed">
                  A conexão utiliza as credenciais oficiais da WhatsApp Cloud API (Phone Number ID,
                  WABA ID e System User Access Token armazenado criptografado em AES-256-GCM no
                  servidor). O onboarding automatizado via Embedded Signup / OAuth Meta é opcional e
                  não é necessário para operar.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Register Official Meta Channel — Strictly Gated by Backend Settings + Permissions */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Cadastrar canal WhatsApp Oficial
          </h3>
          <p className="text-sm text-gray-500 dark:text-zinc-400">
            Disponível apenas quando o módulo oficial estiver habilitado e autorizado pelo backend
            para {organizationName || 'esta empresa'}. O token informado é criptografado no servidor
            e nunca é exibido novamente.
          </p>
        </div>

        {!canRegisterOfficial ? (
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-4 text-sm text-gray-600 dark:text-zinc-400 flex items-start gap-3">
            <Lock className="w-4 h-4 text-gray-400 dark:text-zinc-500 shrink-0 mt-0.5" />
            <p>
              {!settings.official_module_enabled || settings.official_module_status !== 'enabled'
                ? 'Cadastro indisponível: o backend reporta que o módulo WhatsApp Oficial não está habilitado para esta empresa.'
                : `Cadastro indisponível para o perfil atual (${permissions.role}). Apenas administradores com permissão podem cadastrar canais.`}
            </p>
          </div>
        ) : (
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="meta-display-name"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Nome do canal oficial *
                </label>
                <input
                  id="meta-display-name"
                  type="text"
                  required
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: WhatsApp Oficial Principal"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="meta-phone"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Número do canal (opcional)
                </label>
                <input
                  id="meta-phone"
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
                  htmlFor="meta-phone-id"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Phone Number ID da Meta (numérico)
                </label>
                <input
                  id="meta-phone-id"
                  type="text"
                  maxLength={64}
                  value={metaPhoneNumberId}
                  onChange={(e) => setMetaPhoneNumberId(e.target.value)}
                  placeholder="Ex.: 104829104829104"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="meta-waba-id"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  WABA ID da Meta (numérico — necessário para listar templates)
                </label>
                <input
                  id="meta-waba-id"
                  type="text"
                  maxLength={64}
                  value={metaWabaId}
                  onChange={(e) => setMetaWabaId(e.target.value)}
                  placeholder="Ex.: 204829104829104"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label
                  htmlFor="meta-access-token"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  System User Access Token da Meta (dedicado ao canal — obrigatório para conectar)
                </label>
                <input
                  id="meta-access-token"
                  type="password"
                  autoComplete="off"
                  maxLength={4096}
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="EAA... (salvo criptografado; nunca exibido novamente)"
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
                <span>{isCreating ? 'Cadastrando...' : 'Cadastrar canal oficial'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Registered Meta Cloud Channels List */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Canais WhatsApp Oficial cadastrados
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5 tabular-nums">
            {safeChannels.length === 0
              ? 'Nenhum canal oficial da Meta cadastrado para esta empresa.'
              : `${safeChannels.length} ${safeChannels.length === 1 ? 'canal oficial cadastrado' : 'canais oficiais cadastrados'}`}
          </p>
        </div>

        {safeChannels.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-8 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-gray-400 dark:text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">
              Nenhum canal cadastrado na modalidade WhatsApp Oficial
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-md mx-auto">
              {canRegisterOfficial
                ? 'Cadastre um canal acima informando Phone Number ID, WABA ID e System User Access Token para validar a conexão na Graph API oficial da Meta.'
                : 'Quando o módulo oficial for habilitado para esta organização, os canais oficiais aparecerão aqui.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {safeChannels.map((channel) => {
              const displayState = resolveChannelDisplayState(channel, providerInfo);
              const isConnecting = busyActionKey === `connect:${channel.id}`;
              const isChecking = busyActionKey === `status:${channel.id}`;
              const isSavingConfig = busyActionKey === `meta-config:${channel.id}`;
              const isLoadingTemplates = busyActionKey === `meta-templates:${channel.id}`;
              const isSendingText = busyActionKey === `send-text:${channel.id}`;
              const isSendingTemplate = busyActionKey === `send-template:${channel.id}`;
              const isDisconnecting = busyActionKey === `disconnect:${channel.id}`;
              const isDeleting = busyActionKey === `delete:${channel.id}`;
              const anyChannelBusy =
                isConnecting ||
                isChecking ||
                isSavingConfig ||
                isDisconnecting ||
                isDeleting;

              const isEditingThis = editingChannelId === channel.id;
              const channelTemplates = templatesByChannel[channel.id] || [];
              const textDraft = getTextDraft(channel.id);
              const tplDraft = getTemplateDraft(channel.id);

              return (
                <div key={channel.id} className="py-5 first:pt-1 last:pb-1 space-y-4">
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
                              : displayState.state === 'error' || displayState.state === 'suspended'
                                ? 'text-red-700 dark:text-red-400'
                                : displayState.state === 'configuration_pending'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-gray-700 dark:text-zinc-300'
                          }`}
                        >
                          {displayState.state === 'connected' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : displayState.state === 'error' || displayState.state === 'suspended' ? (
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
                        <span>
                          Token no canal:{' '}
                          <strong className="font-medium text-gray-700 dark:text-zinc-200">
                            {channel.has_credentials ? 'Salvo (criptografado)' : 'Não configurado'}
                          </strong>
                        </span>
                        {channel.meta_phone_number_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Phone ID:{' '}
                              <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">
                                {channel.meta_phone_number_id}
                              </strong>
                            </span>
                          </>
                        )}
                        {channel.meta_waba_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              WABA:{' '}
                              <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">
                                {channel.meta_waba_id}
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
                          Coexistência:{' '}
                          {channel.coexistence_eligible === true
                            ? 'Elegível (confirmado pela Meta)'
                            : channel.coexistence_eligible === false
                              ? 'Não elegível'
                              : 'Não verificada'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={!canRegisterOfficial || anyChannelBusy}
                        onClick={() => onConnectChannel(channel.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                      >
                        {isConnecting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        <span>{isConnecting ? 'Validando...' : 'Validar / Conectar'}</span>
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

                      {canRegisterOfficial && (
                        <button
                          type="button"
                          disabled={anyChannelBusy}
                          onClick={() =>
                            isEditingThis ? setEditingChannelId(null) : openEditConfig(channel)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{isEditingThis ? 'Fechar credenciais' : 'Credenciais'}</span>
                        </button>
                      )}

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

                  {/* Inline Credential Rotation / Configuration Form */}
                  {isEditingThis && canRegisterOfficial && (
                    <form
                      onSubmit={(e) => void handleSaveConfig(e, channel.id)}
                      className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-gray-900 dark:text-white">
                          Configuração administrativa da WhatsApp Cloud API
                        </p>
                        <span className="text-[11px] text-gray-500 dark:text-zinc-400">
                          Deixe o token em branco para manter o atual
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={editPhoneNumberId}
                          onChange={(e) => setEditPhoneNumberId(e.target.value)}
                          placeholder="Phone Number ID (numérico)"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                        />
                        <input
                          type="text"
                          value={editWabaId}
                          onChange={(e) => setEditWabaId(e.target.value)}
                          placeholder="WABA ID (numérico)"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                        />
                        <input
                          type="tel"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          placeholder="Telefone E.164 (opcional)"
                          className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                        />
                      </div>
                      <input
                        type="password"
                        autoComplete="off"
                        value={editAccessToken}
                        onChange={(e) => setEditAccessToken(e.target.value)}
                        placeholder="Novo System User Access Token (opcional; criptografado ao salvar)"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingChannelId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingConfig}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black disabled:opacity-50"
                        >
                          {isSavingConfig && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Salvar configuração</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Real Backend Error / Configuration Notice */}
                  {channel.last_error_message && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                        channel.last_error_code === 'META_CONFIG_INCOMPLETE' ||
                        channel.last_error_code === 'META_NOT_CONFIGURED'
                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/15 text-amber-900 dark:text-amber-200'
                          : 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {channel.last_error_code === 'META_CONFIG_INCOMPLETE' ||
                      channel.last_error_code === 'META_NOT_CONFIGURED' ? (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                      )}
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          {channel.last_error_code === 'META_CONFIG_INCOMPLETE' ||
                          channel.last_error_code === 'META_NOT_CONFIGURED'
                            ? 'Configuração pendente reportada pelo backend'
                            : `Erro retornado pelo backend (${channel.last_error_code || 'ERRO'})`}
                        </p>
                        <p className="leading-relaxed">{channel.last_error_message}</p>
                      </div>
                    </div>
                  )}

                  {/* Manual Single-Recipient Dispatch (Only when connected & permitted) */}
                  {channel.status === 'connected' && canRegisterOfficial && (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-1">
                      {/* 1) Individual Manual Text Message (24h window enforced) */}
                      <form
                        onSubmit={(e) => void handleSendTextSubmit(e, channel.id)}
                        className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-950/50 p-4 space-y-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-white">
                            <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Envio manual individual de texto (janela de 24h)</span>
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-zinc-400 leading-relaxed">
                            A Meta permite texto livre apenas dentro de 24h após mensagem recebida do
                            cliente. Fora dessa janela, utilize um template aprovado.
                          </p>
                        </div>

                        <input
                          type="tel"
                          required
                          value={textDraft.toPhone}
                          onChange={(e) => updateTextDraft(channel.id, { toPhone: e.target.value })}
                          placeholder="Telefone destino (ex.: 11999998888)"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                        />
                        <textarea
                          rows={2}
                          required
                          maxLength={4096}
                          value={textDraft.body}
                          onChange={(e) => updateTextDraft(channel.id, { body: e.target.value })}
                          placeholder="Digite uma mensagem individual de teste..."
                          className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={isSendingText}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors disabled:opacity-50"
                          >
                            {isSendingText ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Send className="w-3.5 h-3.5" />
                            )}
                            <span>{isSendingText ? 'Enviando...' : 'Enviar texto individual'}</span>
                          </button>
                        </div>
                      </form>

                      {/* 2) Individual Approved Template Send */}
                      <form
                        onSubmit={(e) => void handleSendTemplateSubmit(e, channel.id)}
                        className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-950/50 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-white">
                              <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Envio individual de template aprovado</span>
                            </div>
                            <p className="text-[11px] text-gray-500 dark:text-zinc-400 leading-relaxed">
                              Validado contra os templates APPROVED da WABA, respeita supressão/opt-out
                              e exige opt-in explícito registrado do contato.
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={isLoadingTemplates || !channel.meta_waba_id}
                            onClick={() => void handleLoadTemplates(channel.id)}
                            title={
                              channel.meta_waba_id
                                ? 'Consultar templates APPROVED na Meta'
                                : 'Configure o WABA ID para consultar templates'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-45 whitespace-nowrap shrink-0"
                          >
                            {isLoadingTemplates ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3 h-3" />
                            )}
                            <span>Carregar aprovados</span>
                          </button>
                        </div>

                        {channelTemplates.length > 0 && (
                          <select
                            value={`${tplDraft.templateName}::${tplDraft.languageCode}`}
                            onChange={(e) => {
                              const [name, lang] = e.target.value.split('::');
                              const found = channelTemplates.find(
                                (t) => t.name === name && t.language === lang
                              );
                              if (found) {
                                const cat =
                                  found.category === 'MARKETING' ||
                                  found.category === 'AUTHENTICATION'
                                    ? found.category
                                    : 'UTILITY';
                                updateTemplateDraft(channel.id, {
                                  templateName: found.name,
                                  languageCode: found.language,
                                  templateCategory: cat
                                });
                              }
                            }}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                          >
                            {channelTemplates.map((tpl) => (
                              <option key={tpl.id} value={`${tpl.name}::${tpl.language}`}>
                                {tpl.name} ({tpl.language}) · {tpl.category}
                                {tpl.bodyParameterCount > 0
                                  ? ` · ${tpl.bodyParameterCount} var(s)`
                                  : ''}
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="tel"
                            required
                            value={tplDraft.toPhone}
                            onChange={(e) =>
                              updateTemplateDraft(channel.id, { toPhone: e.target.value })
                            }
                            placeholder="Telefone destino"
                            className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                          />
                          <input
                            type="text"
                            required
                            value={tplDraft.templateName}
                            onChange={(e) =>
                              updateTemplateDraft(channel.id, { templateName: e.target.value })
                            }
                            placeholder="nome_do_template"
                            className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              required
                              value={tplDraft.languageCode}
                              onChange={(e) =>
                                updateTemplateDraft(channel.id, { languageCode: e.target.value })
                              }
                              placeholder="pt_BR"
                              className="px-2.5 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
                            />
                            <select
                              value={tplDraft.templateCategory}
                              onChange={(e) =>
                                updateTemplateDraft(channel.id, {
                                  templateCategory: e.target.value as
                                    | 'UTILITY'
                                    | 'MARKETING'
                                    | 'AUTHENTICATION'
                                })
                              }
                              className="px-2 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                            >
                              <option value="UTILITY">Utility</option>
                              <option value="MARKETING">Marketing</option>
                              <option value="AUTHENTICATION">Auth</option>
                            </select>
                          </div>
                        </div>

                        <input
                          type="text"
                          value={tplDraft.bodyParamsRaw}
                          onChange={(e) =>
                            updateTemplateDraft(channel.id, { bodyParamsRaw: e.target.value })
                          }
                          placeholder="Parâmetros do corpo separados por | (opcional, ex.: João | 14:30)"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                        />

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={isSendingTemplate}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 transition-opacity disabled:opacity-50"
                          >
                            {isSendingTemplate ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FileText className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isSendingTemplate ? 'Enviando...' : 'Enviar template aprovado'}
                            </span>
                          </button>
                        </div>
                      </form>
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

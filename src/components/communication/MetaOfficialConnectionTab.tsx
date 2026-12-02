import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
  XCircle
} from 'lucide-react';
import {
  canCreateOfficialMetaChannel,
  formatDateTimePtBr,
  formatPhoneDisplay,
  resolveChannelDisplayState,
  resolveProviderTabSummary,
  type CommChannelPublicView,
  type CommPermissions,
  type CommSettings,
  type CreateMetaCloudChannelPayload,
  type ProviderOverviewItem,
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
  onConnectChannel: (channelId: string) => Promise<void>;
  onCheckStatus: (channelId: string) => Promise<void>;
  onRequestDisconnect: (channel: CommChannelPublicView) => void;
  onRequestDelete: (channel: CommChannelPublicView) => void;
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
  onConnectChannel,
  onCheckStatus,
  onRequestDisconnect,
  onRequestDelete
}: MetaOfficialConnectionTabProps) {
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [metaWabaId, setMetaWabaId] = useState('');
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const catalog = providerInfo?.catalog;
  const tabSummary = resolveProviderTabSummary({
    provider: 'meta_cloud',
    providerInfo,
    channels,
    storage
  });

  const canRegisterOfficial = canCreateOfficialMetaChannel({ settings, permissions });
  const isCreating = busyActionKey === 'create:meta_cloud';
  const missingRequirements = providerInfo?.missingRequirements || [];

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!canRegisterOfficial) {
      setFormError('O módulo WhatsApp Oficial precisa estar habilitado no backend para cadastrar canais.');
      return;
    }
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setFormError('Informe um nome de identificação para o canal oficial.');
      return;
    }

    const ok = await onCreateChannel({
      provider: 'meta_cloud',
      display_name: trimmedName,
      phone: phone.trim() ? phone.trim() : null,
      meta_waba_id: metaWabaId.trim() ? metaWabaId.trim() : null,
      meta_phone_number_id: metaPhoneNumberId.trim() ? metaPhoneNumberId.trim() : null
    });

    if (ok) {
      setDisplayName('');
      setPhone('');
      setMetaWabaId('');
      setMetaPhoneNumberId('');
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
            <span>WhatsApp Cloud API</span>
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
                'Nesta etapa está preparado apenas o controle de acesso e configuração do módulo oficial, sem cobrança ativa nem tabela de tarifas da Meta.'}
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

        {/* Real Access & Server Readiness Block */}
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
          </div>

          {!settings.official_module_enabled && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold">Módulo oficial não habilitado para esta organização</p>
                <p className="leading-relaxed">
                  O cadastro de canais da API oficial da Meta só é liberado quando o acesso oficial está ativo para a empresa no backend.
                </p>
              </div>
            </div>
          )}

          {missingRequirements.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/15 p-3.5 flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-semibold">Configuração externa da Meta pendente no servidor</p>
                <p className="leading-relaxed">
                  Faltam variáveis/credenciais de ambiente do aplicativo Meta no backend:{' '}
                  <span className="font-mono font-semibold">{missingRequirements.join(', ')}</span>.
                </p>
              </div>
            </div>
          )}

          {/* Embedded Signup Honest Availability Notice */}
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/60 p-3.5 flex items-start gap-2.5 text-gray-700 dark:text-zinc-300">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-gray-500 dark:text-zinc-400" />
            <div className="space-y-0.5">
              <p className="font-semibold text-gray-900 dark:text-white">
                Fluxo Embedded Signup indisponível nesta etapa
              </p>
              <p className="leading-relaxed">
                O onboarding oficial via Embedded Signup da Meta, a validação de webhook HMAC e o envio real por templates serão implementados na Etapa 4. Nenhuma conexão, elegibilidade ou cobrança é simulada nesta interface.
              </p>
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
            Disponível apenas quando o módulo oficial estiver habilitado e autorizado pelo backend para {organizationName || 'esta empresa'}. Cada número opera em apenas uma modalidade por vez.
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
                  htmlFor="meta-waba-id"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  WABA ID da Meta (opcional)
                </label>
                <input
                  id="meta-waba-id"
                  type="text"
                  maxLength={120}
                  value={metaWabaId}
                  onChange={(e) => setMetaWabaId(e.target.value)}
                  placeholder="ID da conta WhatsApp Business na Meta"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="meta-phone-id"
                  className="block text-xs font-semibold text-gray-700 dark:text-zinc-300"
                >
                  Phone Number ID da Meta (opcional)
                </label>
                <input
                  id="meta-phone-id"
                  type="text"
                  maxLength={120}
                  value={metaPhoneNumberId}
                  onChange={(e) => setMetaPhoneNumberId(e.target.value)}
                  placeholder="ID do número no Meta Developers"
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
            {channels.length === 0
              ? 'Nenhum canal oficial da Meta cadastrado para esta empresa.'
              : `${channels.length} ${channels.length === 1 ? 'canal oficial cadastrado' : 'canais oficiais cadastrados'}`}
          </p>
        </div>

        {channels.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-8 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-gray-400 dark:text-zinc-600 mx-auto" />
            <p className="text-sm font-semibold text-gray-800 dark:text-zinc-200">
              Nenhum canal cadastrado na modalidade WhatsApp Oficial
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-md mx-auto">
              {canRegisterOfficial
                ? 'Você pode registrar os identificadores do canal acima. O onboarding automático via Embedded Signup será habilitado na Etapa 4.'
                : 'Quando o módulo oficial for habilitado para esta organização e as credenciais da Meta forem configuradas no servidor, os canais oficiais aparecerão aqui.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {channels.map((channel) => {
              const displayState = resolveChannelDisplayState(channel, providerInfo);
              const isConnecting = busyActionKey === `connect:${channel.id}`;
              const isChecking = busyActionKey === `status:${channel.id}`;
              const isDisconnecting = busyActionKey === `disconnect:${channel.id}`;
              const isDeleting = busyActionKey === `delete:${channel.id}`;
              const anyChannelBusy = isConnecting || isChecking || isDisconnecting || isDeleting;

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
                              : displayState.state === 'error'
                                ? 'text-red-700 dark:text-red-400'
                                : displayState.state === 'configuration_pending'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-gray-700 dark:text-zinc-300'
                          }`}
                        >
                          {displayState.state === 'connected' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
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
                          Empresa: <strong className="font-medium text-gray-700 dark:text-zinc-200">{organizationName || 'Atual'}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Número: <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">{formatPhoneDisplay(channel.phone_e164)}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Modalidade: API oficial da Meta</span>
                        {channel.meta_waba_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              WABA: <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">{channel.meta_waba_id}</strong>
                            </span>
                          </>
                        )}
                        {channel.meta_phone_number_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Phone ID: <strong className="font-mono font-medium text-gray-700 dark:text-zinc-200">{channel.meta_phone_number_id}</strong>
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
                        <span>{isConnecting ? 'Verificando...' : 'Verificar prontidão / conectar'}</span>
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

                  {channel.last_error_message && (
                    <div
                      className={`rounded-xl border p-3.5 text-xs flex items-start gap-2.5 ${
                        channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING' ||
                        channel.last_error_code === 'META_CONFIG_INCOMPLETE'
                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/15 text-amber-900 dark:text-amber-200'
                          : 'border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 text-red-800 dark:text-red-300'
                      }`}
                    >
                      {channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING' ||
                      channel.last_error_code === 'META_CONFIG_INCOMPLETE' ? (
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                      )}
                      <div className="space-y-0.5">
                        <p className="font-semibold">
                          {channel.last_error_code === 'META_CONFIG_INCOMPLETE'
                            ? 'Configuração pendente reportada pelo backend'
                            : channel.last_error_code === 'ADAPTER_INTEGRATION_PENDING'
                              ? 'Retorno do backend — Integração oficial pendente da Etapa 4'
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

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Loader2,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck
} from 'lucide-react';
import { toast } from 'sonner';
import {
  communicationApi,
  extractCommApiError,
  formatDateTimePtBr,
  type CommAuditLog,
  type CommEvent,
  type CommSettings,
  type CommunicationOverview
} from '../../lib/communicationHub';

interface CommSettingsAndLogsTabProps {
  overview: CommunicationOverview;
  onSettingsUpdated: (next: CommSettings) => void;
}

export default function CommSettingsAndLogsTab({
  overview,
  onSettingsUpdated
}: CommSettingsAndLogsTabProps) {
  const { settings, permissions, storage, providers, encryptionKeyConfigured } = overview;

  const [timezone, setTimezone] = useState(settings.timezone);
  const [quietEnabled, setQuietEnabled] = useState(settings.quiet_hours_enabled);
  const [quietStart, setQuietStart] = useState(settings.quiet_hours_start);
  const [quietEnd, setQuietEnd] = useState(settings.quiet_hours_end);
  const [maxPerDay, setMaxPerDay] = useState(settings.max_automated_messages_per_contact_per_day);
  const [pauseMinutes, setPauseMinutes] = useState(settings.human_takeover_default_pause_minutes);
  const [allowStaffTakeover, setAllowStaffTakeover] = useState(settings.allow_staff_takeover);
  const [autoResumeBot, setAutoResumeBot] = useState(settings.auto_resume_bot_after_pause);
  const [saving, setSaving] = useState(false);

  const [events, setEvents] = useState<CommEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<CommAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);

  useEffect(() => {
    setTimezone(settings.timezone);
    setQuietEnabled(settings.quiet_hours_enabled);
    setQuietStart(settings.quiet_hours_start);
    setQuietEnd(settings.quiet_hours_end);
    setMaxPerDay(settings.max_automated_messages_per_contact_per_day);
    setPauseMinutes(settings.human_takeover_default_pause_minutes);
    setAllowStaffTakeover(settings.allow_staff_takeover);
    setAutoResumeBot(settings.auto_resume_bot_after_pause);
  }, [settings]);

  const loadDiagnostics = useCallback(async () => {
    setLoadingLogs(true);
    setLogsError(null);
    try {
      const [evList, logList] = await Promise.all([
        permissions.canViewEvents ? communicationApi.listEvents(40) : Promise.resolve([]),
        permissions.canViewAuditLogs ? communicationApi.listAuditLogs(40) : Promise.resolve([])
      ]);
      setEvents(evList);
      setAuditLogs(logList);
    } catch (err) {
      const parsed = extractCommApiError(err, 'Não foi possível carregar eventos e auditoria.');
      setLogsError(`${parsed.code}: ${parsed.message}`);
    } finally {
      setLoadingLogs(false);
    }
  }, [permissions.canViewAuditLogs, permissions.canViewEvents]);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissions.canManageSettings) return;
    setSaving(true);
    try {
      const saved = await communicationApi.updateSettings({
        timezone: timezone.trim(),
        quiet_hours_enabled: quietEnabled,
        quiet_hours_start: quietStart,
        quiet_hours_end: quietEnd,
        max_automated_messages_per_contact_per_day: Number(maxPerDay),
        human_takeover_default_pause_minutes: Number(pauseMinutes),
        allow_staff_takeover: allowStaffTakeover,
        auto_resume_bot_after_pause: autoResumeBot
      });
      onSettingsUpdated(saved);
      toast.success('Configurações da Central de Comunicação salvas.');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao salvar configurações.');
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  };

  const safeTables = Array.isArray(storage?.tables) ? storage.tables : [];
  const safeProviders = Array.isArray(providers) ? providers : [];
  const readyTablesCount = safeTables.filter((t) => t.ready).length;
  const totalTablesCount = safeTables.length;
  const metaWebhookCallbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/comm/webhooks/meta`
      : '/api/comm/webhooks/meta';

  const handleCopyWebhookUrl = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(metaWebhookCallbackUrl);
        toast.success('URL pública do webhook Meta copiada.');
      }
    } catch {
      toast.error('Não foi possível copiar a URL.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Operational Settings Form */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Settings2 className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              Regras Operacionais, Horário Silencioso &amp; Human Takeover
            </h2>
          </div>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            Estas configurações são isoladas por organização no Supabase e aplicadas ao núcleo compartilhado de comunicação.
          </p>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                Fuso horário (IANA)
              </label>
              <input
                type="text"
                required
                disabled={!permissions.canManageSettings}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                placeholder="America/Sao_Paulo"
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                Máx. mensagens automáticas/contato/dia (1–20)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                required
                disabled={!permissions.canManageSettings}
                value={maxPerDay}
                onChange={(e) => setMaxPerDay(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                Pausa padrão do Human Takeover (5–1440 min)
              </label>
              <input
                type="number"
                min={5}
                max={1440}
                required
                disabled={!permissions.canManageSettings}
                value={pauseMinutes}
                onChange={(e) => setPauseMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100 dark:border-zinc-800">
            <div className="space-y-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!permissions.canManageSettings}
                  checked={quietEnabled}
                  onChange={(e) => setQuietEnabled(e.target.checked)}
                  className="rounded border-gray-300"
                />
                <span>Ativar horário silencioso (evitar envios automatizados à noite)</span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] text-gray-500 dark:text-zinc-400">
                    Início (HH:MM)
                  </label>
                  <input
                    type="time"
                    disabled={!permissions.canManageSettings || !quietEnabled}
                    value={quietStart}
                    onChange={(e) => setQuietStart(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono disabled:opacity-50"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] text-gray-500 dark:text-zinc-400">
                    Término (HH:MM)
                  </label>
                  <input
                    type="time"
                    disabled={!permissions.canManageSettings || !quietEnabled}
                    value={quietEnd}
                    onChange={(e) => setQuietEnd(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono disabled:opacity-50"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-start gap-2 text-xs text-gray-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!permissions.canManageSettings}
                  checked={allowStaffTakeover}
                  onChange={(e) => setAllowStaffTakeover(e.target.checked)}
                  className="rounded border-gray-300 mt-0.5"
                />
                <span>
                  <strong className="font-semibold">Permitir takeover pela equipe</strong>
                  <span className="block text-[11px] text-gray-500 dark:text-zinc-400">
                    Autoriza profissionais da organização a assumir conversas e pausar automações.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-xs text-gray-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!permissions.canManageSettings}
                  checked={autoResumeBot}
                  onChange={(e) => setAutoResumeBot(e.target.checked)}
                  className="rounded border-gray-300 mt-0.5"
                />
                <span>
                  <strong className="font-semibold">Retomar bot automaticamente após a pausa</strong>
                  <span className="block text-[11px] text-gray-500 dark:text-zinc-400">
                    Quando desmarcado, a conversa permanece em atendimento humano até liberação manual.
                  </span>
                </span>
              </label>
            </div>
          </div>

          {permissions.canManageSettings && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>{saving ? 'Salvando...' : 'Salvar configurações'}</span>
              </button>
            </div>
          )}
        </form>
      </section>

      {/* Infrastructure & Readiness Diagnostic (NO Secrets Exposed) */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            Diagnóstico de Prontidão (Supabase, Criptografia e Webhooks)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-3.5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-gray-700 dark:text-zinc-300">Banco Supabase</span>
              {readyTablesCount === totalTablesCount && storage.hasServiceRoleKey ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              )}
            </div>
            <p className="text-gray-600 dark:text-zinc-400">
              {readyTablesCount}/{totalTablesCount} tabelas <span className="font-mono">comm_*</span> prontas · Modo:{' '}
              <span className="font-mono">{storage.mode}</span>
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-3.5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-gray-700 dark:text-zinc-300">
                Criptografia AES-256-GCM
              </span>
              {encryptionKeyConfigured ? (
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              )}
            </div>
            <p className="text-gray-600 dark:text-zinc-400">
              {encryptionKeyConfigured
                ? 'COMM_ENCRYPTION_KEY ativa no backend.'
                : 'COMM_ENCRYPTION_KEY ausente — obrigatória em produção para salvar tokens.'}
            </p>
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-3.5 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-gray-700 dark:text-zinc-300">Provedores no servidor</span>
              {safeProviders.length > 0 && safeProviders.every((p) => p.adapterConfigured) ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              )}
            </div>
            <p className="text-gray-600 dark:text-zinc-400">
              {safeProviders
                .map(
                  (p) =>
                    `${p.provider === 'evolution' ? 'Evolution' : 'Meta'}: ${
                      p.adapterConfigured ? 'OK' : 'Pendente'
                    }`
                )
                .join(' · ') || 'Nenhum provedor reportado'}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold text-gray-800 dark:text-zinc-200">
              URL pública de Callback do Webhook Meta
            </p>
            <p className="font-mono text-gray-600 dark:text-zinc-400 truncate">
              {metaWebhookCallbackUrl}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyWebhookUrl()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 shrink-0 self-start sm:self-auto"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copiar URL</span>
          </button>
        </div>
      </section>

      {/* Events & Audit Logs */}
      {(permissions.canViewEvents || permissions.canViewAuditLogs) && (
        <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Eventos recentes &amp; Auditoria da organização
              </h3>
            </div>
            <button
              type="button"
              disabled={loadingLogs}
              onClick={() => void loadDiagnostics()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>

          {logsError && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 p-3 text-xs text-red-800 dark:text-red-200">
              {logsError}
            </div>
          )}

          {loadingLogs ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Carregando registros...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {permissions.canViewEvents && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                    Eventos de Webhook / Envio ({events.length})
                  </h4>
                  {events.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Nenhum evento registrado ainda.
                    </p>
                  ) : (
                    <div className="divide-y divide-gray-100 dark:divide-zinc-800 border border-gray-100 dark:border-zinc-800 rounded-xl max-h-72 overflow-y-auto">
                      {events.map((ev) => (
                        <div key={ev.id} className="p-3 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-gray-900 dark:text-white truncate">
                              {ev.event_type}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                ev.status === 'processed'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : ev.status === 'failed'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                    : 'bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300'
                              }`}
                            >
                              {ev.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-zinc-400">
                            {ev.provider || ev.source} · {ev.direction} · tentativas {ev.attempts}/{ev.max_attempts} ·{' '}
                            {formatDateTimePtBr(ev.created_at)}
                          </div>
                          {ev.last_error && (
                            <p className="text-[11px] text-red-600 dark:text-red-400 truncate">
                              {ev.last_error}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {permissions.canViewAuditLogs && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                    Logs de Auditoria ({auditLogs.length})
                  </h4>
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Nenhum registro de auditoria ainda.
                    </p>
                  ) : (
                    <div className="divide-y divide-gray-100 dark:divide-zinc-800 border border-gray-100 dark:border-zinc-800 rounded-xl max-h-72 overflow-y-auto">
                      {auditLogs.map((log) => (
                        <div key={log.id} className="p-3 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-gray-900 dark:text-white truncate">
                              {log.action}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                log.status === 'success'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                              }`}
                            >
                              {log.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-zinc-400">
                            {log.resource_type} · perfil {log.actor_role || 'sistema'} ·{' '}
                            {formatDateTimePtBr(log.created_at)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

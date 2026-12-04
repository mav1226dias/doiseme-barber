import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CalendarDays,
  CheckCircle2,
  Copy,
  Loader2,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCheck
} from 'lucide-react';
import { toast } from 'sonner';
import {
  communicationApi,
  extractCommApiError,
  formatPhoneDisplay,
  type BotInternalAccessConfig,
  type CommPermissions,
  type InternalBotAuthorizedNumber,
  type InternalBotRole
} from '../../lib/communicationHub';

interface BotInternalAccessTabProps {
  permissions: CommPermissions;
}

const COMMAND_EXAMPLES: Array<{ command: string; description: string; roleNote: string }> = [
  {
    command: '/resultado hoje',
    description: 'Faturamento de serviços, comissões, despesas, saldo líquido e atendimentos de hoje.',
    roleNote: 'Gestor/Dono'
  },
  {
    command: '/resultado semana',
    description: 'Resumo financeiro e atendimentos da semana atual.',
    roleNote: 'Gestor/Dono'
  },
  {
    command: '/resultado mes',
    description: 'Resumo consolidado do mês atual (incluindo delivery e loja virtual, se ativos).',
    roleNote: 'Gestor/Dono'
  },
  {
    command: '/resultado 01/12/2026 a 31/12/2026',
    description: 'Consulta exata de qualquer período usando o padrão obrigatório DD/MM/AAAA.',
    roleNote: 'Gestor/Dono'
  },
  {
    command: '/agenda hoje',
    description: 'Lista todos os horários agendados de hoje com nome, telefone do cliente e profissional.',
    roleNote: 'Gestor e Equipe'
  },
  {
    command: '/agenda amanha',
    description: 'Lista todos os horários agendados para amanhã.',
    roleNote: 'Gestor e Equipe'
  },
  {
    command: '/agenda 15/12/2026',
    description: 'Lista a agenda de uma data específica no formato DD/MM/AAAA.',
    roleNote: 'Gestor e Equipe'
  },
  {
    command: '/agendar',
    description:
      'Inicia agendamento assistido para um cliente (profissional, serviço, data DD/MM/AAAA, horário, nome e telefone).',
    roleNote: 'Gestor e Equipe'
  },
  {
    command: '/ajuda',
    description: 'Exibe a lista de comandos permitidos para o seu perfil direto no WhatsApp.',
    roleNote: 'Gestor e Equipe'
  }
];

function normalizeBrazilPhoneInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

export default function BotInternalAccessTab({ permissions }: BotInternalAccessTabProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [allowSelfChatSlashCommands, setAllowSelfChatSlashCommands] = useState(true);
  const [authorizedNumbers, setAuthorizedNumbers] = useState<InternalBotAuthorizedNumber[]>([]);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<InternalBotRole>('manager');

  const applyConfig = useCallback((cfg: BotInternalAccessConfig) => {
    setEnabled(Boolean(cfg.enabled));
    setAllowSelfChatSlashCommands(Boolean(cfg.allowSelfChatSlashCommands));
    setAuthorizedNumbers(Array.isArray(cfg.authorizedNumbers) ? cfg.authorizedNumbers : []);
    setDirty(false);
  }, []);

  const loadConfig = useCallback(async () => {
    if (!permissions.canManageSettings) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const cfg = await communicationApi.getBotInternalAccess();
      applyConfig(cfg);
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        'Não foi possível carregar as configurações do Modo Empresa.'
      );
      setLoadError(`${parsed.code}: ${parsed.message}`);
    } finally {
      setLoading(false);
    }
  }, [applyConfig, permissions.canManageSettings]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const persistConfig = useCallback(
    async (
      nextState: {
        enabled: boolean;
        allowSelfChatSlashCommands: boolean;
        authorizedNumbers: InternalBotAuthorizedNumber[];
      },
      successMsg?: string
    ) => {
      if (!permissions.canManageSettings) return;
      setSaving(true);
      try {
        const saved = await communicationApi.updateBotInternalAccess(nextState);
        applyConfig(saved);
        if (successMsg) toast.success(successMsg);
      } catch (err) {
        setDirty(true);
        const parsed = extractCommApiError(err, 'Erro ao salvar Modo Empresa do bot.');
        toast.error(parsed.message);
      } finally {
        setSaving(false);
      }
    },
    [applyConfig, permissions.canManageSettings]
  );

  const handleToggleEnabled = (nextEnabled: boolean) => {
    setEnabled(nextEnabled);
    setDirty(true);
    void persistConfig(
      {
        enabled: nextEnabled,
        allowSelfChatSlashCommands,
        authorizedNumbers
      },
      nextEnabled ? 'Modo Empresa ativado e salvo.' : 'Modo Empresa desativado e salvo.'
    );
  };

  const handleToggleSelfChat = (nextAllowSelfChat: boolean) => {
    setAllowSelfChatSlashCommands(nextAllowSelfChat);
    setDirty(true);
    void persistConfig(
      {
        enabled,
        allowSelfChatSlashCommands: nextAllowSelfChat,
        authorizedNumbers
      },
      'Preferência de autoatendimento com "/" salva.'
    );
  };

  const handleAddAuthorizedNumber = () => {
    if (!permissions.canManageSettings) return;
    const normalizedPhone = normalizeBrazilPhoneInput(newPhone);
    if (!normalizedPhone || normalizedPhone.length < 12) {
      toast.error('Informe um número de WhatsApp válido com DDD (ex.: 11 99999-8888).');
      return;
    }
    const coreMatch = (a: string, b: string) => {
      const da = a.replace(/\D/g, '').replace(/^55/, '');
      const db = b.replace(/\D/g, '').replace(/^55/, '');
      return a === b || (da.length >= 10 && db.length >= 10 && da.slice(0, 2) === db.slice(0, 2) && da.slice(-8) === db.slice(-8));
    };
    if (authorizedNumbers.some((item) => coreMatch(item.phoneE164, normalizedPhone))) {
      toast.error('Este número já está na lista de números autorizados.');
      return;
    }

    const cleanName = newName.trim() || 'Equipe';
    const entry: InternalBotAuthorizedNumber = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `num-${Date.now()}`,
      name: cleanName,
      phoneE164: normalizedPhone,
      role: newRole,
      active: true,
      createdAt: new Date().toISOString()
    };

    const nextNumbers = [...authorizedNumbers, entry];
    setAuthorizedNumbers(nextNumbers);
    setNewName('');
    setNewPhone('');
    setDirty(true);
    void persistConfig(
      {
        enabled,
        allowSelfChatSlashCommands,
        authorizedNumbers: nextNumbers
      },
      enabled
        ? 'Número adicionado e salvo no Modo Empresa.'
        : 'Número adicionado e salvo! Lembre-se de ativar "Ativar comandos internos no bot" acima.'
    );
  };

  const handleToggleEntryActive = (id: string) => {
    if (!permissions.canManageSettings) return;
    const nextNumbers = authorizedNumbers.map((item) =>
      item.id === id ? { ...item, active: !item.active } : item
    );
    setAuthorizedNumbers(nextNumbers);
    setDirty(true);
    void persistConfig(
      { enabled, allowSelfChatSlashCommands, authorizedNumbers: nextNumbers },
      'Status do número atualizado e salvo.'
    );
  };

  const handleChangeEntryRole = (id: string, role: InternalBotRole) => {
    if (!permissions.canManageSettings) return;
    const nextNumbers = authorizedNumbers.map((item) =>
      item.id === id ? { ...item, role } : item
    );
    setAuthorizedNumbers(nextNumbers);
    setDirty(true);
    void persistConfig(
      { enabled, allowSelfChatSlashCommands, authorizedNumbers: nextNumbers },
      'Permissão atualizada e salva.'
    );
  };

  const handleRemoveEntry = (id: string) => {
    if (!permissions.canManageSettings) return;
    const nextNumbers = authorizedNumbers.filter((item) => item.id !== id);
    setAuthorizedNumbers(nextNumbers);
    setDirty(true);
    void persistConfig(
      { enabled, allowSelfChatSlashCommands, authorizedNumbers: nextNumbers },
      'Número removido e configuração salva.'
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistConfig(
      {
        enabled,
        allowSelfChatSlashCommands,
        authorizedNumbers
      },
      'Modo Empresa do bot salvo com sucesso.'
    );
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cmd);
        toast.success(`Comando "${cmd}" copiado.`);
      }
    } catch {
      toast.error('Não foi possível copiar o comando.');
    }
  };

  if (!permissions.canManageSettings) {
    return (
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 text-xs text-gray-600 dark:text-zinc-400">
        Apenas administradores da empresa podem configurar o Modo Empresa e os números autorizados do bot.
      </section>
    );
  }

  if (loading) {
    return (
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-10 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Carregando configurações do Modo Empresa...</span>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/20 p-4 text-xs text-red-900 dark:text-red-200"
        >
          {loadError}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Main Toggles */}
        <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Modo Empresa no WhatsApp (Gestor &amp; Equipe)
                </h2>
              </div>
              <p className="text-xs text-gray-600 dark:text-zinc-400">
                Consulte resultados, veja a agenda com nome e telefone dos clientes e agende horários direto pelo WhatsApp sem precisar abrir o painel.
              </p>
            </div>

            {dirty ? (
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 shrink-0">
                {saving ? 'Salvando no servidor...' : 'Alterações pendentes'}
              </span>
            ) : (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                Salvo no servidor
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100 dark:border-zinc-800">
            <label className="flex items-start gap-3 rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-950/50 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                disabled={saving}
                onChange={(e) => handleToggleEnabled(e.target.checked)}
                className="rounded border-gray-300 mt-0.5"
              />
              <span className="space-y-1 text-xs">
                <strong className="block font-bold text-gray-900 dark:text-white">
                  Ativar comandos internos no bot
                </strong>
                <span className="block text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Quando ativado, apenas o próprio canal (com <span className="font-mono font-semibold">/</span>) e os números autorizados abaixo têm acesso aos comandos internos. Clientes comuns continuam vendo apenas o atendimento normal.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-950/50 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={allowSelfChatSlashCommands}
                disabled={saving}
                onChange={(e) => handleToggleSelfChat(e.target.checked)}
                className="rounded border-gray-300 mt-0.5"
              />
              <span className="space-y-1 text-xs">
                <strong className="block font-bold text-gray-900 dark:text-white">
                  Permitir comandos com <span className="font-mono">/</span> no próprio número do bot
                </strong>
                <span className="block text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Ao enviar mensagens iniciadas com <span className="font-mono font-semibold">/</span> na conversa com você mesmo no WhatsApp do bot (ex.: <span className="font-mono">/agenda hoje</span>), o sistema responde automaticamente sem loop e sem afetar suas anotações pessoais.
                </span>
              </span>
            </label>
          </div>
        </section>

        {/* Authorized External Company Numbers */}
        <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
              <h3 className="text-base font-bold text-gray-900 dark:text-white">
                Números autorizados da empresa (números selecionados)
              </h3>
            </div>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              Cadastre outros números da empresa (donos, gerentes, recepção ou profissionais) que poderão mandar comandos para o WhatsApp do bot.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-gray-50/70 dark:bg-zinc-950/50 border border-gray-200 dark:border-zinc-800 rounded-xl p-4">
            <div className="md:col-span-4 space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                Nome / Identificação
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ex.: Carlos (Sócio) ou Ana (Recepção)"
                maxLength={80}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-3 space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                WhatsApp com DDD
              </label>
              <input
                type="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="Ex.: 11 99999-8888"
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white font-mono"
              />
            </div>

            <div className="md:col-span-3 space-y-1.5">
              <label className="block text-xs font-semibold text-gray-700 dark:text-zinc-300">
                Nível de acesso
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as InternalBotRole)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-900 dark:text-white"
              >
                <option value="manager">Gestor/Dono (Resultados + Agenda + Agendar)</option>
                <option value="staff">Equipe (Somente Agenda + Agendar)</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleAddAuthorizedNumber}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-gray-900 text-white dark:bg-zinc-100 dark:text-black hover:opacity-90"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Adicionar</span>
              </button>
            </div>
          </div>

          {authorizedNumbers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 dark:border-zinc-800 p-5 text-xs text-gray-500 dark:text-zinc-400 text-center">
              Nenhum número externo cadastrado ainda. Se o autoatendimento com <span className="font-mono">/</span> estiver ativo, você já pode testar comandos diretamente no próprio número conectado do bot.
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-zinc-800 border border-gray-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              {authorizedNumbers.map((entry) => (
                <div
                  key={entry.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-zinc-900"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span className="text-xs font-bold text-gray-900 dark:text-white truncate">
                        {entry.name}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                          entry.active
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {entry.active ? 'Ativo' : 'Pausado'}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-gray-600 dark:text-zinc-400 pl-5">
                      {formatPhoneDisplay(entry.phoneE164)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Permissão de ${entry.name}`}
                      value={entry.role}
                      onChange={(e) =>
                        handleChangeEntryRole(entry.id, e.target.value as InternalBotRole)
                      }
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-gray-800 dark:text-zinc-200"
                    >
                      <option value="manager">Gestor/Dono (Resultados + Agenda + Agendar)</option>
                      <option value="staff">Equipe (Agenda + Agendar)</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => handleToggleEntryActive(entry.id)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800"
                    >
                      {entry.active ? 'Pausar' : 'Reativar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveEntry(entry.id)}
                      aria-label={`Remover ${entry.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remover</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-zinc-800">
            <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Números não cadastrados continuam bloqueados e não acessam dados financeiros ou de clientes.
              </span>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 disabled:opacity-50 shrink-0"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : dirty ? (
                <Save className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{saving ? 'Salvando...' : 'Salvar Modo Empresa'}</span>
            </button>
          </div>
        </section>
      </form>

      {/* Command Reference with Strict DD/MM/AAAA Reminder */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              Comandos disponíveis no WhatsApp (Padrão DD/MM/AAAA)
            </h3>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span>Datas digitadas exigem 4 dígitos no ano (DD/MM/AAAA)</span>
          </div>
        </div>

        <p className="text-xs text-gray-600 dark:text-zinc-400">
          Para evitar marcações ou consultas em anos errados, o sistema exige a data completa com 4 dígitos no ano (ex.:{' '}
          <span className="font-mono font-semibold">15/12/2026</span>) tanto nos comandos internos quanto no agendamento pelo bot.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {COMMAND_EXAMPLES.map((item) => (
            <div
              key={item.command}
              className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/50 p-3.5 flex items-start justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-xs font-mono font-bold text-gray-900 dark:text-white">
                    {item.command}
                  </code>
                  <span className="text-[10px] font-semibold text-gray-500 dark:text-zinc-400">
                    · {item.roleNote}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {item.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyCommand(item.command)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 shrink-0"
              >
                <Copy className="w-3 h-3" />
                <span>Copiar</span>
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

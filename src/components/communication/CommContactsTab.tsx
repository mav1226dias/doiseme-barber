import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users
} from 'lucide-react';
import { toast } from 'sonner';
import {
  communicationApi,
  extractCommApiError,
  formatDateTimePtBr,
  formatPhoneDisplay,
  type CommContact,
  type CommPermissions,
  type CommSourceProduct,
  type CommSuppression
} from '../../lib/communicationHub';

interface CommContactsTabProps {
  permissions: CommPermissions;
}

export default function CommContactsTab({ permissions }: CommContactsTabProps) {
  const [contacts, setContacts] = useState<CommContact[]>([]);
  const [suppressions, setSuppressions] = useState<CommSuppression[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Create/update contact form
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [sourceProduct, setSourceProduct] = useState<CommSourceProduct>('manual');
  const [savingContact, setSavingContact] = useState(false);

  // Consent inline form
  const [consentTargetId, setConsentTargetId] = useState<string | null>(null);
  const [consentSource, setConsentSource] = useState('Cadastro administrativo / WhatsApp');
  const [removeSuppressionOnConsent, setRemoveSuppressionOnConsent] = useState(false);

  // Suppression direct form
  const [suppressPhone, setSuppressPhone] = useState('');
  const [suppressReason, setSuppressReason] = useState('Solicitação do cliente (opt-out)');
  const [savingSuppression, setSavingSuppression] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorMessage(null);
    try {
      const [contactsList, suppressionsList] = await Promise.all([
        communicationApi.listContacts(200),
        communicationApi.listSuppressions(200)
      ]);
      setContacts(contactsList);
      setSuppressions(suppressionsList);
    } catch (err) {
      const parsed = extractCommApiError(
        err,
        'Não foi possível carregar contatos e lista de supressão.'
      );
      setErrorMessage(`${parsed.code}: ${parsed.message}`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const safeContacts = useMemo(() => (Array.isArray(contacts) ? contacts : []), [contacts]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return safeContacts;
    const qDigits = q.replace(/\D/g, '');
    return safeContacts.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (qDigits.length > 0 && (c.phone_e164 || '').includes(qDigits)) ||
        (c.email || '').toLowerCase().includes(q)
    );
  }, [safeContacts, search]);

  const handleCreateContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissions.canManageContacts) return;
    setSavingContact(true);
    try {
      const created = await communicationApi.upsertContact({
        phone: phone.trim(),
        name: name.trim() || undefined,
        email: email.trim() || null,
        source_product: sourceProduct
      });
      setContacts((prev) => {
        const exists = prev.some((c) => c.id === created.id);
        return exists ? prev.map((c) => (c.id === created.id ? created : c)) : [created, ...prev];
      });
      setPhone('');
      setName('');
      setEmail('');
      toast.success('Contato salvo na Central de Comunicação.');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao salvar contato.');
      toast.error(parsed.message);
    } finally {
      setSavingContact(false);
    }
  };

  const handleConfirmConsent = async (contact: CommContact) => {
    if (!permissions.canManageConsentAndOptOut) return;
    const trimmedSource = consentSource.trim();
    if (trimmedSource.length < 2) {
      toast.error('Informe a origem do consentimento (opt-in).');
      return;
    }
    setBusyId(`consent:${contact.id}`);
    try {
      const updated = await communicationApi.recordConsent(contact.id, {
        consent_source: trimmedSource,
        remove_suppression: removeSuppressionOnConsent
      });
      setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (removeSuppressionOnConsent) {
        setSuppressions((prev) => prev.filter((s) => s.phone_e164 !== updated.phone_e164));
      }
      setConsentTargetId(null);
      setRemoveSuppressionOnConsent(false);
      toast.success(`Opt-in registrado para ${updated.name || formatPhoneDisplay(updated.phone_e164)}.`);
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao registrar consentimento.');
      toast.error(parsed.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleOptOutContact = async (contact: CommContact) => {
    if (!permissions.canManageConsentAndOptOut) return;
    setBusyId(`optout:${contact.id}`);
    try {
      const result = await communicationApi.recordContactOptOut(contact.id, {
        reason: 'Opt-out registrado manualmente no painel administrativo',
        source: 'admin_panel'
      });
      if (result.contact) {
        setContacts((prev) => prev.map((c) => (c.id === result.contact!.id ? result.contact! : c)));
      }
      if (result.suppression) {
        setSuppressions((prev) => {
          const exists = prev.some((s) => s.phone_e164 === result.suppression.phone_e164);
          return exists
            ? prev.map((s) => (s.phone_e164 === result.suppression.phone_e164 ? result.suppression : s))
            : [result.suppression, ...prev];
        });
      }
      toast.success('Opt-out registrado e número bloqueado na lista de supressão.');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao registrar opt-out.');
      toast.error(parsed.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissions.canManageConsentAndOptOut) return;
    setSavingSuppression(true);
    try {
      const result = await communicationApi.addSuppression({
        phone: suppressPhone.trim(),
        reason: suppressReason.trim() || 'Bloqueio manual na lista de supressão',
        source: 'suppression_list'
      });
      setSuppressions((prev) => {
        const exists = prev.some((s) => s.phone_e164 === result.suppression.phone_e164);
        return exists
          ? prev.map((s) => (s.phone_e164 === result.suppression.phone_e164 ? result.suppression : s))
          : [result.suppression, ...prev];
      });
      if (result.contact) {
        setContacts((prev) =>
          prev.map((c) => (c.id === result.contact!.id ? result.contact! : c))
        );
      }
      setSuppressPhone('');
      toast.success('Número adicionado à lista de supressão (bloqueado para envios).');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao adicionar número à supressão.');
      toast.error(parsed.message);
    } finally {
      setSavingSuppression(false);
    }
  };

  const handleRemoveSuppression = async (phoneE164: string) => {
    if (!permissions.canManageConsentAndOptOut) return;
    setBusyId(`unsuppress:${phoneE164}`);
    try {
      await communicationApi.removeSuppression(phoneE164);
      setSuppressions((prev) => prev.filter((s) => s.phone_e164 !== phoneE164));
      setContacts((prev) =>
        prev.map((c) =>
          c.phone_e164 === phoneE164 ? { ...c, suppressed: false, suppressed_at: null } : c
        )
      );
      toast.success('Número removido da lista de supressão.');
    } catch (err) {
      const parsed = extractCommApiError(err, 'Erro ao remover número da supressão.');
      toast.error(parsed.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-[#B69121] dark:text-[#D4AF37]" />
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                Contatos, Consentimento (Opt-in) &amp; Supressão (Opt-out)
              </h2>
            </div>
            <p className="text-xs text-gray-600 dark:text-zinc-400 max-w-3xl leading-relaxed">
              O envio de templates pela API Oficial da Meta exige opt-in explícito registrado do contato. Números na lista de supressão são bloqueados automaticamente no backend em todas as modalidades.
            </p>
          </div>

          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadAll(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-700 dark:text-zinc-200 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar lista</span>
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

        {/* Register / Update Contact Form */}
        {permissions.canManageContacts && (
          <form
            onSubmit={handleCreateContact}
            className="rounded-xl border border-gray-200 dark:border-zinc-800 bg-gray-50/70 dark:bg-zinc-950/50 p-4 space-y-3"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-white">
              <UserPlus className="w-4 h-4 text-[#B69121] dark:text-[#D4AF37]" />
              <span>Cadastrar ou atualizar contato</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="WhatsApp (ex.: 11999998888)"
                className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white font-mono"
              />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nome do cliente"
                className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="E-mail (opcional)"
                className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
              />
              <div className="flex gap-2">
                <select
                  value={sourceProduct}
                  onChange={(e) => setSourceProduct(e.target.value as CommSourceProduct)}
                  className="flex-1 px-2.5 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                >
                  <option value="manual">Manual</option>
                  <option value="appointments">Agendamentos</option>
                  <option value="delivery">Delivery</option>
                  <option value="store">Loja Virtual</option>
                </select>
                <button
                  type="submit"
                  disabled={savingContact}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-black text-white dark:bg-[#D4AF37] dark:text-black hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  {savingContact ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Salvar</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Contacts Table */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
            Contatos registrados ({filteredContacts.length})
          </h3>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome ou telefone..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Carregando contatos...</span>
          </div>
        ) : filteredContacts.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500 dark:text-zinc-400">
            Nenhum contato encontrado para esta organização.
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {filteredContacts.map((contact) => {
              const isConsentOpen = consentTargetId === contact.id;
              const isBusyConsent = busyId === `consent:${contact.id}`;
              const isBusyOptOut = busyId === `optout:${contact.id}`;

              return (
                <div key={contact.id} className="p-4 sm:px-6 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-gray-900 dark:text-white">
                          {contact.name || 'Sem nome'}
                        </span>
                        <span className="font-mono text-xs text-gray-600 dark:text-zinc-300">
                          {formatPhoneDisplay(contact.phone_e164)}
                        </span>
                        {contact.suppressed || contact.opt_in_status === 'opted_out' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                            <Ban className="w-3 h-3" />
                            Opt-out / Suprimido
                          </span>
                        ) : contact.opt_in_status === 'opted_in' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" />
                            Opt-in ativo
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <ShieldAlert className="w-3 h-3" />
                            Sem consentimento registrado
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-gray-500 dark:text-zinc-400">
                        <span>Origem: {contact.source_product}</span>
                        {contact.consent_source && (
                          <span>
                            Opt-in: {contact.consent_source} ({formatDateTimePtBr(contact.consent_at)})
                          </span>
                        )}
                        {contact.opt_out_reason && (
                          <span className="text-red-600 dark:text-red-400">
                            Motivo opt-out: {contact.opt_out_reason}
                          </span>
                        )}
                      </div>
                    </div>

                    {permissions.canManageConsentAndOptOut && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setConsentTargetId(isConsentOpen ? null : contact.id);
                            setRemoveSuppressionOnConsent(Boolean(contact.suppressed));
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Registrar opt-in</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusyOptOut || (contact.suppressed && contact.opt_in_status === 'opted_out')}
                          onClick={() => void handleOptOutContact(contact)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/50 disabled:opacity-45"
                        >
                          {isBusyOptOut ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Ban className="w-3.5 h-3.5" />
                          )}
                          <span>Registrar opt-out</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {isConsentOpen && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={consentSource}
                          onChange={(e) => setConsentSource(e.target.value)}
                          placeholder="Origem do consentimento (ex.: Formulário site, WhatsApp, Recepção)"
                          className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={isBusyConsent}
                          onClick={() => void handleConfirmConsent(contact)}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          {isBusyConsent ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>Confirmar opt-in</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConsentTargetId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 dark:text-zinc-400 hover:underline"
                        >
                          Cancelar
                        </button>
                      </div>
                      {contact.suppressed && (
                        <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={removeSuppressionOnConsent}
                            onChange={(e) => setRemoveSuppressionOnConsent(e.target.checked)}
                            className="rounded border-gray-300"
                          />
                          <span>Remover este número da lista de supressão (reautorização explícita)</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Suppression List Section */}
      <section className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Ban className="w-4 h-4 text-red-600 dark:text-red-400" />
            <span>Lista de Supressão (Opt-out imediato) ({suppressions.length})</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Qualquer número listado aqui é impedido de receber mensagens manuais ou templates na Central de Comunicação.
          </p>
        </div>

        {permissions.canManageConsentAndOptOut && (
          <form onSubmit={handleAddSuppression} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="tel"
              required
              value={suppressPhone}
              onChange={(e) => setSuppressPhone(e.target.value)}
              placeholder="Número para bloquear (ex.: 11999998888)"
              className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white font-mono"
            />
            <input
              type="text"
              value={suppressReason}
              onChange={(e) => setSuppressReason(e.target.value)}
              placeholder="Motivo do bloqueio"
              className="px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-950 text-gray-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={savingSuppression}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
            >
              {savingSuppression ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Ban className="w-3.5 h-3.5" />
              )}
              <span>Bloquear número</span>
            </button>
          </form>
        )}

        {suppressions.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Nenhum número na lista de supressão.
          </p>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-zinc-800 border border-gray-100 dark:border-zinc-800 rounded-xl overflow-hidden">
            {suppressions.map((sup) => {
              const isRemoving = busyId === `unsuppress:${sup.phone_e164}`;
              return (
                <div
                  key={sup.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-mono font-semibold text-gray-900 dark:text-white">
                      {formatPhoneDisplay(sup.phone_e164)}
                    </div>
                    <div className="text-gray-500 dark:text-zinc-400">
                      {sup.reason} · Origem: {sup.source} · {formatDateTimePtBr(sup.created_at)}
                    </div>
                  </div>
                  {permissions.canManageConsentAndOptOut && (
                    <button
                      type="button"
                      disabled={isRemoving}
                      onClick={() => void handleRemoveSuppression(sup.phone_e164)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 self-start sm:self-auto"
                    >
                      {isRemoving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>Remover bloqueio</span>
                    </button>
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

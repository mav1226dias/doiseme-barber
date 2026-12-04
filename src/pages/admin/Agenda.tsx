import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Check,
  X,
  ShieldAlert,
  Plus,
  Brain,
  Sparkles,
  Edit2,
  Phone,
  Ban,
  Columns3,
  List,
  RefreshCw,
  FileText
} from 'lucide-react';
import { toast } from 'sonner';
import PatientRecordModal from '../../components/PatientRecordModal';
import ConfirmModal from '../../components/ConfirmModal';
import { useBusinessConfig } from '../../hooks/useBusinessConfig';
import { getSegment } from '../../lib/segments';

type StatusFilter = 'all' | 'scheduled' | 'completed' | 'cancelled' | 'blocked';
type DesktopViewMode = 'columns' | 'timeline';

interface AppointmentItem {
  id: string;
  date?: string;
  startTime: string;
  endTime?: string;
  status: string;
  notes?: string;
  clientId?: string;
  clientName?: string;
  clientPhone?: string;
  barberId?: string;
  barberName?: string;
  serviceId?: string;
  serviceName?: string;
  servicePrice?: number | string;
  durationMinutes?: number;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0);
}

function formatDateToIso(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const dt = parseIsoLocalDate(iso);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateToIso(dt);
}

function buildWeekStripDates(anchorIso: string): Array<{
  iso: string;
  weekdayShort: string;
  dayNum: string;
  isToday: boolean;
}> {
  const todayIso = getLocalTodayIso();
  const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const items: Array<{ iso: string; weekdayShort: string; dayNum: string; isToday: boolean }> = [];
  for (let offset = -2; offset <= 4; offset += 1) {
    const iso = shiftIsoDate(anchorIso, offset);
    const dt = parseIsoLocalDate(iso);
    items.push({
      iso,
      weekdayShort: weekdays[dt.getDay()],
      dayNum: String(dt.getDate()).padStart(2, '0'),
      isToday: iso === todayIso
    });
  }
  return items;
}

function formatDateHeadingPt(iso: string): string {
  const dt = parseIsoLocalDate(iso);
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatBrlCurrency(val: number | string | null | undefined): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatBrPhoneDisplay(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  const local = digits.startsWith('55') && (digits.length === 12 || digits.length === 13)
    ? digits.slice(2)
    : digits;
  if (local.length === 11) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  }
  if (local.length === 10) {
    return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  }
  return digits;
}

function getStatusPresentation(status: string): {
  label: string;
  textClass: string;
  rowBgClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  switch (String(status || '').toLowerCase()) {
    case 'completed':
      return {
        label: 'Concluído',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        rowBgClass: 'bg-emerald-50/40 dark:bg-emerald-950/15',
        Icon: Check
      };
    case 'cancelled':
      return {
        label: 'Cancelado',
        textClass: 'text-red-600 dark:text-red-400',
        rowBgClass: 'bg-red-50/35 dark:bg-red-950/10',
        Icon: X
      };
    case 'blocked':
      return {
        label: 'Bloqueado',
        textClass: 'text-zinc-600 dark:text-zinc-400',
        rowBgClass: 'bg-zinc-100/75 dark:bg-zinc-800/45',
        Icon: Ban
      };
    default:
      return {
        label: 'Agendado',
        textClass: 'text-amber-700 dark:text-[#D4AF37]',
        rowBgClass: 'hover:bg-zinc-50/80 dark:hover:bg-zinc-800/35',
        Icon: Clock
      };
  }
}

export default function Agenda() {
  const { terms: contextTerms } = useBusinessConfig();
  const [date, setDate] = useState<string>(() => getLocalTodayIso());
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loadingAppointments, setLoadingAppointments] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [selectedBarberFilter, setSelectedBarberFilter] = useState<string>('all');
  const [desktopViewMode, setDesktopViewMode] = useState<DesktopViewMode>('columns');
  const [segment, setSegment] = useState('barbershop');
  const [selectedClientForRecord, setSelectedClientForRecord] = useState<any | null>(null);

  const [barbersListOptions, setBarbersListOptions] = useState<any[]>([]);
  const [servicesListOptions, setServicesListOptions] = useState<any[]>([]);
  const [userRole, setUserRole] = useState<string>('admin');
  const [ownBarberId, setOwnBarberId] = useState<string>('');

  // Modals state
  const [isApptModalOpen, setIsApptModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<AppointmentItem | null>(null);
  const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingStatusUpdate, setPendingStatusUpdate] = useState<{ id: string; status: string } | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  // Create / Edit Appt form
  const [newAppt, setNewAppt] = useState({
    clientName: '',
    clientPhone: '',
    serviceId: '',
    barberId: '',
    apptDate: date,
    time: '09:00',
    notes: ''
  });

  // Block form
  const [newBlock, setNewBlock] = useState({
    barberId: '',
    startTime: '09:00',
    endTime: '10:00'
  });

  const activeSegmentPreset = useMemo(() => getSegment(segment), [segment]);
  const terms = activeSegmentPreset?.terms || contextTerms;
  const todayIso = getLocalTodayIso();

  const fetchAppointments = useCallback(() => {
    const token = localStorage.getItem('token');
    setLoadingAppointments(true);
    setLoadError(null);

    fetch(`/api/admin/appointments?date=${encodeURIComponent(date)}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (res) => {
        if (res.status === 401) {
          localStorage.removeItem('token');
          window.location.href = '/admin/login';
          return [];
        }
        if (!res.ok) {
          throw new Error('Falha ao carregar os agendamentos desta data.');
        }
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then((data) => {
        setAppointments(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        console.error(err);
        setLoadError('Não foi possível carregar os agendamentos. Verifique sua conexão e tente novamente.');
      })
      .finally(() => {
        setLoadingAppointments(false);
      });
  }, [date]);

  const loadOptions = useCallback(() => {
    const token = localStorage.getItem('token');
    fetch('/api/admin/barbers', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setBarbersListOptions(list);
        if (list.length === 1 && list[0]?.id) {
          setNewAppt((prev) => (prev.barberId ? prev : { ...prev, barberId: list[0].id }));
          setNewBlock((prev) => (prev.barberId ? prev : { ...prev, barberId: list[0].id }));
        }
      })
      .catch(console.error);

    fetch('/api/admin/services', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const text = await res.text();
        return text ? JSON.parse(text) : [];
      })
      .then((data) => setServicesListOptions(Array.isArray(data) ? data : []))
      .catch(console.error);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const parts = token.split('.');
        if (parts.length === 3) {
          const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
          const payload = JSON.parse(
            decodeURIComponent(
              atob(base64)
                .split('')
                .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
                .join('')
            )
          );
          if (payload.role) setUserRole(payload.role);
          if (payload.barberId) {
            setOwnBarberId(payload.barberId);
            setNewAppt((prev) => ({ ...prev, barberId: payload.barberId }));
            setNewBlock((prev) => ({ ...prev, barberId: payload.barberId }));
          }
        }
      } catch {
        // ignore decode issue
      }
    }

    fetchAppointments();
    loadOptions();

    fetch('/api/admin/shop-info', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.json())
      .then((data) => {
        if (data?.segment) setSegment(data.segment);
      })
      .catch(console.error);
  }, [fetchAppointments, loadOptions]);

  useEffect(() => {
    if (!isApptModalOpen && !isBlockModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        setIsApptModalOpen(false);
        setEditingAppt(null);
        setIsBlockModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isApptModalOpen, isBlockModalOpen, loading]);

  const updateStatus = (id: string, status: string) => {
    setPendingStatusUpdate({ id, status });
  };

  const handleConfirmStatusUpdate = async () => {
    if (!pendingStatusUpdate) return;
    setUpdatingStatus(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch(`/api/admin/appointments/${pendingStatusUpdate.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status: pendingStatusUpdate.status })
      });
      if (res.ok) {
        toast.success('Status atualizado!');
        setPendingStatusUpdate(null);
        fetchAppointments();
      } else {
        toast.error('Erro ao atualizar horário.');
      }
    } catch {
      toast.error('Erro de rede ao atualizar horário.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const openCreateApptModal = () => {
    setEditingAppt(null);
    const preferredBarberId =
      ownBarberId ||
      (selectedBarberFilter !== 'all' ? selectedBarberFilter : '') ||
      (barbersListOptions.length === 1 ? barbersListOptions[0]?.id || '' : '');

    setNewAppt({
      clientName: '',
      clientPhone: '',
      serviceId: '',
      barberId: preferredBarberId,
      apptDate: date,
      time: '09:00',
      notes: ''
    });
    setIsApptModalOpen(true);
  };

  const openEditApptModal = (apt: AppointmentItem) => {
    setEditingAppt(apt);
    setNewAppt({
      clientName: apt.clientName || '',
      clientPhone: apt.clientPhone || '',
      serviceId: apt.serviceId || '',
      barberId: apt.barberId || ownBarberId || '',
      apptDate: apt.date || date,
      time: (apt.startTime || '09:00').slice(0, 5),
      notes: apt.notes || ''
    });
    setIsApptModalOpen(true);
  };

  const handleSaveAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const token = localStorage.getItem('token');
    try {
      const endpoint = editingAppt
        ? `/api/admin/appointments/${encodeURIComponent(editingAppt.id)}`
        : '/api/admin/appointments';
      const method = editingAppt ? 'PATCH' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          clientName: newAppt.clientName,
          clientPhone: newAppt.clientPhone,
          serviceId: newAppt.serviceId,
          barberId: newAppt.barberId,
          date: newAppt.apptDate || date,
          startTime: newAppt.time,
          notes: newAppt.notes
        })
      });
      if (res.ok) {
        toast.success(editingAppt ? 'Agendamento atualizado com sucesso!' : 'Agendamento criado com sucesso!');
        setIsApptModalOpen(false);
        setEditingAppt(null);
        setNewAppt({
          clientName: '',
          clientPhone: '',
          serviceId: '',
          barberId: ownBarberId || '',
          apptDate: date,
          time: '09:00',
          notes: ''
        });
        fetchAppointments();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao salvar agendamento');
      }
    } catch {
      toast.error('Erro de rede ao salvar agendamento');
    }
    setLoading(false);
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const token = localStorage.getItem('token');
    try {
      const res = await fetch('/api/admin/appointments/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          date,
          startTime: newBlock.startTime,
          endTime: newBlock.endTime,
          barberId: newBlock.barberId
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'Erro ao bloquear horário');
      } else {
        toast.success('Horário bloqueado!');
        setIsBlockModalOpen(false);
        setNewBlock({ ...newBlock, startTime: '09:00', endTime: '10:00' });
        fetchAppointments();
      }
    } catch {
      toast.error('Erro ao bloquear horário');
    }
    setLoading(false);
  };

  const statusCounts = useMemo(() => {
    const counts = {
      all: appointments.length,
      scheduled: 0,
      completed: 0,
      cancelled: 0,
      blocked: 0,
      expectedRevenue: 0
    };
    for (const apt of appointments) {
      const st = String(apt.status || '').toLowerCase();
      if (st === 'scheduled') {
        counts.scheduled += 1;
        counts.expectedRevenue += Number(apt.servicePrice || 0);
      } else if (st === 'completed') {
        counts.completed += 1;
        counts.expectedRevenue += Number(apt.servicePrice || 0);
      } else if (st === 'cancelled') {
        counts.cancelled += 1;
      } else if (st === 'blocked') {
        counts.blocked += 1;
      }
    }
    return counts;
  }, [appointments]);

  const sortedAppointments = useMemo(() => {
    return [...appointments].sort((a, b) =>
      String(a.startTime || '').localeCompare(String(b.startTime || ''))
    );
  }, [appointments]);

  const professionalDirectory = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const b of barbersListOptions) {
      if (b?.id) {
        map.set(String(b.id), { id: String(b.id), name: String(b.name || terms.professional), count: 0 });
      }
    }
    for (const apt of sortedAppointments) {
      const bKey = String(apt.barberId || apt.barberName || 'default');
      const existing = map.get(bKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(bKey, {
          id: bKey,
          name: apt.barberName || terms.professional,
          count: 1
        });
      }
    }
    return Array.from(map.values()).filter((p) => p.count > 0 || barbersListOptions.length <= 1);
  }, [barbersListOptions, sortedAppointments, terms.professional]);

  const filteredAppointments = useMemo(() => {
    return sortedAppointments.filter((apt) => {
      const matchesStatus = filterStatus === 'all' || String(apt.status || '').toLowerCase() === filterStatus;
      const barberKey = String(apt.barberId || apt.barberName || 'default');
      const matchesBarber = selectedBarberFilter === 'all' || barberKey === selectedBarberFilter;
      return matchesStatus && matchesBarber;
    });
  }, [sortedAppointments, filterStatus, selectedBarberFilter]);

  const groupedByProfessional = useMemo(() => {
    const map = new Map<string, { id: string; name: string; apts: AppointmentItem[] }>();
    for (const apt of filteredAppointments) {
      const bKey = String(apt.barberId || apt.barberName || 'default');
      const bName = apt.barberName || terms.professional;
      if (!map.has(bKey)) {
        map.set(bKey, { id: bKey, name: bName, apts: [] });
      }
      map.get(bKey)!.apts.push(apt);
    }
    return Array.from(map.values());
  }, [filteredAppointments, terms.professional]);

  const weekStrip = useMemo(() => buildWeekStripDates(date), [date]);
  const isClinicalSegment = segment === 'aesthetics' || segment === 'lash_design' || segment === 'beauty_salon';

  const recordButtonLabel = useMemo(() => {
    if (isClinicalSegment) return 'Ficha Estética / Fotos';
    if (segment === 'psychology') return 'Prontuário / Evolução';
    if (segment === 'woodwork') return 'Projetos & Medidas';
    if (segment === 'architecture') return 'Projetos & Obras';
    if (segment === 'photography') return 'Ensaios & Galerias';
    if (segment === 'video_production') return 'Produções & Entregas';
    return 'Ficha / Anotações';
  }, [isClinicalSegment, segment]);

  const statusTabs: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'Todos', count: statusCounts.all },
    { id: 'scheduled', label: 'Agendados', count: statusCounts.scheduled },
    { id: 'completed', label: 'Concluídos', count: statusCounts.completed },
    { id: 'cancelled', label: 'Cancelados', count: statusCounts.cancelled },
    { id: 'blocked', label: 'Bloqueados', count: statusCounts.blocked }
  ];

  const renderAppointmentRow = (apt: AppointmentItem, showProfessionalMeta: boolean) => {
    const isBlocked = apt.status === 'blocked';
    const isScheduled = apt.status === 'scheduled';
    const statusInfo = getStatusPresentation(apt.status);
    const StatusIcon = statusInfo.Icon;
    const phoneDisplay = formatBrPhoneDisplay(apt.clientPhone);
    const priceValue = Number(apt.servicePrice || 0);
    const startClock = String(apt.startTime || '').slice(0, 5);
    const endClock = apt.endTime && apt.endTime !== apt.startTime ? String(apt.endTime).slice(0, 5) : '';

    return (
      <div
        key={apt.id}
        className={`px-4 py-4 sm:px-5 transition-colors ${statusInfo.rowBgClass}`}
      >
        <div className="flex items-start gap-3.5 sm:gap-4">
          {/* Crisp tabular time rail (no chunky black pill) */}
          <div className="w-14 sm:w-16 shrink-0 pt-0.5 text-left">
            <div className="font-mono text-base sm:text-[15px] font-bold tabular-nums text-zinc-900 dark:text-white leading-none">
              {startClock || '--:--'}
            </div>
            {endClock && (
              <div className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500 mt-1 leading-none">
                até {endClock}
              </div>
            )}
          </div>

          {/* Primary content column */}
          <div className="flex-1 min-w-0 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h3
                    className={`font-semibold text-[15px] leading-snug truncate ${
                      apt.status === 'cancelled'
                        ? 'text-zinc-500 dark:text-zinc-400 line-through'
                        : 'text-zinc-900 dark:text-zinc-100'
                    }`}
                    title={isBlocked ? 'Horário bloqueado' : apt.clientName}
                  >
                    {isBlocked ? 'Horário indisponível' : apt.clientName || terms.client}
                  </h3>
                </div>

                {!isBlocked ? (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <span className="font-medium text-zinc-700 dark:text-zinc-300 truncate max-w-[200px] sm:max-w-none">
                      {apt.serviceName || terms.service}
                    </span>
                    {priceValue > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium text-zinc-700 dark:text-zinc-300">
                          {formatBrlCurrency(priceValue)}
                        </span>
                      </>
                    )}
                    {showProfessionalMeta && apt.barberName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{apt.barberName}</span>
                      </>
                    )}
                    {phoneDisplay && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums text-zinc-500 dark:text-zinc-400">
                          <Phone className="w-3 h-3 shrink-0" />
                          {phoneDisplay}
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Bloqueio manual{showProfessionalMeta && apt.barberName ? ` · ${apt.barberName}` : ''}
                  </p>
                )}
              </div>

              {/* Clean unboxed status indicator with icon + text (never pill, never color-only) */}
              <div className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 whitespace-nowrap pt-0.5 ${statusInfo.textClass}`}>
                <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                <span>{statusInfo.label}</span>
              </div>
            </div>

            {apt.notes && !isBlocked && (
              <div className="text-xs bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/40 rounded-lg px-3 py-2 text-zinc-700 dark:text-zinc-300 leading-relaxed">
                <span className="font-semibold text-amber-800 dark:text-amber-400 mr-1.5 inline-flex items-center gap-1">
                  <FileText className="w-3 h-3" />
                  Observações:
                </span>
                {apt.notes}
              </div>
            )}

            {/* Touch-friendly Action Controls */}
            {!isBlocked ? (
              <div className="pt-0.5 flex flex-col sm:flex-row sm:items-center gap-2">
                {isScheduled && (
                  <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => updateStatus(apt.id, 'completed')}
                      className="min-h-[44px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>Concluir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditApptModal(apt)}
                      className="min-h-[44px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 active:scale-[0.98] text-zinc-800 dark:text-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                      title="Editar agendamento"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[#B69121] dark:text-[#D4AF37] shrink-0" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStatus(apt.id, 'cancelled')}
                      className="min-h-[44px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-900/40 active:scale-[0.98] text-red-700 dark:text-red-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" />
                      <span>Cancelar</span>
                    </button>
                  </div>
                )}

                {(apt.clientId || apt.clientName) && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedClientForRecord({
                        id: apt.clientId || apt.id,
                        name: apt.clientName,
                        phone: apt.clientPhone || ''
                      })
                    }
                    className={`min-h-[42px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl sm:rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap sm:ml-auto ${
                      isClinicalSegment
                        ? 'bg-[#E0A98B]/15 text-[#9A553C] dark:text-[#E0A98B] border border-[#E0A98B]/35 hover:bg-[#E0A98B]/25'
                        : 'bg-zinc-50 dark:bg-zinc-800/80 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {isClinicalSegment ? (
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Brain className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    )}
                    <span>{recordButtonLabel}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="pt-0.5">
                <button
                  type="button"
                  onClick={() => updateStatus(apt.id, 'cancelled')}
                  className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                >
                  Liberar horário
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6 pb-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-zinc-900 dark:text-zinc-100 font-serif tracking-tight">
            Agenda Diária
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span>{formatDateHeadingPt(date)}</span>
            <span aria-hidden="true">·</span>
            <span>{statusCounts.all} {statusCounts.all === 1 ? 'registro' : 'registros'}</span>
            {statusCounts.expectedRevenue > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {formatBrlCurrency(statusCounts.expectedRevenue)} previstos
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openCreateApptModal}
            className="min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-2 bg-[#D4AF37] text-black px-4 py-2.5 rounded-xl font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Nova Marcação</span>
          </button>
          <button
            type="button"
            onClick={() => setIsBlockModalOpen(true)}
            className="min-h-[44px] sm:min-h-[42px] inline-flex items-center justify-center gap-2 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-4 py-2.5 rounded-xl font-semibold text-sm hover:opacity-90 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Bloquear</span>
          </button>
        </div>
      </div>

      {/* Unified Controls Surface (Single Elevation, Hairline Dividers) */}
      <section className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        {/* Date Navigation Row */}
        <div className="p-3.5 sm:p-5 border-b border-zinc-100 dark:border-zinc-800 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setDate((d) => shiftIsoDate(d, -1))}
                aria-label="Dia anterior"
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <input
                type="date"
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                aria-label="Selecionar data"
                className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 text-zinc-900 dark:text-white rounded-xl px-3 py-2 text-base sm:text-sm font-semibold tabular-nums outline-none focus:border-[#D4AF37]"
              />

              <button
                type="button"
                onClick={() => setDate((d) => shiftIsoDate(d, 1))}
                aria-label="Próximo dia"
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] inline-flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              {date !== todayIso && (
                <button
                  type="button"
                  onClick={() => setDate(todayIso)}
                  className="min-h-[44px] sm:min-h-[40px] px-3 rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-zinc-900 dark:text-[#D4AF37] text-xs font-bold hover:bg-[#D4AF37]/20 transition-colors whitespace-nowrap shrink-0"
                >
                  Hoje
                </button>
              )}
            </div>

            {/* Desktop Layout Switcher (Columns vs Timeline) */}
            {groupedByProfessional.length > 1 && (
              <div className="hidden lg:flex items-center gap-1 p-1 bg-zinc-100 dark:bg-zinc-950 rounded-xl border border-zinc-200/70 dark:border-zinc-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setDesktopViewMode('columns')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    desktopViewMode === 'columns'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  <span>Por {terms.professional}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDesktopViewMode('timeline')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    desktopViewMode === 'timeline'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Linha do tempo</span>
                </button>
              </div>
            )}
          </div>

          {/* 7-Day Mobile & Quick-Tap Scroller */}
          <div className="grid grid-cols-7 gap-1.5">
            {weekStrip.map((item) => {
              const isSelected = item.iso === date;
              return (
                <button
                  key={item.iso}
                  type="button"
                  onClick={() => setDate(item.iso)}
                  className={`min-h-[52px] flex flex-col items-center justify-center rounded-xl border text-center transition-colors ${
                    isSelected
                      ? 'bg-zinc-900 dark:bg-[#D4AF37] border-zinc-900 dark:border-[#D4AF37] text-white dark:text-black font-bold'
                      : item.isToday
                        ? 'bg-amber-50/60 dark:bg-[#D4AF37]/10 border-amber-300/70 dark:border-[#D4AF37]/30 text-zinc-900 dark:text-zinc-100 hover:bg-amber-100/70 dark:hover:bg-[#D4AF37]/20'
                        : 'bg-zinc-50/70 dark:bg-zinc-950/40 border-zinc-200/70 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  <span className="text-[10px] font-medium leading-none opacity-80">
                    {item.weekdayShort}
                  </span>
                  <span className="text-sm font-bold tabular-nums mt-1 leading-none">
                    {item.dayNum}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary Metrics Strip (Unboxed Grid with Hairline Dividers) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-100 dark:divide-zinc-800 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-950/30">
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Agendados</div>
            <div className="text-lg font-bold tabular-nums text-zinc-900 dark:text-white mt-0.5">
              {statusCounts.scheduled}
            </div>
          </div>
          <div className="px-4 py-3 border-l border-zinc-100 dark:border-zinc-800 sm:border-l-0">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Concluídos</div>
            <div className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
              {statusCounts.completed}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Cancelados / Bloq.</div>
            <div className="text-lg font-bold tabular-nums text-zinc-700 dark:text-zinc-300 mt-0.5">
              {statusCounts.cancelled + statusCounts.blocked}
            </div>
          </div>
          <div className="px-4 py-3 border-l border-zinc-100 dark:border-zinc-800 sm:border-l-0">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Previsto no dia</div>
            <div className="text-lg font-bold tabular-nums text-zinc-900 dark:text-[#D4AF37] mt-0.5">
              {formatBrlCurrency(statusCounts.expectedRevenue)}
            </div>
          </div>
        </div>

        {/* Segmented Status & Professional Filters */}
        <div className="p-3.5 sm:px-5 sm:py-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {statusTabs.map((tab) => {
              const active = filterStatus === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      : 'bg-zinc-100/80 dark:bg-zinc-800/70 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`tabular-nums text-[11px] ${active ? 'opacity-80' : 'text-zinc-400 dark:text-zinc-500'}`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {professionalDirectory.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
              <button
                type="button"
                onClick={() => setSelectedBarberFilter('all')}
                className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedBarberFilter === 'all'
                    ? 'bg-[#D4AF37]/15 text-zinc-900 dark:text-[#D4AF37] border border-[#D4AF37]/40 font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                }`}
              >
                Todos ({sortedAppointments.length})
              </button>
              {professionalDirectory.map((prof) => {
                const active = selectedBarberFilter === prof.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => setSelectedBarberFilter(prof.id)}
                    className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                      active
                        ? 'bg-[#D4AF37]/15 text-zinc-900 dark:text-[#D4AF37] border border-[#D4AF37]/40 font-semibold'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    {prof.name} ({prof.count})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Main Schedule Content */}
      {loadingAppointments ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl divide-y divide-zinc-100 dark:divide-zinc-800">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="p-4 sm:p-5 flex items-start gap-4 animate-pulse">
              <div className="w-14 h-5 rounded bg-zinc-200 dark:bg-zinc-800 shrink-0" />
              <div className="flex-1 space-y-2.5">
                <div className="h-4 w-44 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-3 w-64 max-w-full rounded bg-zinc-100 dark:bg-zinc-800/70" />
              </div>
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div className="bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-900/40 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-red-700 dark:text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={fetchAppointments}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold hover:opacity-90"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      ) : filteredAppointments.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl px-6 py-12 text-center space-y-4">
          <CalendarIcon className="w-10 h-10 mx-auto text-zinc-300 dark:text-zinc-700" />
          <div className="space-y-1 max-w-sm mx-auto">
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              {appointments.length === 0
                ? 'Nenhum horário marcado para esta data'
                : 'Nenhum horário neste filtro'}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {appointments.length === 0
                ? 'Adicione uma nova marcação manual ou selecione outro dia no calendário acima.'
                : 'Limpe o filtro de status ou profissional para visualizar todos os horários do dia.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {appointments.length > 0 && (filterStatus !== 'all' || selectedBarberFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setFilterStatus('all');
                  setSelectedBarberFilter('all');
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Mostrar todos os horários
              </button>
            )}
            <button
              type="button"
              onClick={openCreateApptModal}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D4AF37] text-black text-xs font-bold hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Marcação</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Always Unified Chronological List (Zero Horizontal Scroll) + Optional Desktop Timeline */}
          <div className={desktopViewMode === 'timeline' || groupedByProfessional.length === 1 ? 'block' : 'lg:hidden'}>
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden divide-y divide-zinc-100 dark:divide-zinc-800">
              {groupedByProfessional.length === 1 && (
                <div className="px-4 py-3.5 sm:px-5 bg-zinc-50/70 dark:bg-zinc-950/40 flex items-center justify-between gap-3">
                  <h2 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-100 font-serif truncate">
                    {groupedByProfessional[0].name}
                  </h2>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                    {groupedByProfessional[0].apts.length}{' '}
                    {groupedByProfessional[0].apts.length === 1 ? 'horário' : 'horários'}
                  </span>
                </div>
              )}
              {filteredAppointments.map((apt) =>
                renderAppointmentRow(apt, groupedByProfessional.length > 1)
              )}
            </div>
          </div>

          {/* Desktop Multi-Professional Lanes (Zero Nested Boxes) */}
          {desktopViewMode === 'columns' && groupedByProfessional.length > 1 && (
            <div
              className={`hidden lg:grid gap-5 items-start ${
                groupedByProfessional.length === 2
                  ? 'lg:grid-cols-2'
                  : 'lg:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {groupedByProfessional.map((barberGroup) => (
                <div
                  key={barberGroup.id}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 bg-zinc-50/70 dark:bg-zinc-950/40 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
                    <h2 className="font-bold text-base text-zinc-900 dark:text-zinc-100 font-serif truncate">
                      {barberGroup.name}
                    </h2>
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                      {barberGroup.apts.length} {barberGroup.apts.length === 1 ? 'horário' : 'horários'}
                    </span>
                  </div>
                  <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {barberGroup.apts.map((apt) => renderAppointmentRow(apt, false))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Modal (Bottom Sheet on Mobile, Centered Dialog on Desktop) */}
      {isApptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => !loading && (setIsApptModalOpen(false), setEditingAppt(null))}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl border-t sm:border border-zinc-200 dark:border-zinc-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-3 shrink-0" />
            <div className="px-5 sm:px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex justify-between items-center gap-3 shrink-0">
              <div>
                <h2 className="text-lg font-bold font-serif text-zinc-900 dark:text-white">
                  {editingAppt ? 'Editar Agendamento' : 'Nova Marcação'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {editingAppt
                    ? 'Altere horário, serviço, profissional ou dados do cliente'
                    : 'Agende manualmente um novo atendimento'}
                </p>
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setIsApptModalOpen(false);
                  setEditingAppt(null);
                }}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800"
                aria-label="Fechar janela"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAppointment} className="flex flex-col flex-1 min-h-0">
              <div className="overflow-y-auto p-5 sm:p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      Nome do {terms.client} *
                    </label>
                    <input
                      required
                      type="text"
                      value={newAppt.clientName}
                      onChange={(e) => setNewAppt({ ...newAppt, clientName: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      WhatsApp *
                    </label>
                    <input
                      required
                      type="tel"
                      inputMode="tel"
                      value={newAppt.clientPhone}
                      onChange={(e) => setNewAppt({ ...newAppt, clientPhone: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white font-mono tabular-nums focus:border-[#D4AF37]"
                      placeholder="11999999999"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                    {terms.professional} *
                  </label>
                  <select
                    required
                    disabled={userRole === 'barber'}
                    value={newAppt.barberId}
                    onChange={(e) => setNewAppt({ ...newAppt, barberId: e.target.value })}
                    className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white disabled:opacity-70 focus:border-[#D4AF37]"
                  >
                    <option value="">Selecione...</option>
                    {barbersListOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                    {terms.service} *
                  </label>
                  <select
                    required
                    value={newAppt.serviceId}
                    onChange={(e) => setNewAppt({ ...newAppt, serviceId: e.target.value })}
                    className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white focus:border-[#D4AF37]"
                  >
                    <option value="">Selecione...</option>
                    {servicesListOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {formatBrlCurrency(s.price)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      Data *
                    </label>
                    <input
                      required
                      type="date"
                      value={newAppt.apptDate}
                      onChange={(e) => setNewAppt({ ...newAppt, apptDate: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white focus:border-[#D4AF37] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      Horário *
                    </label>
                    <input
                      required
                      type="time"
                      value={newAppt.time}
                      onChange={(e) => setNewAppt({ ...newAppt, time: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white focus:border-[#D4AF37] tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                    Observações (Opcional)
                  </label>
                  <textarea
                    rows={2}
                    value={newAppt.notes}
                    onChange={(e) => setNewAppt({ ...newAppt, notes: e.target.value })}
                    placeholder="Detalhes do atendimento, medidas, referências..."
                    className="w-full border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white resize-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>
              <div className="px-5 sm:px-6 py-4 bg-zinc-50 dark:bg-zinc-950/60 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-3 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setIsApptModalOpen(false);
                    setEditingAppt(null);
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  disabled={loading}
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 bg-black dark:bg-[#D4AF37] text-white dark:text-black rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {loading ? 'Salvando...' : editingAppt ? 'Salvar Alterações' : 'Agendar Horário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Block Modal (Bottom Sheet on Mobile, Centered Dialog on Desktop) */}
      {isBlockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-sm"
          onClick={() => !loading && setIsBlockModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-zinc-900 rounded-t-3xl sm:rounded-2xl w-full sm:max-w-sm overflow-hidden shadow-2xl border-t sm:border border-zinc-200 dark:border-zinc-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1 bg-zinc-300 dark:bg-zinc-700 rounded-full mx-auto mt-3" />
            <div className="px-5 sm:px-6 py-4 border-b border-zinc-200 dark:border-zinc-800 flex justify-between items-center">
              <h2 className="text-lg font-bold font-serif text-zinc-900 dark:text-white">
                Bloquear Horário
              </h2>
              <button
                type="button"
                disabled={loading}
                onClick={() => setIsBlockModalOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800"
                aria-label="Fechar janela"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateBlock}>
              <div className="p-5 sm:p-6 space-y-4">
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Cria um bloco de indisponibilidade para o dia {date.split('-').reverse().join('/')}. Útil para folgas ou pausas.
                </p>
                <div>
                  <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                    {terms.professional} *
                  </label>
                  <select
                    required
                    disabled={userRole === 'barber'}
                    value={newBlock.barberId}
                    onChange={(e) => setNewBlock({ ...newBlock, barberId: e.target.value })}
                    className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white disabled:opacity-70"
                  >
                    <option value="">Selecione...</option>
                    {barbersListOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      Início *
                    </label>
                    <input
                      required
                      type="time"
                      value={newBlock.startTime}
                      onChange={(e) => setNewBlock({ ...newBlock, startTime: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300 mb-1.5">
                      Fim (Opcional)
                    </label>
                    <input
                      type="time"
                      value={newBlock.endTime}
                      onChange={(e) => setNewBlock({ ...newBlock, endTime: e.target.value })}
                      className="w-full min-h-[44px] border border-zinc-300 dark:border-zinc-700 rounded-xl px-3 py-2.5 text-base sm:text-sm outline-none bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>
              </div>
              <div className="px-5 sm:px-6 py-4 bg-zinc-50 dark:bg-zinc-950/60 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setIsBlockModalOpen(false)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  disabled={loading}
                  type="submit"
                  className="min-h-[44px] px-5 py-2.5 bg-black dark:bg-white text-white dark:text-black rounded-xl text-sm font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {loading ? 'Bloqueando...' : 'Confirmar Bloqueio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Patient Record Modal */}
      {selectedClientForRecord && (
        <PatientRecordModal
          clientId={selectedClientForRecord.id}
          clientName={selectedClientForRecord.name || terms.client}
          clientPhone={selectedClientForRecord.phone || ''}
          segment={segment}
          onClose={() => setSelectedClientForRecord(null)}
        />
      )}

      <ConfirmModal
        open={Boolean(pendingStatusUpdate)}
        title={
          pendingStatusUpdate?.status === 'cancelled'
            ? 'Cancelar horário?'
            : pendingStatusUpdate?.status === 'blocked'
            ? 'Bloquear horário?'
            : 'Concluir atendimento?'
        }
        description={`Tem certeza que deseja ${
          pendingStatusUpdate?.status === 'cancelled'
            ? 'cancelar'
            : pendingStatusUpdate?.status === 'blocked'
            ? 'bloquear'
            : 'concluir'
        } este horário?`}
        confirmLabel="Confirmar"
        variant={pendingStatusUpdate?.status === 'completed' ? 'warning' : 'danger'}
        loading={updatingStatus}
        onConfirm={handleConfirmStatusUpdate}
        onCancel={() => !updatingStatus && setPendingStatusUpdate(null)}
      />
    </div>
  );
}

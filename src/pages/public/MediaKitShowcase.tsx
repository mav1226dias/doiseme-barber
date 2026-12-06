import React, { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toPng } from 'html-to-image';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Brain,
  Calendar as CalendarIcon,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  CreditCard,
  DollarSign,
  Download,
  Edit2,
  Eye,
  FileText,
  Filter,
  Gem,
  Globe,
  Heart,
  Instagram,
  LayoutDashboard,
  List,
  Loader2,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Mic,
  Moon,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  Printer,
  Scissors,
  Settings,
  ShieldAlert,
  Smile,
  Sparkles,
  Sun,
  TrendingDown,
  TrendingUp,
  User,
  UserCheck,
  Users,
  Video,
  Wallet,
  X
} from 'lucide-react';
import {
  MEDIA_KIT_NICHE_LIST,
  MEDIA_KIT_PROFILES,
  type MediaKitChatMessage,
  type MediaKitNicheId,
  type MediaKitProfile
} from '../../lib/mediaKitProfiles';

function formatBrl(value: number): string {
  return `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDuration(minutes: number): string {
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}min` : `${h}h`;
  }
  return `${minutes} min`;
}

function NicheIcon({
  iconKey,
  className = 'w-5 h-5'
}: {
  iconKey: MediaKitProfile['iconKey'];
  className?: string;
}) {
  if (iconKey === 'eye') return <Eye className={className} />;
  if (iconKey === 'heart') return <Heart className={className} />;
  if (iconKey === 'gem') return <Gem className={className} />;
  return <Sparkles className={className} />;
}

/**
 * Renders WhatsApp-style inline markdown (*bold*, _italic_, `mono`) faithfully.
 */
function renderWhatsAppText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const tokens: React.ReactNode[] = [];
    const regex = /(\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let tokenKey = 0;

    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        tokens.push(line.slice(lastIndex, match.index));
      }
      const raw = match[0];
      if (raw.startsWith('*') && raw.endsWith('*')) {
        tokens.push(
          <strong key={tokenKey++} className="font-semibold text-[#E9EDEF]">
            {raw.slice(1, -1)}
          </strong>
        );
      } else if (raw.startsWith('_') && raw.endsWith('_')) {
        tokens.push(
          <em key={tokenKey++} className="italic text-[#AEBAC1]">
            {raw.slice(1, -1)}
          </em>
        );
      } else if (raw.startsWith('`') && raw.endsWith('`')) {
        tokens.push(
          <code key={tokenKey++} className="font-mono text-[12px] bg-black/25 px-1 py-0.5 rounded text-[#D1FAE5]">
            {raw.slice(1, -1)}
          </code>
        );
      }
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < line.length) {
      tokens.push(line.slice(lastIndex));
    }

    return (
      <React.Fragment key={lineIdx}>
        {tokens.length > 0 ? tokens : '\u00A0'}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

function AdminFrameShell({
  profile,
  activeItem,
  isDark,
  children
}: {
  profile: MediaKitProfile;
  activeItem: 'dashboard' | 'agenda' | 'finances';
  isDark: boolean;
  children: React.ReactNode;
}) {
  const navSections = [
    {
      title: 'Principal',
      items: [
        { id: 'dashboard', icon: LayoutDashboard, label: 'Dashboard' },
        { id: 'agenda', icon: CalendarIcon, label: 'Agenda' },
        { id: 'clients', icon: Users, label: profile.clientPlural }
      ]
    },
    {
      title: 'Atendimento & Catálogo',
      items: [
        { id: 'barbers', icon: UserCheck, label: profile.professionalPlural },
        { id: 'services', icon: Scissors, label: profile.servicePlural }
      ]
    },
    {
      title: 'Gestão & Presença',
      items: [
        { id: 'finances', icon: Wallet, label: 'Financeiro' },
        { id: 'campaigns', icon: Megaphone, label: 'Marketing & Mensagens' },
        { id: 'comm', icon: MessageSquare, label: 'Central de Comunicação' },
        { id: 'profile', icon: Globe, label: 'Meu Site & Perfil' },
        { id: 'plan', icon: CreditCard, label: 'Assinatura & Planos' },
        { id: 'settings', icon: Settings, label: 'Configurações' }
      ]
    }
  ];

  return (
    <div
      className={`w-[1200px] min-h-[720px] flex font-sans antialiased ${
        isDark ? 'bg-zinc-950 text-zinc-100' : 'bg-[#f5f5f5] text-gray-900'
      }`}
    >
      {/* Authentic DoisemePRO Admin Sidebar */}
      <aside
        className={`w-64 shrink-0 border-r flex flex-col ${
          isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'
        }`}
      >
        <div
          className={`h-16 flex items-center justify-between px-6 border-b ${
            isDark ? 'border-zinc-800' : 'border-gray-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <NicheIcon iconKey={profile.iconKey} className="w-6 h-6 text-[#D4AF37]" />
            <div>
              <div className="flex items-center">
                <span className="font-bold text-lg tracking-wider uppercase font-serif">Doiseme</span>
                <span className="font-sans font-extrabold text-xs px-1.5 py-0.5 rounded ml-1 text-[#D4AF37] bg-[#D4AF37]/15">
                  PRO
                </span>
              </div>
              <span className="text-[10px] block text-gray-400 font-sans leading-none truncate max-w-[125px]">
                {profile.sidebarSublabel}
              </span>
            </div>
          </div>
          <div className={`p-2 rounded-lg ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </div>
        </div>

        <nav className="flex-1 py-4 px-3 space-y-5">
          {navSections.map((section) => (
            <div key={section.title} className="space-y-1">
              <div
                className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider ${
                  isDark ? 'text-zinc-500' : 'text-gray-400'
                }`}
              >
                {section.title}
              </div>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === activeItem;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs ${
                        isActive
                          ? isDark
                            ? 'bg-[#D4AF37] text-black shadow-sm font-bold'
                            : 'bg-black text-white shadow-sm font-bold'
                          : isDark
                            ? 'text-zinc-400 font-medium'
                            : 'text-gray-600 font-medium'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? isDark
                              ? 'text-black'
                              : 'text-[#D4AF37]'
                            : isDark
                              ? 'text-zinc-400'
                              : 'text-gray-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div
          className={`p-4 border-t ${
            isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-gray-200 bg-gray-50/70'
          }`}
        >
          <div className="text-xs font-bold truncate">{profile.shopName}</div>
          <div className={`text-[11px] truncate mt-0.5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
            /b/{profile.slug} · {profile.ownerName}
          </div>
        </div>
      </aside>

      {/* Main Content Canvas */}
      <main className="flex-1 p-8 min-w-0">{children}</main>
    </div>
  );
}

function DashboardScreen({ profile, isDark }: { profile: MediaKitProfile; isDark: boolean }) {
  const cardSurface = isDark
    ? 'bg-zinc-900 border-zinc-800'
    : 'bg-white border-gray-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-gray-500';

  return (
    <AdminFrameShell profile={profile} activeItem="dashboard" isDark={isDark}>
      <div className="space-y-8">
        {/* Exact Dashboard Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-3xl font-bold font-serif">Dashboard</h2>
              <span className={`text-xs font-semibold ${isDark ? 'text-[#D4AF37]' : 'text-[#B8901F]'}`}>
                · {profile.nicheLabel}
              </span>
            </div>
            <p className={`mt-1 text-sm ${mutedText}`}>
              Visão geral · {profile.shopName} · Métricas de desempenho
            </p>
          </div>
          <div
            className={`flex items-center gap-3 px-4 py-2.5 rounded-xl border text-sm font-medium tabular-nums ${cardSurface}`}
          >
            <Filter className="w-4 h-4 text-gray-400 shrink-0" />
            <span>01/12/2026</span>
            <span className="text-gray-400 text-xs">até</span>
            <span>31/12/2026</span>
          </div>
        </div>

        {/* Exact 4 KPI Cards */}
        <div className="grid grid-cols-4 gap-5">
          <div className={`p-6 rounded-2xl border flex flex-col justify-between ${cardSurface}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-sm font-medium ${mutedText}`}>Faturamento Bruto</h3>
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  isDark ? 'bg-green-900/30' : 'bg-green-50'
                }`}
              >
                <DollarSign className={`w-5 h-5 ${isDark ? 'text-green-400' : 'text-green-600'}`} />
              </div>
            </div>
            <div className="text-2xl font-bold tabular-nums">{formatBrl(profile.stats.totalRevenue)}</div>
          </div>

          <div className={`p-6 rounded-2xl border flex flex-col justify-between ${cardSurface}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-sm font-medium ${mutedText}`}>Agendamentos</h3>
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  isDark ? 'bg-blue-900/30' : 'bg-blue-50'
                }`}
              >
                <CalendarIcon className={`w-5 h-5 ${isDark ? 'text-blue-400' : 'text-blue-600'}`} />
              </div>
            </div>
            <div className="text-2xl font-bold tabular-nums">{profile.stats.totalAppointments}</div>
          </div>

          <div className={`p-6 rounded-2xl border flex flex-col justify-between ${cardSurface}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-sm font-medium ${mutedText}`}>Despesas/Comissões</h3>
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  isDark ? 'bg-red-900/30' : 'bg-red-50'
                }`}
              >
                <TrendingDown className={`w-5 h-5 ${isDark ? 'text-red-400' : 'text-red-600'}`} />
              </div>
            </div>
            <div className={`text-2xl font-bold tabular-nums ${isDark ? 'text-red-400' : 'text-red-600'}`}>
              {formatBrl(profile.stats.totalExpenses + profile.stats.totalCommissions)}
            </div>
          </div>

          <div
            className={`p-6 rounded-2xl flex flex-col justify-between ${
              isDark ? 'bg-[#D4AF37] text-black' : 'bg-black text-white'
            }`}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-sm font-medium ${isDark ? 'text-black/70' : 'text-white/70'}`}>
                Lucro Líquido
              </h3>
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  isDark ? 'bg-black/15' : 'bg-white/20'
                }`}
              >
                <Wallet className={`w-5 h-5 ${isDark ? 'text-black' : 'text-white'}`} />
              </div>
            </div>
            <div className="text-2xl font-bold tabular-nums">{formatBrl(profile.stats.netProfit)}</div>
          </div>
        </div>

        {/* Exact Atendimentos por Profissional Card */}
        <div className={`p-6 rounded-2xl border ${cardSurface}`}>
          <h3 className="text-lg font-bold mb-5 font-serif">
            Atendimentos por {profile.professionalSingular}
          </h3>
          <div className="space-y-3">
            {profile.barbers.map((barber) => (
              <div
                key={barber.id}
                className={`flex items-center justify-between p-4 rounded-xl ${
                  isDark ? 'bg-zinc-800/50' : 'bg-gray-50'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center border ${
                      isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-white border-gray-200'
                    }`}
                  >
                    <Users className={`w-5 h-5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} />
                  </div>
                  <div>
                    <div className="font-medium text-sm">{barber.name}</div>
                    <div className={`text-xs ${mutedText}`}>{barber.specialty}</div>
                  </div>
                </div>
                <div className="flex flex-col items-end tabular-nums">
                  <div className="font-bold text-sm">
                    {barber.count} {profile.servicePlural.toLowerCase()}
                  </div>
                  <div className={`text-xs font-medium ${isDark ? 'text-green-400' : 'text-green-600'}`}>
                    {formatBrl(barber.revenue)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AdminFrameShell>
  );
}

function AgendaScreen({ profile, isDark }: { profile: MediaKitProfile; isDark: boolean }) {
  const cardSurface = isDark
    ? 'bg-zinc-900 border-zinc-800'
    : 'bg-white border-zinc-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const dividerClass = isDark ? 'divide-zinc-800' : 'divide-zinc-100';
  const borderHairline = isDark ? 'border-zinc-800' : 'border-zinc-100';

  const completedCount = profile.appointments.filter((a) => a.status === 'completed').length;
  const scheduledCount = profile.appointments.filter((a) => a.status === 'scheduled').length;
  const expectedRevenue = profile.appointments.reduce((acc, a) => acc + a.servicePrice, 0);

  const groupedByProf = profile.barbers
    .map((b) => ({
      id: b.id,
      name: b.name,
      apts: profile.appointments.filter((a) => a.barberId === b.id)
    }))
    .filter((g) => g.apts.length > 0);

  const weekStrip = [
    { day: 'Ter', num: '01' },
    { day: 'Qua', num: '02' },
    { day: 'Qui', num: '03' },
    { day: 'Sex', num: '04' },
    { day: 'Sáb', num: '05', active: true },
    { day: 'Dom', num: '06' },
    { day: 'Seg', num: '07' }
  ];

  return (
    <AdminFrameShell profile={profile} activeItem="agenda" isDark={isDark}>
      <div className="space-y-5">
        {/* Exact Agenda Page Header */}
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-3xl font-bold font-serif tracking-tight">Agenda Diária</h2>
            <div className={`flex items-center gap-2 text-sm tabular-nums ${mutedText}`}>
              <span>{profile.agendaDateHeading}</span>
              <span aria-hidden="true">·</span>
              <span>{profile.appointments.length} registros</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                {formatBrl(expectedRevenue)} previstos
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="inline-flex items-center gap-2 bg-[#D4AF37] text-black px-4 py-2.5 rounded-xl font-bold text-sm whitespace-nowrap">
              <Plus className="w-4 h-4" />
              <span>Nova Marcação</span>
            </div>
            <div
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm whitespace-nowrap ${
                isDark ? 'bg-zinc-100 text-zinc-900' : 'bg-zinc-900 text-white'
              }`}
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Bloquear</span>
            </div>
          </div>
        </div>

        {/* Exact Unified Controls Surface */}
        <section className={`border rounded-2xl overflow-hidden ${cardSurface}`}>
          <div className={`p-4 border-b space-y-3 ${borderHairline}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div
                  className={`w-9 h-9 inline-flex items-center justify-center rounded-xl border ${
                    isDark ? 'border-zinc-800 text-zinc-200' : 'border-zinc-200 text-zinc-700'
                  }`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </div>
                <div
                  className={`h-9 px-3.5 rounded-xl border inline-flex items-center text-sm font-semibold tabular-nums ${
                    isDark
                      ? 'border-zinc-800 bg-zinc-950/60 text-white'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-900'
                  }`}
                >
                  05/12/2026
                </div>
                <div
                  className={`w-9 h-9 inline-flex items-center justify-center rounded-xl border ${
                    isDark ? 'border-zinc-800 text-zinc-200' : 'border-zinc-200 text-zinc-700'
                  }`}
                >
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>

              <div
                className={`flex items-center gap-1 p-1 rounded-xl border ${
                  isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-zinc-100 border-zinc-200/70'
                }`}
              >
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    isDark ? 'bg-zinc-800 text-white' : 'bg-white text-zinc-900 shadow-xs'
                  }`}
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  <span>Por {profile.professionalSingular}</span>
                </div>
                <div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${mutedText}`}>
                  <List className="w-3.5 h-3.5" />
                  <span>Linha do tempo</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {weekStrip.map((d) => (
                <div
                  key={d.num}
                  className={`h-12 flex flex-col items-center justify-center rounded-xl border text-center ${
                    d.active
                      ? isDark
                        ? 'bg-[#D4AF37] border-[#D4AF37] text-black font-bold'
                        : 'bg-zinc-900 border-zinc-900 text-white font-bold'
                      : isDark
                        ? 'bg-zinc-950/40 border-zinc-800 text-zinc-400'
                        : 'bg-zinc-50 border-zinc-200/70 text-zinc-600'
                  }`}
                >
                  <span className="text-[10px] font-medium leading-none opacity-80">{d.day}</span>
                  <span className="text-sm font-bold tabular-nums mt-1 leading-none">{d.num}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Exact 4-Column Unboxed Summary Strip */}
          <div
            className={`grid grid-cols-4 divide-x border-b ${dividerClass} ${borderHairline} ${
              isDark ? 'bg-zinc-950/30' : 'bg-zinc-50/40'
            }`}
          >
            <div className="px-4 py-3">
              <div className={`text-[11px] font-medium ${mutedText}`}>Agendados</div>
              <div className="text-lg font-bold tabular-nums mt-0.5">{scheduledCount}</div>
            </div>
            <div className="px-4 py-3">
              <div className={`text-[11px] font-medium ${mutedText}`}>Concluídos</div>
              <div className={`text-lg font-bold tabular-nums mt-0.5 ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
                {completedCount}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className={`text-[11px] font-medium ${mutedText}`}>Cancelados / Bloq.</div>
              <div className={`text-lg font-bold tabular-nums mt-0.5 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                0
              </div>
            </div>
            <div className="px-4 py-3">
              <div className={`text-[11px] font-medium ${mutedText}`}>Previsto no dia</div>
              <div className={`text-lg font-bold tabular-nums mt-0.5 ${isDark ? 'text-[#D4AF37]' : 'text-zinc-900'}`}>
                {formatBrl(expectedRevenue)}
              </div>
            </div>
          </div>
        </section>

        {/* Exact Multi-Professional Lanes */}
        <div
          className={`grid gap-4 items-start ${
            groupedByProf.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {groupedByProf.map((group) => (
            <div key={group.id} className={`border rounded-2xl overflow-hidden ${cardSurface}`}>
              <div
                className={`px-4 py-3 border-b flex items-center justify-between gap-2 ${borderHairline} ${
                  isDark ? 'bg-zinc-950/40' : 'bg-zinc-50/70'
                }`}
              >
                <h3 className="font-bold text-sm font-serif truncate">{group.name}</h3>
                <span className={`text-xs font-medium tabular-nums shrink-0 ${mutedText}`}>
                  {group.apts.length} {group.apts.length === 1 ? 'horário' : 'horários'}
                </span>
              </div>
              <div className={`divide-y ${dividerClass}`}>
                {group.apts.map((apt) => {
                  const isCompleted = apt.status === 'completed';
                  return (
                    <div key={apt.id} className="px-4 py-3.5 space-y-2.5">
                      <div className="flex items-start gap-3">
                        <div className="w-12 shrink-0 pt-0.5">
                          <div className="font-mono text-sm font-bold tabular-nums leading-none">
                            {apt.startTime}
                          </div>
                          <div className={`font-mono text-[10px] tabular-nums mt-1 leading-none ${mutedText}`}>
                            até {apt.endTime}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-sm leading-snug truncate">{apt.clientName}</div>
                              <div className={`mt-0.5 text-xs ${mutedText}`}>
                                <span className={`font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                  {apt.serviceName}
                                </span>
                                <span className="mx-1.5">·</span>
                                <span className="tabular-nums font-medium">{formatBrl(apt.servicePrice)}</span>
                              </div>
                            </div>

                            <div
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 whitespace-nowrap ${
                                isCompleted
                                  ? isDark
                                    ? 'text-emerald-400'
                                    : 'text-emerald-700'
                                  : isDark
                                    ? 'text-[#D4AF37]'
                                    : 'text-amber-700'
                              }`}
                            >
                              {isCompleted ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <Clock className="w-3.5 h-3.5" />
                              )}
                              <span>{isCompleted ? 'Concluído' : 'Agendado'}</span>
                            </div>
                          </div>

                          {apt.notes && (
                            <div
                              className={`text-[11px] border rounded-lg px-2.5 py-1.5 leading-relaxed ${
                                isDark
                                  ? 'bg-amber-950/25 border-amber-800/40 text-zinc-300'
                                  : 'bg-amber-50/70 border-amber-200/70 text-zinc-700'
                              }`}
                            >
                              <span
                                className={`font-semibold mr-1 ${
                                  isDark ? 'text-amber-400' : 'text-amber-800'
                                }`}
                              >
                                Observações:
                              </span>
                              {apt.notes}
                            </div>
                          )}

                          <div className="pt-1 flex items-center justify-between gap-1.5">
                            {!isCompleted ? (
                              <div className="flex items-center gap-1.5">
                                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" />
                                  Concluir
                                </span>
                                <span
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                    isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-zinc-100 text-zinc-700'
                                  }`}
                                >
                                  <Edit2 className="w-3 h-3 text-[#D4AF37]" />
                                  Editar
                                </span>
                              </div>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] tabular-nums ${mutedText}`}
                              >
                                <Phone className="w-3 h-3" />
                                {apt.clientPhone}
                              </span>
                            )}
                            <span
                              className={`px-2 py-1 rounded-lg border text-[10px] font-semibold inline-flex items-center gap-1 ${
                                isDark
                                  ? 'bg-zinc-800/80 border-zinc-700 text-zinc-300'
                                  : 'bg-zinc-50 border-zinc-200 text-zinc-700'
                              }`}
                            >
                              <Brain className="w-3 h-3 opacity-70" />
                              {profile.recordButtonLabel.split(' / ')[0]}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </AdminFrameShell>
  );
}

function FinancesScreen({ profile, isDark }: { profile: MediaKitProfile; isDark: boolean }) {
  const cardSurface = isDark
    ? 'bg-zinc-900 border-zinc-800'
    : 'bg-white border-gray-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-gray-500';
  const hairline = isDark ? 'border-zinc-800' : 'border-gray-100';

  const pendingCommissions = profile.stats.totalCommissions - profile.stats.totalDraws;
  const businessExpenses = profile.stats.totalExpenses - profile.stats.totalDraws;

  return (
    <AdminFrameShell profile={profile} activeItem="finances" isDark={isDark}>
      <div className="space-y-6">
        {/* Exact Finances Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold font-serif">Contabilidade</h2>
            <p className={`mt-1 text-sm ${mutedText}`}>
              Gerencie finanças, comissões da equipe e despesas · {profile.shopName}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div
              className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-medium tabular-nums ${cardSurface}`}
            >
              <Filter className="w-4 h-4 text-gray-400" />
              <span>01/12/2026 até 31/12/2026</span>
            </div>
            <div
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm ${
                isDark ? 'bg-[#D4AF37] text-black' : 'bg-black text-white'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir Relatório</span>
            </div>
          </div>
        </div>

        {/* Exact 4 Summary Cards */}
        <div className="grid grid-cols-4 gap-5">
          <div className={`p-5 rounded-2xl border ${cardSurface}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className={`text-xs font-medium ${mutedText}`}>Receita Bruta</h3>
              <div className={`p-2 rounded-lg ${isDark ? 'bg-green-900/30' : 'bg-green-50'}`}>
                <TrendingUp className="w-4 h-4 text-green-600" />
              </div>
            </div>
            <div className="text-xl font-bold tabular-nums">{formatBrl(profile.stats.totalRevenue)}</div>
          </div>

          <div className={`p-5 rounded-2xl border ${cardSurface}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className={`text-xs font-medium ${mutedText}`}>Comissões Pendentes</h3>
              <div className={`p-2 rounded-lg ${isDark ? 'bg-blue-900/30' : 'bg-blue-50'}`}>
                <Plus className="w-4 h-4 text-blue-600" />
              </div>
            </div>
            <div className="text-xl font-bold tabular-nums">{formatBrl(pendingCommissions)}</div>
          </div>

          <div className={`p-5 rounded-2xl border ${cardSurface}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className={`text-xs font-medium ${mutedText}`}>Despesas do Negócio</h3>
              <div className={`p-2 rounded-lg ${isDark ? 'bg-red-900/30' : 'bg-red-50'}`}>
                <TrendingDown className="w-4 h-4 text-red-600" />
              </div>
            </div>
            <div className="text-xl font-bold tabular-nums">{formatBrl(businessExpenses)}</div>
          </div>

          <div className={`p-5 rounded-2xl border ${isDark ? 'bg-zinc-900 border-[#D4AF37]/50' : 'bg-white border-[#D4AF37]/60'}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className={`text-xs font-medium ${mutedText}`}>Lucro Líquido</h3>
              <div className={`p-2 rounded-lg ${isDark ? 'bg-amber-900/30' : 'bg-amber-50'}`}>
                <Wallet className="w-4 h-4 text-[#D4AF37]" />
              </div>
            </div>
            <div className="text-xl font-bold tabular-nums">{formatBrl(profile.stats.netProfit)}</div>
          </div>
        </div>

        {/* Acertos + Fluxo de Caixa */}
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-7 space-y-5">
            <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
              <div className={`px-5 py-4 border-b flex items-center justify-between ${hairline}`}>
                <h3 className="text-base font-bold flex items-center gap-2 font-serif">
                  <User className="w-4 h-4 text-blue-500" />
                  <span>Acertos dos Profissionais</span>
                </h3>
                <span className={`text-xs font-medium ${mutedText}`}>Dezembro 2026</span>
              </div>
              <div className="p-4 grid grid-cols-2 gap-3.5">
                {profile.barbers.map((barber) => {
                  const grossComm = (barber.revenue * barber.commissionPct) / 100;
                  const netPay = grossComm - barber.draws;
                  return (
                    <div
                      key={barber.id}
                      className={`p-4 rounded-xl border ${
                        isDark ? 'bg-zinc-950/60 border-zinc-800' : 'bg-gray-50/70 border-gray-200'
                      }`}
                    >
                      <div className="flex justify-between items-start mb-3 gap-2">
                        <div className="font-bold text-sm truncate">{barber.name}</div>
                        <span className="text-[11px] font-semibold text-blue-500 shrink-0 tabular-nums">
                          {barber.commissionPct}%
                        </span>
                      </div>
                      <div className="space-y-1.5 text-xs mb-3 tabular-nums">
                        <div className="flex justify-between">
                          <span className={mutedText}>Comissão Bruta</span>
                          <span className="font-medium">{formatBrl(grossComm)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className={mutedText}>Vales Retirados</span>
                          <span className="text-red-500">- {formatBrl(barber.draws)}</span>
                        </div>
                      </div>
                      <div className={`flex justify-between items-center pt-3 border-t ${hairline}`}>
                        <span className={`text-[11px] font-semibold ${mutedText}`}>Total a Pagar</span>
                        <span className="text-lg font-extrabold text-blue-600 tabular-nums">
                          {formatBrl(netPay)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="col-span-5">
            <div className={`rounded-2xl border overflow-hidden ${cardSurface}`}>
              <div className={`px-5 py-4 border-b flex items-center justify-between ${hairline}`}>
                <h3 className="text-base font-bold font-serif">Fluxo de Caixa (Saídas)</h3>
                <CalendarIcon className="w-4 h-4 text-gray-400" />
              </div>
              <div className={`divide-y ${isDark ? 'divide-zinc-800' : 'divide-gray-100'}`}>
                {profile.expenses.map((exp) => (
                  <div key={exp.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          exp.category === 'draw'
                            ? isDark
                              ? 'bg-blue-900/30 text-blue-400'
                              : 'bg-blue-50 text-blue-600'
                            : isDark
                              ? 'bg-zinc-800 text-zinc-400'
                              : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {exp.category === 'draw' ? (
                          <Wallet className="w-4 h-4" />
                        ) : (
                          <DollarSign className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-xs truncate">{exp.description}</div>
                        <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                          {exp.categoryLabel}
                          {exp.barberName ? ` · ${exp.barberName}` : ''} · {exp.date}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        exp.category === 'draw' ? 'text-blue-500' : 'text-red-500'
                      }`}
                    >
                      - {formatBrl(exp.amount)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AdminFrameShell>
  );
}

function BookingMobileScreen({
  profile,
  isDark,
  step
}: {
  profile: MediaKitProfile;
  isDark: boolean;
  step: 2 | 3;
}) {
  const primaryColor = '#D4AF37';
  const bgColor = isDark ? '#0a0a0a' : '#f8f7f4';
  const textColor = isDark ? '#ffffff' : '#111827';
  const selectedBarber = profile.barbers[profile.bookingSelectedBarberIndex] || profile.barbers[0];
  const selectedService =
    profile.bookingServices[profile.bookingSelectedServiceIndex] || profile.bookingServices[0];

  return (
    <div
      className="w-[412px] min-h-[760px] relative overflow-hidden font-sans antialiased flex flex-col justify-between"
      style={{ backgroundColor: bgColor, color: textColor }}
    >
      {/* Ambient Glow matching real Booking.tsx */}
      <div
        className="absolute top-0 left-1/2 -translate-x-1/2 w-[360px] h-56 pointer-events-none opacity-20 blur-[90px] rounded-full"
        style={{ background: primaryColor }}
      />

      {/* Simulated Mobile Browser URL Strip */}
      <div
        className={`relative z-10 px-4 py-2.5 flex items-center justify-between text-[11px] border-b ${
          isDark
            ? 'bg-zinc-950/90 border-white/10 text-zinc-400'
            : 'bg-white/90 border-black/10 text-zinc-500'
        }`}
      >
        <span className="font-mono tabular-nums font-medium">22:41</span>
        <span className="font-mono text-[11px] truncate max-w-[230px]">
          doisemepro.vercel.app/b/{profile.slug}
        </span>
        <span className="font-mono text-[10px] font-semibold">5G 94%</span>
      </div>

      <div className="px-5 py-6 relative z-10 flex-1">
        {/* Exact Booking.tsx Shop Header */}
        <div className="text-center mb-6">
          <div
            className="h-16 w-16 mx-auto rounded-2xl flex items-center justify-center border shadow-lg mb-3"
            style={{ backgroundColor: `${primaryColor}18`, borderColor: `${primaryColor}35` }}
          >
            <NicheIcon iconKey={profile.iconKey} className="w-8 h-8 text-[#D4AF37]" />
          </div>

          <h2 className="text-2xl font-bold font-serif tracking-tight mb-1">{profile.shopName}</h2>
          <p className="text-xs opacity-70 max-w-[300px] mx-auto leading-relaxed">
            {profile.badge} · {profile.tagline}
          </p>

          <div className="flex items-center justify-center gap-2.5 mt-3.5">
            <div className="w-8 h-8 flex items-center justify-center rounded-full bg-[#25D366]/15 text-[#25D366]">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="w-8 h-8 flex items-center justify-center rounded-full bg-[#E1306C]/15 text-[#E1306C]">
              <Instagram className="w-4 h-4" />
            </div>
            <div className="w-8 h-8 flex items-center justify-center rounded-full bg-[#4285F4]/15 text-[#4285F4]">
              <MapPin className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Exact Translucent Rounded-3xl Booking Container */}
        <div
          className="p-5 border rounded-3xl shadow-xl"
          style={{
            backgroundColor: isDark ? 'rgba(18, 18, 20, 0.9)' : 'rgba(255, 255, 255, 0.96)',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)'
          }}
        >
          {/* Exact 4-Step Progress Bar */}
          <div className="flex gap-2 mb-6">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-1.5 flex-1 rounded-full"
                style={{
                  backgroundColor:
                    step >= i
                      ? primaryColor
                      : isDark
                        ? 'rgba(255,255,255,0.12)'
                        : 'rgba(0,0,0,0.08)'
                }}
              />
            ))}
          </div>

          {step === 2 ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold font-serif flex items-center gap-2">
                  <NicheIcon iconKey={profile.iconKey} className="w-4 h-4 text-[#D4AF37]" />
                  <span>Escolha o {profile.serviceSingular.toLowerCase()}</span>
                </h3>
                <span className="text-[11px] opacity-60">{profile.bookingServices.length} disponíveis</span>
              </div>

              <div
                className="text-xs flex items-center gap-2 px-3 py-2 rounded-xl border"
                style={{
                  backgroundColor: `${primaryColor}12`,
                  borderColor: `${primaryColor}30`
                }}
              >
                <User className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>
                  Atendimento com: <strong>{selectedBarber.name}</strong>
                </span>
              </div>

              <div className="space-y-2">
                {profile.bookingServices.map((service, idx) => {
                  const isSelected = idx === profile.bookingSelectedServiceIndex;
                  return (
                    <div
                      key={service.id}
                      className="w-full flex items-center justify-between p-3.5 rounded-xl border"
                      style={{
                        backgroundColor: isSelected
                          ? isDark
                            ? 'rgba(255,255,255,0.08)'
                            : 'rgba(212,175,55,0.08)'
                          : isDark
                            ? 'rgba(0,0,0,0.35)'
                            : 'rgba(255,255,255,0.9)',
                        borderColor: isSelected
                          ? primaryColor
                          : isDark
                            ? 'rgba(255,255,255,0.1)'
                            : 'rgba(0,0,0,0.08)'
                      }}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-sm leading-snug">{service.name}</div>
                        <div className="text-[11px] opacity-65 flex items-center gap-1 mt-0.5">
                          <Clock className="w-3 h-3" />
                          <span>{formatDuration(service.durationMinutes)}</span>
                        </div>
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-[#D4AF37] shrink-0">
                        {formatBrl(service.price)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <h3 className="text-lg font-semibold font-serif flex items-center gap-2">
                <CalendarIcon className="w-5 h-5 text-[#D4AF37]" />
                <span>Data e Horário</span>
              </h3>

              <div
                className="text-xs px-3 py-2.5 rounded-xl border space-y-0.5"
                style={{
                  backgroundColor: `${primaryColor}10`,
                  borderColor: `${primaryColor}25`
                }}
              >
                <div className="font-semibold">{selectedService.name}</div>
                <div className="opacity-70">
                  {selectedBarber.name} · {formatDuration(selectedService.durationMinutes)} ·{' '}
                  {formatBrl(selectedService.price)}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold opacity-70 mb-1.5">Data do Atendimento</div>
                <div
                  className="w-full rounded-xl px-3.5 py-3 border text-sm font-medium tabular-nums flex items-center justify-between"
                  style={{
                    backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : '#ffffff',
                    borderColor: primaryColor
                  }}
                >
                  <span>05/12/2026 (Sábado)</span>
                  <CalendarIcon className="w-4 h-4 text-[#D4AF37]" />
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold opacity-70 mb-2">Horários Disponíveis</div>
                <div className="grid grid-cols-3 gap-2">
                  {profile.bookingSlots.map((slot) => {
                    const active = slot === profile.bookingSelectedSlot;
                    return (
                      <div
                        key={slot}
                        className="py-2.5 rounded-xl border text-center text-sm font-mono tabular-nums font-semibold"
                        style={
                          active
                            ? { backgroundColor: primaryColor, borderColor: primaryColor, color: '#000000' }
                            : {
                                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
                                borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'
                              }
                        }
                      >
                        {slot}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between items-center pt-2">
                <span className="text-xs flex items-center gap-1 opacity-70">
                  <ChevronLeft className="w-4 h-4" />
                  Voltar
                </span>
                <div
                  className="px-6 py-2.5 rounded-xl font-bold text-sm text-black shadow-md"
                  style={{ backgroundColor: primaryColor }}
                >
                  Continuar
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle Powered-by Footer */}
      <div className="relative z-10 text-center pb-4 text-[11px] opacity-55">
        Agendamento online 24h · <span className="font-serif font-semibold">Doiseme PRO</span>
      </div>
    </div>
  );
}

function WhatsAppPhoneScreen({
  contactName,
  subtitle,
  statusTime,
  messages,
  dateChip,
  iconKey
}: {
  contactName: string;
  subtitle: string;
  statusTime: string;
  messages: MediaKitChatMessage[];
  dateChip: string;
  iconKey: MediaKitProfile['iconKey'];
}) {
  return (
    <div className="w-[412px] bg-[#0B141A] text-[#E9EDEF] font-sans antialiased flex flex-col overflow-hidden">
      {/* Android Status Bar */}
      <div className="bg-[#1F2C34] px-4 pt-2 pb-1 flex items-center justify-between text-[11px] text-[#E9EDEF]/90 tabular-nums">
        <span className="font-medium">{statusTime}</span>
        <span className="text-[10px] tracking-tight">VoLTE · 5G · 87%</span>
      </div>

      {/* Authentic WhatsApp Top Bar */}
      <div className="bg-[#1F2C34] px-3 py-2.5 flex items-center justify-between border-b border-white/5">
        <div className="flex items-center gap-2.5 min-w-0">
          <ArrowLeft className="w-5 h-5 text-[#E9EDEF] shrink-0" />
          <div className="w-9 h-9 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
            <NicheIcon iconKey={iconKey} className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-[15px] leading-tight truncate text-white">
              {contactName}
            </div>
            <div className="text-[11px] text-[#8696A0] truncate">{subtitle}</div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[#E9EDEF] shrink-0 pl-2">
          <Video className="w-4 h-4 opacity-80" />
          <Phone className="w-4 h-4 opacity-80" />
          <MoreVertical className="w-4 h-4 opacity-80" />
        </div>
      </div>

      {/* Chat Wallpaper & Messages */}
      <div
        className="px-3.5 py-4 space-y-2.5 flex-1"
        style={{
          backgroundColor: '#0B141A',
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), radial-gradient(rgba(255,255,255,0.02) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
          backgroundPosition: '0 0, 12px 12px'
        }}
      >
        <div className="flex justify-center mb-1">
          <span className="bg-[#182229] text-[#8696A0] text-[11px] font-medium px-3 py-1 rounded-lg">
            {dateChip}
          </span>
        </div>

        <div className="bg-[#182229] text-[#FFD279]/90 text-[10.5px] text-center px-3 py-2 rounded-lg leading-snug mx-2">
          As mensagens são protegidas com criptografia de ponta a ponta. Atendimento automático oficial via DoisemePRO.
        </div>

        {messages.map((msg) => {
          const isOutgoing = msg.sender === 'client';
          return (
            <div key={msg.id} className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[86%] rounded-xl px-3 py-2 text-[12.5px] leading-[1.42] shadow-sm ${
                  isOutgoing
                    ? 'bg-[#005C4B] text-[#E9EDEF] rounded-tr-xs'
                    : 'bg-[#202C33] text-[#E9EDEF] rounded-tl-xs'
                }`}
              >
                <div className="whitespace-pre-wrap break-words">{renderWhatsAppText(msg.text)}</div>
                <div className="flex items-center justify-end gap-1 mt-1">
                  <span className="text-[10px] text-[#8696A0] tabular-nums">{msg.time}</span>
                  {isOutgoing && (
                    <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Authentic WhatsApp Input Composer */}
      <div className="bg-[#0B141A] px-2.5 py-2 flex items-center gap-2 border-t border-white/5">
        <div className="flex-1 bg-[#202C33] rounded-full px-3.5 py-2 flex items-center justify-between text-[#8696A0]">
          <div className="flex items-center gap-2.5">
            <Smile className="w-5 h-5" />
            <span className="text-sm">Mensagem</span>
          </div>
          <div className="flex items-center gap-3">
            <Paperclip className="w-4 h-4" />
            <Camera className="w-4 h-4" />
          </div>
        </div>
        <div className="w-10 h-10 rounded-full bg-[#00A884] text-[#0B141A] flex items-center justify-center shrink-0">
          <Mic className="w-5 h-5" />
        </div>
      </div>
    </div>
  );
}

export default function MediaKitShowcase() {
  const [nicheId, setNicheId] = useState<MediaKitNicheId>('beauty_salon');
  const [previewDark, setPreviewDark] = useState(false);
  const [bookingStep, setBookingStep] = useState<2 | 3>(3);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  const profile = useMemo(() => MEDIA_KIT_PROFILES[nicheId], [nicheId]);

  const dashboardRef = useRef<HTMLDivElement>(null);
  const agendaRef = useRef<HTMLDivElement>(null);
  const financesRef = useRef<HTMLDivElement>(null);
  const bookingRef = useRef<HTMLDivElement>(null);
  const whatsappClientRef = useRef<HTMLDivElement>(null);
  const whatsappOwnerRef = useRef<HTMLDivElement>(null);

  const exportNodeAsPng = async (
    node: HTMLElement | null,
    fileSlug: string,
    key: string
  ): Promise<boolean> => {
    if (!node) return false;
    setDownloadingKey(key);
    try {
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        cacheBust: true,
        backgroundColor: key.startsWith('whatsapp')
          ? '#0B141A'
          : previewDark
            ? '#09090b'
            : '#f5f5f5'
      });
      const link = document.createElement('a');
      link.download = `doisemepro-${fileSlug}-${profile.slug}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return true;
    } catch (err) {
      console.error('Erro ao exportar PNG:', err);
      toast.error('Não foi possível gerar o PNG neste navegador. Tente novamente.');
      return false;
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadSingle = async (
    ref: React.RefObject<HTMLDivElement | null>,
    fileSlug: string,
    label: string
  ) => {
    const ok = await exportNodeAsPng(ref.current, fileSlug, fileSlug);
    if (ok) {
      toast.success(`Imagem "${label}" baixada em alta resolução (PNG).`);
    }
  };

  const handleDownloadAll = async () => {
    if (downloadingAll) return;
    setDownloadingAll(true);
    const items = [
      { ref: dashboardRef, slug: '01-dashboard' },
      { ref: agendaRef, slug: '02-agenda-diaria' },
      { ref: financesRef, slug: '03-financeiro-comissoes' },
      { ref: bookingRef, slug: '04-agendamento-online-24h' },
      { ref: whatsappClientRef, slug: '05-whatsapp-bot-cliente' },
      { ref: whatsappOwnerRef, slug: '06-whatsapp-bot-gestao-dona' }
    ];
    let count = 0;
    for (const item of items) {
      const ok = await exportNodeAsPng(item.ref.current, item.slug, item.slug);
      if (ok) count += 1;
      await new Promise((r) => setTimeout(r, 220));
    }
    setDownloadingAll(false);
    if (count > 0) {
      toast.success(`${count} imagens reais baixadas em PNG (alta resolução).`);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f5] dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <Link
            to="/"
            className="text-lg font-bold tracking-wider uppercase font-serif text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Doiseme<span className="text-[#D4AF37] ml-1 font-sans">PRO</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-600 dark:text-zinc-400">
            <a href="#tela-dashboard" className="hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Dashboard
            </a>
            <a href="#tela-agenda" className="hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Agenda
            </a>
            <a href="#tela-financeiro" className="hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Financeiro
            </a>
            <a href="#tela-booking" className="hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Agendamento
            </a>
            <a href="#tela-whatsapp" className="hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              WhatsApp Bot
            </a>
          </nav>

          <button
            type="button"
            onClick={handleDownloadAll}
            disabled={downloadingAll}
            className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-black dark:bg-[#D4AF37] text-white dark:text-black text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {downloadingAll ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{downloadingAll ? 'Gerando PNGs...' : 'Baixar Todas (6 PNGs)'}</span>
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12">
        {/* Intro + Interactive Niche & Theme Controls */}
        <section className="space-y-6">
          <div className="max-w-3xl space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold font-serif tracking-tight text-balance">
              Telas Reais do DoisemePRO com Perfis Fictícios
            </h1>
            <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed">
              Renderizadas diretamente com o layout real do sistema e as mensagens exatas do robô de WhatsApp, prontas para baixar em PNG de alta definição e usar em anúncios, Instagram e apresentações comerciais.
            </p>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            {/* Niche Switcher */}
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-fit">
              {MEDIA_KIT_NICHE_LIST.map((item) => {
                const active = nicheId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setNicheId(item.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-zinc-900 dark:bg-[#D4AF37] text-white dark:text-black'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Light / Dark Switcher for Exported Screens */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Tema das telas exportadas:
              </span>
              <div className="flex items-center gap-1 p-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setPreviewDark(false)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    !previewDark
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Claro</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDark(true)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    previewDark
                      ? 'bg-[#D4AF37] text-black'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Escuro</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 01. DASHBOARD */}
        <section id="tela-dashboard" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold font-serif">01. Dashboard Administrativo</h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                {profile.shopName} · Faturamento bruto, agendamentos, despesas/comissões, lucro líquido e ranking por profissional
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleDownloadSingle(dashboardRef, '01-dashboard', 'Dashboard Administrativo')}
              disabled={downloadingKey === '01-dashboard'}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              {downloadingKey === '01-dashboard' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4 text-[#D4AF37]" />
              )}
              <span>Baixar PNG (HD)</span>
            </button>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="inline-block rounded-2xl overflow-hidden border border-zinc-300 dark:border-zinc-800 shadow-lg">
              <div ref={dashboardRef}>
                <DashboardScreen profile={profile} isDark={previewDark} />
              </div>
            </div>
          </div>
        </section>

        {/* 02. AGENDA DIÁRIA */}
        <section id="tela-agenda" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold font-serif">02. Agenda Diária por Profissional</h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                Colunas por profissional, previsão de faturamento do dia, serviços com tempo estendido e observações
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleDownloadSingle(agendaRef, '02-agenda-diaria', 'Agenda Diária')}
              disabled={downloadingKey === '02-agenda-diaria'}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              {downloadingKey === '02-agenda-diaria' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4 text-[#D4AF37]" />
              )}
              <span>Baixar PNG (HD)</span>
            </button>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="inline-block rounded-2xl overflow-hidden border border-zinc-300 dark:border-zinc-800 shadow-lg">
              <div ref={agendaRef}>
                <AgendaScreen profile={profile} isDark={previewDark} />
              </div>
            </div>
          </div>
        </section>

        {/* 03. FINANCEIRO & COMISSÕES */}
        <section id="tela-financeiro" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold font-serif">03. Financeiro, Comissões e Vales</h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                Cálculo automático de comissões por profissional, desconto de vales e fluxo de caixa de saídas
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleDownloadSingle(financesRef, '03-financeiro-comissoes', 'Financeiro e Comissões')
              }
              disabled={downloadingKey === '03-financeiro-comissoes'}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              {downloadingKey === '03-financeiro-comissoes' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4 text-[#D4AF37]" />
              )}
              <span>Baixar PNG (HD)</span>
            </button>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="inline-block rounded-2xl overflow-hidden border border-zinc-300 dark:border-zinc-800 shadow-lg">
              <div ref={financesRef}>
                <FinancesScreen profile={profile} isDark={previewDark} />
              </div>
            </div>
          </div>
        </section>

        {/* 04, 05, 06 — MOBILE SCREENS (BOOKING + WHATSAPP BOT CLIENT + WHATSAPP BOT OWNER) */}
        <section id="tela-booking" className="space-y-6 scroll-mt-24">
          <div className="space-y-1">
            <h2 className="text-xl font-bold font-serif">
              04 a 06. Telas Mobile (Agendamento Online 24h & Simulações Reais do WhatsApp Bot)
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              Formato vertical pronto para Stories, Reels e demonstrações comerciais no WhatsApp
            </p>
          </div>

          <div id="tela-whatsapp" className="grid grid-cols-1 xl:grid-cols-3 gap-8 items-start scroll-mt-24">
            {/* 04. PUBLIC BOOKING PAGE */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold font-serif">04. Link de Agendamento 24h</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">/b/{profile.slug}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadSingle(bookingRef, '04-agendamento-online-24h', 'Link de Agendamento 24h')
                  }
                  disabled={downloadingKey === '04-agendamento-online-24h'}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] whitespace-nowrap shrink-0"
                >
                  {downloadingKey === '04-agendamento-online-24h' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  )}
                  <span>Baixar PNG</span>
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setBookingStep(2)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    bookingStep === 2
                      ? 'bg-zinc-900 dark:bg-[#D4AF37] text-white dark:text-black'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  Etapa 2 · Serviços
                </button>
                <button
                  type="button"
                  onClick={() => setBookingStep(3)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    bookingStep === 3
                      ? 'bg-zinc-900 dark:bg-[#D4AF37] text-white dark:text-black'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  Etapa 3 · Horários
                </button>
              </div>

              <div className="overflow-x-auto pb-2">
                <div className="inline-block rounded-3xl overflow-hidden border border-zinc-300 dark:border-zinc-800 shadow-xl">
                  <div ref={bookingRef}>
                    <BookingMobileScreen profile={profile} isDark={previewDark} step={bookingStep} />
                  </div>
                </div>
              </div>
            </div>

            {/* 05. WHATSAPP BOT CUSTOMER BOOKING */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold font-serif">05. Bot WhatsApp · Cliente 24h</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Fluxo real do bot agendando às 22h41 sem recepcionista
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadSingle(
                      whatsappClientRef,
                      '05-whatsapp-bot-cliente',
                      'Simulação WhatsApp Bot Cliente'
                    )
                  }
                  disabled={downloadingKey === '05-whatsapp-bot-cliente'}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] whitespace-nowrap shrink-0"
                >
                  {downloadingKey === '05-whatsapp-bot-cliente' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  )}
                  <span>Baixar PNG</span>
                </button>
              </div>

              <div className="h-[34px] flex items-center text-xs text-zinc-500 dark:text-zinc-400">
                Mensagens idênticas às do motor real do sistema
              </div>

              <div className="overflow-x-auto pb-2">
                <div className="inline-block rounded-3xl overflow-hidden border border-zinc-800 shadow-xl">
                  <div ref={whatsappClientRef}>
                    <WhatsAppPhoneScreen
                      contactName={profile.whatsappBookingContactName}
                      subtitle="Conta comercial · online"
                      statusTime="22:42"
                      dateChip="Hoje"
                      messages={profile.whatsappBookingMessages}
                      iconKey={profile.iconKey}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 06. WHATSAPP BOT OWNER COMMANDS */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold font-serif">06. Bot WhatsApp · Gestão da Dona</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Comandos reais /agenda hoje e /resultado mes
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleDownloadSingle(
                      whatsappOwnerRef,
                      '06-whatsapp-bot-gestao-dona',
                      'Simulação WhatsApp Bot Gestão da Dona'
                    )
                  }
                  disabled={downloadingKey === '06-whatsapp-bot-gestao-dona'}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold hover:border-[#D4AF37] whitespace-nowrap shrink-0"
                >
                  {downloadingKey === '06-whatsapp-bot-gestao-dona' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  )}
                  <span>Baixar PNG</span>
                </button>
              </div>

              <div className="h-[34px] flex items-center text-xs text-zinc-500 dark:text-zinc-400">
                Modo Empresa exclusivo para a dona e equipe
              </div>

              <div className="overflow-x-auto pb-2">
                <div className="inline-block rounded-3xl overflow-hidden border border-zinc-800 shadow-xl">
                  <div ref={whatsappOwnerRef}>
                    <WhatsAppPhoneScreen
                      contactName={`${profile.shopName} · Assistente`}
                      subtitle="Modo Empresa · Conta comercial"
                      statusTime="19:41"
                      dateChip="Hoje"
                      messages={profile.whatsappOwnerMessages}
                      iconKey={profile.iconKey}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

import React, { useState, useMemo, useEffect } from 'react';
import {
  Calendar as CalendarIcon,
  User,
  Phone,
  CheckCircle,
  XCircle,
  AlertCircle,
  Plus,
  Search,
  MessageCircle,
  RefreshCw,
  Trash2,
  DollarSign,
  CreditCard,
  QrCode,
  Banknote,
  Clock,
  MoreVertical,
  SlidersHorizontal,
  X,
  Info,
  History,
} from 'lucide-react';
import {
  appointmentService,
  Appointment,
  AppointmentStatus,
  PaymentMethod,
  PAYMENT_STATUS_LABELS,
} from '../../services/appointmentService';
import { AdminUser } from '../../services/authService';
import { AdminNewAppointmentModal } from './AdminNewAppointmentModal';
import { MonthlyCalendarModal } from './MonthlyCalendarModal';

const AUTO_HIDE_AFTER_SCHEDULED_MS = 30 * 60 * 1000; // 30 minutos após o horário marcado
const PAGE_SIZE = 15;

type AgendaStatusFilter = 'all' | 'confirmed' | 'completed' | 'cancelled';

const WEEKDAY_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

const MONTH_NAMES_LOWER = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function toDateKey(dateObj: Date): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function getAppointmentStartMs(dateKey: string, time: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, h || 0, min || 0, 0, 0).getTime();
}

/**
 * Regra única de ocultação automática da agenda principal:
 * - Agendamentos ativos/concluídos permanecem visíveis até 30 minutos após o horário marcado.
 * - Agendamentos cancelados permanecem visíveis por 30 minutos após o cancelamento (cancelledAt).
 * Depois desse prazo, desaparecem da agenda principal e permanecem intactos no histórico
 * (sem exclusão e sem alteração automática de status ou pagamento).
 */
function getAutoHideAtMs(apt: Appointment): number {
  if (apt.status === 'cancelled') {
    const cancelledMs = apt.cancelledAt ? Date.parse(apt.cancelledAt) : Number.NaN;
    if (!Number.isNaN(cancelledMs)) {
      return cancelledMs + AUTO_HIDE_AFTER_SCHEDULED_MS;
    }
  }
  return getAppointmentStartMs(apt.dateKey, apt.time) + AUTO_HIDE_AFTER_SCHEDULED_MS;
}

function isVisibleInMainAgenda(apt: Appointment, referenceNowMs: number): boolean {
  return referenceNowMs < getAutoHideAtMs(apt);
}

function formatDateGroupLabel(
  dateKey: string,
  todayKey: string,
  tomorrowKey: string
): string {
  const d = parseDateKey(dateKey);
  const dayStr = String(d.getDate()).padStart(2, '0');
  const monthName = MONTH_NAMES_LOWER[d.getMonth()];

  if (dateKey === todayKey) {
    return `Hoje, ${dayStr} de ${monthName}`;
  }
  if (dateKey === tomorrowKey) {
    return `Amanhã, ${dayStr} de ${monthName}`;
  }
  const weekday = WEEKDAY_FULL[d.getDay()];
  return `${weekday}, ${dayStr} de ${monthName}`;
}

const LOWERCASE_NAME_PARTICLES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

function formatClientDisplayName(rawName: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && LOWERCASE_NAME_PARTICLES.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function formatShortDayMonth(dateKey: string): string {
  const [, m, d] = dateKey.split('-');
  return `${d}/${m}`;
}

interface AdminAgendaProps {
  currentUser: AdminUser;
}

export const AdminAgenda: React.FC<AdminAgendaProps> = ({ currentUser }) => {
  // Sincronização em tempo real + ocultação automática 30 min após o horário marcado
  const [tick, setTick] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const todayKey = useMemo(() => toDateKey(new Date(nowMs)), [nowMs]);
  const tomorrowKey = useMemo(() => {
    const d = new Date(nowMs);
    d.setDate(d.getDate() + 1);
    return toDateKey(d);
  }, [nowMs]);

  // Visualização principal única: todos os próximos agendamentos (com filtro opcional por data, status ou histórico)
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<AgendaStatusFilter>('all');
  const [isHistoryView, setIsHistoryView] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  // Controles compactos do cabeçalho
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isMonthModalOpen, setIsMonthModalOpen] = useState(false);

  // Modais preservados
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [completingApt, setCompletingApt] = useState<Appointment | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod>('pix');
  const [selectedDetailApt, setSelectedDetailApt] = useState<Appointment | null>(null);
  const [activeActionsAptId, setActiveActionsAptId] = useState<string | null>(null);

  const refreshAppointments = () => {
    setNowMs(Date.now());
    setTick((t) => t + 1);
  };

  useEffect(() => {
    const barberId = currentUser.barberId;
    if (!barberId) return;

    void appointmentService.fetchBarberAppointments(barberId);
    const unsubscribeRealtime = appointmentService.subscribeBarberRealtime(barberId);

    const handleAppointmentsChanged = () => {
      setNowMs(Date.now());
      setTick((t) => t + 1);
    };
    window.addEventListener('barberstudio_appointments_updated', handleAppointmentsChanged);
    window.addEventListener('storage', handleAppointmentsChanged);
    return () => {
      unsubscribeRealtime();
      window.removeEventListener('barberstudio_appointments_updated', handleAppointmentsChanged);
      window.removeEventListener('storage', handleAppointmentsChanged);
    };
  }, [currentUser.barberId]);

  // Fecha menu de 3 pontos ao clicar fora
  useEffect(() => {
    if (!activeActionsAptId) return;
    const handleOutside = () => setActiveActionsAptId(null);
    window.addEventListener('click', handleOutside);
    return () => window.removeEventListener('click', handleOutside);
  }, [activeActionsAptId]);

  // Reseta paginação ao mudar filtros ou busca
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [selectedDateFilter, statusFilter, isHistoryView, searchQuery]);

  const allAppointments = useMemo(() => {
    return appointmentService.getAll(currentUser.barberId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, currentUser.barberId]);

  // Mantém o modal de detalhes sincronizado caso o agendamento seja atualizado em tempo real
  useEffect(() => {
    if (!selectedDetailApt) return;
    const latest = allAppointments.find((a) => a.id === selectedDetailApt.id);
    if (latest && latest !== selectedDetailApt) {
      setSelectedDetailApt(latest);
    }
  }, [allAppointments, selectedDetailApt]);

  // Isolamento estrito por barbeiro autenticado
  const barberAppointments = useMemo(() => {
    return allAppointments.filter((a) => a.barberId === currentUser.barberId);
  }, [allAppointments, currentUser.barberId]);

  // Datas com agendamentos (para pontinhos dourados no modal de calendário)
  const appointmentDatesSet = useMemo(() => {
    const set = new Set<string>();
    for (const apt of barberAppointments) {
      if (apt.status !== 'cancelled') {
        set.add(apt.dateKey);
      }
    }
    return set;
  }, [barberAppointments]);

  // Temporizador único para ocultar automaticamente agendamentos após 30 min (do horário marcado ou do cancelamento)
  // (atualiza sem reload, resiste a troca de aba/suspensão e preserva todos os registros no histórico)
  useEffect(() => {
    const upcomingHideDelays = barberAppointments
      .map((apt) => getAutoHideAtMs(apt) - nowMs)
      .filter((remaining) => remaining > 0);

    const nextDelayMs =
      upcomingHideDelays.length > 0
        ? Math.min(Math.min(...upcomingHideDelays) + 150, 60_000)
        : 60_000;

    const exactTimer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, nextDelayMs);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(exactTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [barberAppointments, nowMs]);

  // Agendamentos pendentes visíveis na agenda principal (até 30 min após o horário marcado)
  const activeMainPendingAppointments = useMemo(() => {
    return barberAppointments.filter(
      (a) => a.status === 'confirmed' && isVisibleInMainAgenda(a, nowMs)
    );
  }, [barberAppointments, nowMs]);

  // Base de registros para os indicadores do cartão de resumo
  const summaryMetrics = useMemo(() => {
    const todayCompleted = barberAppointments.filter(
      (a) => a.dateKey === todayKey && a.status === 'completed'
    ).length;

    if (selectedDateFilter) {
      const dayList = barberAppointments.filter((a) => a.dateKey === selectedDateFilter);
      const dayActivePending = dayList.filter(
        (a) => a.status === 'confirmed' && isVisibleInMainAgenda(a, nowMs)
      );
      const receivedRevenue = dayList
        .filter((a) => a.status !== 'cancelled' && appointmentService.isPaymentConfirmed(a))
        .reduce((sum, a) => sum + (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice), 0);
      const projectedRevenue = dayActivePending
        .filter((a) => !appointmentService.isPaymentConfirmed(a))
        .reduce((sum, a) => sum + a.totalPrice, 0);

      const dateLabel = selectedDateFilter === todayKey ? 'hoje' : formatShortDayMonth(selectedDateFilter);
      return {
        toAttend: dayActivePending.length,
        completedToday: todayCompleted,
        receivedRevenue,
        projectedRevenue,
        receivedPeriodLabel: dateLabel,
        projectedPeriodLabel: dateLabel,
      };
    }

    const todayAppointments = barberAppointments.filter((a) => a.dateKey === todayKey);
    const receivedToday = todayAppointments
      .filter((a) => a.status !== 'cancelled' && appointmentService.isPaymentConfirmed(a))
      .reduce((sum, a) => sum + (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice), 0);

    const projectedUpcoming = activeMainPendingAppointments
      .filter((a) => !appointmentService.isPaymentConfirmed(a))
      .reduce((sum, a) => sum + a.totalPrice, 0);

    return {
      toAttend: activeMainPendingAppointments.length,
      completedToday: todayCompleted,
      receivedRevenue: receivedToday,
      projectedRevenue: projectedUpcoming,
      receivedPeriodLabel: 'hoje',
      projectedPeriodLabel: 'próximos',
    };
  }, [barberAppointments, activeMainPendingAppointments, selectedDateFilter, todayKey, nowMs]);

  // Escopo do histórico (todos os registros do barbeiro, ou da data filtrada, preservando pendentes/concluídos/cancelados)
  const historyScopeAppointments = useMemo(() => {
    if (selectedDateFilter) {
      return barberAppointments.filter((a) => a.dateKey === selectedDateFilter);
    }
    return barberAppointments;
  }, [barberAppointments, selectedDateFilter]);

  // Conjuntos por filtro (garantindo que os contadores do menu Filtros reflitam exatamente o que será exibido)
  const filterBuckets = useMemo(() => {
    const scope = selectedDateFilter
      ? barberAppointments.filter((a) => a.dateKey === selectedDateFilter)
      : barberAppointments;

    const confirmed = scope.filter(
      (a) => a.status === 'confirmed' && isVisibleInMainAgenda(a, nowMs)
    );

    const visibleCompleted = scope.filter(
      (a) => a.status === 'completed' && isVisibleInMainAgenda(a, nowMs)
    );

    const recentCancelled = scope.filter(
      (a) => a.status === 'cancelled' && isVisibleInMainAgenda(a, nowMs)
    );

    // Agenda principal "Todos": pendentes, concluídos recentes e cancelados dentro dos 30 min após o cancelamento
    const allMain = [...confirmed, ...visibleCompleted, ...recentCancelled];

    // Filtro explícito "Atendidos": todos os concluídos do escopo (incluindo ocultos da agenda principal)
    const completed = scope.filter((a) => a.status === 'completed');

    // Filtro explícito "Cancelados": todos os cancelados do escopo
    const cancelled = scope.filter((a) => a.status === 'cancelled');

    return {
      all: allMain,
      confirmed,
      completed,
      cancelled,
    };
  }, [barberAppointments, selectedDateFilter, nowMs]);

  // Lista filtrada final (ordenada cronologicamente por data e horário)
  const filteredAppointments = useMemo(() => {
    const baseList = isHistoryView ? historyScopeAppointments : filterBuckets[statusFilter];

    const matched = baseList.filter((apt) => {
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const cleanDigits = q.replace(/\D/g, '');
        const matchName = apt.clientName.toLowerCase().includes(q);
        const matchPhone =
          cleanDigits.length > 0 &&
          apt.clientPhone.replace(/\D/g, '').includes(cleanDigits);
        if (!matchName && !matchPhone) return false;
      }
      return true;
    });

    return matched.sort((a, b) => {
      if (a.dateKey !== b.dateKey) {
        // No histórico geral, datas mais recentes primeiro facilita consulta; na agenda ativa, ordem cronológica crescente
        return isHistoryView
          ? b.dateKey.localeCompare(a.dateKey)
          : a.dateKey.localeCompare(b.dateKey);
      }
      return a.startMinutes - b.startMinutes;
    });
  }, [isHistoryView, historyScopeAppointments, filterBuckets, statusFilter, searchQuery]);

  // Paginação progressiva
  const displayedAppointments = useMemo(() => {
    return filteredAppointments.slice(0, visibleLimit);
  }, [filteredAppointments, visibleLimit]);

  // Agrupamento separado por data (cronológico na agenda principal; mais recente primeiro no histórico)
  const groupedAppointments = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const apt of displayedAppointments) {
      const list = map.get(apt.dateKey) || [];
      list.push(apt);
      map.set(apt.dateKey, list);
    }
    return Array.from(map.entries())
      .sort(([dateA], [dateB]) =>
        isHistoryView ? dateB.localeCompare(dateA) : dateA.localeCompare(dateB)
      )
      .map(([dateKey, items]) => ({
        dateKey,
        title: formatDateGroupLabel(dateKey, todayKey, tomorrowKey),
        items,
      }));
  }, [displayedAppointments, isHistoryView, todayKey, tomorrowKey]);

  // Identifica exclusivamente o próximo atendimento cronológico para destaque discreto com borda dourada
  const nextUpcomingAppointmentId = useMemo(() => {
    if (activeMainPendingAppointments.length === 0) return null;
    const sorted = [...activeMainPendingAppointments].sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      return a.startMinutes - b.startMinutes;
    });
    return sorted[0]?.id || null;
  }, [activeMainPendingAppointments]);

  const formatCurrency = (val: number) =>
    val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const handleUpdateStatus = async (id: string, status: AppointmentStatus) => {
    if (status === 'completed') {
      const apt = allAppointments.find((a) => a.id === id);
      if (apt) {
        if (appointmentService.isPaymentConfirmed(apt)) {
          const res = await appointmentService.updateStatus(
            apt.id,
            'completed',
            apt.paymentMethod || 'pix',
            apt.paidAmount !== undefined ? apt.paidAmount : apt.totalPrice
          );
          if (!res.success && res.error) {
            window.alert(res.error);
          }
          refreshAppointments();
          return;
        }
        setCompletingApt(apt);
        setSelectedPaymentMethod('pix');
        return;
      }
    }
    const res = await appointmentService.updateStatus(id, status);
    if (!res.success && res.error) {
      window.alert(res.error);
    }
    refreshAppointments();
  };

  const handleConfirmCompletionWithPayment = async () => {
    if (!completingApt) return;
    const res = await appointmentService.updateStatus(
      completingApt.id,
      'completed',
      selectedPaymentMethod,
      completingApt.totalPrice
    );
    if (!res.success && res.error) {
      window.alert(res.error);
      return;
    }
    setCompletingApt(null);
    refreshAppointments();
  };

  const handleConfirmPaymentReceipt = async (apt: Appointment) => {
    const confirmed = window.confirm(
      `Você já conferiu o recebimento de ${apt.totalPriceDisplay} (${apt.clientName}) na sua conta bancária?\n\nClique em OK para marcar este pagamento como Pago.`
    );
    if (!confirmed) return;
    const res = await appointmentService.confirmPaymentByBarber(apt.id, 'pix', apt.totalPrice);
    if (!res.success && res.error) {
      window.alert(res.error);
      return;
    }
    if (selectedDetailApt?.id === apt.id) {
      setSelectedDetailApt(null);
    }
    refreshAppointments();
  };

  const handleMarkRefundChecked = async (apt: Appointment) => {
    const res = await appointmentService.markRefundChecked(apt.id);
    if (!res.success && res.error) {
      window.alert(res.error);
      return;
    }
    if (selectedDetailApt?.id === apt.id) {
      setSelectedDetailApt(null);
    }
    refreshAppointments();
  };

  const handleDelete = async (id: string) => {
    if (window.confirm('Tem certeza que deseja excluir permanentemente este agendamento?')) {
      const res = await appointmentService.delete(id);
      if (!res.success && res.error) {
        window.alert(res.error);
        return;
      }
      if (selectedDetailApt?.id === id) {
        setSelectedDetailApt(null);
      }
      refreshAppointments();
    }
  };

  const openWhatsApp = (phone: string, clientName: string, time: string) => {
    const clean = phone.replace(/\D/g, '');
    const target = clean.length > 11 && clean.startsWith('55') ? clean : `55${clean}`;
    const text = encodeURIComponent(
      `Olá ${clientName}! Aqui é o ${currentUser.name}, confirmando seu atendimento às ${time}h. Qualquer dúvida estou à disposição!`
    );
    window.open(`https://wa.me/${target}?text=${text}`, '_blank');
  };

  const renderFinancialBadge = (apt: Appointment, showVenueDefault: boolean = false) => {
    const payStatus = appointmentService.getEffectivePaymentStatus(apt);

    if (apt.status === 'cancelled' && apt.refundRequired) {
      return (
        <span
          className={`text-[9.5px] px-2 py-0.5 rounded-full font-bold border inline-flex items-center gap-1 ${
            apt.refundCheckedAt
              ? 'bg-neutral-800 text-neutral-300 border-neutral-700'
              : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
          }`}
        >
          <span>{apt.refundCheckedAt ? 'Reembolso verificado' : 'Verificar reembolso'}</span>
        </span>
      );
    }

    if (payStatus === 'pay_at_venue' && !showVenueDefault) {
      return null;
    }

    const styleMap = {
      paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      awaiting_verification: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      awaiting_payment: 'bg-gold/10 text-gold-light border-gold/35',
      pay_at_venue: 'bg-bg-secondary text-neutral-400 border-border-discrete',
    };

    return (
      <span
        className={`text-[9.5px] px-2 py-0.5 rounded-full font-semibold border inline-flex items-center gap-1 ${styleMap[payStatus]}`}
      >
        {payStatus === 'awaiting_verification' && (
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
        )}
        <span>{PAYMENT_STATUS_LABELS[payStatus]}</span>
      </span>
    );
  };

  const statusLabels: Record<AgendaStatusFilter, string> = {
    all: 'Todos',
    confirmed: 'Pendentes',
    completed: 'Atendidos',
    cancelled: 'Cancelados',
  };

  const headerSubtitle = useMemo(() => {
    if (isHistoryView) {
      return selectedDateFilter
        ? `Histórico • ${formatShortDayMonth(selectedDateFilter)}`
        : 'Histórico de atendimentos';
    }
    if (selectedDateFilter) {
      const d = parseDateKey(selectedDateFilter);
      return `${WEEKDAY_FULL[d.getDay()]}, ${formatShortDayMonth(selectedDateFilter)}`;
    }
    return null;
  }, [isHistoryView, selectedDateFilter]);

  const hasNonDefaultFilter = statusFilter !== 'all';

  // Renderização em linha do tempo vertical (Timeline): horário dourado à esquerda + ponto e linha fina + cartão compacto à direita
  const renderAppointmentCard = (apt: Appointment, isLast: boolean) => {
    const isConfirmed = apt.status === 'confirmed';
    const isCompleted = apt.status === 'completed';
    const isCancelled = apt.status === 'cancelled';
    const isNextUpcoming = !isHistoryView && apt.id === nextUpcomingAppointmentId;
    const payStatus = appointmentService.getEffectivePaymentStatus(apt);
    const needsPixConfirm =
      !isCancelled &&
      (payStatus === 'awaiting_verification' || payStatus === 'awaiting_payment');
    const isMenuOpen = activeActionsAptId === apt.id;
    const displayName = formatClientDisplayName(apt.clientName);

    return (
      <div key={apt.id} className="flex items-stretch gap-2.5">
        {/* Coluna esquerda da Timeline: horário de início dourado + ponto dourado + linha vertical fina */}
        <div className="w-11 sm:w-12 shrink-0 flex flex-col items-center pt-2.5">
          <span
            className={`text-xs font-extrabold font-display leading-none ${
              isCancelled ? 'text-neutral-500 line-through' : 'text-gold'
            }`}
          >
            {apt.time}
          </span>

          <div className="flex flex-col items-center flex-1 mt-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isCancelled ? 'bg-rose-400/80' : isCompleted ? 'bg-emerald-400' : 'bg-gold'
              }`}
            />
            {!isLast && (
              <span className="w-px flex-1 bg-border-discrete/60 mt-1 min-h-[18px]" />
            )}
          </div>
        </div>

        {/* Cartão compacto à direita da Timeline */}
        <div className={`flex-1 min-w-0 ${!isLast ? 'pb-2.5' : ''}`}>
          <div
            className={`rounded-2xl border px-3 py-2.5 transition-all ${
              isCancelled
                ? 'bg-bg-card/85 border-rose-500/45'
                : isNextUpcoming
                ? 'bg-bg-card border-gold/55'
                : 'bg-bg-card border-border-discrete/75'
            }`}
          >
            {/* Topo: Nome do cliente à esquerda + Valor à direita */}
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[13.5px] font-bold text-text-primary leading-snug break-words min-w-0">
                {displayName}
              </h3>
              <span className="text-xs sm:text-[13px] font-extrabold font-display text-gold shrink-0">
                {apt.totalPriceDisplay}
              </span>
            </div>

            {/* Serviços agendados */}
            <p className="text-[11px] text-[#A3A3A3] mt-0.5 leading-snug break-words">
              {apt.services.map((s) => s.name).join(' • ')}
            </p>

            {/* Rodapé: Status à esquerda + WhatsApp (ícone), Concluir e menu de três pontos à direita */}
            <div className="flex items-center justify-between gap-2 mt-2">
              <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                <span
                  className={`text-[9.5px] px-1.5 py-0.5 rounded-md font-semibold border leading-none ${
                    isCompleted
                      ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/25'
                      : isCancelled
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                      : 'bg-amber-500/10 text-amber-300/90 border-amber-500/25'
                  }`}
                >
                  {isCompleted
                    ? 'Atendido'
                    : isCancelled
                    ? apt.cancelledBy === 'client'
                      ? 'Cancelado pelo cliente'
                      : 'Cancelado'
                    : 'Pendente'}
                </span>
                {renderFinancialBadge(apt)}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {needsPixConfirm && (
                  <button
                    type="button"
                    onClick={() => handleConfirmPaymentReceipt(apt)}
                    className="px-1.5 py-1 rounded-lg text-[10px] font-bold bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold active:scale-95 transition-all"
                    title="Confirmar PIX"
                  >
                    PIX
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openWhatsApp(apt.clientPhone, displayName, apt.time)}
                  className="p-1.5 rounded-lg bg-[#25D366]/10 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-[#25D366] active:scale-95 transition-all"
                  title="WhatsApp"
                  aria-label="WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </button>

                {isConfirmed && (
                  <button
                    type="button"
                    onClick={() => handleUpdateStatus(apt.id, 'completed')}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 flex items-center gap-1 active:scale-95 transition-all"
                  >
                    <CheckCircle className="w-3 h-3 shrink-0" />
                    <span>Concluir</span>
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveActionsAptId(isMenuOpen ? null : apt.id);
                    }}
                    className="p-1.5 rounded-lg bg-bg-secondary/60 hover:bg-neutral-800 border border-border-discrete/70 text-neutral-400 hover:text-white active:scale-95 transition-colors"
                    title="Mais ações"
                    aria-label="Mais ações"
                  >
                    <MoreVertical className="w-3.5 h-3.5" />
                  </button>

                  {isMenuOpen && (
                    <div
                      className="absolute right-0 bottom-full mb-1.5 w-44 rounded-xl bg-[#161616] border border-border-discrete shadow-2xl p-1.5 z-30 space-y-0.5 text-xs animate-fadeIn"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {needsPixConfirm && (
                        <button
                          type="button"
                          onClick={() => {
                            handleConfirmPaymentReceipt(apt);
                            setActiveActionsAptId(null);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-gold hover:bg-gold/10 flex items-center gap-2 font-semibold"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>Confirmar recebimento</span>
                        </button>
                      )}

                      {isCancelled && apt.refundRequired && !apt.refundCheckedAt && (
                        <button
                          type="button"
                          onClick={() => {
                            handleMarkRefundChecked(apt);
                            setActiveActionsAptId(null);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-amber-300 hover:bg-amber-500/10 flex items-center gap-2 font-semibold"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>Reembolso verificado</span>
                        </button>
                      )}

                      {isConfirmed && (
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateStatus(apt.id, 'cancelled');
                            setActiveActionsAptId(null);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-rose-400 hover:bg-rose-500/10 flex items-center gap-2"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancelar</span>
                        </button>
                      )}

                      {!isConfirmed && (
                        <button
                          type="button"
                          onClick={() => {
                            handleUpdateStatus(apt.id, 'confirmed');
                            setActiveActionsAptId(null);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-lg text-amber-400 hover:bg-amber-500/10 flex items-center gap-2"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Reativar</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDetailApt(apt);
                          setActiveActionsAptId(null);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg text-neutral-200 hover:bg-neutral-800 flex items-center gap-2"
                      >
                        <Info className="w-3.5 h-3.5 text-gold" />
                        <span>Ver detalhes</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleDelete(apt.id);
                          setActiveActionsAptId(null);
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg text-neutral-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 border-t border-border-discrete/50 mt-0.5 pt-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-3xl mx-auto flex-1 flex flex-col animate-fadeIn">
      <div className="space-y-2.5">
      {/* ================= 1. CABEÇALHO COMPACTO + HISTÓRICO DISCRETO + ÍCONES ================= */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg sm:text-xl font-bold font-display text-text-primary leading-tight">
              Minha agenda
            </h2>
            {/* Acesso discreto ao histórico próximo ao título */}
            <button
              type="button"
              onClick={() => {
                setIsHistoryView((prev) => !prev);
                setIsFiltersOpen(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold transition-all active:scale-95 ${
                isHistoryView
                  ? 'bg-gold/15 text-gold border border-gold/40'
                  : 'text-neutral-400 hover:text-gold bg-bg-card/80 border border-border-discrete/70'
              }`}
              title={isHistoryView ? 'Voltar para os próximos atendimentos' : 'Ver histórico de atendimentos'}
            >
              <History className="w-3 h-3" />
              <span>{isHistoryView ? 'Voltar' : `Histórico (${historyScopeAppointments.length})`}</span>
            </button>
          </div>
          {headerSubtitle && (
            <p className="text-[11px] text-[#A3A3A3] mt-0.5 truncate">{headerSubtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Ícone de calendário para filtrar por data quando necessário */}
          <button
            type="button"
            onClick={() => setIsMonthModalOpen(true)}
            className={`p-2 rounded-xl border transition-all active:scale-95 relative ${
              selectedDateFilter
                ? 'bg-gold text-black border-gold'
                : 'bg-bg-card text-neutral-300 border-border-discrete/80 hover:border-gold/40'
            }`}
            title="Filtrar por data"
            aria-label="Filtrar por data"
          >
            <CalendarIcon className="w-4 h-4" />
            {selectedDateFilter && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-gold border border-black" />
            )}
          </button>

          {/* Ícone de busca por cliente */}
          <button
            type="button"
            onClick={() => setIsSearchOpen((v) => !v)}
            className={`p-2 rounded-xl border transition-all active:scale-95 ${
              isSearchOpen || searchQuery
                ? 'bg-gold text-black border-gold'
                : 'bg-bg-card text-neutral-300 border-border-discrete/80 hover:border-gold/40'
            }`}
            title="Buscar cliente"
            aria-label="Buscar cliente"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* Botão de filtros (Todos, Pendentes, Atendidos, Cancelados) */}
          <button
            type="button"
            onClick={() => setIsFiltersOpen((v) => !v)}
            className={`p-2 rounded-xl border transition-all active:scale-95 relative ${
              isFiltersOpen || hasNonDefaultFilter
                ? 'bg-gold text-black border-gold'
                : 'bg-bg-card text-neutral-300 border-border-discrete/80 hover:border-gold/40'
            }`}
            title="Filtrar atendimentos"
            aria-label="Filtrar atendimentos"
          >
            <SlidersHorizontal className="w-4 h-4" />
            {hasNonDefaultFilter && !isFiltersOpen && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-gold border border-black" />
            )}
          </button>
        </div>
      </div>

      {/* ================= PAINÉIS EXPANSÍVEIS DO CABEÇALHO (BUSCA E FILTROS) ================= */}
      {isSearchOpen && (
        <div className="relative animate-fadeIn">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            autoFocus
            placeholder="Buscar por nome do cliente ou WhatsApp..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-bg-card border border-border-discrete rounded-xl pl-10 pr-9 py-2 text-xs text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white"
              aria-label="Limpar busca"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {isFiltersOpen && (
        <div className="p-2.5 rounded-2xl bg-bg-card border border-border-discrete space-y-2 animate-fadeIn">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-neutral-400">
              Filtrar por status
            </span>
            {(hasNonDefaultFilter || selectedDateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setSelectedDateFilter(null);
                  setIsHistoryView(false);
                }}
                className="text-[11px] font-semibold text-gold hover:underline"
              >
                Limpar filtros
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: 'all', label: 'Todos', count: filterBuckets.all.length },
                { id: 'confirmed', label: 'Pendentes', count: filterBuckets.confirmed.length },
                { id: 'completed', label: 'Atendidos', count: filterBuckets.completed.length },
                { id: 'cancelled', label: 'Cancelados', count: filterBuckets.cancelled.length },
              ] as Array<{ id: AgendaStatusFilter; label: string; count: number }>
            ).map((opt) => {
              const isActive = !isHistoryView && statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setIsHistoryView(false);
                    setStatusFilter(opt.id);
                    setIsFiltersOpen(false);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-1.5 transition-all active:scale-95 ${
                    isActive
                      ? 'bg-gold text-black font-bold'
                      : 'bg-bg-secondary/80 text-neutral-300 border border-border-discrete hover:border-gold/40'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                      isActive ? 'bg-black/15 text-black font-bold' : 'bg-bg-card text-neutral-400'
                    }`}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= 2. BOTÃO NOVO AGENDAMENTO ================= */}
      <button
        type="button"
        onClick={() => setIsNewModalOpen(true)}
        className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-1.5"
      >
        <Plus className="w-4 h-4 stroke-[2.5]" />
        <span>Novo agendamento</span>
      </button>

      {/* ================= 3. CHIPS DE FILTROS ATIVOS (EXIBIDOS SOMENTE QUANDO FILTRADO) ================= */}
      {(selectedDateFilter || (!isHistoryView && hasNonDefaultFilter)) && (
        <div className="flex items-center gap-1.5 flex-wrap px-0.5">
          {selectedDateFilter && (
            <button
              type="button"
              onClick={() => setSelectedDateFilter(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-gold/15 text-gold border border-gold/35 hover:bg-gold/25 transition-colors"
            >
              <CalendarIcon className="w-3 h-3" />
              <span>{formatShortDayMonth(selectedDateFilter)}</span>
              <X className="w-3 h-3" />
            </button>
          )}

          {!isHistoryView && hasNonDefaultFilter && (
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-bg-card text-neutral-200 border border-border-discrete hover:border-gold/40 transition-colors"
            >
              <span>{statusLabels[statusFilter]}</span>
              <X className="w-3 h-3 text-neutral-400" />
            </button>
          )}
        </div>
      )}

      {/* ================= 4. LISTA CRONOLÓGICA AGRUPADA POR DATA ================= */}
      {groupedAppointments.length === 0 ? (
        <div className="py-10 px-6 text-center bg-bg-card border border-border-discrete/80 rounded-2xl space-y-2 animate-fadeIn">
          <div className="w-10 h-10 rounded-2xl bg-bg-secondary border border-border-discrete flex items-center justify-center text-gold/80 mx-auto">
            {searchQuery.trim() ? (
              <Search className="w-4 h-4" />
            ) : (
              <CalendarIcon className="w-4 h-4" />
            )}
          </div>

          <p className="text-sm font-semibold text-text-primary">
            {searchQuery.trim()
              ? 'Nenhum cliente encontrado'
              : selectedDateFilter
              ? `Nenhum atendimento em ${formatShortDayMonth(selectedDateFilter)}`
              : isHistoryView
              ? 'Nenhum atendimento no histórico'
              : statusFilter === 'cancelled'
              ? 'Nenhum atendimento cancelado'
              : statusFilter === 'completed'
              ? 'Nenhum atendimento concluído'
              : 'Nenhum atendimento próximo'}
          </p>

          {(searchQuery.trim() || selectedDateFilter || hasNonDefaultFilter || isHistoryView) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedDateFilter(null);
                setStatusFilter('all');
                setIsHistoryView(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-gold bg-gold/10 hover:bg-gold/20 border border-gold/30 transition-all active:scale-95 mt-1"
            >
              <span>Ver próximos atendimentos</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {groupedAppointments.map((group) => (
            <div key={group.dateKey} className="space-y-2">
              {/* Cabeçalho simplificado do grupo de data */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <h3 className="text-xs sm:text-[13px] font-bold text-text-primary tracking-tight">
                  {group.title}
                </h3>
                <span className="text-[11px] font-medium text-neutral-500 shrink-0">
                  {group.items.length === 1
                    ? '1 atendimento'
                    : `${group.items.length} atendimentos`}
                </span>
              </div>

              {/* Linha do tempo vertical dos atendimentos daquele dia */}
              <div>
                {group.items.map((apt, idx) =>
                  renderAppointmentCard(apt, idx === group.items.length - 1)
                )}
              </div>
            </div>
          ))}

          {/* Carregar mais registros conforme necessário */}
          {filteredAppointments.length > displayedAppointments.length && (
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-bg-card hover:bg-bg-secondary border border-border-discrete hover:border-gold/50 text-gold transition-all active:scale-[0.99] flex items-center justify-center gap-2"
            >
              <span>
                Carregar mais ({displayedAppointments.length} de {filteredAppointments.length})
              </span>
            </button>
          )}
        </div>
      )}

      </div>

      {/* ================= 5. CARD DE INDICADORES (A ATENDER + ATENDIDOS HOJE + RECEBIDO HOJE) ================= */}
      <div className="mt-auto pt-4">
        <div className="bg-bg-card border border-border-discrete/80 rounded-2xl overflow-hidden">
          <div className="grid grid-cols-2 divide-x divide-border-discrete/50 py-2 text-center">
            <button
              type="button"
              onClick={() => {
                setIsHistoryView(false);
                setStatusFilter(statusFilter === 'confirmed' ? 'all' : 'confirmed');
              }}
              className="px-3 transition-opacity hover:opacity-90 active:scale-[0.98]"
            >
              <span className="text-[10px] uppercase tracking-wider font-semibold text-gold/90 block leading-none">
                A atender
              </span>
              <span className="text-lg font-extrabold font-display text-gold mt-1 block leading-none">
                {summaryMetrics.toAttend}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsHistoryView(false);
                setStatusFilter(statusFilter === 'completed' ? 'all' : 'completed');
              }}
              className="px-3 transition-opacity hover:opacity-90 active:scale-[0.98]"
            >
              <span className="text-[10px] uppercase tracking-wider font-semibold text-emerald-400/90 block leading-none">
                Atendidos hoje
              </span>
              <span className="text-lg font-extrabold font-display text-emerald-400 mt-1 block leading-none">
                {summaryMetrics.completedToday}
              </span>
            </button>
          </div>

          {/* Rodapé financeiro enxuto: somente valor recebido */}
          <div className="px-3.5 py-1.5 bg-bg-secondary/35 border-t border-border-discrete/50 flex items-center justify-between text-[11px]">
            <span className="text-neutral-400">
              Recebido {summaryMetrics.receivedPeriodLabel === 'hoje' ? 'hoje' : `(${summaryMetrics.receivedPeriodLabel})`}
            </span>
            <span className="font-bold text-emerald-400 font-display text-xs">
              {formatCurrency(summaryMetrics.receivedRevenue)}
            </span>
          </div>
        </div>
      </div>

      {/* ================= MODAIS PRESERVADOS ================= */}

      {/* Modal Calendário Mensal para filtrar por data */}
      <MonthlyCalendarModal
        isOpen={isMonthModalOpen}
        onClose={() => setIsMonthModalOpen(false)}
        selectedDate={selectedDateFilter}
        todayKey={todayKey}
        appointmentDatesSet={appointmentDatesSet}
        onSelectDate={(dateKey) => setSelectedDateFilter(dateKey)}
        onClearDate={() => setSelectedDateFilter(null)}
      />

      {/* Modal Novo Agendamento */}
      <AdminNewAppointmentModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        onCreated={refreshAppointments}
        currentBarberId={currentUser.barberId}
        initialDateKey={selectedDateFilter || todayKey}
      />

      {/* Modal Concluir Atendimento + Forma de Pagamento */}
      {completingApt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="bg-bg-card border border-border-discrete rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border-discrete">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-gold/10 text-gold border border-gold/20">
                  <DollarSign className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">Concluir Atendimento</h3>
                  <span className="text-[11px] text-[#A3A3A3]">
                    Registro financeiro do atendimento
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCompletingApt(null)}
                className="text-neutral-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-bg-secondary border border-border-discrete space-y-1.5 text-xs">
              <div className="flex justify-between items-start gap-2">
                <span className="text-neutral-400 shrink-0">Cliente:</span>
                <span className="text-white font-semibold text-right break-words">
                  {formatClientDisplayName(completingApt.clientName)}
                </span>
              </div>
              <div className="flex justify-between items-start gap-2">
                <span className="text-neutral-400 shrink-0">Serviços:</span>
                <span className="text-neutral-300 text-right break-words">
                  {completingApt.services.map((s) => s.name).join(', ')}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1.5 border-t border-border-discrete/60">
                <span className="text-neutral-400 font-semibold">Valor Total:</span>
                <span className="text-sm font-bold text-gold font-display">
                  {completingApt.totalPriceDisplay}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-300 font-semibold mb-2">
                Forma de Pagamento:
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { id: 'pix', label: 'PIX', icon: QrCode },
                  { id: 'dinheiro', label: 'Dinheiro', icon: Banknote },
                  { id: 'credito', label: 'Cartão Crédito', icon: CreditCard },
                  { id: 'debito', label: 'Cartão Débito', icon: CreditCard },
                  { id: 'pendente', label: 'Pendente', icon: Clock },
                ].map((item) => {
                  const Icon = item.icon;
                  const isSelected = selectedPaymentMethod === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedPaymentMethod(item.id as PaymentMethod)}
                      className={`p-2.5 rounded-xl border flex items-center gap-2 transition-all text-left ${
                        isSelected
                          ? 'bg-gold text-black border-gold font-bold shadow-gold-sm'
                          : 'bg-bg-secondary text-neutral-300 border-border-discrete hover:border-gold/40'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-discrete">
              <button
                type="button"
                onClick={() => setCompletingApt(null)}
                className="px-3.5 py-2 rounded-xl text-xs text-neutral-400 hover:text-white bg-bg-secondary hover:bg-neutral-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmCompletionWithPayment}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black flex items-center gap-1.5 transition-all shadow-sm"
              >
                <CheckCircle className="w-3.5 h-3.5" />
                <span>Confirmar & Concluir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Detalhes Completos do Atendimento */}
      {selectedDetailApt && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setSelectedDetailApt(null)}
        >
          <div
            className="bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full sm:hidden" />

            <div className="flex items-center justify-between pb-3 border-b border-border-discrete">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-gold/10 text-gold border border-gold/20">
                  <User className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">Detalhes do Atendimento</h3>
                  <span className="text-[11px] text-gold-light">
                    {selectedDetailApt.dateDisplay} às {selectedDetailApt.time}h
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetailApt(null)}
                className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-bg-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="p-3 rounded-xl bg-bg-secondary/70 border border-border-discrete space-y-2">
                <div className="flex justify-between items-start gap-2">
                  <span className="text-neutral-400 shrink-0">Cliente:</span>
                  <span className="font-bold text-white text-sm text-right break-words">
                    {formatClientDisplayName(selectedDetailApt.clientName)}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-neutral-400 shrink-0">WhatsApp:</span>
                  <button
                    type="button"
                    onClick={() =>
                      openWhatsApp(
                        selectedDetailApt.clientPhone,
                        selectedDetailApt.clientName,
                        selectedDetailApt.time
                      )
                    }
                    className="font-semibold text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{selectedDetailApt.clientPhone}</span>
                  </button>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-neutral-400">Duração:</span>
                  <span className="font-semibold text-neutral-300 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-gold" />
                    <span>{selectedDetailApt.totalDurationMinutes} minutos</span>
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-neutral-400">Status:</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase ${
                      selectedDetailApt.status === 'confirmed'
                        ? 'bg-amber-400/10 text-amber-400 border border-amber-400/30'
                        : selectedDetailApt.status === 'completed'
                        ? 'bg-emerald-400/10 text-emerald-400 border border-emerald-400/30'
                        : 'bg-rose-400/10 text-rose-400 border border-rose-400/30'
                    }`}
                  >
                    {selectedDetailApt.status === 'confirmed'
                      ? 'Pendente'
                      : selectedDetailApt.status === 'completed'
                      ? 'Atendido'
                      : selectedDetailApt.cancelledBy === 'client'
                      ? 'Cancelado pelo cliente'
                      : 'Cancelado'}
                  </span>
                </div>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-neutral-400">Pagamento:</span>
                  {renderFinancialBadge(selectedDetailApt, true)}
                </div>
              </div>

              {selectedDetailApt.status !== 'cancelled' &&
                (appointmentService.getEffectivePaymentStatus(selectedDetailApt) ===
                  'awaiting_verification' ||
                  appointmentService.getEffectivePaymentStatus(selectedDetailApt) ===
                    'awaiting_payment') && (
                  <button
                    type="button"
                    onClick={() => handleConfirmPaymentReceipt(selectedDetailApt)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-gold hover:bg-gold-light text-black flex items-center justify-center gap-1.5 shadow-gold-sm active:scale-95 transition-all"
                  >
                    <DollarSign className="w-4 h-4" />
                    <span>Confirmar recebimento do PIX</span>
                  </button>
                )}

              {selectedDetailApt.status === 'cancelled' &&
                selectedDetailApt.refundRequired &&
                !selectedDetailApt.refundCheckedAt && (
                  <button
                    type="button"
                    onClick={() => handleMarkRefundChecked(selectedDetailApt)}
                    className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  >
                    <AlertCircle className="w-4 h-4" />
                    <span>Marcar reembolso como verificado</span>
                  </button>
                )}

              <div>
                <span className="text-[11px] font-semibold text-neutral-400 block mb-1">
                  Serviços Selecionados:
                </span>
                <div className="space-y-1">
                  {selectedDetailApt.services.map((s) => (
                    <div
                      key={s.id}
                      className="p-2 rounded-lg bg-bg-secondary flex justify-between items-center gap-2 text-[11px]"
                    >
                      <span className="text-neutral-200 break-words">
                        {s.name} ({s.durationMinutes} min)
                      </span>
                      <span className="text-gold font-bold shrink-0">{s.priceDisplay}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-gold/10 border border-gold/30 flex justify-between items-center">
                <span className="font-bold text-xs text-text-primary">Valor Total:</span>
                <span className="font-extrabold text-base text-gold font-display">
                  {selectedDetailApt.totalPriceDisplay}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-border-discrete">
              <button
                type="button"
                onClick={() => {
                  openWhatsApp(
                    selectedDetailApt.clientPhone,
                    selectedDetailApt.clientName,
                    selectedDetailApt.time
                  );
                  setSelectedDetailApt(null);
                }}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-[#25D366] text-black flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-sm"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </button>

              {selectedDetailApt.status === 'confirmed' && (
                <button
                  type="button"
                  onClick={() => {
                    const aptToComplete = selectedDetailApt;
                    setSelectedDetailApt(null);
                    handleUpdateStatus(aptToComplete.id, 'completed');
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-500 text-black flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-sm"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  <span>Concluir</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

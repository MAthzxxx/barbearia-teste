import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  User,
  Calendar,
  Clock,
  History,
  Settings,
  LogOut,
  Plus,
  Scissors,
  Check,
  AlertTriangle,
  ShieldCheck,
  KeyRound,
  Trash2,
  XCircle,
  CheckCircle2,
  ChevronRight,
  ArrowLeft,
} from 'lucide-react';
import { BarbershopConfig } from '../data/barbershopData';
import { appointmentService, Appointment, PAYMENT_STATUS_LABELS } from '../services/appointmentService';
import { clientAreaService, ClientSavedProfile } from '../services/clientAreaService';
import { cancellationPolicyService } from '../services/cancellationPolicyService';
import { whatsappService } from '../services/whatsappService';

export type ClientAreaSection = 'overview' | 'all' | 'upcoming' | 'history' | 'profile';

interface ClientAreaModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
  initialSection?: ClientAreaSection;
  onOpenBooking: () => void;
}

export const ClientAreaModal: React.FC<ClientAreaModalProps> = ({
  isOpen,
  onClose,
  config,
  initialSection = 'overview',
  onOpenBooking,
}) => {
  const [section, setSection] = useState<ClientAreaSection>(initialSection);
  const [profile, setProfile] = useState<ClientSavedProfile | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [tokenWallet, setTokenWallet] = useState<Record<string, string>>({});

  // Edição de dados pessoais
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editFeedback, setEditFeedback] = useState<string | null>(null);

  // Desbloqueio seguro via token individual da reserva
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [tokenSuccess, setTokenSuccess] = useState<string | null>(null);

  // Modal de confirmação de cancelamento
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Confirmação discreta de saída
  const [confirmLogout, setConfirmLogout] = useState(false);

  const loadClientState = () => {
    const saved = clientAreaService.getSavedProfile();
    const wallet = clientAreaService.getBookingTokens();
    const cachedAuthorized = appointmentService.getAuthorizedByTokens(wallet);

    setProfile(saved);
    setTokenWallet(wallet);
    setAppointments(cachedAuthorized);
    setEditName(saved?.name || '');
    setEditPhone(saved?.phone ? clientAreaService.formatPhoneMask(saved.phone) : '');

    if (Object.keys(wallet).length > 0) {
      void appointmentService.fetchAuthorizedByTokens(wallet).then((fresh) => {
        setAppointments(fresh);
      });
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSection(initialSection);
      setCancelTarget(null);
      setConfirmLogout(false);
      setActionBanner(null);
      setEditFeedback(null);
      setTokenError(null);
      setTokenSuccess(null);
      loadClientState();
    }
  }, [isOpen, initialSection]);

  // Mantém sincronizado em tempo real caso o barbeiro altere status ou política
  useEffect(() => {
    if (!isOpen) return;
    const handleSync = () => loadClientState();
    window.addEventListener('barberstudio_appointments_updated', handleSync);
    window.addEventListener('barberstudio_cancellation_policy_updated', handleSync);
    window.addEventListener('barberstudio_client_profile_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('barberstudio_appointments_updated', handleSync);
      window.removeEventListener('barberstudio_cancellation_policy_updated', handleSync);
      window.removeEventListener('barberstudio_client_profile_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [isOpen]);

  const nowMs = Date.now();

  const upcomingAppointments = useMemo(() => {
    return appointments
      .filter(
        (apt) =>
          apt.status === 'confirmed' &&
          cancellationPolicyService.isUpcomingAppointment(apt.dateKey, apt.time, nowMs)
      )
      .sort(
        (a, b) =>
          cancellationPolicyService.getAppointmentStartTimestamp(a.dateKey, a.time) -
          cancellationPolicyService.getAppointmentStartTimestamp(b.dateKey, b.time)
      );
  }, [appointments, nowMs]);

  const historyAppointments = useMemo(() => {
    return appointments
      .filter(
        (apt) =>
          apt.status !== 'confirmed' ||
          !cancellationPolicyService.isUpcomingAppointment(apt.dateKey, apt.time, nowMs)
      )
      .sort(
        (a, b) =>
          cancellationPolicyService.getAppointmentStartTimestamp(b.dateKey, b.time) -
          cancellationPolicyService.getAppointmentStartTimestamp(a.dateKey, a.time)
      );
  }, [appointments, nowMs]);

  const allSortedAppointments = useMemo(() => {
    return [...appointments].sort(
      (a, b) =>
        cancellationPolicyService.getAppointmentStartTimestamp(b.dateKey, b.time) -
        cancellationPolicyService.getAppointmentStartTimestamp(a.dateKey, a.time)
    );
  }, [appointments]);

  if (!isOpen) return null;

  const firstName = profile?.name?.trim().split(/\s+/)[0] || '';
  const greetingName = firstName ? `Olá, ${firstName}!` : 'Olá, cliente!';

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = editPhone.replace(/\D/g, '');
    if (editName.trim().length < 3 || cleanPhone.length < 10) {
      setEditFeedback('Informe seu nome completo e um WhatsApp válido com DDD.');
      return;
    }
    const updated = clientAreaService.saveProfile(editName, editPhone, true);
    setProfile(updated);
    setEditFeedback('Dados salvos neste dispositivo com sucesso.');
    setTimeout(() => setEditFeedback(null), 3000);
  };

  const handleRemoveSavedData = () => {
    clientAreaService.clearProfile();
    setProfile(null);
    setEditName('');
    setEditPhone('');
    setEditFeedback('Seus dados pessoais foram removidos deste dispositivo.');
    setTimeout(() => setEditFeedback(null), 3000);
  };

  const handleUnlockByToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setTokenError(null);
    setTokenSuccess(null);

    const trimmed = tokenInput.trim().toUpperCase();
    if (trimmed.length < 8) {
      setTokenError('Informe um token individual válido (ex: RSV-XXXX-XXXX-XXXX).');
      return;
    }

    const found = await appointmentService.findByManagementToken(trimmed);
    if (!found || !found.managementToken) {
      setTokenError('Nenhuma reserva encontrada para o token informado.');
      return;
    }

    clientAreaService.saveBookingToken(found.id, found.managementToken);
    setTokenInput('');
    setTokenSuccess('Reserva vinculada com sucesso neste dispositivo.');
    loadClientState();
    setTimeout(() => setTokenSuccess(null), 3000);
  };

  const handleConfirmCancellation = async () => {
    if (!cancelTarget || isCancelling) return;

    setIsCancelling(true);
    setActionBanner(null);

    try {
      const token = tokenWallet[cancelTarget.id] || clientAreaService.getTokenForAppointment(cancelTarget.id) || '';
      const result = await appointmentService.cancelByClient(cancelTarget.id, token);

      if (!result.success || !result.appointment) {
        setActionBanner({
          type: 'error',
          text: result.error || 'Não foi possível cancelar este agendamento.',
        });
        setCancelTarget(null);
        loadClientState();
        return;
      }

      // Dispara notificação automática de cancelamento pelo WhatsApp (se ativo no barbeiro)
      whatsappService.sendAppointmentCancellation(result.appointment, config.name);

      setCancelTarget(null);
      loadClientState();
      setActionBanner({
        type: 'success',
        text: 'Agendamento cancelado com sucesso. O horário foi liberado e o registro mantido no histórico.',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSignOut = () => {
    clientAreaService.signOutDevice();
    setConfirmLogout(false);
    setCancelTarget(null);
    setActionBanner(null);
    loadClientState();
    setSection('overview');
  };

  const handleStartNewBooking = () => {
    onClose();
    onOpenBooking();
  };

  const renderStatusBadge = (status: Appointment['status']) => {
    if (status === 'confirmed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/10 text-amber-300 border border-amber-400/30">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
          Confirmado
        </span>
      );
    }
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          Concluído
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-300 border border-rose-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
        Cancelado
      </span>
    );
  };

  const renderAppointmentCard = (apt: Appointment) => {
    const eligibility = cancellationPolicyService.evaluateEligibility(apt);
    const isFutureConfirmed =
      apt.status === 'confirmed' && cancellationPolicyService.isUpcomingAppointment(apt.dateKey, apt.time);
    const payStatus = appointmentService.getEffectivePaymentStatus(apt);

    return (
      <div
        key={apt.id}
        className={`p-3.5 rounded-xl border transition-all text-xs space-y-2.5 ${
          apt.status === 'confirmed'
            ? 'bg-bg-secondary/70 border-border-discrete hover:border-gold/35'
            : apt.status === 'completed'
            ? 'bg-bg-secondary/40 border-emerald-900/35'
            : 'bg-neutral-900/40 border-neutral-800/80 opacity-75'
        }`}
      >
        {/* Cabeçalho do Card: Data, Horário e Status */}
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-discrete/50 flex-wrap">
          <div className="flex items-center gap-1.5 text-gold font-semibold">
            <Calendar className="w-3.5 h-3.5 shrink-0" />
            <span>{apt.dateDisplay}</span>
            <span className="text-neutral-600">•</span>
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{apt.time}h</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {renderStatusBadge(apt.status)}
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-semibold border ${
                payStatus === 'paid'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : payStatus === 'awaiting_verification'
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : payStatus === 'awaiting_payment'
                  ? 'bg-gold/10 text-gold-light border-gold/35'
                  : 'bg-bg-card text-neutral-400 border-border-discrete'
              }`}
            >
              {PAYMENT_STATUS_LABELS[payStatus]}
            </span>
          </div>
        </div>

        {apt.status === 'cancelled' && apt.refundRequired && (
          <div className="flex items-center gap-1.5 text-[10.5px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
            <span>
              {apt.refundCheckedAt
                ? 'Reembolso sinalizado como verificado pelo profissional.'
                : 'Reserva paga cancelada — verifique o reembolso com o profissional.'}
            </span>
          </div>
        )}

        {/* Detalhes: Serviço, Profissional e Valor */}
        <div className="space-y-1.5 text-[11.5px]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1.5 min-w-0">
              <Scissors className="w-3.5 h-3.5 text-gold shrink-0 mt-0.5" />
              <span className="text-text-primary font-semibold leading-snug">
                {apt.services.map((s) => s.name).join(' + ')}
              </span>
            </div>
            <span className="text-gold font-bold font-display text-sm shrink-0">
              {apt.totalPriceDisplay}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[#A3A3A3]">
            <span className="flex items-center gap-1.5 truncate">
              <User className="w-3 h-3 text-gold/80 shrink-0" />
              <span className="truncate">Profissional: <strong className="text-neutral-200 font-medium">{apt.barberName}</strong></span>
            </span>
          </div>
        </div>

        {/* Ação de cancelamento em atendimentos futuros */}
        {isFutureConfirmed && (
          <div className="pt-2 border-t border-border-discrete/40">
            {eligibility.eligible ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-neutral-500">
                  Política: {eligibility.policyLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setCancelTarget(apt)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 transition-colors active:scale-95 shrink-0"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Cancelar agendamento</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[10.5px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>{eligibility.reason}</span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderTokenUnlockBox = () => (
    <form
      onSubmit={handleUnlockByToken}
      className="p-3 rounded-xl bg-bg-secondary/50 border border-border-discrete/80 space-y-2"
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
        <KeyRound className="w-3.5 h-3.5 text-gold shrink-0" />
        <span>Consultar reserva por token individual</span>
      </div>
      <p className="text-[10.5px] text-[#A3A3A3] leading-relaxed">
        Por segurança, o acesso a reservas exige o token individual gerado no agendamento (nunca apenas o telefone).
      </p>
      <div className="flex items-center gap-2">
        <input
          type="text"
          placeholder="Ex: RSV-A1B2-C3D4-E5F6"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
          className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-bg-card border border-border-discrete text-xs font-mono text-text-primary placeholder:text-neutral-600 focus:border-gold focus:outline-none"
        />
        <button
          type="submit"
          className="px-3 py-1.5 rounded-lg bg-gold hover:bg-gold-light text-black font-bold text-[11px] transition-colors shrink-0"
        >
          Acessar
        </button>
      </div>
      {tokenError && <p className="text-[10.5px] text-rose-400">{tokenError}</p>}
      {tokenSuccess && <p className="text-[10.5px] text-emerald-400">{tokenSuccess}</p>}
    </form>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Container Principal da Área do Cliente */}
      <div className="relative w-full sm:max-w-lg bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl shadow-2xl z-10 flex flex-col max-h-[90dvh] sm:max-h-[88vh] overflow-hidden">
        {/* Top Gold Accent */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent z-20" />

        {/* Cabeçalho */}
        <div className="px-5 pt-3.5 pb-3 border-b border-border-discrete/60 shrink-0 bg-bg-card">
          <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full mb-2.5 sm:hidden" />

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {section !== 'overview' ? (
                <button
                  type="button"
                  onClick={() => setSection('overview')}
                  className="p-1.5 rounded-xl bg-bg-secondary hover:bg-neutral-800 border border-border-discrete text-neutral-300 hover:text-gold transition-colors shrink-0"
                  aria-label="Voltar ao menu da Área do Cliente"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <div className="w-9 h-9 rounded-full bg-gold/15 border border-gold/40 flex items-center justify-center text-gold shrink-0">
                  <User className="w-4 h-4" />
                </div>
              )}

              <div className="min-w-0">
                <h3 className="text-base font-bold text-text-primary font-display truncate">
                  {section === 'overview'
                    ? greetingName
                    : section === 'upcoming'
                    ? 'Próximos atendimentos'
                    : section === 'all'
                    ? 'Meus agendamentos'
                    : section === 'history'
                    ? 'Histórico de atendimentos'
                    : 'Editar meus dados'}
                </h3>
                <p className="text-[11px] text-[#A3A3A3] truncate">
                  {section === 'overview'
                    ? profile?.phone
                      ? `Área do Cliente • ${clientAreaService.formatPhoneMask(profile.phone)}`
                      : `Área do Cliente • ${config.name}`
                    : greetingName}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors shrink-0"
              aria-label="Fechar Área do Cliente"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Corpo com Scroll */}
        <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-5 space-y-4 min-h-0">
          {/* Alerta de feedback de ação */}
          {actionBanner && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                actionBanner.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              {actionBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              )}
              <span className="flex-1 leading-relaxed">{actionBanner.text}</span>
            </div>
          )}

          {/* ================= VISÃO GERAL (MENU DA ÁREA DO CLIENTE) ================= */}
          {section === 'overview' && (
            <div className="space-y-4">
              {/* CTA Destaque: Novo Agendamento */}
              <button
                type="button"
                onClick={handleStartNewBooking}
                className="w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm text-black bg-gradient-to-r from-gold via-gold-light to-gold shadow-gold-sm hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Novo agendamento</span>
              </button>

              {/* Resumo Rápido do Próximo Atendimento (se houver) */}
              {upcomingAppointments.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-gold">
                      Próximo atendimento
                    </span>
                    <button
                      type="button"
                      onClick={() => setSection('upcoming')}
                      className="text-[11px] text-neutral-400 hover:text-gold transition-colors"
                    >
                      Ver todos ({upcomingAppointments.length})
                    </button>
                  </div>
                  {renderAppointmentCard(upcomingAppointments[0])}
                </div>
              )}

              {/* Lista de Ações da Área do Cliente */}
              <div className="rounded-2xl bg-bg-secondary/50 border border-border-discrete divide-y divide-border-discrete/50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSection('all')}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-bg-secondary transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-gold/10 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-semibold text-text-primary block">
                        Meus agendamentos
                      </span>
                      <span className="text-[10.5px] text-[#A3A3A3]">
                        Todas as suas reservas autorizadas ({allSortedAppointments.length})
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('upcoming')}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-bg-secondary transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400 shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-semibold text-text-primary block">
                        Próximos atendimentos
                      </span>
                      <span className="text-[10.5px] text-[#A3A3A3]">
                        {upcomingAppointments.length === 1
                          ? '1 atendimento agendado'
                          : `${upcomingAppointments.length} atendimentos agendados`}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('history')}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-bg-secondary transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-neutral-800 border border-border-discrete flex items-center justify-center text-neutral-300 shrink-0">
                      <History className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-semibold text-text-primary block">
                        Histórico de atendimentos
                      </span>
                      <span className="text-[10.5px] text-[#A3A3A3]">
                        Concluídos, cancelados e anteriores ({historyAppointments.length})
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSection('profile')}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-bg-secondary transition-colors text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-gold/10 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                      <Settings className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-semibold text-text-primary block">
                        Editar meus dados
                      </span>
                      <span className="text-[10.5px] text-[#A3A3A3]">
                        {profile ? 'Atualizar ou remover dados salvos neste dispositivo' : 'Salvar nome e WhatsApp para agilizar agendamentos'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-500 shrink-0" />
                </button>

                {/* Sair */}
                {!confirmLogout ? (
                  <button
                    type="button"
                    onClick={() => setConfirmLogout(true)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-rose-500/5 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-400 shrink-0">
                        <LogOut className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-xs sm:text-sm font-semibold text-rose-300 block">
                          Sair
                        </span>
                        <span className="text-[10.5px] text-[#A3A3A3]">
                          Remover dados e sessão deste dispositivo
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-600 shrink-0" />
                  </button>
                ) : (
                  <div className="px-4 py-3 bg-rose-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-xs text-rose-200 font-medium">
                      Deseja sair e limpar seus dados salvos neste dispositivo?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmLogout(false)}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-bg-secondary text-neutral-300 hover:text-white border border-border-discrete"
                      >
                        Voltar
                      </button>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-rose-600 hover:bg-rose-500 text-white"
                      >
                        Confirmar saída
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Acesso via token individual */}
              {renderTokenUnlockBox()}
            </div>
          )}

          {/* ================= MEUS AGENDAMENTOS / PRÓXIMOS / HISTÓRICO ================= */}
          {(section === 'all' || section === 'upcoming' || section === 'history') && (
            <div className="space-y-3">
              {/* Sub-abas rápidas */}
              <div className="grid grid-cols-3 gap-1.5 bg-bg-secondary p-1 rounded-xl border border-border-discrete">
                {[
                  { id: 'all' as const, label: `Todos (${allSortedAppointments.length})` },
                  { id: 'upcoming' as const, label: `Próximos (${upcomingAppointments.length})` },
                  { id: 'history' as const, label: `Histórico (${historyAppointments.length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSection(tab.id)}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all ${
                      section === tab.id
                        ? 'bg-gold text-black font-bold shadow-gold-sm'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {(() => {
                const list =
                  section === 'upcoming'
                    ? upcomingAppointments
                    : section === 'history'
                    ? historyAppointments
                    : allSortedAppointments;

                if (list.length === 0) {
                  return (
                    <div className="text-center py-8 px-4 space-y-3 bg-bg-secondary/40 rounded-2xl border border-border-discrete">
                      <div className="w-11 h-11 rounded-full bg-gold/10 text-gold flex items-center justify-center mx-auto border border-gold/30">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-text-primary">
                          {section === 'upcoming'
                            ? 'Nenhum próximo atendimento'
                            : section === 'history'
                            ? 'Nenhum atendimento no histórico'
                            : 'Nenhum agendamento vinculado'}
                        </p>
                        <p className="text-xs text-[#A3A3A3] mt-1 max-w-xs mx-auto leading-relaxed">
                          {section === 'history'
                            ? 'Seus atendimentos concluídos, cancelados ou anteriores aparecerão aqui.'
                            : 'Agende um horário ou informe o token individual da sua reserva abaixo.'}
                        </p>
                      </div>

                      {section !== 'history' && (
                        <button
                          type="button"
                          onClick={handleStartNewBooking}
                          className="inline-flex items-center gap-1.5 py-2 px-4 rounded-xl text-xs font-bold bg-gold hover:bg-gold-light text-black shadow-gold-sm transition-all"
                        >
                          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>Novo agendamento</span>
                        </button>
                      )}
                    </div>
                  );
                }

                return <div className="space-y-2.5">{list.map(renderAppointmentCard)}</div>;
              })()}

              {/* Acesso por token individual */}
              {renderTokenUnlockBox()}
            </div>
          )}

          {/* ================= EDITAR MEUS DADOS ================= */}
          {section === 'profile' && (
            <div className="space-y-4">
              <form onSubmit={handleSaveProfile} className="space-y-3.5">
                <div className="p-4 rounded-2xl bg-bg-secondary/50 border border-border-discrete space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                      Nome Completo
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Gabriel Santos"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-bg-card border border-border-discrete text-xs text-text-primary focus:border-gold focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-text-secondary mb-1">
                      WhatsApp
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="(11) 99999-9999"
                      value={editPhone}
                      onChange={(e) => setEditPhone(clientAreaService.formatPhoneMask(e.target.value))}
                      className="w-full px-3 py-2.5 rounded-xl bg-bg-card border border-border-discrete text-xs text-text-primary focus:border-gold focus:outline-none"
                    />
                  </div>

                  <p className="text-[10.5px] text-[#A3A3A3] leading-relaxed">
                    Esses dados são utilizados apenas para preencher automaticamente seus próximos agendamentos neste dispositivo e não funcionam como senha ou autenticação.
                  </p>
                </div>

                {editFeedback && (
                  <div className="p-2.5 rounded-xl bg-gold/10 border border-gold/30 text-xs text-gold-light flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{editFeedback}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-3 px-4 rounded-xl font-bold text-xs bg-gradient-to-r from-gold to-gold-light text-black shadow-gold-sm hover:opacity-95 active:scale-[0.99] transition-all"
                >
                  Salvar dados neste dispositivo
                </button>
              </form>

              {profile && (
                <button
                  type="button"
                  onClick={handleRemoveSavedData}
                  className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remover meus dados deste dispositivo</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Rodapé discreto */}
        <div className="px-4 sm:px-5 py-3 border-t border-border-discrete/60 bg-bg-card shrink-0 flex items-center justify-between gap-2 text-[10px] text-[#A3A3A3]">
          <span className="inline-flex items-center gap-1.5 text-neutral-400">
            <ShieldCheck className="w-3.5 h-3.5 text-gold shrink-0" />
            <span>Acesso protegido por token individual</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-text-secondary hover:text-white transition-colors font-medium"
          >
            Fechar
          </button>
        </div>
      </div>

      {/* ================= MODAL DE CONFIRMAÇÃO DE CANCELAMENTO ================= */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => !isCancelling && setCancelTarget(null)}
        >
          <div
            className="relative w-full max-w-sm bg-bg-card border border-border-discrete rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-text-primary leading-snug">
                  Tem certeza de que deseja cancelar seu agendamento?
                </h4>
                <p className="text-xs text-[#A3A3A3] mt-1">
                  O horário será liberado para outros clientes e o registro permanecerá no seu histórico.
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-bg-secondary border border-border-discrete text-xs space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Serviço:</span>
                <span className="text-text-primary font-semibold truncate">
                  {cancelTarget.services.map((s) => s.name).join(' + ')}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Profissional:</span>
                <span className="text-text-primary font-medium">{cancelTarget.barberName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-neutral-400">Data e horário:</span>
                <span className="text-gold font-semibold">
                  {cancelTarget.dateDisplay} às {cancelTarget.time}h
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancelTarget(null)}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-neutral-800 border border-border-discrete text-neutral-200 transition-colors disabled:opacity-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleConfirmCancellation}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors active:scale-95 disabled:opacity-50"
              >
                {isCancelling ? 'Cancelando...' : 'Confirmar cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

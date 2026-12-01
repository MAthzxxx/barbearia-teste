import React, { useState, useMemo, useRef } from 'react';
import { 
  X, 
  Calendar as CalendarIcon, 
  Check, 
  ArrowRight, 

  ChevronLeft,
  ChevronRight,
  Plus,
  MessageCircle,
  User,
  Scissors,
  Copy,
  ShieldCheck,
  Loader2,
  AlertCircle,
  QrCode,
  Store,
  CheckCircle2
} from 'lucide-react';
import { BarbershopConfig, ServiceItem, TeamMember } from '../data/barbershopData';
import { appointmentService, Appointment, PaymentStatus, PAYMENT_STATUS_LABELS } from '../services/appointmentService';
import { scheduleService } from '../services/scheduleService';
import { servicesService } from '../services/servicesService';
import { whatsappService } from '../services/whatsappService';
import { clientAreaService } from '../services/clientAreaService';
import { pixPaymentService } from '../services/pixPaymentService';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
  selectedServices: ServiceItem[];
  onToggleService: (service: ServiceItem) => void;
  onResetServices?: () => void;
  onOpenMyAppointments?: () => void;
  initialBarber?: TeamMember | null;
  maxDaysAhead?: number;
}

export interface DynamicCalendarDay {
  date: Date;
  dateKey: string;      // "YYYY-MM-DD"
  dayOfWeek: number;    // 0 (Dom) to 6 (Sáb)
  weekdayLabel: string; // "Dom.", "Seg.", "Ter.", etc.
  dayAndMonth: string;  // "DD/MM"
  isToday: boolean;
  isOpen: boolean;
}

const WEEKDAY_ABBR = ['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'];

function generateCalendarDays(
  config: BarbershopConfig,
  maxDaysAhead = 30,
  selectedBarber: TeamMember | null = null,
  allowedBarbers: TeamMember[] = []
): DynamicCalendarDay[] {
  const days: DynamicCalendarDay[] = [];
  const now = new Date();

  for (let i = 0; i < maxDaysAhead; i++) {
    const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const dayOfWeek = targetDate.getDay();
    const dd = String(targetDate.getDate()).padStart(2, '0');
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const yyyy = targetDate.getFullYear();
    const dateKey = `${yyyy}-${mm}-${dd}`;

    let isOpen = false;
    if (selectedBarber) {
      isOpen = scheduleService.isBarberWorkingOnDate(selectedBarber.id, dateKey, dayOfWeek);
    } else if (allowedBarbers.length > 0) {
      isOpen = allowedBarbers.some(b => scheduleService.isBarberWorkingOnDate(b.id, dateKey, dayOfWeek));
    } else {
      const daySchedule = config.schedule.find(s => s.dayOfWeek === dayOfWeek);
      isOpen = daySchedule ? daySchedule.isOpen : false;
    }

    days.push({
      date: targetDate,
      dateKey,
      dayOfWeek,
      weekdayLabel: WEEKDAY_ABBR[dayOfWeek],
      dayAndMonth: `${dd}/${mm}`,
      isToday: i === 0,
      isOpen,
    });
  }

  return days;
}

function getAvailableSlots(
  day: DynamicCalendarDay,
  config: BarbershopConfig,
  selectedBarber: TeamMember | null = null,
  allowedBarbers: TeamMember[] = [],
  requiredDurationMinutes = 30
): string[] {
  if (!day.isOpen) return [];

  // Gera slots considerando a frequência de agendamento (15/30/45/60 min) configurada pelo barbeiro
  const slots = scheduleService.getCombinedAvailableSlots(
    day.dateKey,
    day.dayOfWeek,
    requiredDurationMinutes,
    selectedBarber,
    allowedBarbers
  );

  // If today, filter out past slots based on America/Sao_Paulo timezone
  if (day.isToday) {
    try {
      const spTimeParts = new Intl.DateTimeFormat('en-US', {
        timeZone: config.timezone || 'America/Sao_Paulo',
        hour: 'numeric',
        minute: 'numeric',
        hour12: false,
      }).formatToParts(new Date());

      let currentH = 0;
      let currentM = 0;
      for (const p of spTimeParts) {
        if (p.type === 'hour') currentH = parseInt(p.value, 10);
        if (p.type === 'minute') currentM = parseInt(p.value, 10);
      }
      const currentNowMinutes = currentH * 60 + currentM;

      return slots.filter(slot => {
        const [sh, sm] = slot.split(':').map(Number);
        return (sh * 60 + sm) > currentNowMinutes + 15;
      });
    } catch {
      return slots;
    }
  }

  return slots;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  isOpen,
  onClose,
  config,
  selectedServices,
  onToggleService,
  onResetServices,
  onOpenMyAppointments,
  initialBarber,
  maxDaysAhead = 30,
}) => {
  // Filter allowed barbers: must be among default barbers (Carlos or Rafael)
  // Profissionais ativos vindos do Supabase que oferecem todos os serviços selecionados
  const allowedBarbers = useMemo(() => {
    const selectedIds = selectedServices.map((s) => s.id);
    const capableBarberIds = servicesService.getBarbersOfferingServices(
      selectedIds,
      config.barbershopId
    );

    return config.team.filter((b) => capableBarberIds.includes(b.id));
  }, [config.team, config.barbershopId, selectedServices]);

  const [selectedBarber, setSelectedBarber] = useState<TeamMember | null>(() => {
    if (initialBarber && config.team.some((b) => b.id === initialBarber.id)) {
      return initialBarber;
    }
    return null;
  });
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [slotsRefreshTick, setSlotsRefreshTick] = useState(0);

  // Generate dynamic days (30 days ahead) considering custom barber schedule
  const calendarDays = useMemo(
    () => generateCalendarDays(config, maxDaysAhead, selectedBarber, allowedBarbers),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, maxDaysAhead, selectedBarber, allowedBarbers, slotsRefreshTick]
  );

  const initialDay = useMemo(() => {
    return calendarDays.find(d => d.isOpen) || calendarDays[0];
  }, [calendarDays]);

  const [selectedDay, setSelectedDay] = useState<DynamicCalendarDay>(initialDay);
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [clientName, setClientName] = useState(() => clientAreaService.getSavedProfile()?.name || '');
  const [clientPhone, setClientPhone] = useState(() => {
    const saved = clientAreaService.getSavedProfile()?.phone;
    return saved ? clientAreaService.formatPhoneMask(saved) : '';
  });
  const [rememberDevice, setRememberDevice] = useState<boolean>(() => {
    const saved = clientAreaService.getSavedProfile();
    return saved ? saved.rememberDevice : true;
  });
  const [reminderConsent, setReminderConsent] = useState<boolean>(true);
  const [hasSavedProfile, setHasSavedProfile] = useState<boolean>(() => Boolean(clientAreaService.getSavedProfile()));
  const [tokenCopied, setTokenCopied] = useState<boolean>(false);
  const [isCompletedPreview, setIsCompletedPreview] = useState(false);
  const [createdAppointment, setCreatedAppointment] = useState<Appointment | null>(null);
  const [whatsappStatus, setWhatsappStatus] = useState<'idle' | 'sending' | 'sent' | 'unavailable' | 'failed'>('idle');
  const [paymentChoice, setPaymentChoice] = useState<'venue' | 'pix'>('venue');
  const [pixCharge, setPixCharge] = useState<{
    copyPasteCode: string;
    qrCodeDataUrl: string;
    receiverName: string;
    receiverCity: string;
  } | null>(null);
  const [pixCodeCopied, setPixCodeCopied] = useState(false);
  const [createdPaymentStatus, setCreatedPaymentStatus] = useState<PaymentStatus>('pay_at_venue');
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [isSubmittingBooking, setIsSubmittingBooking] = useState(false);

  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const activeConfirmationIdRef = useRef<string | null>(null);

  // Busca horários ocupados em tempo real no Supabase (RPC get_busy_slots) ao abrir ou trocar data/profissional
  React.useEffect(() => {
    if (!isOpen || !selectedDay?.dateKey) return;
    const targetIds = selectedBarber
      ? [selectedBarber.id]
      : allowedBarbers.length > 0
      ? allowedBarbers.map((b) => b.id)
      : config.team.map((b) => b.id);

    if (targetIds.length > 0) {
      void appointmentService.fetchBusySlots(targetIds, selectedDay.dateKey);
    }
  }, [isOpen, selectedDay?.dateKey, selectedBarber?.id, allowedBarbers, config.team]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleSlotsUpdated = () => setSlotsRefreshTick((t) => t + 1);
    window.addEventListener('barberstudio_appointments_updated', handleSlotsUpdated);
    window.addEventListener('barberstudio_schedule_updated', handleSlotsUpdated);
    return () => {
      window.removeEventListener('barberstudio_appointments_updated', handleSlotsUpdated);
      window.removeEventListener('barberstudio_schedule_updated', handleSlotsUpdated);
    };
  }, [isOpen]);

  const isPixAvailableForSelectedBarber = useMemo(() => {
    return pixPaymentService.isPrepaymentAvailableForBarber(selectedBarber?.id);
  }, [selectedBarber?.id, isOpen]);

  // Se o barbeiro selecionado não tiver PIX ativo, volta automaticamente para pagamento no estabelecimento
  React.useEffect(() => {
    if (!isPixAvailableForSelectedBarber && paymentChoice === 'pix') {
      setPaymentChoice('venue');
    }
  }, [isPixAvailableForSelectedBarber, paymentChoice]);

  // Sincroniza dados salvos no dispositivo sempre que o modal abre ou perfil é editado/removido
  React.useEffect(() => {
    if (!isOpen || isCompletedPreview) return;
    const saved = clientAreaService.getSavedProfile();
    if (saved) {
      setClientName(saved.name);
      setClientPhone(clientAreaService.formatPhoneMask(saved.phone));
      setRememberDevice(true);
      setHasSavedProfile(true);
    } else {
      setHasSavedProfile(false);
    }
  }, [isOpen, isCompletedPreview]);

  React.useEffect(() => {
    if (initialBarber) {
      setSelectedBarber(initialBarber);
    }
  }, [initialBarber]);

  // When barber changes or calendar days refresh, ensure selectedDay is still open
  React.useEffect(() => {
    const currentStillValid = calendarDays.find(d => d.dateKey === selectedDay?.dateKey && d.isOpen);
    if (!currentStillValid) {
      const nextOpen = calendarDays.find(d => d.isOpen) || calendarDays[0];
      if (nextOpen && nextOpen.dateKey !== selectedDay?.dateKey) {
        setSelectedDay(nextOpen);
        setSelectedTime('');
      }
    }
  }, [calendarDays, selectedBarber]);

  const resetAllBookingState = () => {
    setStep(1);
    setIsCompletedPreview(false);
    setCreatedAppointment(null);
    setTokenCopied(false);
    setWhatsappStatus('idle');
    setPaymentChoice('venue');
    setPixCharge(null);
    setPixCodeCopied(false);
    setCreatedPaymentStatus('pay_at_venue');
    setBookingError(null);
    setIsSubmittingBooking(false);
    activeConfirmationIdRef.current = null;
    setSelectedTime('');
    const saved = clientAreaService.getSavedProfile();
    if (saved) {
      setClientName(saved.name);
      setClientPhone(clientAreaService.formatPhoneMask(saved.phone));
      setRememberDevice(true);
      setHasSavedProfile(true);
    } else {
      setClientName('');
      setClientPhone('');
      setHasSavedProfile(false);
    }
    setSelectedBarber(null);
    setSelectedDay(initialDay);
    if (onResetServices) {
      onResetServices();
    }
  };

  const handleRemoveSavedDeviceData = () => {
    clientAreaService.clearProfile();
    setClientName('');
    setClientPhone('');
    setRememberDevice(false);
    setHasSavedProfile(false);
  };

  const handleClose = () => {
    if (isCompletedPreview) {
      resetAllBookingState();
    }
    onClose();
  };

  // Reset if modal was closed while in confirmation preview
  React.useEffect(() => {
    if (!isOpen && isCompletedPreview) {
      resetAllBookingState();
    }
  }, [isOpen, isCompletedPreview]);

  // Resolve preço e duração específicos do profissional selecionado (quando houver variação por barbeiro)
  const effectiveSelectedServices = useMemo(() => {
    if (!selectedBarber) return selectedServices;
    return selectedServices.map(
      (s) => servicesService.getServiceForBarber(selectedBarber.id, s.id, config.barbershopId) || s
    );
  }, [selectedBarber, selectedServices, config.barbershopId]);

  // Compute total duration in minutes internally (not shown to client)
  const totalDuration = useMemo(() => {
    return effectiveSelectedServices.reduce((sum, s) => sum + (s.durationMinutes || 30), 0);
  }, [effectiveSelectedServices]);

  // Available slots dynamically filtered by barber schedule, breaks, interval freq and collisions
  const availableSlots = useMemo(() => {
    return getAvailableSlots(
      selectedDay,
      config,
      selectedBarber,
      allowedBarbers,
      totalDuration
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDay, config, totalDuration, selectedBarber, isOpen, allowedBarbers, slotsRefreshTick]);

  if (!isOpen) return null;

  // Compute total price dynamically
  const totalPrice = effectiveSelectedServices.reduce((sum, item) => sum + item.price, 0);
  const formatCurrency = (val: number) => `R$ ${val.toFixed(2).replace('.', ',')}`;
  const hasServices = selectedServices.length > 0;

  const handlePhoneMask = (val: string) => {
    let clean = val.replace(/\D/g, '').slice(0, 11);
    if (clean.length > 6) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`;
    }
    if (clean.length > 2) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2)}`;
    }
    return clean;
  };

  const scrollCalendar = (direction: 'left' | 'right') => {
    if (calendarScrollRef.current) {
      const scrollAmount = direction === 'left' ? -220 : 220;
      calendarScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const handleDateChange = (day: DynamicCalendarDay) => {
    if (!day.isOpen) return;
    setSelectedDay(day);
    setSelectedTime(''); // Clears previous time
  };

  const handleConfirmBooking = async () => {
    if (
      isSubmittingBooking ||
      !selectedTime ||
      !clientName.trim() ||
      clientPhone.replace(/\D/g, '').length < 10
    ) {
      return;
    }

    setBookingError(null);
    setIsSubmittingBooking(true);

    try {
      // Salva ou remove dados de conveniência neste dispositivo (não é autenticação)
      if (rememberDevice) {
        clientAreaService.saveProfile(clientName, clientPhone, true);
        setHasSavedProfile(true);
      } else {
        clientAreaService.clearProfile();
        setHasSavedProfile(false);
      }

      const usePixPrepayment = isPixAvailableForSelectedBarber && paymentChoice === 'pix';

      // Cria agendamento atômico no Supabase via RPC create_booking (preço, duração, 30 dias e anti-sobreposição no banco)
      const appt = await appointmentService.createPublicBooking(
        {
          clientName,
          clientPhone,
          services: effectiveSelectedServices,
          barber: selectedBarber,
          eligibleBarbers: allowedBarbers,
          dateKey: selectedDay.dateKey,
          dateDisplay: `${selectedDay.weekdayLabel} ${selectedDay.dayAndMonth}`,
          time: selectedTime,
          reminderConsent,
          paymentStatus: usePixPrepayment ? 'awaiting_payment' : 'pay_at_venue',
          paymentMethod: usePixPrepayment ? 'pix' : undefined,
        },
        config
      );

      // Registra o token individual da reserva na carteira deste dispositivo
      if (appt.managementToken) {
        clientAreaService.saveBookingToken(appt.id, appt.managementToken);
      }

      if (usePixPrepayment && appt.barberId) {
        try {
          const charge = await pixPaymentService.generateChargeForAppointment({
            barberId: appt.barberId,
            appointmentId: appt.id,
            amount: appt.totalPrice,
          });
          setPixCharge(charge);
        } catch (err: any) {
          console.error('[BookingModal] Erro ao gerar cobrança PIX:', err);
          setPixCharge(null);
        }
      } else {
        setPixCharge(null);
      }

      setCreatedAppointment(appt);
      setCreatedPaymentStatus(appt.paymentStatus || 'pay_at_venue');
      setIsCompletedPreview(true);
      setWhatsappStatus('sending');
      activeConfirmationIdRef.current = appt.id;

      // Dispara automaticamente a confirmação pelo WhatsApp conectado ao barbeiro
      // e reflete apenas o resultado real retornado pelo backend
      whatsappService
        .sendAppointmentConfirmation(appt, config.name)
        .then((result) => {
          if (activeConfirmationIdRef.current !== appt.id) return;
          if (result.sent) {
            setWhatsappStatus('sent');
          } else if (
            result.reason === 'WHATSAPP_NOT_CONNECTED' ||
            result.reason === 'AUTO_SEND_DISABLED'
          ) {
            setWhatsappStatus('unavailable');
          } else {
            setWhatsappStatus('failed');
          }
        })
        .catch(() => {
          if (activeConfirmationIdRef.current !== appt.id) return;
          setWhatsappStatus('failed');
        });
    } catch (err: any) {
      setBookingError(err?.message || 'Não foi possível concluir o agendamento. Tente outro horário.');
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleDeclarePixPaid = async () => {
    if (!createdAppointment || !createdAppointment.managementToken) return;
    const res = await appointmentService.declarePixPaymentByClient(
      createdAppointment.id,
      createdAppointment.managementToken
    );
    if (res.success && res.appointment) {
      setCreatedAppointment(res.appointment);
      setCreatedPaymentStatus(res.appointment.paymentStatus || 'awaiting_verification');
    } else if (res.error) {
      setBookingError(res.error);
    }
  };

  const handleGoToMyAppointments = () => {
    resetAllBookingState();
    onClose();
    if (onOpenMyAppointments) {
      onOpenMyAppointments();
    }
  };

  const isFormValid = Boolean(
    selectedTime &&
    clientName.trim().length >= 3 &&
    clientPhone.replace(/\D/g, '').length >= 10
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={handleClose} />

      {/* Modal Container: Height adapts to content up to 90% screen height */}
      <div className="relative w-full sm:max-w-lg bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl shadow-2xl z-10 flex flex-col h-auto max-h-[90dvh] sm:max-h-[88vh] overflow-hidden">
        {/* Top Gold Accent */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent z-20" />

        {/* 1. FIXED HEADER */}
        <div className="px-5 pt-3.5 pb-2.5 border-b border-border-discrete/60 shrink-0 bg-bg-card z-10">
          <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full mb-2 sm:hidden" />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {step > 1 && !isCompletedPreview && (
                <button
                  onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
                  className="p-1 rounded-lg hover:bg-bg-secondary text-text-secondary hover:text-text-primary transition-colors"
                  aria-label="Voltar etapa"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <div>
                <h3 className="text-base sm:text-lg font-bold text-text-primary font-display flex items-center gap-2">
                  <span>Agendar Atendimento</span>
                  {!isCompletedPreview && (
                    <span className="text-[10px] uppercase tracking-wider font-sans px-2 py-0.5 rounded bg-gold/20 text-gold-light border border-gold/30">
                      {step === 1 ? '1/3 Serviços' : step === 2 ? '2/3 Profissional' : '3/3 Horário'}
                    </span>
                  )}
                </h3>
              </div>
            </div>

            <button
              onClick={handleClose}
              className="p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2. SCROLLABLE MIDDLE BODY */}
        <div className="flex-1 overflow-y-auto no-scrollbar p-3.5 sm:p-5 min-h-0">
          {!isCompletedPreview ? (
            <div>
              {/* STEP 1: Choose Multiple Services */}
              {step === 1 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-0.5">
                    <p className="text-xs text-text-secondary">
                      Selecione os serviços desejados:
                    </p>
                    <span className="text-xs text-[#D4D4D4] font-medium">
                      {selectedServices.length} {selectedServices.length === 1 ? 'selecionado' : 'selecionados'}
                    </span>
                  </div>

                  {/* Services List */}
                  <div className="space-y-2.5">
                    {config.services.map((service) => {
                      const isCurrent = selectedServices.some((s) => s.id === service.id);

                      return (
                        <div
                          key={service.id}
                          onClick={() => onToggleService(service)}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all select-none ${
                            isCurrent
                              ? 'border-gold shadow-gold-sm bg-gradient-to-r from-bg-card to-[#1d1912]'
                              : 'bg-bg-secondary/70 border-border-discrete hover:border-gold/40'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={service.imageUrl}
                              alt={service.name}
                              className="w-12 h-12 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <h4 className="text-xs sm:text-sm font-semibold text-text-primary truncate">
                                {service.name}
                              </h4>
                              <p className="text-[11px] text-[#A3A3A3] line-clamp-1 mt-0.5">
                                {service.description}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="text-xs sm:text-sm font-bold text-gold">
                              {service.priceDisplay}
                            </span>
                            <div
                              className={`w-6 h-6 rounded-lg flex items-center justify-center border transition-all ${
                                isCurrent
                                  ? 'bg-gold border-gold text-black shadow-gold-sm'
                                  : 'bg-bg-card border-border-discrete text-[#A3A3A3]'
                              }`}
                            >
                              {isCurrent ? (
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              ) : (
                                <Plus className="w-3.5 h-3.5" />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 2: Choose Barber (Carlos Silva & Rafael Mendes) */}
              {step === 2 && (
                <div className="space-y-3">
                  <p className="text-xs text-text-secondary px-0.5">
                    Com qual profissional prefere ser atendido?
                  </p>

                  <div className="space-y-2.5">
                    {allowedBarbers.length === 0 ? (
                      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center">
                        <p className="text-xs text-amber-300 font-semibold">
                          Nenhum profissional disponível para essa combinação de serviços.
                        </p>
                        <p className="text-[11px] text-neutral-400 mt-1">
                          Por favor, retorne à etapa anterior e ajuste os serviços selecionados.
                        </p>
                      </div>
                    ) : (
                      allowedBarbers.map((barber) => {
                        const isCurrent = selectedBarber?.id === barber.id;
                        return (
                          <div
                            key={barber.id}
                            onClick={() => {
                              setSelectedBarber(barber);
                              setSelectedTime('');
                            }}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-all select-none ${
                              isCurrent
                                ? 'bg-gold/10 border-gold shadow-gold-sm'
                                : 'bg-bg-secondary/70 border-border-discrete hover:border-gold/40 hover:bg-bg-cardHover'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <img
                                src={barber.imageUrl}
                                alt={barber.name}
                                className="w-12 h-12 rounded-lg object-cover object-top shrink-0 border border-border-discrete/50"
                              />
                              <div className="min-w-0">
                                <h4 className="text-xs sm:text-sm font-semibold text-text-primary truncate">
                                  {barber.name}
                                </h4>
                                <span className="text-[11px] text-gold block truncate">
                                  {barber.role}
                                </span>
                              </div>
                            </div>

                            <div
                              className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                                isCurrent
                                  ? 'bg-gold border-gold text-black'
                                  : 'border-border-discrete'
                              }`}
                            >
                              {isCurrent && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3: Choose Date & Time + Client Info */}
              {step === 3 && (
                <div className="space-y-4">
                  {/* Summary Pill with Multiple Services */}
                  <div className="p-3 rounded-xl bg-bg-secondary border border-border-discrete space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <span className="text-[#A3A3A3] block text-[10px] uppercase font-medium">
                          Serviços Escolhidos ({selectedServices.length})
                        </span>
                        <p className="text-text-primary font-medium mt-0.5 truncate">
                          {selectedServices.map((s) => s.name).join(' • ')}
                        </p>
                      </div>
                      <span className="text-gold font-bold font-display text-sm shrink-0">
                        {formatCurrency(totalPrice)}
                      </span>
                    </div>

                    <div className="pt-1.5 border-t border-border-discrete/50 flex items-center justify-between text-[11px] text-[#A3A3A3]">
                      <span>Profissional:</span>
                      <span className="text-text-primary font-medium">
                        {selectedBarber ? selectedBarber.name : 'Não selecionado'}
                      </span>
                    </div>
                  </div>

                  {/* Horizontal Interactive Calendar */}
                  <div>
                    <div className="flex items-center justify-between mb-2 px-0.5">
                      <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                        <CalendarIcon className="w-3.5 h-3.5 text-gold" />
                        <span>Selecione a data</span>
                      </label>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => scrollCalendar('left')}
                          className="p-1 rounded-lg bg-bg-secondary hover:bg-bg-card border border-border-discrete text-[#A3A3A3] hover:text-gold transition-colors"
                          aria-label="Dias anteriores"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollCalendar('right')}
                          className="p-1 rounded-lg bg-bg-secondary hover:bg-bg-card border border-border-discrete text-[#A3A3A3] hover:text-gold transition-colors"
                          aria-label="Próximos dias"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div
                      ref={calendarScrollRef}
                      className="flex gap-2 overflow-x-auto no-scrollbar scroll-smooth py-1 px-0.5 snap-x snap-mandatory"
                    >
                      {calendarDays.map((day) => {
                        const isSelected = selectedDay.dateKey === day.dateKey;
                        const isDisabled = !day.isOpen;

                        return (
                          <button
                            key={day.dateKey}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => handleDateChange(day)}
                            className={`min-w-[62px] sm:min-w-[66px] snap-center py-2 px-1.5 rounded-xl border flex flex-col items-center justify-center transition-all select-none ${
                              isSelected
                                ? 'bg-gradient-to-b from-gold/25 to-gold/10 border-gold shadow-gold-sm text-gold-light'
                                : isDisabled
                                ? 'bg-bg-secondary/40 border-border-discrete/40 opacity-40 cursor-not-allowed text-neutral-600'
                                : 'bg-bg-secondary border-border-discrete hover:border-gold/40 text-[#D4D4D4]'
                            }`}
                          >
                            <span className={`text-[10px] uppercase font-semibold tracking-wider ${
                              isSelected ? 'text-gold' : isDisabled ? 'text-neutral-600' : 'text-[#A3A3A3]'
                            }`}>
                              {day.weekdayLabel}
                            </span>

                            <span className={`text-xs font-bold mt-0.5 ${
                              isSelected ? 'text-white font-display' : 'text-text-primary'
                            }`}>
                              {day.dayAndMonth}
                            </span>

                            {day.isToday ? (
                              <span className="text-[8px] uppercase tracking-wider font-extrabold text-gold mt-0.5">
                                Hoje
                              </span>
                            ) : isDisabled ? (
                              <span className="text-[8px] text-neutral-600 mt-0.5">
                                Fechado
                              </span>
                            ) : (
                              <span className="h-2 mt-0.5" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Available Time Slots (Blocks conflicting reservations) */}
                  <div>
                    <div className="flex items-center justify-between mb-2 px-0.5">
                      <label className="text-xs font-semibold text-text-primary">
                        Horários disponíveis para {selectedDay.weekdayLabel} ({selectedDay.dayAndMonth})
                      </label>
                      {selectedTime && (
                        <span className="text-[11px] font-bold text-gold">
                          Selecionado: {selectedTime}h
                        </span>
                      )}
                    </div>

                    {availableSlots.length > 0 ? (
                      <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 max-h-40 overflow-y-auto no-scrollbar pr-0.5">
                        {availableSlots.map((time) => {
                          const isCurrentTime = selectedTime === time;

                          return (
                            <button
                              key={time}
                              type="button"
                              onClick={() => setSelectedTime(time)}
                              className={`py-2 px-1 text-xs rounded-lg font-medium border text-center transition-all ${
                                isCurrentTime
                                  ? 'bg-gold text-black font-bold border-gold shadow-gold-sm'
                                  : 'bg-bg-secondary border-border-discrete text-[#D4D4D4] hover:border-gold/40'
                              }`}
                            >
                              {time}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-bg-secondary/70 border border-border-discrete text-center">
                        <p className="text-xs text-[#A3A3A3]">
                          Nenhum horário disponível para esta data
                        </p>
                        <p className="text-[10px] text-neutral-500 mt-0.5">
                          {selectedDay.isOpen
                            ? 'Todos os horários deste dia estão ocupados ou já passaram.'
                            : 'A barbearia não possui expediente aos domingos.'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Client Contact Info */}
                  <div className="space-y-2.5 pt-2 border-t border-border-discrete/60">
                    {hasSavedProfile && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-gold/10 border border-gold/25 text-[10.5px]">
                        <span className="text-gold-light font-medium">
                          Dados preenchidos automaticamente neste dispositivo
                        </span>
                        <button
                          type="button"
                          onClick={handleRemoveSavedDeviceData}
                          className="text-neutral-300 hover:text-rose-400 underline shrink-0 transition-colors"
                        >
                          Remover
                        </button>
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-medium text-text-secondary mb-1">
                        Seu Nome Completo
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Gabriel Santos"
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:border-gold focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-text-secondary mb-1">
                        Seu WhatsApp
                      </label>
                      <input
                        type="tel"
                        placeholder="(11) 99999-9999"
                        value={clientPhone}
                        onChange={(e) => setClientPhone(handlePhoneMask(e.target.value))}
                        className="w-full px-3 py-2 rounded-lg bg-bg-secondary border border-border-discrete text-xs text-text-primary focus:border-gold focus:outline-none"
                      />
                    </div>

                    {/* Opção: Lembrar meus dados neste dispositivo */}
                    <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none group">
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border transition-all shrink-0 ${
                          rememberDevice
                            ? 'bg-gold border-gold text-black shadow-gold-sm'
                            : 'bg-bg-secondary border-border-discrete group-hover:border-gold/50'
                        }`}
                      >
                        {rememberDevice && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <input
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => setRememberDevice(e.target.checked)}
                        className="sr-only"
                      />
                      <span className="text-[11px] text-[#D4D4D4] group-hover:text-white transition-colors">
                        Lembrar meus dados neste dispositivo
                      </span>
                    </label>

                    {/* Consentimento para lembretes automáticos pelo WhatsApp */}
                    <label className="flex items-center gap-2.5 cursor-pointer select-none group">
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border transition-all shrink-0 ${
                          reminderConsent
                            ? 'bg-[#25D366] border-[#25D366] text-black'
                            : 'bg-bg-secondary border-border-discrete group-hover:border-[#25D366]/50'
                        }`}
                      >
                        {reminderConsent && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                      <input
                        type="checkbox"
                        checked={reminderConsent}
                        onChange={(e) => setReminderConsent(e.target.checked)}
                        className="sr-only"
                      />
                      <span className="text-[11px] text-[#D4D4D4] group-hover:text-white transition-colors">
                        Desejo receber lembrete automático deste horário pelo WhatsApp
                      </span>
                    </label>

                    {/* Opção opcional de Pagamento Antecipado via PIX (exibida somente se o barbeiro ativou) */}
                    {isPixAvailableForSelectedBarber && (
                      <div className="pt-2.5 mt-1 border-t border-border-discrete/60 space-y-2">
                        <span className="block text-[11px] font-semibold text-text-primary">
                          Forma de pagamento (opcional)
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPaymentChoice('venue')}
                            className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                              paymentChoice === 'venue'
                                ? 'bg-gold/10 border-gold shadow-gold-sm'
                                : 'bg-bg-secondary/70 border-border-discrete hover:border-gold/40'
                            }`}
                          >
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              paymentChoice === 'venue'
                                ? 'bg-gold text-black'
                                : 'bg-bg-card text-neutral-400 border border-border-discrete'
                            }`}>
                              <Store className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <span className={`text-xs font-bold block ${
                                paymentChoice === 'venue' ? 'text-gold-light' : 'text-text-primary'
                              }`}>
                                Pagar no estabelecimento
                              </span>
                              <span className="text-[10px] text-[#A3A3A3] block">
                                Pague presencialmente no dia
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPaymentChoice('pix')}
                            className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                              paymentChoice === 'pix'
                                ? 'bg-gold/10 border-gold shadow-gold-sm'
                                : 'bg-bg-secondary/70 border-border-discrete hover:border-gold/40'
                            }`}
                          >
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              paymentChoice === 'pix'
                                ? 'bg-gold text-black'
                                : 'bg-bg-card text-gold border border-border-discrete'
                            }`}>
                              <QrCode className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <span className={`text-xs font-bold block ${
                                paymentChoice === 'pix' ? 'text-gold-light' : 'text-text-primary'
                              }`}>
                                Pagar antecipadamente via PIX
                              </span>
                              <span className="text-[10px] text-[#A3A3A3] block">
                                QR Code e PIX Copia e Cola
                              </span>
                            </div>
                          </button>
                        </div>
                      </div>
                    )}

                    {bookingError && (
                      <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-300 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{bookingError}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* 3. TELA DE CONFIRMAÇÃO ELEGANTE */
            <div className="text-center py-2 space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-950/60 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/40 shadow-gold-sm">
                <Check className="w-8 h-8 stroke-[2.5]" />
              </div>

              <div>
                <div className="flex items-center justify-center gap-1.5 flex-wrap mb-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-950/60 border border-emerald-800/50 text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                    Agendamento: Confirmado
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                      createdPaymentStatus === 'paid'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : createdPaymentStatus === 'awaiting_verification'
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : createdPaymentStatus === 'awaiting_payment'
                        ? 'bg-gold/15 border-gold/40 text-gold-light'
                        : 'bg-bg-secondary border-border-discrete text-[#D4D4D4]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        createdPaymentStatus === 'paid'
                          ? 'bg-emerald-400'
                          : createdPaymentStatus === 'awaiting_verification'
                          ? 'bg-amber-400 animate-pulse'
                          : createdPaymentStatus === 'awaiting_payment'
                          ? 'bg-gold'
                          : 'bg-neutral-400'
                      }`}
                    />
                    {PAYMENT_STATUS_LABELS[createdPaymentStatus]}
                  </span>
                </div>
                <h4 className="text-xl font-bold text-text-primary font-display">
                  Agendamento confirmado!
                </h4>
                <p className="text-xs text-[#D4D4D4] mt-1">
                  {pixCharge
                    ? 'Seu horário está reservado. Conclua o PIX abaixo se desejar pagar antecipadamente.'
                    : 'Seu horário foi reservado com sucesso. Aguardamos você!'}
                </p>
              </div>

              {/* BLOCO DE PAGAMENTO ANTECIPADO VIA PIX (QR Code + Copia e Cola + Declaração do cliente) */}
              {pixCharge && (
                <div className="p-4 rounded-2xl bg-[#141414] border border-gold/45 text-center space-y-3 shadow-lg">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-discrete/60 text-left">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
                        <QrCode className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-text-primary block">
                          Pagamento via PIX
                        </span>
                        <span className="text-[10.5px] text-[#A3A3A3] block">
                          Recebedor: <strong className="text-neutral-200">{pixCharge.receiverName}</strong>
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[9.5px] uppercase text-[#A3A3A3] block">Valor total</span>
                      <span className="text-sm font-extrabold text-gold font-display">
                        {createdAppointment?.totalPriceDisplay}
                      </span>
                    </div>
                  </div>

                  {/* QR Code PIX Válido */}
                  <div className="inline-block p-2.5 rounded-xl bg-white border-2 border-gold/60 shadow-gold-sm">
                    <img
                      src={pixCharge.qrCodeDataUrl}
                      alt="QR Code PIX para pagamento antecipado"
                      className="w-44 h-44 sm:w-48 sm:h-48 object-contain"
                    />
                  </div>

                  {/* PIX Copia e Cola */}
                  <div className="text-left space-y-1.5">
                    <span className="text-[10.5px] font-semibold text-neutral-300 block">
                      PIX Copia e Cola:
                    </span>
                    <div className="p-2 rounded-lg bg-bg-secondary border border-border-discrete font-mono text-[10px] text-neutral-300 break-all max-h-16 overflow-y-auto no-scrollbar select-all">
                      {pixCharge.copyPasteCode}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(pixCharge.copyPasteCode);
                        setPixCodeCopied(true);
                        setTimeout(() => setPixCodeCopied(false), 2500);
                      }}
                      className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] ${
                        pixCodeCopied
                          ? 'bg-emerald-500 text-black'
                          : 'bg-gold/15 hover:bg-gold/25 border border-gold/50 text-gold-light'
                      }`}
                    >
                      {pixCodeCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Código PIX copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar código PIX</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Botão "Já realizei o pagamento" (NÃO confirma automaticamente — apenas sinaliza ao barbeiro) */}
                  {createdPaymentStatus === 'awaiting_payment' ? (
                    <button
                      type="button"
                      onClick={handleDeclarePixPaid}
                      className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-bg-secondary hover:bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Já realizei o pagamento</span>
                    </button>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed text-left flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        <strong>Aguardando verificação:</strong> avisamos ao profissional que você realizou o pagamento. Assim que ele conferir o recebimento, o status será atualizado para <strong>Pago</strong>.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Complete Summary Box */}
              <div className="p-3.5 rounded-xl bg-bg-secondary/90 border border-border-discrete text-left space-y-2 text-xs">
                {/* Client info */}
                <div className="flex items-center gap-2 pb-1.5 border-b border-border-discrete/50">
                  <User className="w-3.5 h-3.5 text-gold shrink-0" />
                  <span className="text-text-primary font-medium">{createdAppointment?.clientName}</span>
                  <span className="text-[#A3A3A3] text-[11px]">• {createdAppointment?.clientPhone}</span>
                </div>

                {/* Services list */}
                <div className="border-b border-border-discrete/50 pb-2">
                  <span className="text-[#A3A3A3] block text-[10px] uppercase font-medium mb-1">
                    Serviços Selecionados ({createdAppointment?.services.length}):
                  </span>
                  <div className="space-y-1">
                    {createdAppointment?.services.map((service) => (
                      <div key={service.id} className="flex justify-between items-center text-text-primary">
                        <span className="flex items-center gap-1">
                          <Scissors className="w-3 h-3 text-gold/70" />
                          <span>{service.name}</span>
                        </span>
                        <span className="text-gold font-medium">{service.priceDisplay}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-between border-b border-border-discrete/50 pb-1.5 text-[#BDBDBD]">
                  <span>Profissional:</span>
                  <span className="text-text-primary font-medium">
                    {createdAppointment?.barberName}
                  </span>
                </div>

                <div className="flex justify-between border-b border-border-discrete/50 pb-1.5 text-[#BDBDBD]">
                  <span>Data & Horário:</span>
                  <span className="text-text-primary font-medium">
                    {createdAppointment?.dateDisplay} às {createdAppointment?.time}h
                  </span>
                </div>

                <div className="flex justify-between pt-1">
                  <span className="text-text-primary font-semibold text-sm">Valor Total:</span>
                  <span className="text-gold font-bold font-display text-base">
                    {createdAppointment?.totalPriceDisplay}
                  </span>
                </div>
              </div>

              {createdAppointment?.managementToken && (
                <div className="p-2.5 rounded-xl bg-bg-secondary/70 border border-gold/25 flex items-center justify-between gap-2 text-left">
                  <div className="min-w-0">
                    <span className="text-[10px] text-gold-light font-semibold flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span>Token individual da reserva</span>
                    </span>
                    <span className="font-mono text-xs font-bold text-text-primary tracking-wider block mt-0.5 truncate">
                      {createdAppointment.managementToken}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(createdAppointment.managementToken || '');
                      setTokenCopied(true);
                      setTimeout(() => setTokenCopied(false), 2000);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-bg-card hover:bg-neutral-800 border border-border-discrete text-[10.5px] font-semibold text-gold flex items-center gap-1 shrink-0 transition-colors"
                  >
                    {tokenCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{tokenCopied ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
              )}

              {/* Status real do envio automático pelo WhatsApp */}
              {whatsappStatus === 'sent' && (
                <div className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-[#25D366]/10 border border-[#25D366]/30 text-[11px] font-medium text-[#25D366]">
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Confirmação enviada pelo WhatsApp</span>
                </div>
              )}

              {whatsappStatus === 'sending' && (
                <div className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-bg-secondary border border-border-discrete text-[11px] font-medium text-[#A3A3A3]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-gold shrink-0" />
                  <span>Enviando confirmação pelo WhatsApp...</span>
                </div>
              )}

              {whatsappStatus === 'unavailable' && (
                <div className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-bg-secondary border border-border-discrete text-[11px] font-medium text-[#A3A3A3]">
                  <MessageCircle className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  <span>Envio automático por WhatsApp pendente no momento</span>
                </div>
              )}

              {whatsappStatus === 'failed' && (
                <div className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/25 text-[11px] font-medium text-amber-300">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Não foi possível enviar a confirmação pelo WhatsApp</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. FIXED FOOTER ACTION AREA */}
        <div className="p-3.5 sm:p-5 pt-2.5 border-t border-border-discrete/60 bg-bg-card shrink-0 pb-[max(14px,env(safe-area-inset-bottom))] z-10">
          {!isCompletedPreview ? (
            <>
              {step === 1 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs px-1">
                    <span className="text-[#A3A3A3]">
                      {hasServices
                        ? `${selectedServices.length} ${selectedServices.length === 1 ? 'item selecionado' : 'itens selecionados'}`
                        : 'Nenhum serviço selecionado'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#A3A3A3]">Total:</span>
                      <span className="text-sm font-bold text-gold font-display">
                        {formatCurrency(totalPrice)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!hasServices}
                    onClick={() => setStep(2)}
                    className="w-full py-3.5 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-gradient-to-r from-gold to-gold-light text-black flex items-center justify-center gap-2 hover:opacity-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-gold-sm"
                  >
                    <span>
                      {hasServices
                        ? `Continuar para Profissional (${formatCurrency(totalPrice)})`
                        : 'Selecione ao menos um serviço'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              {step === 2 && (
                <button
                  type="button"
                  disabled={!selectedBarber}
                  onClick={() => setStep(3)}
                  className="w-full py-3.5 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-gradient-to-r from-gold to-gold-light text-black flex items-center justify-center gap-2 hover:opacity-95 transition-opacity shadow-gold-sm disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>
                    {selectedBarber
                      ? 'Continuar para Data e Horário'
                      : 'Selecione um profissional'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              {step === 3 && (
                <button
                  type="button"
                  disabled={!isFormValid || isSubmittingBooking}
                  onClick={handleConfirmBooking}
                  className="w-full py-3.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-gold via-gold-light to-gold text-black flex items-center justify-center gap-2 shadow-gold-md hover:scale-[1.01] active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CalendarIcon className="w-4 h-4" />
                  <span>
                    {!selectedTime
                      ? 'ESCOLHA UM HORÁRIO'
                      : !clientName.trim()
                      ? 'INFORME SEU NOME'
                      : clientPhone.replace(/\D/g, '').length < 10
                      ? 'INFORME SEU WHATSAPP'
                      : `CONCLUIR AGENDAMENTO (${selectedTime}h)`}
                  </span>
                </button>
              )}
            </>
          ) : (
            /* Action Buttons in Confirmation Screen */
            <div className="space-y-2">
              {/* Gold Primary Button: Meus Agendamentos */}
              <button
                type="button"
                onClick={handleGoToMyAppointments}
                className="w-full py-3.5 px-4 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-gold via-gold-light to-gold text-black flex items-center justify-center gap-2 shadow-gold-md hover:opacity-95 transition-all active:scale-[0.98]"
              >
                <CalendarIcon className="w-4 h-4 stroke-[2.5]" />
                <span>MEUS AGENDAMENTOS</span>
              </button>

              {/* Secondary Return Button */}
              <button
                type="button"
                onClick={() => {
                  resetAllBookingState();
                  onClose();
                }}
                className="w-full py-2.5 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-bg-card border border-border-discrete text-[#D4D4D4] hover:text-white transition-colors"
              >
                Voltar ao início
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { 
  X, 
  Calendar, 
  Search, 
  MessageCircle, 
  AlertCircle, 
  CheckCircle2, 
  Trash2, 
  Clock, 
  User, 
  Scissors 
} from 'lucide-react';
import { BarbershopConfig } from '../data/barbershopData';
import { appointmentService, Appointment } from '../services/appointmentService';

interface AppointmentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BarbershopConfig;
  onOpenBooking?: () => void;
}

export const AppointmentsModal: React.FC<AppointmentsModalProps> = ({
  isOpen,
  onClose,
  config,
  onOpenBooking,
}) => {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [searchPhone, setSearchPhone] = useState('');
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);

  // Reload appointments whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setAppointments(appointmentService.getAll());
      setCancelConfirmId(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setSearchPhone(val);
    if (!val.trim()) {
      setAppointments(appointmentService.getAll());
    } else {
      setAppointments(appointmentService.getByPhone(val));
    }
  };

  const handleCancelAppointment = async (id: string) => {
    await appointmentService.cancel(id);
    setAppointments(appointmentService.getAll());
    setCancelConfirmId(null);
  };

  const handleWhatsAppShare = (apt: Appointment) => {
    const url = appointmentService.generateWhatsAppUrl(apt, config.contact.whatsappNumber);
    window.open(url, '_blank');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative w-full max-w-lg bg-bg-card border border-border-discrete rounded-2xl shadow-2xl p-5 sm:p-6 z-10 max-h-[88vh] flex flex-col overflow-hidden">
        {/* Top Gold Accent */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-discrete/60 shrink-0 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-text-primary font-display">
                  Meus Agendamentos
                </h3>
              </div>
              <p className="text-[11px] text-[#A3A3A3]">
                Reservas realizadas neste dispositivo
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors"
            aria-label="Fechar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search by WhatsApp input if multiple bookings */}
        <div className="mb-3 shrink-0">
          <div className="relative">
            <input
              type="tel"
              placeholder="Filtrar por número de WhatsApp..."
              value={searchPhone}
              onChange={handleSearchChange}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-bg-secondary border border-border-discrete focus:border-gold focus:outline-none text-xs text-text-primary placeholder:text-neutral-600 transition-colors"
            />
            <Search className="w-3.5 h-3.5 text-[#A3A3A3] absolute left-3 top-1/2 -translate-y-1/2" />
          </div>
        </div>

        {/* Appointments List (Scrollable) */}
        <div className="flex-1 overflow-y-auto no-scrollbar space-y-3 pr-0.5 min-h-0">
          {appointments.length > 0 ? (
            appointments.map((apt) => {
              const isConfirmed = apt.status === 'confirmed';
              const isConfirmingCancel = cancelConfirmId === apt.id;

              return (
                <div
                  key={apt.id}
                  className={`p-3.5 rounded-xl border transition-all text-xs space-y-2.5 ${
                    isConfirmed
                      ? 'bg-bg-secondary/70 border-border-discrete hover:border-gold/30'
                      : 'bg-neutral-900/40 border-neutral-800 opacity-60'
                  }`}
                >
                  {/* Card Header: Date, Time & Status */}
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-border-discrete/50">
                    <div className="flex items-center gap-1.5 text-gold font-semibold text-xs">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {apt.dateDisplay} às {apt.time}h
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        isConfirmed
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/40'
                          : 'bg-neutral-900 text-neutral-400 border-neutral-700'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isConfirmed ? 'bg-emerald-400' : 'bg-neutral-500'
                        }`}
                      />
                      {isConfirmed ? 'Confirmado' : 'Cancelado'}
                    </span>
                  </div>

                  {/* Card Details: Client, Barber, Services */}
                  <div className="space-y-1 text-[#D4D4D4]">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <User className="w-3 h-3 text-[#A3A3A3] shrink-0" />
                      <span className="font-medium text-white">{apt.clientName}</span>
                      <span className="text-[#A3A3A3]">• {apt.clientPhone}</span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="text-[#A3A3A3]">Profissional:</span>
                      <span className="font-medium text-white">{apt.barberName}</span>
                    </div>

                    <div className="flex items-start gap-1.5 text-[11px] pt-0.5">
                      <Scissors className="w-3 h-3 text-gold shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <span className="text-text-primary">
                          {apt.services.map((s) => s.name).join(', ')}
                        </span>
                      </div>
                      <span className="text-gold font-bold font-display ml-1">
                        {apt.totalPriceDisplay}
                      </span>
                    </div>
                  </div>

                  {/* Card Actions */}
                  {isConfirmed && (
                    <div className="pt-2 border-t border-border-discrete/40 flex items-center justify-between gap-2">
                      {isConfirmingCancel ? (
                        <div className="w-full flex items-center justify-between gap-2 p-1.5 rounded-lg bg-red-950/40 border border-red-800/40 text-[11px]">
                          <span className="text-red-300 font-medium">Cancelar este horário?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCancelAppointment(apt.id)}
                              className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white font-bold text-[10px]"
                            >
                              Sim, cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelConfirmId(null)}
                              className="px-2 py-0.5 rounded bg-neutral-800 text-neutral-300 hover:text-white text-[10px]"
                            >
                              Não
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setCancelConfirmId(apt.id)}
                            className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Cancelar horário</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleWhatsAppShare(apt)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#25D366]/15 hover:bg-[#25D366]/25 border border-[#25D366]/40 text-[#25D366] font-semibold text-[11px] transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Ver no WhatsApp</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            /* Empty State */
            <div className="text-center py-8 px-4 space-y-3">
              <div className="w-12 h-12 rounded-full bg-gold/10 text-gold flex items-center justify-center mx-auto border border-gold/30">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  Nenhum agendamento encontrado
                </p>
                <p className="text-xs text-[#A3A3A3] mt-1 max-w-xs mx-auto leading-relaxed">
                  {searchPhone
                    ? 'Nenhuma reserva encontrada para o número informado.'
                    : 'Você ainda não possui agendamentos registrados neste navegador.'}
                </p>
              </div>

              {onOpenBooking && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBooking();
                  }}
                  className="mt-2 inline-flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-semibold bg-gold hover:bg-gold-light text-black shadow-gold-sm transition-all"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Agendar Horário Agora</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer with Discrete Demo Environment Tag */}
        <div className="mt-3 pt-3 border-t border-border-discrete/60 shrink-0 flex items-center justify-between text-[10px] text-[#A3A3A3]">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-bg-secondary border border-border-discrete text-gold/80">
            Ambiente Demonstrativo (Armazenamento Local)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-text-secondary hover:text-white transition-colors"
          >
            Voltar
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useState, useMemo, useEffect } from 'react';
import { 
  X, 
  Calendar as CalendarIcon, 
  Clock, 
  User, 
  Phone, 
  Scissors, 
  Check, 
  Plus 
} from 'lucide-react';
import { TeamMember } from '../../data/barbershopData';
import { appointmentService } from '../../services/appointmentService';
import { whatsappService } from '../../services/whatsappService';
import { barbersService, BARBERS_UPDATED_EVENT } from '../../services/barbersService';
import {
  servicesService,
  BarberServiceItem,
  SERVICES_UPDATED_EVENT,
} from '../../services/servicesService';
import { DEFAULT_BARBERSHOP_ID, siteConfigService } from '../../services/siteConfigService';

interface AdminNewAppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => void;
  currentBarberId: string;
  initialDateKey?: string;
  initialTime?: string;
}

export const AdminNewAppointmentModal: React.FC<AdminNewAppointmentModalProps> = ({
  isOpen,
  onClose,
  onCreated,
  currentBarberId,
  initialDateKey,
  initialTime,
}) => {
  const [allowedBarbers, setAllowedBarbers] = useState<TeamMember[]>(() =>
    barbersService.getCachedBarbers(DEFAULT_BARBERSHOP_ID)
  );

  useEffect(() => {
    const syncBarbers = () => {
      setAllowedBarbers(barbersService.getCachedBarbers(DEFAULT_BARBERSHOP_ID));
    };
    syncBarbers();
    void barbersService.fetchPublicBarbers(DEFAULT_BARBERSHOP_ID);
    window.addEventListener(BARBERS_UPDATED_EVENT, syncBarbers);
    return () => {
      window.removeEventListener(BARBERS_UPDATED_EVENT, syncBarbers);
    };
  }, []);

  const selectedBarber = useMemo(() => {
    return allowedBarbers.find(b => b.id === currentBarberId) || allowedBarbers[0] || null;
  }, [allowedBarbers, currentBarberId]);

  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');

  const todayStr = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const [barberServices, setBarberServices] = useState<BarberServiceItem[]>(() =>
    servicesService.getServicesByBarber(currentBarberId).filter((s) => s.active)
  );

  useEffect(() => {
    const syncServices = () => {
      const activeList = servicesService
        .getServicesByBarber(currentBarberId)
        .filter((s) => s.active);
      setBarberServices(activeList);
      setSelectedServiceIds((prev) => {
        const valid = prev.filter((id) => activeList.some((s) => s.id === id));
        if (valid.length > 0) return valid;
        return activeList.length > 0 ? [activeList[0].id] : [];
      });
    };

    syncServices();
    void servicesService.fetchServicesByBarber(currentBarberId);
    window.addEventListener(SERVICES_UPDATED_EVENT, syncServices);
    return () => {
      window.removeEventListener(SERVICES_UPDATED_EVENT, syncServices);
    };
  }, [currentBarberId]);

  const [dateKey, setDateKey] = useState<string>(initialDateKey || todayStr);
  const [selectedTime, setSelectedTime] = useState<string>(initialTime || '10:00');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(() => {
    const initial = servicesService.getServicesByBarber(currentBarberId).filter((s) => s.active);
    return initial.length > 0 ? [initial[0].id] : [];
  });
  const [isSaving, setIsSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectedServices = barberServices.filter((s) => selectedServiceIds.includes(s.id));

  const totalDuration = selectedServices.reduce((sum, s) => sum + (s.durationMinutes || 30), 0);
  const totalPrice = selectedServices.reduce((sum, s) => sum + s.price, 0);

  const formatCurrency = (val: number) => {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const handleToggleService = (serviceId: string) => {
    setSelectedServiceIds(prev => {
      if (prev.includes(serviceId)) {
        if (prev.length === 1) return prev; // Keep at least one
        return prev.filter(id => id !== serviceId);
      }
      return [...prev, serviceId];
    });
  };

  const handlePhoneChange = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 11);
    if (digits.length <= 2) {
      setClientPhone(digits.length ? `(${digits}` : '');
    } else if (digits.length <= 7) {
      setClientPhone(`(${digits.slice(0, 2)}) ${digits.slice(2)}`);
    } else {
      setClientPhone(`(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`);
    }
  };

  // Generate slots for day
  const timeSlots = [
    '09:00', '09:45', '10:30', '11:15', '12:00', '12:45',
    '13:30', '14:15', '15:00', '15:45', '16:30', '17:15', '18:00', '18:45'
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || !clientName.trim() || selectedServices.length === 0 || !selectedTime || !selectedBarber) return;

    setSubmitError(null);
    setIsSaving(true);

    try {
      const [year, month, day] = dateKey.split('-').map(Number);
      const dateObj = new Date(year, month - 1, day);
      const weekdayAbbr = ['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'][dateObj.getDay()];
      const dateDisplay = `${weekdayAbbr} ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
      const mergedConfig = siteConfigService.getMergedBarbershopConfig(DEFAULT_BARBERSHOP_ID);

      // Grava diretamente no Supabase vinculado ao barbeiro autenticado (com proteção anti-sobreposição)
      const newAppt = await appointmentService.createByBarber(
        {
          clientName: clientName.trim(),
          clientPhone: clientPhone || '(14) 99999-9999',
          services: selectedServices,
          barber: selectedBarber,
          dateKey,
          dateDisplay,
          time: selectedTime,
        },
        mergedConfig
      );

      // Dispara confirmação automática caso o telefone seja informado
      if (clientPhone && clientPhone.replace(/\D/g, '').length >= 10) {
        whatsappService.sendAppointmentConfirmation(newAppt, mergedConfig.name);
      }

      onCreated();
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Não foi possível salvar o agendamento. Tente outro horário.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="absolute inset-0" onClick={onClose} />

      <div className="relative w-full sm:max-w-lg bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl shadow-2xl z-10 flex flex-col max-h-[92dvh] sm:max-h-[88vh] overflow-hidden">
        {/* Top Gold Accent */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent" />

        {/* Modal Header */}
        <div className="px-5 pt-3.5 pb-3 sm:py-4 border-b border-border-discrete/60 shrink-0">
          <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full mb-2 sm:hidden" />
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase tracking-wider font-semibold text-gold block">
                Agenda de {selectedBarber?.name || 'Profissional'}
              </span>
              <h3 className="text-sm sm:text-base font-bold text-text-primary font-display">
                Novo Agendamento Manual
              </h3>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-text-secondary hover:text-text-primary rounded-full hover:bg-bg-secondary transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
          {/* Professional Automatically Bound */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-text-primary block">
              Profissional Vinculado
            </label>
            <div className="p-2.5 rounded-xl border border-gold/60 bg-gold/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {selectedBarber?.imageUrl && (
                  <img
                    src={selectedBarber.imageUrl}
                    alt={selectedBarber.name}
                    className="w-10 h-10 rounded-lg object-cover shrink-0 border border-gold/40"
                  />
                )}
                <div>
                  <p className="text-xs font-bold text-text-primary">
                    {selectedBarber?.name || 'Profissional'}
                  </p>
                  <span className="text-[10.5px] text-gold block">
                    {selectedBarber?.role || 'Barbeiro'}
                  </span>
                </div>
              </div>
              <span className="text-[10px] font-semibold text-gold-light bg-gold/20 px-2.5 py-0.5 rounded-full border border-gold/30">
                Seu Atendimento
              </span>
            </div>
          </div>

          {/* Client Info */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-text-primary block">
              Dados do Cliente
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="relative">
                <User className="w-4 h-4 text-[#A3A3A3] absolute left-3 top-3 pointer-events-none" />
                <input
                  type="text"
                  required
                  placeholder="Nome do cliente *"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete rounded-xl pl-9 pr-3 py-2.5 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none focus:border-gold"
                />
              </div>

              <div className="relative">
                <Phone className="w-4 h-4 text-[#A3A3A3] absolute left-3 top-3 pointer-events-none" />
                <input
                  type="tel"
                  placeholder="WhatsApp do cliente"
                  value={clientPhone}
                  onChange={(e) => handlePhoneChange(e.target.value)}
                  className="w-full bg-bg-secondary border border-border-discrete rounded-xl pl-9 pr-3 py-2.5 text-xs text-text-primary placeholder:text-neutral-500 focus:outline-none focus:border-gold"
                />
              </div>
            </div>
          </div>

          {/* Date & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <CalendarIcon className="w-3.5 h-3.5 text-gold" />
                <span>Data do Agendamento</span>
              </label>
              <input
                type="date"
                required
                value={dateKey}
                onChange={(e) => setDateKey(e.target.value)}
                className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-gold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-gold" />
                <span>Horário</span>
              </label>
              <select
                value={selectedTime}
                onChange={(e) => setSelectedTime(e.target.value)}
                className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-gold"
              >
                {timeSlots.map(t => (
                  <option key={t} value={t} className="bg-bg-card text-text-primary">
                    {t}h
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Services Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <Scissors className="w-3.5 h-3.5 text-gold" />
                <span>Serviços ({selectedServices.length})</span>
              </label>
              <span className="text-xs font-bold text-gold">
                Total: {formatCurrency(totalPrice)} • {totalDuration} min
              </span>
            </div>

            <div className="grid grid-cols-1 gap-1.5 max-h-44 overflow-y-auto no-scrollbar pr-1">
              {barberServices.length === 0 ? (
                <div className="p-3 rounded-xl border border-border-discrete bg-bg-secondary/40 text-xs text-neutral-400 text-center">
                  Cadastre ao menos um serviço ativo em Ajustes → Serviços.
                </div>
              ) : (
                barberServices.map((service) => {
                  const isChecked = selectedServiceIds.includes(service.id);
                  return (
                    <div
                      key={service.id}
                      onClick={() => handleToggleService(service.id)}
                      className={`p-2 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        isChecked
                          ? 'bg-gold/10 border-gold/70 text-text-primary'
                          : 'bg-bg-secondary/40 border-border-discrete text-[#A3A3A3] hover:border-gold/30'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <div className={`w-4 h-4 rounded flex items-center justify-center border text-[10px] ${
                          isChecked ? 'bg-gold text-black border-gold' : 'border-neutral-600'
                        }`}>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span className="text-xs font-medium text-text-primary">{service.name}</span>
                      </div>
                      <span className="text-xs font-semibold text-gold font-display">
                        {service.priceDisplay}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {submitError && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300">
              {submitError}
            </div>
          )}

          {/* Action Footer with Safe Area Support */}
          <div className="pt-3 pb-2 sm:pb-0 border-t border-border-discrete/60 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="flex-1 py-3 sm:py-2.5 rounded-xl text-xs font-semibold bg-bg-secondary hover:bg-bg-card border border-border-discrete text-[#D4D4D4] transition-colors active:scale-[0.98] disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving || selectedServices.length === 0 || !selectedBarber}
              className="flex-1 py-3 sm:py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-gold to-gold-light text-black shadow-gold-sm hover:scale-[1.01] active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>{isSaving ? 'Salvando...' : 'Salvar Agendamento'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

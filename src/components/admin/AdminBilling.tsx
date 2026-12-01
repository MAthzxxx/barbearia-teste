import React, { useState, useEffect, useMemo } from 'react';
import {
  TrendingUp,
  Clock,
  Users,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';
import { AdminUser } from '../../services/authService';
import { appointmentService } from '../../services/appointmentService';
import { billingService, FinancialIndicators } from '../../services/billingService';

interface AdminBillingProps {
  currentUser: AdminUser;
}

const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const AdminBilling: React.FC<AdminBillingProps> = ({ currentUser }) => {
  const barberId = currentUser.barberId || 'carlos-silva';
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void appointmentService.fetchBarberAppointments(barberId);
    const unsubscribeRealtime = appointmentService.subscribeBarberRealtime(barberId);

    const handleUpdate = () => setTick((t) => t + 1);
    window.addEventListener('barberstudio_appointments_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      unsubscribeRealtime();
      window.removeEventListener('barberstudio_appointments_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [barberId]);

  const indicators: FinancialIndicators = useMemo(() => {
    return billingService.getIndicators(barberId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barberId, tick]);

  const currentMonthLabel = useMemo(() => MONTH_NAMES[new Date().getMonth()], [tick]);

  return (
    <div className="max-w-2xl mx-auto space-y-3 pb-4 animate-fadeIn">
      {/* Cabeçalho minimalista */}
      <div className="px-0.5">
        <h2 className="text-lg sm:text-xl font-bold font-display text-text-primary leading-tight">
          Meu faturamento
        </h2>
      </div>

      {/* 1. Cartão principal unificado: Hoje em destaque + Semana e Mês lado a lado */}
      <div className="rounded-2xl bg-bg-card border border-border-discrete/90 overflow-hidden shadow-sm">
        <div className="px-4 py-4 sm:px-5 sm:py-5 bg-gradient-to-br from-emerald-500/[0.06] via-transparent to-transparent">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] uppercase tracking-[0.14em] font-semibold text-neutral-400">
              Hoje
            </span>
            <div className="w-7 h-7 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </div>

          <p className="text-3xl sm:text-4xl font-extrabold font-display text-emerald-400 tracking-tight mt-1.5 leading-none">
            {billingService.formatCurrency(indicators.todayRevenue)}
          </p>
        </div>

        <div className="grid grid-cols-2 divide-x divide-border-discrete/60 bg-bg-secondary/40 border-t border-border-discrete/60">
          <div className="px-4 py-3 sm:px-5">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
              Semana
            </span>
            <p className="text-base sm:text-lg font-bold font-display text-emerald-400 mt-0.5 leading-tight">
              {billingService.formatCurrency(indicators.weekRevenue)}
            </p>
          </div>

          <div className="px-4 py-3 sm:px-5">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 block">
              Mês ({currentMonthLabel})
            </span>
            <p className="text-base sm:text-lg font-bold font-display text-emerald-400 mt-0.5 leading-tight">
              {billingService.formatCurrency(indicators.monthRevenue)}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Cartão horizontal compacto: Faturamento previsto */}
      <div className="px-4 py-3.5 sm:px-5 rounded-2xl bg-bg-card border border-gold/25 flex items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
            <Clock className="w-4 h-4" />
          </div>
          <span className="text-xs sm:text-sm font-semibold text-text-primary truncate">
            Faturamento previsto
          </span>
        </div>

        <span className="text-lg sm:text-xl font-extrabold font-display text-gold shrink-0">
          {billingService.formatCurrency(indicators.projectedRevenue)}
        </span>
      </div>

      {/* 3. Dois pequenos cartões lado a lado (mês vigente): Clientes atendidos e Ticket médio */}
      <div className="grid grid-cols-2 gap-3">
        <div className="p-3.5 sm:p-4 rounded-2xl bg-bg-card border border-border-discrete/90 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 leading-tight">
              Clientes atendidos
            </span>
            <Users className="w-3.5 h-3.5 text-gold shrink-0" />
          </div>
          <p className="text-xl sm:text-2xl font-extrabold font-display text-text-primary mt-2 leading-none">
            {indicators.monthClientsServed}
          </p>
          <span className="text-[10px] text-neutral-500 mt-1.5 block">
            {currentMonthLabel}
          </span>
        </div>

        <div className="p-3.5 sm:p-4 rounded-2xl bg-bg-card border border-border-discrete/90 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400 leading-tight">
              Ticket médio
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          </div>
          <p className="text-xl sm:text-2xl font-extrabold font-display text-emerald-400 mt-2 leading-none">
            {billingService.formatCurrency(indicators.monthAverageTicket)}
          </p>
          <span className="text-[10px] text-neutral-500 mt-1.5 block">
            {currentMonthLabel}
          </span>
        </div>
      </div>

      {/* 4. Cartão em destaque na base: Faturamento anual */}
      <div className="px-4 py-5 sm:px-5 sm:py-6 rounded-2xl bg-bg-card bg-gradient-to-br from-gold/[0.06] via-transparent to-transparent border border-gold/30 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] uppercase tracking-[0.14em] font-semibold text-neutral-400">
            Faturamento anual
          </span>
          <div className="w-7 h-7 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
            <Calendar className="w-3.5 h-3.5" />
          </div>
        </div>

        <p className="text-3xl sm:text-4xl font-extrabold font-display text-gold tracking-tight mt-2 leading-none text-left">
          {billingService.formatCurrency(indicators.yearRevenue)}
        </p>

        <span className="text-[11px] text-neutral-400 mt-2 block">
          Total recebido em {indicators.currentYear}
        </span>
      </div>
    </div>
  );
};

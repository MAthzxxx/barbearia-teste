import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { BusinessScheduleDay } from '../data/barbershopData';
import { BusinessStatus } from '../utils/businessHours';

interface HoursSectionProps {
  schedule?: BusinessScheduleDay[];
  status: BusinessStatus;
}

export const HoursSection: React.FC<HoursSectionProps> = ({ status }) => {
  // Simplified display groups
  const isWeekend = status.currentDayOfWeek === 6 || status.currentDayOfWeek === 0;
  const isWeekday = !isWeekend;

  return (
    <section id="horarios" className="w-full max-w-4xl mx-auto px-4 mt-6 sm:mt-8 scroll-mt-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-4 pb-2 border-b border-border-discrete/80">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold block mb-0.5">
            Atendimento
          </span>
          <h2 className="text-lg sm:text-xl font-bold text-[#F5F5F5] font-display tracking-tight">
            Horários de Funcionamento
          </h2>
        </div>
        <div className="mt-1 sm:mt-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs bg-bg-card border border-border-discrete text-[#D4D4D4]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status.isOpen ? 'bg-emerald-400' : 'bg-neutral-500'
              }`}
            />
            {status.statusBadge} • {status.statusDetails}
          </span>
        </div>
      </div>

      {/* Simplified Schedule Card */}
      <div className="bg-bg-card border border-border-discrete rounded-xl p-3 sm:p-4 shadow-card">
        <div className="space-y-2">
          {/* Segunda a Sexta */}
          <div
            className={`py-2 px-3 rounded-lg flex items-center justify-between text-xs sm:text-sm ${
              isWeekday
                ? 'bg-gold/10 border border-gold/30 text-gold-light font-medium'
                : 'text-[#D4D4D4] hover:bg-bg-secondary/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="font-medium">Segunda a Sexta</span>
              {isWeekday && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-gold text-black font-bold">
                  Hoje ({status.todaySchedule.dayLabel.slice(0, 3)})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={isWeekday ? 'text-gold font-semibold' : 'text-[#BDBDBD]'}>
                09h às 19h
              </span>
              {isWeekday && status.isOpen && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
            </div>
          </div>

          {/* Sábado */}
          <div
            className={`py-2 px-3 rounded-lg flex items-center justify-between text-xs sm:text-sm ${
              status.currentDayOfWeek === 6
                ? 'bg-gold/10 border border-gold/30 text-gold-light font-medium'
                : 'text-[#D4D4D4] hover:bg-bg-secondary/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="font-medium">Sábado</span>
              {status.currentDayOfWeek === 6 && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-gold text-black font-bold">
                  Hoje
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={status.currentDayOfWeek === 6 ? 'text-gold font-semibold' : 'text-[#BDBDBD]'}>
                08h às 18h
              </span>
              {status.currentDayOfWeek === 6 && status.isOpen && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
            </div>
          </div>

          {/* Domingo */}
          <div
            className={`py-2 px-3 rounded-lg flex items-center justify-between text-xs sm:text-sm ${
              status.currentDayOfWeek === 0
                ? 'bg-gold/10 border border-gold/30 text-gold-light font-medium'
                : 'text-neutral-500 hover:bg-bg-secondary/40'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="font-medium">Domingo</span>
              {status.currentDayOfWeek === 0 && (
                <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-neutral-700 text-neutral-300 font-bold">
                  Hoje
                </span>
              )}
            </div>
            <span className="text-neutral-500">
              Fechado
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

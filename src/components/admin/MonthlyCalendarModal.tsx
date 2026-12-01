import React, { useState, useMemo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X, Calendar as CalendarIcon } from 'lucide-react';

interface MonthlyCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedDate: string | null; // "YYYY-MM-DD" ou null quando exibindo todos os próximos
  todayKey: string;
  appointmentDatesSet: Set<string>;
  onSelectDate: (dateKey: string) => void;
  onClearDate?: () => void;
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

const WEEKDAY_HEADERS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export const MonthlyCalendarModal: React.FC<MonthlyCalendarModalProps> = ({
  isOpen,
  onClose,
  selectedDate,
  todayKey,
  appointmentDatesSet,
  onSelectDate,
  onClearDate,
}) => {
  const initialRefDate = selectedDate || todayKey;
  const [viewYear, setViewYear] = useState<number>(() => Number(initialRefDate.split('-')[0]));
  const [viewMonth, setViewMonth] = useState<number>(() => Number(initialRefDate.split('-')[1]) - 1);

  useEffect(() => {
    if (isOpen) {
      const refDate = selectedDate || todayKey;
      const [y, m] = refDate.split('-').map(Number);
      if (y && m) {
        setViewYear(y);
        setViewMonth(m - 1);
      }
    }
  }, [isOpen, selectedDate, todayKey]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Monday = 0, ..., Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ dateKey: string | null; dayNumber: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateKey: null, dayNumber: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const mStr = String(viewMonth + 1).padStart(2, '0');
      const dStr = String(day).padStart(2, '0');
      cells.push({
        dateKey: `${viewYear}-${mStr}-${dStr}`,
        dayNumber: day,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  if (!isOpen) return null;

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const handlePick = (dateKey: string) => {
    onSelectDate(dateKey);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full sm:hidden" />

        {/* Cabeçalho do mês */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
              <CalendarIcon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold font-display text-text-primary">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h3>
              <p className="text-[10.5px] text-[#A3A3A3]">
                Selecione uma data da agenda
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg bg-bg-secondary hover:bg-neutral-800 border border-border-discrete text-neutral-300 hover:text-gold transition-colors"
              aria-label="Mês anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg bg-bg-secondary hover:bg-neutral-800 border border-border-discrete text-neutral-300 hover:text-gold transition-colors"
              aria-label="Próximo mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-bg-secondary ml-1 transition-colors"
              aria-label="Fechar calendário"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Grade mensal */}
        <div className="space-y-2">
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_HEADERS.map((wd) => (
              <span
                key={wd}
                className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 py-1"
              >
                {wd}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.dateKey || cell.dayNumber === null) {
                return <div key={`empty_${idx}`} className="h-10" />;
              }
              const isSelected = cell.dateKey === selectedDate;
              const isToday = cell.dateKey === todayKey;
              const hasApts = appointmentDatesSet.has(cell.dateKey);

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => handlePick(cell.dateKey!)}
                  className={`h-10 rounded-xl flex flex-col items-center justify-center relative transition-all active:scale-95 ${
                    isSelected
                      ? 'bg-gradient-to-b from-gold to-gold-light text-black font-extrabold shadow-gold-sm'
                      : isToday
                      ? 'bg-gold/10 text-gold-light border border-gold/40 font-bold'
                      : 'bg-bg-secondary/50 hover:bg-bg-secondary text-text-primary font-medium'
                  }`}
                >
                  <span className="text-xs leading-none">{cell.dayNumber}</span>
                  <span
                    className={`w-1 h-1 rounded-full mt-1 ${
                      hasApts
                        ? isSelected
                          ? 'bg-black'
                          : 'bg-gold'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Rodapé */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-border-discrete/60">
          <span className="inline-flex items-center gap-1.5 text-[10.5px] text-neutral-400">
            <span className="w-1.5 h-1.5 rounded-full bg-gold" />
            <span>Dias com agendamentos</span>
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            {selectedDate && onClearDate && (
              <button
                type="button"
                onClick={() => {
                  onClearDate();
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-neutral-300 bg-bg-secondary hover:bg-neutral-800 border border-border-discrete transition-colors"
              >
                Limpar
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePick(todayKey)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-gold bg-gold/10 hover:bg-gold/20 border border-gold/30 transition-colors"
            >
              Hoje
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

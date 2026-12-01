import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Check,
  Plus,
  Trash2,
  Save,
  Coffee,
  CalendarOff,
  Sun,
  ChevronDown,
  ChevronRight,
  Copy,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import { AdminUser } from '../../services/authService';
import {
  scheduleService,
  BarberScheduleConfig,
  ScheduleBlock,
  ExtraHours,
  SlotIntervalMinutes,
  ScheduleConflict,
  PRESET_SLOT_INTERVALS,
  MIN_SLOT_INTERVAL_MINUTES,
  MAX_SLOT_INTERVAL_MINUTES,
} from '../../services/scheduleService';

interface AdminHoursProps {
  currentUser: AdminUser;
}

const SHORT_DAY_NAMES: Record<number, string> = {
  1: 'Seg',
  2: 'Ter',
  3: 'Qua',
  4: 'Qui',
  5: 'Sex',
  6: 'Sáb',
  0: 'Dom',
};

export const AdminHours: React.FC<AdminHoursProps> = ({ currentUser }) => {
  const barberId = currentUser.barberId || 'carlos-silva';

  // Estado principal da jornada e intervalo
  const [config, setConfig] = useState<BarberScheduleConfig>(() =>
    scheduleService.getSchedule(barberId)
  );
  const isPresetInterval = (val: number) =>
    (PRESET_SLOT_INTERVALS as readonly number[]).includes(val);
  const [isCustomInterval, setIsCustomInterval] = useState<boolean>(
    () => !isPresetInterval(scheduleService.getSchedule(barberId).slotIntervalMinutes)
  );
  const [customIntervalInput, setCustomIntervalInput] = useState<string>(() => {
    const initial = scheduleService.getSchedule(barberId).slotIntervalMinutes;
    return isPresetInterval(initial) ? '20' : String(initial);
  });
  const [expandedDayOfWeek, setExpandedDayOfWeek] = useState<number | null>(null);

  // Estado de "Copiar para outros dias"
  const [copySourceDayOfWeek, setCopySourceDayOfWeek] = useState<number | null>(null);
  const [copyTargets, setCopyTargets] = useState<number[]>([]);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  // Feedback de validação, conflitos e salvamento
  const [validationErrors, setValidationErrors] = useState<
    Array<{ dayOfWeek: number; dayName: string; message: string }>
  >([]);
  const [conflicts, setConflicts] = useState<ScheduleConflict[]>([]);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Modais de Configurações Adicionais (Bloqueios e Horários Extras)
  const [activeSheet, setActiveSheet] = useState<null | 'blocks' | 'extras'>(null);

  // Formulário de novo Bloqueio
  const [isAddingBlock, setIsAddingBlock] = useState(false);
  const [blockType, setBlockType] = useState<'slot' | 'period' | 'day' | 'range'>('day');
  const [blockDate, setBlockDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [blockEndDate, setBlockEndDate] = useState('');
  const [blockStartTime, setBlockStartTime] = useState('14:00');
  const [blockEndTime, setBlockEndTime] = useState('16:00');
  const [blockReason, setBlockReason] = useState('');
  const [blockFormError, setBlockFormError] = useState<string | null>(null);

  // Formulário de novo Horário Extra
  const [isAddingExtra, setIsAddingExtra] = useState(false);
  const [extraDate, setExtraDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [extraStartTime, setExtraStartTime] = useState('08:00');
  const [extraEndTime, setExtraEndTime] = useState('12:00');
  const [extraReason, setExtraReason] = useState('');
  const [extraFormError, setExtraFormError] = useState<string | null>(null);

  // Carrega horários, bloqueios e turnos extras diretamente do Supabase
  useEffect(() => {
    let active = true;

    const applyLoaded = (loaded: BarberScheduleConfig) => {
      setConfig(loaded);
      const loadedIsCustom = !isPresetInterval(loaded.slotIntervalMinutes);
      setIsCustomInterval(loadedIsCustom);
      setCustomIntervalInput(loadedIsCustom ? String(loaded.slotIntervalMinutes) : '20');
    };

    applyLoaded(scheduleService.getSchedule(barberId));
    setExpandedDayOfWeek(null);
    setCopySourceDayOfWeek(null);
    setCopyTargets([]);
    setValidationErrors([]);
    setConflicts([]);
    setSaveSuccess(false);
    setActiveSheet(null);

    scheduleService.fetchSchedule(barberId, true).then(({ config: remote, error }) => {
      if (!active) return;
      applyLoaded(remote);
      if (error) {
        setValidationErrors([{ dayOfWeek: -1, dayName: 'Conexão', message: error }]);
      }
    });

    return () => {
      active = false;
    };
  }, [barberId]);

  const errorsByDay = useMemo(() => {
    const map = new Map<number, string>();
    for (const err of validationErrors) {
      map.set(err.dayOfWeek, err.message);
    }
    return map;
  }, [validationErrors]);

  // Validação ao vivo do campo numérico personalizado
  const customIntervalValidation = useMemo(() => {
    if (!isCustomInterval) return { valid: true as const, value: config.slotIntervalMinutes };
    const trimmed = customIntervalInput.trim();
    if (!trimmed) {
      return {
        valid: false as const,
        message: `Informe um valor entre ${MIN_SLOT_INTERVAL_MINUTES} e ${MAX_SLOT_INTERVAL_MINUTES} minutos.`,
      };
    }
    const parsed = Number(trimmed);
    const check = scheduleService.validateSlotInterval(parsed);
    if (!check.valid) {
      return { valid: false as const, message: check.message };
    }
    return { valid: true as const, value: parsed };
  }, [isCustomInterval, customIntervalInput, config.slotIntervalMinutes]);

  // Prévia compacta dos horários disponibilizados aos clientes com o intervalo personalizado
  const customIntervalPreview = useMemo(() => {
    if (!isCustomInterval || !customIntervalValidation.valid) return null;
    const step = customIntervalValidation.value;
    const sampleDay = config.weekly.find((d) => d.isOpen && d.openTime && d.closeTime);
    const openMin = sampleDay ? scheduleService.timeToMinutes(sampleDay.openTime) : 9 * 60;
    const closeMin = sampleDay ? scheduleService.timeToMinutes(sampleDay.closeTime) : 19 * 60;
    if (openMin >= closeMin) return null;

    const intervals: Array<{ start: number; end: number }> = [];
    if (sampleDay?.hasBreak && sampleDay.breakStart && sampleDay.breakEnd) {
      const bStart = scheduleService.timeToMinutes(sampleDay.breakStart);
      const bEnd = scheduleService.timeToMinutes(sampleDay.breakEnd);
      if (bStart > openMin && bEnd < closeMin && bStart < bEnd) {
        intervals.push({ start: openMin, end: bStart });
        intervals.push({ start: bEnd, end: closeMin });
      } else {
        intervals.push({ start: openMin, end: closeMin });
      }
    } else {
      intervals.push({ start: openMin, end: closeMin });
    }

    const slots: string[] = [];
    for (const iv of intervals) {
      for (let m = iv.start; m < iv.end; m += step) {
        slots.push(scheduleService.minutesToTime(m));
      }
    }

    return {
      dayLabel: sampleDay ? SHORT_DAY_NAMES[sampleDay.dayOfWeek] : '09:00–19:00',
      rangeLabel: sampleDay ? `${sampleDay.openTime}–${sampleDay.closeTime}` : '09:00–19:00',
      sampleSlots: slots.slice(0, 6),
      totalCount: slots.length,
    };
  }, [isCustomInterval, customIntervalValidation, config.weekly]);

  const handleIntervalChange = (interval: SlotIntervalMinutes) => {
    setSaveSuccess(false);
    setValidationErrors((prev) => prev.filter((e) => e.dayOfWeek !== -1));
    setIsCustomInterval(false);
    setConfig((prev) => ({ ...prev, slotIntervalMinutes: interval }));
  };

  const handleSelectCustomInterval = () => {
    setSaveSuccess(false);
    setValidationErrors((prev) => prev.filter((e) => e.dayOfWeek !== -1));
    setIsCustomInterval(true);
    const trimmed = customIntervalInput.trim();
    const parsed = Number(trimmed);
    if (trimmed && scheduleService.validateSlotInterval(parsed).valid) {
      setConfig((prev) => ({ ...prev, slotIntervalMinutes: parsed }));
    }
  };

  const handleCustomIntervalInputChange = (rawVal: string) => {
    setSaveSuccess(false);
    setValidationErrors((prev) => prev.filter((e) => e.dayOfWeek !== -1));
    // Permite apenas dígitos
    const sanitized = rawVal.replace(/[^\d]/g, '').slice(0, 3);
    setCustomIntervalInput(sanitized);
    const parsed = Number(sanitized);
    if (sanitized && scheduleService.validateSlotInterval(parsed).valid) {
      setConfig((prev) => ({ ...prev, slotIntervalMinutes: parsed }));
    }
  };

  const handleToggleDay = (dayIndex: number) => {
    setSaveSuccess(false);
    setValidationErrors([]);
    setConfig((prev) => {
      const nextWeekly = [...prev.weekly];
      const current = nextWeekly[dayIndex];
      nextWeekly[dayIndex] = {
        ...current,
        isOpen: !current.isOpen,
        openTime: current.openTime || '09:00',
        closeTime: current.closeTime || '19:00',
      };
      return { ...prev, weekly: nextWeekly };
    });
  };

  const handleTimeChange = (
    dayIndex: number,
    field: 'openTime' | 'closeTime' | 'breakStart' | 'breakEnd',
    val: string
  ) => {
    setSaveSuccess(false);
    setValidationErrors([]);
    setConfig((prev) => {
      const nextWeekly = [...prev.weekly];
      nextWeekly[dayIndex] = {
        ...nextWeekly[dayIndex],
        [field]: val,
      };
      return { ...prev, weekly: nextWeekly };
    });
  };

  const handleToggleBreak = (dayIndex: number) => {
    setSaveSuccess(false);
    setValidationErrors([]);
    setConfig((prev) => {
      const nextWeekly = [...prev.weekly];
      const current = nextWeekly[dayIndex];
      nextWeekly[dayIndex] = {
        ...current,
        hasBreak: !current.hasBreak,
        breakStart: current.breakStart || '12:00',
        breakEnd: current.breakEnd || '13:00',
      };
      return { ...prev, weekly: nextWeekly };
    });
  };

  const handleOpenCopyPicker = (dayOfWeek: number) => {
    if (copySourceDayOfWeek === dayOfWeek) {
      setCopySourceDayOfWeek(null);
      setCopyTargets([]);
      return;
    }
    setCopySourceDayOfWeek(dayOfWeek);
    setCopyTargets([]);
  };

  const handleToggleCopyTarget = (targetDayOfWeek: number) => {
    setCopyTargets((prev) =>
      prev.includes(targetDayOfWeek)
        ? prev.filter((d) => d !== targetDayOfWeek)
        : [...prev, targetDayOfWeek]
    );
  };

  const handleApplyCopy = (sourceIndex: number) => {
    if (copyTargets.length === 0) return;
    const source = config.weekly[sourceIndex];
    const copiedCount = copyTargets.length;

    setConfig((prev) => ({
      ...prev,
      weekly: prev.weekly.map((day) => {
        if (!copyTargets.includes(day.dayOfWeek)) return day;
        return {
          ...day,
          isOpen: source.isOpen,
          openTime: source.openTime,
          closeTime: source.closeTime,
          hasBreak: source.hasBreak,
          breakStart: source.breakStart,
          breakEnd: source.breakEnd,
        };
      }),
    }));

    setSaveSuccess(false);
    setValidationErrors([]);
    setCopySourceDayOfWeek(null);
    setCopyTargets([]);
    setCopyFeedback(
      `Configuração copiada para ${copiedCount} ${copiedCount === 1 ? 'dia' : 'dias'}.`
    );
    setTimeout(() => setCopyFeedback(null), 3000);
  };

  // Botão único de salvar alterações no Supabase (com validação completa dos horários e intervalo personalizado)
  const handleSave = async () => {
    if (isSavingSchedule) return;

    const parsedCustom = customIntervalInput.trim()
      ? Number(customIntervalInput.trim())
      : Number.NaN;
    const effectiveConfig: BarberScheduleConfig = isCustomInterval
      ? {
          ...config,
          slotIntervalMinutes: parsedCustom,
        }
      : config;

    const validation = scheduleService.validateScheduleConfig(effectiveConfig);
    if (!validation.valid) {
      setValidationErrors(validation.errors);
      setSaveSuccess(false);
      const firstDayError = validation.errors.find((e) => e.dayOfWeek >= 0);
      if (firstDayError) {
        setExpandedDayOfWeek(firstDayError.dayOfWeek);
      }
      return;
    }

    setValidationErrors([]);
    const detectedConflicts = scheduleService.detectConflictsWithAppointments(
      barberId,
      effectiveConfig
    );
    setConflicts(detectedConflicts);

    setIsSavingSchedule(true);
    try {
      const res = await scheduleService.saveSchedule(barberId, effectiveConfig);
      if (!res.success) {
        setValidationErrors([
          {
            dayOfWeek: -1,
            dayName: 'Salvamento',
            message: res.error || 'Não foi possível salvar os horários.',
          },
        ]);
        return;
      }

      setConfig(scheduleService.getSchedule(barberId));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    } finally {
      setIsSavingSchedule(false);
    }
  };

  // Adicionar Bloqueio no Supabase
  const handleAddBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBlockFormError(null);
    if (!blockDate) return;

    if (blockType === 'range' && blockEndDate && blockEndDate < blockDate) {
      setBlockFormError('A data final deve ser igual ou posterior à data inicial.');
      return;
    }

    if (blockType === 'period') {
      if (scheduleService.timeToMinutes(blockStartTime) >= scheduleService.timeToMinutes(blockEndTime)) {
        setBlockFormError('O horário de término do bloqueio deve ser maior que o início.');
        return;
      }
    }

    const blockData: Omit<ScheduleBlock, 'id' | 'createdAt'> = {
      type: blockType,
      dateKey: blockDate,
      endDateKey: blockType === 'range' ? blockEndDate || blockDate : undefined,
      startTime: blockType === 'slot' || blockType === 'period' ? blockStartTime : undefined,
      endTime: blockType === 'period' ? blockEndTime : undefined,
      reason: blockReason.trim() || undefined,
    };

    const res = await scheduleService.addBlock(barberId, blockData);
    if (!res.success) {
      setBlockFormError(res.error || 'Não foi possível salvar o bloqueio.');
      return;
    }

    const updated = scheduleService.getSchedule(barberId);
    setConfig((prev) => ({ ...prev, blocks: updated.blocks }));

    const detected = scheduleService.detectConflictsWithAppointments(barberId, {
      ...config,
      blocks: updated.blocks,
    });
    setConflicts(detected);

    setIsAddingBlock(false);
    setBlockReason('');
    setBlockEndDate('');
  };

  const handleRemoveBlock = async (id: string) => {
    const res = await scheduleService.removeBlock(barberId, id);
    if (!res.success) {
      setBlockFormError(res.error || 'Não foi possível remover o bloqueio.');
      return;
    }
    const updated = scheduleService.getSchedule(barberId);
    setConfig((prev) => ({ ...prev, blocks: updated.blocks }));
  };

  // Adicionar Horário Extra no Supabase
  const handleAddExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    setExtraFormError(null);
    if (!extraDate || !extraStartTime || !extraEndTime) return;

    if (scheduleService.timeToMinutes(extraStartTime) >= scheduleService.timeToMinutes(extraEndTime)) {
      setExtraFormError('O horário de término deve ser maior que o início.');
      return;
    }

    const extraData: Omit<ExtraHours, 'id' | 'createdAt'> = {
      dateKey: extraDate,
      startTime: extraStartTime,
      endTime: extraEndTime,
      reason: extraReason.trim() || undefined,
    };

    const res = await scheduleService.addExtraHours(barberId, extraData);
    if (!res.success) {
      setExtraFormError(res.error || 'Não foi possível salvar o horário extra.');
      return;
    }

    const updated = scheduleService.getSchedule(barberId);
    setConfig((prev) => ({ ...prev, extraHours: updated.extraHours }));

    setIsAddingExtra(false);
    setExtraReason('');
  };

  const handleRemoveExtra = async (id: string) => {
    const res = await scheduleService.removeExtraHours(barberId, id);
    if (!res.success) {
      setExtraFormError(res.error || 'Não foi possível remover o horário extra.');
      return;
    }
    const updated = scheduleService.getSchedule(barberId);
    setConfig((prev) => ({ ...prev, extraHours: updated.extraHours }));
  };

  const formatDateDisplay = (dateKey: string) => {
    try {
      const [y, m, d] = dateKey.split('-');
      return `${d}/${m}/${y}`;
    } catch {
      return dateKey;
    }
  };

  const blockTypeLabels: Record<ScheduleBlock['type'], string> = {
    day: 'Dia inteiro',
    range: 'Vários dias',
    period: 'Período',
    slot: 'Horário',
  };

  return (
    <div className="space-y-5 pb-4 animate-fadeIn">
      {/* Feedback de cópia rápida */}
      {copyFeedback && (
        <div className="px-3.5 py-2.5 rounded-xl bg-gold/10 border border-gold/30 text-xs text-gold-light flex items-center gap-2 animate-fadeIn">
          <Check className="w-4 h-4 text-gold shrink-0" />
          <span>{copyFeedback}</span>
        </div>
      )}

      {/* Erros de validação ao salvar */}
      {validationErrors.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-300 space-y-1.5 animate-fadeIn">
          <div className="flex items-center gap-2 font-semibold text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>Revise os horários antes de salvar:</span>
          </div>
          <ul className="pl-6 list-disc space-y-0.5 text-[11px] text-rose-300/95">
            {validationErrors.map((err) => (
              <li key={err.dayOfWeek}>{err.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Alerta não-destrutivo de conflitos com agendamentos já confirmados */}
      {conflicts.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-2 animate-fadeIn">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold block">
                {conflicts.length} agendamento(s) existente(s) em conflito
              </strong>
              <p className="text-[11px] text-neutral-300 mt-0.5">
                Reservas já confirmadas foram preservadas. Ajuste ou avise o cliente se necessário.
              </p>
            </div>
          </div>
          <div className="pl-6 space-y-1 text-[11px]">
            {conflicts.map((c) => (
              <div
                key={c.appointmentId}
                className="flex items-center justify-between gap-2 pt-1 border-t border-amber-500/20"
              >
                <span className="truncate">
                  <strong className="text-white">{c.clientName}</strong> ({formatDateDisplay(c.dateKey)} • {c.time})
                </span>
                <span className="text-amber-400/90 shrink-0 text-[10px]">{c.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= 1. INTERVALO ENTRE HORÁRIOS ================= */}
      <section className="space-y-2">
        <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
          Intervalo entre horários
        </h3>

        <div className="p-1.5 rounded-2xl bg-bg-card border border-border-discrete shadow-sm space-y-1.5">
          {/* Opções rápidas: 15, 30, 45 e 60 min */}
          <div className="grid grid-cols-4 gap-1.5">
            {PRESET_SLOT_INTERVALS.map((intVal) => {
              const isSelected = !isCustomInterval && config.slotIntervalMinutes === intVal;
              return (
                <button
                  key={intVal}
                  type="button"
                  onClick={() => handleIntervalChange(intVal)}
                  className={`py-2.5 rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                    isSelected
                      ? 'bg-gradient-to-r from-gold to-gold-light text-black font-bold shadow-gold-sm'
                      : 'text-neutral-400 hover:text-text-primary hover:bg-bg-secondary/70'
                  }`}
                >
                  {intVal} min
                </button>
              );
            })}
          </div>

          {/* Opção Personalizado */}
          <button
            type="button"
            onClick={handleSelectCustomInterval}
            className={`w-full py-2 px-3 rounded-xl text-xs font-semibold transition-all active:scale-[0.99] flex items-center justify-center gap-1.5 ${
              isCustomInterval
                ? 'bg-gradient-to-r from-gold to-gold-light text-black font-bold shadow-gold-sm'
                : 'text-neutral-400 hover:text-text-primary bg-bg-secondary/40 hover:bg-bg-secondary/70'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              {isCustomInterval && customIntervalValidation.valid
                ? `Personalizado (${customIntervalValidation.value} min)`
                : 'Personalizado'}
            </span>
          </button>

          {/* Campo numérico + prévia quando Personalizado está ativo */}
          {isCustomInterval && (
            <div className="p-3 rounded-xl bg-bg-secondary/50 border border-border-discrete/70 space-y-2.5 animate-fadeIn">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="custom-slot-interval"
                  className="text-xs font-medium text-neutral-300 shrink-0"
                >
                  Intervalo desejado
                </label>
                <div className="relative w-28">
                  <input
                    id="custom-slot-interval"
                    type="number"
                    inputMode="numeric"
                    min={MIN_SLOT_INTERVAL_MINUTES}
                    max={MAX_SLOT_INTERVAL_MINUTES}
                    step={1}
                    placeholder="Ex: 20"
                    value={customIntervalInput}
                    onChange={(e) => handleCustomIntervalInputChange(e.target.value)}
                    className={`w-full bg-bg-card border rounded-xl pl-3 pr-10 py-1.5 text-xs font-bold text-text-primary focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                      !customIntervalValidation.valid
                        ? 'border-rose-500/70 focus:border-rose-400'
                        : 'border-border-discrete focus:border-gold'
                    }`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-neutral-400 pointer-events-none">
                    min
                  </span>
                </div>
              </div>

              {!customIntervalValidation.valid ? (
                <p className="text-[11px] text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>{customIntervalValidation.message}</span>
                </p>
              ) : (
                customIntervalPreview &&
                customIntervalPreview.sampleSlots.length > 0 && (
                  <div className="pt-2 border-t border-border-discrete/50 space-y-1.5">
                    <span className="text-[10.5px] text-neutral-400 block">
                      Prévia ({customIntervalPreview.dayLabel}, {customIntervalPreview.rangeLabel}):
                    </span>
                    <div className="flex items-center flex-wrap gap-1.5">
                      {customIntervalPreview.sampleSlots.map((slot) => (
                        <span
                          key={slot}
                          className="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold font-mono bg-bg-card border border-gold/25 text-gold-light"
                        >
                          {slot}
                        </span>
                      ))}
                      {customIntervalPreview.totalCount >
                        customIntervalPreview.sampleSlots.length && (
                        <span className="text-[10.5px] text-neutral-500 font-medium px-1">
                          +{customIntervalPreview.totalCount - customIntervalPreview.sampleSlots.length}{' '}
                          horários
                        </span>
                      )}
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </section>

      {/* ================= 2. JORNADA SEMANAL (7 DIAS EXPANSÍVEIS) ================= */}
      <section className="space-y-2">
        <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
          Jornada semanal
        </h3>

        <div className="rounded-2xl bg-bg-card border border-border-discrete divide-y divide-border-discrete/60 overflow-hidden shadow-sm">
          {config.weekly.map((day, idx) => {
            const isExpanded = expandedDayOfWeek === day.dayOfWeek;
            const dayError = errorsByDay.get(day.dayOfWeek);
            const isCopyingThisDay = copySourceDayOfWeek === day.dayOfWeek;
            const otherDays = config.weekly.filter((d) => d.dayOfWeek !== day.dayOfWeek);

            return (
              <div
                key={day.dayOfWeek}
                className={dayError ? 'bg-rose-500/[0.04]' : undefined}
              >
                {/* Linha compacta do dia */}
                <button
                  type="button"
                  onClick={() => {
                    setExpandedDayOfWeek(isExpanded ? null : day.dayOfWeek);
                    if (isExpanded && isCopyingThisDay) {
                      setCopySourceDayOfWeek(null);
                      setCopyTargets([]);
                    }
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-bg-secondary/50 transition-colors"
                >
                  <div className="min-w-0">
                    <span className="text-sm font-semibold text-text-primary block leading-snug">
                      {day.dayName}
                    </span>
                    <span className="text-[11.5px] text-[#A3A3A3] block truncate mt-0.5">
                      {day.isOpen ? (
                        <>
                          {day.openTime} – {day.closeTime}
                          {day.hasBreak && day.breakStart && day.breakEnd
                            ? ` • Almoço ${day.breakStart}–${day.breakEnd}`
                            : ''}
                        </>
                      ) : (
                        'Sem atendimento'
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        dayError
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                          : day.isOpen
                          ? 'bg-emerald-500/12 text-emerald-400 border-emerald-500/30'
                          : 'bg-bg-secondary text-neutral-500 border-border-discrete'
                      }`}
                    >
                      {dayError ? 'Revisar' : day.isOpen ? 'Aberto' : 'Fechado'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-neutral-500 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-gold' : ''
                      }`}
                    />
                  </div>
                </button>

                {/* Configurações individuais expandidas */}
                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 bg-bg-secondary/35 border-t border-border-discrete/50 space-y-3.5 animate-fadeIn">
                    {/* Ativar / Desativar dia */}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-neutral-200">
                        Atendimento neste dia
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={day.isOpen}
                        onClick={() => handleToggleDay(idx)}
                        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                          day.isOpen ? 'bg-gold' : 'bg-neutral-700'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-black transition-transform ${
                            day.isOpen ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Horário de início e término + Almoço */}
                    {day.isOpen && (
                      <>
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10.5px] font-medium text-neutral-400 mb-1">
                              Início
                            </label>
                            <input
                              type="time"
                              value={day.openTime}
                              onChange={(e) => handleTimeChange(idx, 'openTime', e.target.value)}
                              className="w-full bg-bg-card border border-border-discrete rounded-xl px-3 py-2 text-xs font-semibold text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10.5px] font-medium text-neutral-400 mb-1">
                              Término
                            </label>
                            <input
                              type="time"
                              value={day.closeTime}
                              onChange={(e) => handleTimeChange(idx, 'closeTime', e.target.value)}
                              className="w-full bg-bg-card border border-border-discrete rounded-xl px-3 py-2 text-xs font-semibold text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                            />
                          </div>
                        </div>

                        {/* Intervalo de almoço */}
                        <div className="pt-2.5 border-t border-border-discrete/50 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-medium text-neutral-200 flex items-center gap-1.5">
                              <Coffee className="w-3.5 h-3.5 text-gold" />
                              <span>Intervalo de almoço</span>
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={day.hasBreak}
                              onClick={() => handleToggleBreak(idx)}
                              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                                day.hasBreak ? 'bg-gold' : 'bg-neutral-700'
                              }`}
                            >
                              <span
                                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-black transition-transform ${
                                  day.hasBreak ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          {day.hasBreak && (
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label className="block text-[10.5px] font-medium text-neutral-400 mb-1">
                                  Início do almoço
                                </label>
                                <input
                                  type="time"
                                  value={day.breakStart || '12:00'}
                                  onChange={(e) =>
                                    handleTimeChange(idx, 'breakStart', e.target.value)
                                  }
                                  className="w-full bg-bg-card border border-border-discrete rounded-xl px-3 py-2 text-xs font-semibold text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10.5px] font-medium text-neutral-400 mb-1">
                                  Término do almoço
                                </label>
                                <input
                                  type="time"
                                  value={day.breakEnd || '13:00'}
                                  onChange={(e) =>
                                    handleTimeChange(idx, 'breakEnd', e.target.value)
                                  }
                                  className="w-full bg-bg-card border border-border-discrete rounded-xl px-3 py-2 text-xs font-semibold text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {/* Erro específico deste dia */}
                    {dayError && (
                      <p className="text-[11px] text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        <span>{dayError}</span>
                      </p>
                    )}

                    {/* Copiar configurações para outros dias */}
                    <div className="pt-2 border-t border-border-discrete/50 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpenCopyPicker(day.dayOfWeek)}
                        className="text-xs font-semibold text-gold hover:text-gold-light inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>
                          {isCopyingThisDay
                            ? 'Cancelar cópia'
                            : 'Copiar para outros dias'}
                        </span>
                      </button>

                      {isCopyingThisDay && (
                        <div className="p-3 rounded-xl bg-bg-card border border-border-discrete space-y-2.5 animate-fadeIn">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-neutral-400 font-medium">
                              Selecione os dias de destino:
                            </span>
                            <div className="flex items-center gap-2 text-[10.5px]">
                              <button
                                type="button"
                                onClick={() =>
                                  setCopyTargets(
                                    otherDays
                                      .filter((d) => d.dayOfWeek >= 1 && d.dayOfWeek <= 5)
                                      .map((d) => d.dayOfWeek)
                                  )
                                }
                                className="text-gold hover:underline font-semibold"
                              >
                                Seg–Sex
                              </button>
                              <span className="text-neutral-600">•</span>
                              <button
                                type="button"
                                onClick={() => setCopyTargets(otherDays.map((d) => d.dayOfWeek))}
                                className="text-gold hover:underline font-semibold"
                              >
                                Todos
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-6 gap-1.5">
                            {otherDays.map((target) => {
                              const selected = copyTargets.includes(target.dayOfWeek);
                              return (
                                <button
                                  key={target.dayOfWeek}
                                  type="button"
                                  onClick={() => handleToggleCopyTarget(target.dayOfWeek)}
                                  className={`py-1.5 rounded-lg text-[11px] font-semibold border transition-all ${
                                    selected
                                      ? 'bg-gold text-black border-gold font-bold'
                                      : 'bg-bg-secondary text-neutral-300 border-border-discrete hover:border-gold/40'
                                  }`}
                                >
                                  {SHORT_DAY_NAMES[target.dayOfWeek]}
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={copyTargets.length === 0}
                              onClick={() => handleApplyCopy(idx)}
                              className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-gold text-black hover:bg-gold-light disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                            >
                              Aplicar ({copyTargets.length})
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* ================= 3. CONFIGURAÇÕES ADICIONAIS ================= */}
      <section className="space-y-2">
        <h3 className="px-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
          Configurações adicionais
        </h3>

        <div className="space-y-2">
          {/* Bloqueios e folgas */}
          <button
            type="button"
            onClick={() => {
              setIsAddingBlock(false);
              setBlockFormError(null);
              setActiveSheet('blocks');
            }}
            className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                <CalendarOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-sm font-semibold text-text-primary block truncate">
                  Bloqueios e folgas
                </span>
                <p className="text-[11.5px] text-[#A3A3A3] truncate">
                  {config.blocks.length === 0
                    ? 'Folgas, férias ou horários indisponíveis'
                    : `${config.blocks.length} ${
                        config.blocks.length === 1 ? 'bloqueio ativo' : 'bloqueios ativos'
                      }`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {config.blocks.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-gold/15 border border-gold/30 text-[10px] font-bold text-gold">
                  {config.blocks.length}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-neutral-500" />
            </div>
          </button>

          {/* Horários extras */}
          <button
            type="button"
            onClick={() => {
              setIsAddingExtra(false);
              setExtraFormError(null);
              setActiveSheet('extras');
            }}
            className="w-full px-4 py-3.5 rounded-2xl bg-bg-card border border-border-discrete hover:border-gold/40 hover:bg-bg-secondary/50 active:scale-[0.99] transition-all flex items-center justify-between gap-3 text-left shadow-sm"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold shrink-0">
                <Sun className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-sm font-semibold text-text-primary block truncate">
                  Horários extras
                </span>
                <p className="text-[11.5px] text-[#A3A3A3] truncate">
                  {config.extraHours.length === 0
                    ? 'Turnos adicionais em datas específicas'
                    : `${config.extraHours.length} ${
                        config.extraHours.length === 1
                          ? 'turno extra ativo'
                          : 'turnos extras ativos'
                      }`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {config.extraHours.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold text-emerald-400">
                  {config.extraHours.length}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-neutral-500" />
            </div>
          </button>
        </div>
      </section>

      {/* ================= 4. BOTÃO ÚNICO DE SALVAR ALTERAÇÕES ================= */}
      <div className="pt-1 space-y-2.5">
        {saveSuccess && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2 animate-fadeIn">
            <Check className="w-4 h-4 shrink-0" />
            <span>Horários salvos com sucesso.</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleSave}
          className="w-full py-3 px-4 rounded-2xl text-xs sm:text-sm font-bold bg-gradient-to-r from-gold via-gold-light to-gold text-black shadow-gold-md hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
        >
          {saveSuccess ? (
            <>
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>Alterações salvas</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Salvar alterações</span>
            </>
          )}
        </button>
      </div>

      {/* ================= MODAL: BLOQUEIOS E FOLGAS ================= */}
      {activeSheet === 'blocks' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full sm:hidden" />

            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-discrete">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold">
                  <CalendarOff className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold font-display text-text-primary">
                  Bloqueios e folgas
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-bg-secondary"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isAddingBlock ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setBlockFormError(null);
                    setIsAddingBlock(true);
                  }}
                  className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-gold text-black hover:bg-gold-light active:scale-[0.99] transition-all flex items-center justify-center gap-1.5 shadow-gold-sm"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Novo bloqueio</span>
                </button>

                {config.blocks.length === 0 ? (
                  <p className="text-xs text-neutral-400 text-center py-6">
                    Nenhum bloqueio cadastrado.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {config.blocks.map((block) => (
                      <div
                        key={block.id}
                        className="p-3 rounded-xl bg-bg-secondary/70 border border-border-discrete flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="inline-block px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase bg-gold/15 text-gold border border-gold/30">
                            {blockTypeLabels[block.type]}
                          </span>
                          <p className="text-xs font-semibold text-text-primary mt-1.5">
                            {formatDateDisplay(block.dateKey)}
                            {block.type === 'range' && block.endDateKey
                              ? ` até ${formatDateDisplay(block.endDateKey)}`
                              : ''}
                            {block.type === 'period' && block.startTime && block.endTime
                              ? ` • ${block.startTime}–${block.endTime}`
                              : ''}
                            {block.type === 'slot' && block.startTime
                              ? ` • ${block.startTime}`
                              : ''}
                          </p>
                          {block.reason && (
                            <p className="text-[11px] text-[#A3A3A3] mt-0.5 truncate">
                              {block.reason}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveBlock(block.id)}
                          className="p-2 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                          title="Remover bloqueio"
                          aria-label="Remover bloqueio"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleAddBlock} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'day', label: 'Dia inteiro' },
                    { id: 'range', label: 'Vários dias' },
                    { id: 'period', label: 'Período do dia' },
                    { id: 'slot', label: 'Horário único' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setBlockType(t.id as ScheduleBlock['type'])}
                      className={`p-2 rounded-xl font-semibold border transition-all ${
                        blockType === t.id
                          ? 'bg-gold text-black border-gold font-bold'
                          : 'bg-bg-secondary text-neutral-300 border-border-discrete hover:border-gold/40'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    {blockType === 'range' ? 'Data inicial' : 'Data'}
                  </label>
                  <input
                    type="date"
                    required
                    value={blockDate}
                    onChange={(e) => setBlockDate(e.target.value)}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                  />
                </div>

                {blockType === 'range' && (
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">
                      Data final
                    </label>
                    <input
                      type="date"
                      required
                      min={blockDate}
                      value={blockEndDate}
                      onChange={(e) => setBlockEndDate(e.target.value)}
                      className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                    />
                  </div>
                )}

                {(blockType === 'slot' || blockType === 'period') && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-neutral-400 mb-1">Início</label>
                      <input
                        type="time"
                        required
                        value={blockStartTime}
                        onChange={(e) => setBlockStartTime(e.target.value)}
                        className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                      />
                    </div>
                    {blockType === 'period' && (
                      <div>
                        <label className="block text-[11px] text-neutral-400 mb-1">Término</label>
                        <input
                          type="time"
                          required
                          value={blockEndTime}
                          onChange={(e) => setBlockEndTime(e.target.value)}
                          className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Motivo (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Férias, consulta, folga"
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-600"
                  />
                </div>

                {blockFormError && (
                  <p className="text-[11px] text-rose-400">{blockFormError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingBlock(false)}
                    className="px-3.5 py-2 rounded-xl text-neutral-400 hover:text-white bg-bg-secondary"
                  >
                    Voltar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-gold text-black font-bold hover:bg-gold-light shadow-gold-sm"
                  >
                    Confirmar bloqueio
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL: HORÁRIOS EXTRAS ================= */}
      {activeSheet === 'extras' && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto bg-bg-card border-t sm:border border-border-discrete rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-10 h-1 bg-neutral-700/80 rounded-full sm:hidden" />

            <div className="flex items-center justify-between gap-2 pb-3 border-b border-border-discrete">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-gold/12 border border-gold/25 flex items-center justify-center text-gold">
                  <Sun className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold font-display text-text-primary">
                  Horários extras
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-bg-secondary"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isAddingExtra ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setExtraFormError(null);
                    setIsAddingExtra(true);
                  }}
                  className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-gold text-black hover:bg-gold-light active:scale-[0.99] transition-all flex items-center justify-center gap-1.5 shadow-gold-sm"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Novo horário extra</span>
                </button>

                {config.extraHours.length === 0 ? (
                  <p className="text-xs text-neutral-400 text-center py-6">
                    Nenhum horário extra cadastrado.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {config.extraHours.map((extra) => (
                      <div
                        key={extra.id}
                        className="p-3 rounded-xl bg-bg-secondary/70 border border-border-discrete flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-text-primary">
                            {formatDateDisplay(extra.dateKey)}
                            <span className="text-gold ml-1.5">
                              {extra.startTime} – {extra.endTime}
                            </span>
                          </p>
                          {extra.reason && (
                            <p className="text-[11px] text-[#A3A3A3] mt-0.5 truncate">
                              {extra.reason}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveExtra(extra.id)}
                          className="p-2 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                          title="Remover horário extra"
                          aria-label="Remover horário extra"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleAddExtra} className="space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={extraDate}
                    onChange={(e) => setExtraDate(e.target.value)}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Início</label>
                    <input
                      type="time"
                      required
                      value={extraStartTime}
                      onChange={(e) => setExtraStartTime(e.target.value)}
                      className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Término</label>
                    <input
                      type="time"
                      required
                      value={extraEndTime}
                      onChange={(e) => setExtraEndTime(e.target.value)}
                      className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold [color-scheme:dark]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Observação (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Plantão especial"
                    value={extraReason}
                    onChange={(e) => setExtraReason(e.target.value)}
                    className="w-full bg-bg-secondary border border-border-discrete rounded-xl px-3 py-2 text-text-primary focus:outline-none focus:border-gold placeholder:text-neutral-600"
                  />
                </div>

                {extraFormError && (
                  <p className="text-[11px] text-rose-400">{extraFormError}</p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingExtra(false)}
                    className="px-3.5 py-2 rounded-xl text-neutral-400 hover:text-white bg-bg-secondary"
                  >
                    Voltar
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-gold text-black font-bold hover:bg-gold-light shadow-gold-sm"
                  >
                    Adicionar horário
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

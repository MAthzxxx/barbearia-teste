import { TeamMember } from '../data/barbershopData';
import { appointmentService } from './appointmentService';

export const PRESET_SLOT_INTERVALS = [15, 30, 45, 60] as const;
export const MIN_SLOT_INTERVAL_MINUTES = 5;
export const MAX_SLOT_INTERVAL_MINUTES = 180;

export type SlotIntervalMinutes = number;

export interface WeeklyDaySchedule {
  dayOfWeek: number;       // 0: Domingo, 1: Segunda, ..., 6: Sábado
  dayName: string;         // 'Segunda-feira', etc.
  isOpen: boolean;         // Ativo ou folga regular
  openTime: string;        // "09:00"
  closeTime: string;       // "19:00"
  hasBreak: boolean;       // Tem intervalo de almoço/descanso?
  breakStart?: string;     // "12:00"
  breakEnd?: string;       // "13:00"
}

export type BlockType = 'slot' | 'period' | 'day' | 'range';

export interface ScheduleBlock {
  id: string;
  type: BlockType;
  dateKey: string;         // "YYYY-MM-DD" (início)
  endDateKey?: string;     // "YYYY-MM-DD" (caso seja range de múltiplos dias / férias)
  startTime?: string;      // "14:00" (se slot ou período)
  endTime?: string;        // "16:00" (se período)
  reason?: string;         // Motivo opcional (Ex: "Consulta médica", "Férias", "Compromisso pessoal")
  createdAt: string;
}

export interface ExtraHours {
  id: string;
  dateKey: string;         // "YYYY-MM-DD"
  startTime: string;       // "08:00"
  endTime: string;         // "12:00"
  reason?: string;         // Motivo opcional (Ex: "Atendimento extra pré-feriado")
  createdAt: string;
}

export interface BarberScheduleConfig {
  barberId: string;
  slotIntervalMinutes: SlotIntervalMinutes;
  weekly: WeeklyDaySchedule[];
  blocks: ScheduleBlock[];
  extraHours: ExtraHours[];
  updatedAt: string;
}

const DEFAULT_WEEKLY_SCHEDULE: WeeklyDaySchedule[] = [
  { dayOfWeek: 1, dayName: 'Segunda-feira', isOpen: true, openTime: '09:00', closeTime: '19:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 2, dayName: 'Terça-feira', isOpen: true, openTime: '09:00', closeTime: '19:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 3, dayName: 'Quarta-feira', isOpen: true, openTime: '09:00', closeTime: '19:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 4, dayName: 'Quinta-feira', isOpen: true, openTime: '09:00', closeTime: '19:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 5, dayName: 'Sexta-feira', isOpen: true, openTime: '09:00', closeTime: '19:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 6, dayName: 'Sábado', isOpen: true, openTime: '09:00', closeTime: '18:00', hasBreak: true, breakStart: '12:00', breakEnd: '13:00' },
  { dayOfWeek: 0, dayName: 'Domingo', isOpen: false, openTime: '09:00', closeTime: '13:00', hasBreak: false },
];

export interface ScheduleConflict {
  appointmentId: string;
  clientName: string;
  clientPhone: string;
  dateKey: string;
  time: string;
  durationMinutes: number;
  reason: string;
}

class ScheduleService {
  private getStorageKey(barberId: string): string {
    return `barberstudio_schedule_${barberId}_v1`;
  }

  /**
   * Valida se o intervalo entre horários é um número inteiro válido (entre 5 e 180 minutos).
   */
  public validateSlotInterval(minutes: number): { valid: boolean; message?: string } {
    if (!Number.isFinite(minutes) || !Number.isInteger(minutes)) {
      return {
        valid: false,
        message: 'Informe um número inteiro de minutos para o intervalo.',
      };
    }
    if (minutes < MIN_SLOT_INTERVAL_MINUTES || minutes > MAX_SLOT_INTERVAL_MINUTES) {
      return {
        valid: false,
        message: `O intervalo personalizado deve estar entre ${MIN_SLOT_INTERVAL_MINUTES} e ${MAX_SLOT_INTERVAL_MINUTES} minutos.`,
      };
    }
    return { valid: true };
  }

  /**
   * Retorna as configurações do barbeiro ou o padrão inicial.
   */
  public getSchedule(barberId: string): BarberScheduleConfig {
    try {
      const stored = localStorage.getItem(this.getStorageKey(barberId));
      if (stored) {
        const parsed = JSON.parse(stored) as BarberScheduleConfig;
        const parsedInterval = Number(parsed.slotIntervalMinutes);
        const safeInterval = this.validateSlotInterval(parsedInterval).valid ? parsedInterval : 45;
        return {
          ...parsed,
          barberId,
          slotIntervalMinutes: safeInterval,
          weekly: parsed.weekly || DEFAULT_WEEKLY_SCHEDULE,
          blocks: parsed.blocks || [],
          extraHours: parsed.extraHours || [],
        };
      }
    } catch (e) {
      console.error(`Erro ao carregar horários do barbeiro ${barberId}:`, e);
    }

    return {
      barberId,
      slotIntervalMinutes: 45,
      weekly: JSON.parse(JSON.stringify(DEFAULT_WEEKLY_SCHEDULE)),
      blocks: [],
      extraHours: [],
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Valida intervalo entre horários e jornada semanal (abertura < fechamento e almoço estritamente dentro do expediente).
   */
  public validateScheduleConfig(
    config: BarberScheduleConfig
  ): { valid: boolean; errors: Array<{ dayOfWeek: number; dayName: string; message: string }> } {
    const errors: Array<{ dayOfWeek: number; dayName: string; message: string }> = [];

    const intervalValidation = this.validateSlotInterval(config.slotIntervalMinutes);
    if (!intervalValidation.valid) {
      errors.push({
        dayOfWeek: -1,
        dayName: 'Intervalo entre horários',
        message:
          intervalValidation.message ||
          `Intervalo inválido (use entre ${MIN_SLOT_INTERVAL_MINUTES} e ${MAX_SLOT_INTERVAL_MINUTES} minutos).`,
      });
    }

    for (const day of config.weekly) {
      if (!day.isOpen) continue;

      if (!day.openTime || !day.closeTime) {
        errors.push({
          dayOfWeek: day.dayOfWeek,
          dayName: day.dayName,
          message: `${day.dayName}: informe o horário de início e término do expediente.`,
        });
        continue;
      }

      const openMin = this.timeToMinutes(day.openTime);
      const closeMin = this.timeToMinutes(day.closeTime);

      if (openMin >= closeMin) {
        errors.push({
          dayOfWeek: day.dayOfWeek,
          dayName: day.dayName,
          message: `${day.dayName}: o horário de término (${day.closeTime}) deve ser maior que o início (${day.openTime}).`,
        });
        continue;
      }

      if (day.hasBreak) {
        if (!day.breakStart || !day.breakEnd) {
          errors.push({
            dayOfWeek: day.dayOfWeek,
            dayName: day.dayName,
            message: `${day.dayName}: informe o início e o término do intervalo de almoço.`,
          });
          continue;
        }

        const breakStartMin = this.timeToMinutes(day.breakStart);
        const breakEndMin = this.timeToMinutes(day.breakEnd);

        if (breakStartMin >= breakEndMin) {
          errors.push({
            dayOfWeek: day.dayOfWeek,
            dayName: day.dayName,
            message: `${day.dayName}: o término do almoço (${day.breakEnd}) deve ser maior que o início (${day.breakStart}).`,
          });
        } else if (breakStartMin <= openMin || breakEndMin >= closeMin) {
          errors.push({
            dayOfWeek: day.dayOfWeek,
            dayName: day.dayName,
            message: `${day.dayName}: o almoço (${day.breakStart}–${day.breakEnd}) deve ficar dentro do expediente (${day.openTime}–${day.closeTime}).`,
          });
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Salva as configurações de horário de um barbeiro individual.
   */
  public saveSchedule(barberId: string, config: BarberScheduleConfig): void {
    try {
      const dataToSave: BarberScheduleConfig = {
        ...config,
        barberId,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(this.getStorageKey(barberId), JSON.stringify(dataToSave));
      window.dispatchEvent(new CustomEvent('barberstudio_schedule_updated', { detail: { barberId } }));
    } catch (e) {
      console.error(`Erro ao salvar horários do barbeiro ${barberId}:`, e);
    }
  }

  /**
   * Adiciona um bloqueio/folga ao barbeiro.
   */
  public addBlock(barberId: string, block: Omit<ScheduleBlock, 'id' | 'createdAt'>): ScheduleBlock {
    const config = this.getSchedule(barberId);
    const newBlock: ScheduleBlock = {
      ...block,
      id: `block_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    config.blocks.unshift(newBlock);
    this.saveSchedule(barberId, config);
    return newBlock;
  }

  /**
   * Remove um bloqueio por ID.
   */
  public removeBlock(barberId: string, blockId: string): boolean {
    const config = this.getSchedule(barberId);
    const initialLen = config.blocks.length;
    config.blocks = config.blocks.filter(b => b.id !== blockId);
    if (config.blocks.length !== initialLen) {
      this.saveSchedule(barberId, config);
      return true;
    }
    return false;
  }

  /**
   * Adiciona um horário extra ao barbeiro.
   */
  public addExtraHours(barberId: string, extra: Omit<ExtraHours, 'id' | 'createdAt'>): ExtraHours {
    const config = this.getSchedule(barberId);
    const newExtra: ExtraHours = {
      ...extra,
      id: `extra_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    config.extraHours.unshift(newExtra);
    this.saveSchedule(barberId, config);
    return newExtra;
  }

  /**
   * Remove um horário extra por ID.
   */
  public removeExtraHours(barberId: string, extraId: string): boolean {
    const config = this.getSchedule(barberId);
    const initialLen = config.extraHours.length;
    config.extraHours = config.extraHours.filter(e => e.id !== extraId);
    if (config.extraHours.length !== initialLen) {
      this.saveSchedule(barberId, config);
      return true;
    }
    return false;
  }

  /**
   * Helper: converte "HH:mm" para minutos do dia.
   */
  public timeToMinutes(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  /**
   * Helper: converte minutos para string "HH:mm".
   */
  public minutesToTime(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  /**
   * Verifica se uma data específica ("YYYY-MM-DD") está completamente bloqueada para o barbeiro.
   */
  public isDateBlocked(barberId: string, dateKey: string): { blocked: boolean; reason?: string } {
    const config = this.getSchedule(barberId);

    for (const b of config.blocks) {
      if (b.type === 'day' && b.dateKey === dateKey) {
        return { blocked: true, reason: b.reason || 'Dia bloqueado pelo profissional' };
      }
      if (b.type === 'range' && b.endDateKey) {
        if (dateKey >= b.dateKey && dateKey <= b.endDateKey) {
          return { blocked: true, reason: b.reason || 'Período de folga / férias' };
        }
      }
    }

    return { blocked: false };
  }

  /**
   * Verifica se o barbeiro trabalha no dia (levando em conta folga regular e horários extras).
   */
  public isBarberWorkingOnDate(barberId: string, dateKey: string, dayOfWeek: number): boolean {
    // 1. Bloqueio de dia inteiro ou range tem prioridade máxima
    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return false;

    const config = this.getSchedule(barberId);

    // 2. Horário extra para a data? Se houver horário extra nessa data, ele trabalha!
    const hasExtra = config.extraHours.some(e => e.dateKey === dateKey);
    if (hasExtra) return true;

    // 3. Verifica escala semanal regular
    const weeklyDay = config.weekly.find(w => w.dayOfWeek === dayOfWeek);
    return !!weeklyDay?.isOpen;
  }

  /**
   * Retorna os blocos e intervalos de trabalho válidos para um barbeiro em uma data.
   * Pode ser o horário semanal regular ou horário extra, descontando intervalo de almoço.
   */
  public getWorkingIntervalsForDate(
    barberId: string,
    dateKey: string,
    dayOfWeek: number
  ): Array<{ startMin: number; endMin: number }> {
    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return [];

    const config = this.getSchedule(barberId);
    const intervals: Array<{ startMin: number; endMin: number }> = [];

    // 1. Horários extras para esta data
    const extras = config.extraHours.filter(e => e.dateKey === dateKey);
    for (const ex of extras) {
      intervals.push({
        startMin: this.timeToMinutes(ex.startTime),
        endMin: this.timeToMinutes(ex.endTime),
      });
    }

    // 2. Horário semanal regular (se o dia estiver aberto)
    const weeklyDay = config.weekly.find(w => w.dayOfWeek === dayOfWeek);
    if (weeklyDay && weeklyDay.isOpen && weeklyDay.openTime && weeklyDay.closeTime) {
      const openMin = this.timeToMinutes(weeklyDay.openTime);
      const closeMin = this.timeToMinutes(weeklyDay.closeTime);

      if (weeklyDay.hasBreak && weeklyDay.breakStart && weeklyDay.breakEnd) {
        const breakStartMin = this.timeToMinutes(weeklyDay.breakStart);
        const breakEndMin = this.timeToMinutes(weeklyDay.breakEnd);

        // Turno 1: openMin até breakStartMin
        if (breakStartMin > openMin) {
          intervals.push({ startMin: openMin, endMin: breakStartMin });
        }
        // Turno 2: breakEndMin até closeMin
        if (closeMin > breakEndMin) {
          intervals.push({ startMin: breakEndMin, endMin: closeMin });
        }
      } else {
        intervals.push({ startMin: openMin, endMin: closeMin });
      }
    }

    return intervals;
  }

  /**
   * Verifica se um intervalo de atendimento [startMin, endMin] colide com algum bloqueio do barbeiro.
   */
  public isIntervalBlockedByBarber(
    barberId: string,
    dateKey: string,
    startMin: number,
    endMin: number
  ): { blocked: boolean; reason?: string } {
    const config = this.getSchedule(barberId);

    // 1. Bloqueios de dia ou range
    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return dateBlock;

    // 2. Bloqueios parciais (slot ou período)
    for (const b of config.blocks) {
      if (b.dateKey !== dateKey) continue;

      if (b.type === 'slot' && b.startTime) {
        const bStart = this.timeToMinutes(b.startTime);
        // Bloqueio de slot ocupa pelo menos o intervalo de agendamento (ou 30 min)
        const bEnd = bStart + config.slotIntervalMinutes;
        if (Math.max(startMin, bStart) < Math.min(endMin, bEnd)) {
          return { blocked: true, reason: b.reason || `Horário ${b.startTime} bloqueado` };
        }
      }

      if (b.type === 'period' && b.startTime && b.endTime) {
        const bStart = this.timeToMinutes(b.startTime);
        const bEnd = this.timeToMinutes(b.endTime);
        if (Math.max(startMin, bStart) < Math.min(endMin, bEnd)) {
          return { blocked: true, reason: b.reason || `Período ${b.startTime} - ${b.endTime} bloqueado` };
        }
      }
    }

    return { blocked: false };
  }

  /**
   * Verifica se um intervalo [startMin, endMin] respeita integralmente o expediente,
   * não invade o intervalo de almoço e não colide com bloqueios do barbeiro.
   */
  public isIntervalWithinWorkingSchedule(
    barberId: string,
    dateKey: string,
    startMin: number,
    endMin: number
  ): { allowed: boolean; reason?: string } {
    if (endMin <= startMin) {
      return { allowed: false, reason: 'Duração inválida para o atendimento.' };
    }

    const blockCheck = this.isIntervalBlockedByBarber(barberId, dateKey, startMin, endMin);
    if (blockCheck.blocked) {
      return { allowed: false, reason: blockCheck.reason || 'Horário bloqueado pelo profissional.' };
    }

    const [y, m, d] = dateKey.split('-').map(Number);
    const dayOfWeek = new Date(y, (m || 1) - 1, d || 1).getDay();
    const intervals = this.getWorkingIntervalsForDate(barberId, dateKey, dayOfWeek);

    if (intervals.length === 0) {
      return { allowed: false, reason: 'O profissional não atende nesta data.' };
    }

    const fitsInSomeInterval = intervals.some(
      (interval) => startMin >= interval.startMin && endMin <= interval.endMin
    );

    if (!fitsInSomeInterval) {
      return {
        allowed: false,
        reason: 'Este horário está fora do expediente ou invade o intervalo de almoço.',
      };
    }

    return { allowed: true };
  }

  /**
   * Gera a lista de horários (slots) disponíveis para um barbeiro específico numa data,
   * respeitando frequência de slots (15, 30, 45, 60 min), expediente, almoço, bloqueios e folgas.
   */
  public getAvailableSlotsForBarber(
    barberId: string,
    dateKey: string,
    dayOfWeek: number,
    requiredDurationMinutes: number = 30
  ): string[] {
    const config = this.getSchedule(barberId);
    const intervals = this.getWorkingIntervalsForDate(barberId, dateKey, dayOfWeek);
    if (intervals.length === 0) return [];

    const rawFreq = Number(config.slotIntervalMinutes);
    const slotFreq = this.validateSlotInterval(rawFreq).valid ? rawFreq : 45;
    const candidates = new Set<string>();

    for (const interval of intervals) {
      for (let min = interval.startMin; min + requiredDurationMinutes <= interval.endMin; min += slotFreq) {
        const slotEndMin = min + requiredDurationMinutes;
        // Não pode ultrapassar o encerramento do turno
        if (slotEndMin > interval.endMin) continue;

        // Não pode colidir com bloqueios manuais
        const blockCheck = this.isIntervalBlockedByBarber(barberId, dateKey, min, slotEndMin);
        if (blockCheck.blocked) continue;

        // Não pode colidir com agendamentos já existentes desse barbeiro
        if (appointmentService.isBarberBusy(barberId, dateKey, min, slotEndMin)) continue;

        candidates.add(this.minutesToTime(min));
      }
    }

    return Array.from(candidates).sort((a, b) => this.timeToMinutes(a) - this.timeToMinutes(b));
  }

  /**
   * Verifica se a disponibilidade geral (com ou sem barbeiro específico) possui slots disponíveis.
   */
  public getCombinedAvailableSlots(
    dateKey: string,
    dayOfWeek: number,
    requiredDurationMinutes: number,
    selectedBarber: TeamMember | null,
    allowedBarbers: TeamMember[]
  ): string[] {
    if (selectedBarber) {
      return this.getAvailableSlotsForBarber(selectedBarber.id, dateKey, dayOfWeek, requiredDurationMinutes);
    }

    // Se nenhum barbeiro selecionado (ou qualquer profissional), une slots de todos os barbeiros autorizados
    const allSlots = new Set<string>();
    for (const barber of allowedBarbers) {
      const barberSlots = this.getAvailableSlotsForBarber(barber.id, dateKey, dayOfWeek, requiredDurationMinutes);
      barberSlots.forEach(s => allSlots.add(s));
    }

    return Array.from(allSlots).sort((a, b) => this.timeToMinutes(a) - this.timeToMinutes(b));
  }

  /**
   * Checa se mudanças de horário propostas entram em conflito com agendamentos já confirmados do barbeiro.
   * Não cancela nada, apenas retorna a lista de conflitos para alerta visual.
   */
  public detectConflictsWithAppointments(
    barberId: string,
    newConfig: BarberScheduleConfig
  ): ScheduleConflict[] {
    const activeAppointments = appointmentService.getActive().filter(apt => apt.barberId === barberId);
    if (activeAppointments.length === 0) return [];

    const conflicts: ScheduleConflict[] = [];

    for (const apt of activeAppointments) {
      // 1. Checa se o dia inteiro está bloqueado na nova config
      for (const b of newConfig.blocks) {
        if (b.type === 'day' && b.dateKey === apt.dateKey) {
          conflicts.push({
            appointmentId: apt.id,
            clientName: apt.clientName,
            clientPhone: apt.clientPhone,
            dateKey: apt.dateKey,
            time: apt.time,
            durationMinutes: apt.totalDurationMinutes,
            reason: `Data ${apt.dateKey} bloqueada pelo motivo: "${b.reason || 'Folga'}"`,
          });
          break;
        }
        if (b.type === 'range' && b.endDateKey && apt.dateKey >= b.dateKey && apt.dateKey <= b.endDateKey) {
          conflicts.push({
            appointmentId: apt.id,
            clientName: apt.clientName,
            clientPhone: apt.clientPhone,
            dateKey: apt.dateKey,
            time: apt.time,
            durationMinutes: apt.totalDurationMinutes,
            reason: `Data dentro do período de férias/folga prolongada (${b.dateKey} a ${b.endDateKey})`,
          });
          break;
        }

        // Checa bloqueio de horário/período
        if (b.dateKey === apt.dateKey) {
          if (b.type === 'slot' && b.startTime) {
            const bStart = this.timeToMinutes(b.startTime);
            const bEnd = bStart + newConfig.slotIntervalMinutes;
            if (Math.max(apt.startMinutes, bStart) < Math.min(apt.endMinutes, bEnd)) {
              conflicts.push({
                appointmentId: apt.id,
                clientName: apt.clientName,
                clientPhone: apt.clientPhone,
                dateKey: apt.dateKey,
                time: apt.time,
                durationMinutes: apt.totalDurationMinutes,
                reason: `Conflito com horário bloqueado (${b.startTime})`,
              });
              break;
            }
          }
          if (b.type === 'period' && b.startTime && b.endTime) {
            const bStart = this.timeToMinutes(b.startTime);
            const bEnd = this.timeToMinutes(b.endTime);
            if (Math.max(apt.startMinutes, bStart) < Math.min(apt.endMinutes, bEnd)) {
              conflicts.push({
                appointmentId: apt.id,
                clientName: apt.clientName,
                clientPhone: apt.clientPhone,
                dateKey: apt.dateKey,
                time: apt.time,
                durationMinutes: apt.totalDurationMinutes,
                reason: `Conflito com período bloqueado (${b.startTime} às ${b.endTime})`,
              });
              break;
            }
          }
        }
      }

      // 2. Checa se o dia semanal foi desativado ou horário de expediente alterado
      const [year, month, day] = apt.dateKey.split('-').map(Number);
      const aptDate = new Date(year, month - 1, day);
      const dayOfWeek = aptDate.getDay();

      const weeklyDay = newConfig.weekly.find(w => w.dayOfWeek === dayOfWeek);
      const isExtra = newConfig.extraHours.some(e => e.dateKey === apt.dateKey);

      if (!isExtra && weeklyDay) {
        if (!weeklyDay.isOpen) {
          conflicts.push({
            appointmentId: apt.id,
            clientName: apt.clientName,
            clientPhone: apt.clientPhone,
            dateKey: apt.dateKey,
            time: apt.time,
            durationMinutes: apt.totalDurationMinutes,
            reason: `Dia da semana (${weeklyDay.dayName}) foi configurado como não atendido/folga`,
          });
          continue;
        }

        const openMin = this.timeToMinutes(weeklyDay.openTime);
        const closeMin = this.timeToMinutes(weeklyDay.closeTime);

        if (apt.startMinutes < openMin || apt.endMinutes > closeMin) {
          conflicts.push({
            appointmentId: apt.id,
            clientName: apt.clientName,
            clientPhone: apt.clientPhone,
            dateKey: apt.dateKey,
            time: apt.time,
            durationMinutes: apt.totalDurationMinutes,
            reason: `Agendamento fora do novo expediente (${weeklyDay.openTime} às ${weeklyDay.closeTime})`,
          });
          continue;
        }

        if (weeklyDay.hasBreak && weeklyDay.breakStart && weeklyDay.breakEnd) {
          const bStart = this.timeToMinutes(weeklyDay.breakStart);
          const bEnd = this.timeToMinutes(weeklyDay.breakEnd);
          if (Math.max(apt.startMinutes, bStart) < Math.min(apt.endMinutes, bEnd)) {
            conflicts.push({
              appointmentId: apt.id,
              clientName: apt.clientName,
              clientPhone: apt.clientPhone,
              dateKey: apt.dateKey,
              time: apt.time,
              durationMinutes: apt.totalDurationMinutes,
              reason: `Agendamento coincide com o horário de almoço/intervalo (${weeklyDay.breakStart} às ${weeklyDay.breakEnd})`,
            });
          }
        }
      }
    }

    // Remove eventuais duplicados para o mesmo appointmentId
    const uniqueConflicts: ScheduleConflict[] = [];
    const seenIds = new Set<string>();
    for (const c of conflicts) {
      if (!seenIds.has(c.appointmentId)) {
        seenIds.add(c.appointmentId);
        uniqueConflicts.push(c);
      }
    }

    return uniqueConflicts;
  }
}

export const scheduleService = new ScheduleService();

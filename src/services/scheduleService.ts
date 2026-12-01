import type { RealtimeChannel } from '@supabase/supabase-js';
import { BusinessScheduleDay, TeamMember } from '../data/barbershopData';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import { appointmentService } from './appointmentService';

export const SCHEDULE_UPDATED_EVENT = 'barberstudio_schedule_updated';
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
  reason?: string;         // Motivo opcional
  createdAt: string;
}

export interface ExtraHours {
  id: string;
  dateKey: string;         // "YYYY-MM-DD"
  startTime: string;       // "08:00"
  endTime: string;         // "12:00"
  reason?: string;         // Motivo opcional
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

export interface ScheduleConflict {
  appointmentId: string;
  clientName: string;
  clientPhone: string;
  dateKey: string;
  time: string;
  durationMinutes: number;
  reason: string;
}

interface BarberScheduleRow {
  barber_id: string;
  slot_interval_minutes: number;
  weekly: unknown;
  updated_at: string;
}

interface ScheduleBlockRow {
  id: string;
  barber_id: string;
  type: BlockType;
  date_key: string;
  end_date_key: string | null;
  start_time: string | null;
  end_time: string | null;
  reason: string | null;
  created_at: string;
}

interface ExtraHoursRow {
  id: string;
  barber_id: string;
  date_key: string;
  start_time: string;
  end_time: string;
  reason: string | null;
  created_at: string;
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

function cloneDefaultSchedule(barberId: string): BarberScheduleConfig {
  return {
    barberId,
    slotIntervalMinutes: 45,
    weekly: JSON.parse(JSON.stringify(DEFAULT_WEEKLY_SCHEDULE)),
    blocks: [],
    extraHours: [],
    updatedAt: '',
  };
}

function mapBlockRow(row: ScheduleBlockRow): ScheduleBlock {
  return {
    id: row.id,
    type: row.type,
    dateKey: row.date_key,
    endDateKey: row.end_date_key || undefined,
    startTime: row.start_time || undefined,
    endTime: row.end_time || undefined,
    reason: row.reason || undefined,
    createdAt: row.created_at,
  };
}

function mapExtraRow(row: ExtraHoursRow): ExtraHours {
  return {
    id: row.id,
    dateKey: row.date_key,
    startTime: row.start_time,
    endTime: row.end_time,
    reason: row.reason || undefined,
    createdAt: row.created_at,
  };
}

function formatHourShort(hhmm: string): string {
  const [h, m] = String(hhmm || '09:00').split(':');
  return m && m !== '00' ? `${h}h${m}` : `${h}h`;
}

function translateScheduleDbError(error: { code?: string; message?: string } | null): string {
  if (!error) return 'Não foi possível salvar os horários no banco de dados.';
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();

  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return 'Você só tem permissão para alterar seus próprios horários de atendimento.';
  }
  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('load failed')) {
    return 'Sem conexão com o banco de dados. Verifique sua internet e tente novamente.';
  }
  return 'Erro ao salvar configuração de horários no Supabase. Tente novamente.';
}

class ScheduleService {
  private cacheByBarber = new Map<string, BarberScheduleConfig>();
  private inFlightByBarber = new Map<
    string,
    Promise<{ config: BarberScheduleConfig; error?: string }>
  >();
  private realtimeChannel: RealtimeChannel | null = null;

  private emitUpdated(barberId?: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SCHEDULE_UPDATED_EVENT, { detail: { barberId } }));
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
   * Retorna a configuração de horários em memória do barbeiro (carregada do Supabase).
   */
  public getSchedule(barberId: string): BarberScheduleConfig {
    const cached = this.cacheByBarber.get(barberId);
    if (cached) {
      return {
        ...cached,
        weekly: cached.weekly.map((d) => ({ ...d })),
        blocks: cached.blocks.map((b) => ({ ...b })),
        extraHours: cached.extraHours.map((e) => ({ ...e })),
      };
    }
    return cloneDefaultSchedule(barberId);
  }

  /**
   * Carrega horários, bloqueios e horários extras de um barbeiro diretamente do Supabase.
   */
  public async fetchSchedule(
    barberId: string,
    forceRefresh: boolean = false
  ): Promise<{ config: BarberScheduleConfig; error?: string }> {
    if (!barberId) return { config: cloneDefaultSchedule('') };

    if (!isSupabaseConfigured || !supabase) {
      return {
        config: this.getSchedule(barberId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const existing = this.inFlightByBarber.get(barberId);
      if (existing) return existing;
    }

    const request = (async (): Promise<{ config: BarberScheduleConfig; error?: string }> => {
      try {
        const [scheduleRes, blocksRes, extrasRes] = await Promise.all([
          supabase
            .from('barber_schedules')
            .select('barber_id, slot_interval_minutes, weekly, updated_at')
            .eq('barber_id', barberId)
            .maybeSingle(),
          supabase
            .from('schedule_blocks')
            .select('id, barber_id, type, date_key, end_date_key, start_time, end_time, reason, created_at')
            .eq('barber_id', barberId)
            .order('created_at', { ascending: false }),
          supabase
            .from('extra_hours')
            .select('id, barber_id, date_key, start_time, end_time, reason, created_at')
            .eq('barber_id', barberId)
            .order('created_at', { ascending: false }),
        ]);

        if (scheduleRes.error || blocksRes.error || extrasRes.error) {
          console.error('[ScheduleService] Erro ao carregar horários:', {
            scheduleError: scheduleRes.error,
            blocksError: blocksRes.error,
            extrasError: extrasRes.error,
          });
          return {
            config: this.getSchedule(barberId),
            error: 'Não foi possível carregar os horários do banco de dados.',
          };
        }

        const base = cloneDefaultSchedule(barberId);
        const schedRow = scheduleRes.data as BarberScheduleRow | null;
        if (schedRow) {
          const parsedInterval = Number(schedRow.slot_interval_minutes);
          base.slotIntervalMinutes = this.validateSlotInterval(parsedInterval).valid
            ? parsedInterval
            : 45;
          if (Array.isArray(schedRow.weekly) && schedRow.weekly.length > 0) {
            base.weekly = schedRow.weekly as WeeklyDaySchedule[];
          }
          base.updatedAt = schedRow.updated_at || '';
        }

        base.blocks = Array.isArray(blocksRes.data)
          ? (blocksRes.data as ScheduleBlockRow[]).map(mapBlockRow)
          : [];
        base.extraHours = Array.isArray(extrasRes.data)
          ? (extrasRes.data as ExtraHoursRow[]).map(mapExtraRow)
          : [];

        this.cacheByBarber.set(barberId, base);
        this.emitUpdated(barberId);
        return { config: this.getSchedule(barberId) };
      } catch (err) {
        console.error('[ScheduleService] Falha de conexão ao carregar horários:', err);
        return {
          config: this.getSchedule(barberId),
          error: 'Erro de conexão ao carregar os horários.',
        };
      } finally {
        this.inFlightByBarber.delete(barberId);
      }
    })();

    this.inFlightByBarber.set(barberId, request);
    return request;
  }

  /**
   * Carrega em lote os horários, bloqueios e turnos extras de todos os barbeiros ativos.
   */
  public async fetchAllPublicSchedules(barberIds: string[]): Promise<void> {
    if (!isSupabaseConfigured || !supabase || barberIds.length === 0) return;

    try {
      const [schedulesRes, blocksRes, extrasRes] = await Promise.all([
        supabase
          .from('barber_schedules')
          .select('barber_id, slot_interval_minutes, weekly, updated_at')
          .in('barber_id', barberIds),
        supabase
          .from('schedule_blocks')
          .select('id, barber_id, type, date_key, end_date_key, start_time, end_time, reason, created_at')
          .in('barber_id', barberIds)
          .order('created_at', { ascending: false }),
        supabase
          .from('extra_hours')
          .select('id, barber_id, date_key, start_time, end_time, reason, created_at')
          .in('barber_id', barberIds)
          .order('created_at', { ascending: false }),
      ]);

      if (schedulesRes.error || blocksRes.error || extrasRes.error) {
        console.warn('[ScheduleService] Aviso ao carregar grade pública:', {
          schedulesError: schedulesRes.error,
          blocksError: blocksRes.error,
          extrasError: extrasRes.error,
        });
        return;
      }

      const scheduleMap = new Map<string, BarberScheduleRow>();
      for (const row of (schedulesRes.data || []) as BarberScheduleRow[]) {
        scheduleMap.set(row.barber_id, row);
      }

      const blocksByBarber = new Map<string, ScheduleBlock[]>();
      for (const row of (blocksRes.data || []) as ScheduleBlockRow[]) {
        const list = blocksByBarber.get(row.barber_id) || [];
        list.push(mapBlockRow(row));
        blocksByBarber.set(row.barber_id, list);
      }

      const extrasByBarber = new Map<string, ExtraHours[]>();
      for (const row of (extrasRes.data || []) as ExtraHoursRow[]) {
        const list = extrasByBarber.get(row.barber_id) || [];
        list.push(mapExtraRow(row));
        extrasByBarber.set(row.barber_id, list);
      }

      for (const bId of barberIds) {
        const cfg = cloneDefaultSchedule(bId);
        const sRow = scheduleMap.get(bId);
        if (sRow) {
          const parsedInterval = Number(sRow.slot_interval_minutes);
          cfg.slotIntervalMinutes = this.validateSlotInterval(parsedInterval).valid
            ? parsedInterval
            : 45;
          if (Array.isArray(sRow.weekly) && sRow.weekly.length > 0) {
            cfg.weekly = sRow.weekly as WeeklyDaySchedule[];
          }
          cfg.updatedAt = sRow.updated_at || '';
        }
        cfg.blocks = blocksByBarber.get(bId) || [];
        cfg.extraHours = extrasByBarber.get(bId) || [];
        this.cacheByBarber.set(bId, cfg);
      }

      this.emitUpdated();
    } catch (err) {
      console.error('[ScheduleService] Falha ao carregar grade pública:', err);
    }
  }

  /**
   * Assina alterações em tempo real em barber_schedules, schedule_blocks e extra_hours.
   */
  public subscribeRealtime(): () => void {
    if (!isSupabaseConfigured || !supabase) return () => {};
    if (this.realtimeChannel) return () => {};

    const handleChange = (payload: any) => {
      const bId = payload?.new?.barber_id || payload?.old?.barber_id;
      if (bId) {
        void this.fetchSchedule(bId, true);
      } else {
        const cachedIds = Array.from(this.cacheByBarber.keys());
        if (cachedIds.length > 0) {
          void this.fetchAllPublicSchedules(cachedIds);
        }
      }
    };

    const channel = supabase
      .channel('schedules-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'barber_schedules' }, handleChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'schedule_blocks' }, handleChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'extra_hours' }, handleChange)
      .subscribe();

    this.realtimeChannel = channel;

    return () => {
      if (this.realtimeChannel && supabase) {
        const ch = this.realtimeChannel;
        this.realtimeChannel = null;
        void supabase.removeChannel(ch);
      }
    };
  }

  /**
   * Converte a jornada semanal de um barbeiro (ex.: principal) para o formato de exibição pública.
   */
  public toPublicBusinessSchedule(barberId: string): BusinessScheduleDay[] | null {
    const cached = this.cacheByBarber.get(barberId);
    if (!cached || !cached.weekly || cached.weekly.length === 0) return null;

    return cached.weekly.map((day) => ({
      dayOfWeek: day.dayOfWeek,
      dayLabel: day.dayName,
      isOpen: day.isOpen,
      openTime: day.isOpen ? day.openTime : undefined,
      closeTime: day.isOpen ? day.closeTime : undefined,
      displayHours: day.isOpen
        ? `${formatHourShort(day.openTime)} às ${formatHourShort(day.closeTime)}`
        : 'Fechado',
    }));
  }

  /**
   * Valida intervalo entre horários e jornada semanal.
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
   * Salva o intervalo e a jornada semanal do barbeiro autenticado em public.barber_schedules.
   */
  public async saveSchedule(
    barberId: string,
    config: BarberScheduleConfig
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const { data, error } = await supabase
        .from('barber_schedules')
        .upsert(
          {
            barber_id: barberId,
            slot_interval_minutes: config.slotIntervalMinutes,
            weekly: config.weekly,
          },
          { onConflict: 'barber_id' }
        )
        .select('barber_id, slot_interval_minutes, weekly, updated_at')
        .single();

      if (error || !data) {
        console.error(`[ScheduleService] Erro ao salvar horários de ${barberId}:`, error);
        return { success: false, error: translateScheduleDbError(error) };
      }

      const current = this.getSchedule(barberId);
      const updated: BarberScheduleConfig = {
        ...current,
        barberId,
        slotIntervalMinutes: Number(data.slot_interval_minutes),
        weekly: Array.isArray(data.weekly) ? (data.weekly as WeeklyDaySchedule[]) : config.weekly,
        updatedAt: data.updated_at || new Date().toISOString(),
      };
      this.cacheByBarber.set(barberId, updated);
      this.emitUpdated(barberId);
      return { success: true };
    } catch (err: any) {
      console.error(`[ScheduleService] Falha ao salvar horários de ${barberId}:`, err);
      return { success: false, error: translateScheduleDbError(err) };
    }
  }

  /**
   * Adiciona um bloqueio/folga em public.schedule_blocks.
   */
  public async addBlock(
    barberId: string,
    block: Omit<ScheduleBlock, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; block?: ScheduleBlock; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    const id = `block_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    try {
      const { data, error } = await supabase
        .from('schedule_blocks')
        .insert({
          id,
          barber_id: barberId,
          type: block.type,
          date_key: block.dateKey,
          end_date_key: block.endDateKey || null,
          start_time: block.startTime || null,
          end_time: block.endTime || null,
          reason: block.reason || null,
        })
        .select('id, barber_id, type, date_key, end_date_key, start_time, end_time, reason, created_at')
        .single();

      if (error || !data) {
        console.error('[ScheduleService] Erro ao adicionar bloqueio:', error);
        return { success: false, error: translateScheduleDbError(error) };
      }

      const created = mapBlockRow(data as ScheduleBlockRow);
      const current = this.getSchedule(barberId);
      current.blocks = [created, ...current.blocks];
      this.cacheByBarber.set(barberId, current);
      this.emitUpdated(barberId);
      return { success: true, block: created };
    } catch (err: any) {
      console.error('[ScheduleService] Falha ao adicionar bloqueio:', err);
      return { success: false, error: translateScheduleDbError(err) };
    }
  }

  /**
   * Remove um bloqueio em public.schedule_blocks.
   */
  public async removeBlock(
    barberId: string,
    blockId: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const { error } = await supabase
        .from('schedule_blocks')
        .delete()
        .eq('barber_id', barberId)
        .eq('id', blockId);

      if (error) {
        console.error('[ScheduleService] Erro ao remover bloqueio:', error);
        return { success: false, error: translateScheduleDbError(error) };
      }

      const current = this.getSchedule(barberId);
      current.blocks = current.blocks.filter((b) => b.id !== blockId);
      this.cacheByBarber.set(barberId, current);
      this.emitUpdated(barberId);
      return { success: true };
    } catch (err: any) {
      console.error('[ScheduleService] Falha ao remover bloqueio:', err);
      return { success: false, error: translateScheduleDbError(err) };
    }
  }

  /**
   * Adiciona um horário extra em public.extra_hours.
   */
  public async addExtraHours(
    barberId: string,
    extra: Omit<ExtraHours, 'id' | 'createdAt'>
  ): Promise<{ success: boolean; extra?: ExtraHours; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    const id = `extra_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    try {
      const { data, error } = await supabase
        .from('extra_hours')
        .insert({
          id,
          barber_id: barberId,
          date_key: extra.dateKey,
          start_time: extra.startTime,
          end_time: extra.endTime,
          reason: extra.reason || null,
        })
        .select('id, barber_id, date_key, start_time, end_time, reason, created_at')
        .single();

      if (error || !data) {
        console.error('[ScheduleService] Erro ao adicionar horário extra:', error);
        return { success: false, error: translateScheduleDbError(error) };
      }

      const created = mapExtraRow(data as ExtraHoursRow);
      const current = this.getSchedule(barberId);
      current.extraHours = [created, ...current.extraHours];
      this.cacheByBarber.set(barberId, current);
      this.emitUpdated(barberId);
      return { success: true, extra: created };
    } catch (err: any) {
      console.error('[ScheduleService] Falha ao adicionar horário extra:', err);
      return { success: false, error: translateScheduleDbError(err) };
    }
  }

  /**
   * Remove um horário extra em public.extra_hours.
   */
  public async removeExtraHours(
    barberId: string,
    extraId: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const { error } = await supabase
        .from('extra_hours')
        .delete()
        .eq('barber_id', barberId)
        .eq('id', extraId);

      if (error) {
        console.error('[ScheduleService] Erro ao remover horário extra:', error);
        return { success: false, error: translateScheduleDbError(error) };
      }

      const current = this.getSchedule(barberId);
      current.extraHours = current.extraHours.filter((e) => e.id !== extraId);
      this.cacheByBarber.set(barberId, current);
      this.emitUpdated(barberId);
      return { success: true };
    } catch (err: any) {
      console.error('[ScheduleService] Falha ao remover horário extra:', err);
      return { success: false, error: translateScheduleDbError(err) };
    }
  }

  public timeToMinutes(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  public minutesToTime(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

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

  public isBarberWorkingOnDate(barberId: string, dateKey: string, dayOfWeek: number): boolean {
    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return false;

    const config = this.getSchedule(barberId);

    const hasExtra = config.extraHours.some((e) => e.dateKey === dateKey);
    if (hasExtra) return true;

    const weeklyDay = config.weekly.find((w) => w.dayOfWeek === dayOfWeek);
    return !!weeklyDay?.isOpen;
  }

  public getWorkingIntervalsForDate(
    barberId: string,
    dateKey: string,
    dayOfWeek: number
  ): Array<{ startMin: number; endMin: number }> {
    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return [];

    const config = this.getSchedule(barberId);
    const intervals: Array<{ startMin: number; endMin: number }> = [];

    const extras = config.extraHours.filter((e) => e.dateKey === dateKey);
    for (const ex of extras) {
      intervals.push({
        startMin: this.timeToMinutes(ex.startTime),
        endMin: this.timeToMinutes(ex.endTime),
      });
    }

    const weeklyDay = config.weekly.find((w) => w.dayOfWeek === dayOfWeek);
    if (weeklyDay && weeklyDay.isOpen && weeklyDay.openTime && weeklyDay.closeTime) {
      const openMin = this.timeToMinutes(weeklyDay.openTime);
      const closeMin = this.timeToMinutes(weeklyDay.closeTime);

      if (weeklyDay.hasBreak && weeklyDay.breakStart && weeklyDay.breakEnd) {
        const breakStartMin = this.timeToMinutes(weeklyDay.breakStart);
        const breakEndMin = this.timeToMinutes(weeklyDay.breakEnd);

        if (breakStartMin > openMin) {
          intervals.push({ startMin: openMin, endMin: breakStartMin });
        }
        if (closeMin > breakEndMin) {
          intervals.push({ startMin: breakEndMin, endMin: closeMin });
        }
      } else {
        intervals.push({ startMin: openMin, endMin: closeMin });
      }
    }

    return intervals;
  }

  public isIntervalBlockedByBarber(
    barberId: string,
    dateKey: string,
    startMin: number,
    endMin: number
  ): { blocked: boolean; reason?: string } {
    const config = this.getSchedule(barberId);

    const dateBlock = this.isDateBlocked(barberId, dateKey);
    if (dateBlock.blocked) return dateBlock;

    for (const b of config.blocks) {
      if (b.dateKey !== dateKey) continue;

      if (b.type === 'slot' && b.startTime) {
        const bStart = this.timeToMinutes(b.startTime);
        const bEnd = bStart + config.slotIntervalMinutes;
        if (Math.max(startMin, bStart) < Math.min(endMin, bEnd)) {
          return { blocked: true, reason: b.reason || `Horário ${b.startTime} bloqueado` };
        }
      }

      if (b.type === 'period' && b.startTime && b.endTime) {
        const bStart = this.timeToMinutes(b.startTime);
        const bEnd = this.timeToMinutes(b.endTime);
        if (Math.max(startMin, bStart) < Math.min(endMin, bEnd)) {
          return {
            blocked: true,
            reason: b.reason || `Período ${b.startTime} - ${b.endTime} bloqueado`,
          };
        }
      }
    }

    return { blocked: false };
  }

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
      return {
        allowed: false,
        reason: blockCheck.reason || 'Horário bloqueado pelo profissional.',
      };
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
      for (
        let min = interval.startMin;
        min + requiredDurationMinutes <= interval.endMin;
        min += slotFreq
      ) {
        const slotEndMin = min + requiredDurationMinutes;
        if (slotEndMin > interval.endMin) continue;

        const blockCheck = this.isIntervalBlockedByBarber(barberId, dateKey, min, slotEndMin);
        if (blockCheck.blocked) continue;

        if (appointmentService.isBarberBusy(barberId, dateKey, min, slotEndMin)) continue;

        candidates.add(this.minutesToTime(min));
      }
    }

    return Array.from(candidates).sort((a, b) => this.timeToMinutes(a) - this.timeToMinutes(b));
  }

  public getCombinedAvailableSlots(
    dateKey: string,
    dayOfWeek: number,
    requiredDurationMinutes: number,
    selectedBarber: TeamMember | null,
    allowedBarbers: TeamMember[]
  ): string[] {
    if (selectedBarber) {
      return this.getAvailableSlotsForBarber(
        selectedBarber.id,
        dateKey,
        dayOfWeek,
        requiredDurationMinutes
      );
    }

    const allSlots = new Set<string>();
    for (const barber of allowedBarbers) {
      const barberSlots = this.getAvailableSlotsForBarber(
        barber.id,
        dateKey,
        dayOfWeek,
        requiredDurationMinutes
      );
      barberSlots.forEach((s) => allSlots.add(s));
    }

    return Array.from(allSlots).sort((a, b) => this.timeToMinutes(a) - this.timeToMinutes(b));
  }

  public detectConflictsWithAppointments(
    barberId: string,
    newConfig: BarberScheduleConfig
  ): ScheduleConflict[] {
    const activeAppointments = appointmentService
      .getActive()
      .filter((apt) => apt.barberId === barberId);
    if (activeAppointments.length === 0) return [];

    const conflicts: ScheduleConflict[] = [];

    for (const apt of activeAppointments) {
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
        if (
          b.type === 'range' &&
          b.endDateKey &&
          apt.dateKey >= b.dateKey &&
          apt.dateKey <= b.endDateKey
        ) {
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

      const [year, month, day] = apt.dateKey.split('-').map(Number);
      const aptDate = new Date(year, month - 1, day);
      const dayOfWeek = aptDate.getDay();

      const weeklyDay = newConfig.weekly.find((w) => w.dayOfWeek === dayOfWeek);
      const isExtra = newConfig.extraHours.some((e) => e.dateKey === apt.dateKey);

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

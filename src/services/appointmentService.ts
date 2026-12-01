import type { RealtimeChannel } from '@supabase/supabase-js';
import { BarbershopConfig, ServiceItem, TeamMember } from '../data/barbershopData';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import { scheduleService } from './scheduleService';
import { clientAreaService } from './clientAreaService';
import { whatsappService } from './whatsappService';
import { servicesService } from './servicesService';
import { DEFAULT_BARBERSHOP_ID } from './siteConfigService';

export type AppointmentStatus = 'confirmed' | 'completed' | 'cancelled';

export type PaymentMethod = 'pix' | 'dinheiro' | 'credito' | 'debito' | 'pendente';

export type PaymentStatus =
  | 'pay_at_venue'          // Pagamento no estabelecimento
  | 'awaiting_payment'      // Aguardando pagamento
  | 'awaiting_verification' // Aguardando verificação
  | 'paid';                 // Pago

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pay_at_venue: 'Pagamento no estabelecimento',
  awaiting_payment: 'Aguardando pagamento',
  awaiting_verification: 'Aguardando verificação',
  paid: 'Pago',
};

export interface BookedService {
  id: string;
  name: string;
  price: number;
  priceDisplay: string;
  durationMinutes: number;
}

export interface Appointment {
  id: string;
  barbershopId?: string;
  clientName: string;
  clientPhone: string;
  services: BookedService[];
  totalPrice: number;
  totalPriceDisplay: string;
  totalDurationMinutes: number;
  barberId: string | null;
  barberName: string;
  dateKey: string;              // "YYYY-MM-DD"
  dateDisplay: string;          // "Seg., 30/11"
  time: string;                 // "14:30"
  startMinutes: number;
  endMinutes: number;
  status: AppointmentStatus;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  paidAmount?: number;
  paidAt?: string;
  paymentDeclaredAt?: string;
  refundRequired?: boolean;
  refundCheckedAt?: string;
  createdAt: string;
  managementToken?: string;
  reminderConsent?: boolean;
  cancelledBy?: 'client' | 'barber';
  cancelledAt?: string;
  completedAt?: string;
  updatedAt?: string;
}

export interface CreateAppointmentDTO {
  clientName: string;
  clientPhone: string;
  services: ServiceItem[];
  barber: TeamMember | null;
  eligibleBarbers?: TeamMember[];
  dateKey: string;
  dateDisplay: string;
  time: string;
  reminderConsent?: boolean;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
}

interface BusySlotRange {
  startMinutes: number;
  endMinutes: number;
}

interface AppointmentRow {
  id: string;
  barbershop_id: string;
  barber_id: string;
  barber_name: string;
  client_id?: string | null;
  client_name: string;
  client_phone: string;
  services: unknown;
  total_price: number | string;
  total_price_display: string;
  total_duration_minutes: number | string;
  date_key: string;
  date_display: string;
  time: string;
  start_minutes: number | string;
  end_minutes: number | string;
  status: AppointmentStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | null;
  paid_amount: number | string | null;
  paid_at: string | null;
  payment_declared_at: string | null;
  refund_required: boolean;
  refund_checked_at: string | null;
  management_token: string | null;
  reminder_consent: boolean;
  cancelled_by: 'client' | 'barber' | null;
  cancelled_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapServicesJson(raw: unknown): BookedService[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item: any) => {
      if (!item || typeof item !== 'object') return null;
      const price = Number(item.price);
      const safePrice = Number.isFinite(price) && price >= 0 ? price : 0;
      const duration = Number(item.durationMinutes ?? item.duration_minutes);
      const safeDuration = Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 30;
      return {
        id: String(item.id || ''),
        name: String(item.name || 'Serviço'),
        price: safePrice,
        priceDisplay:
          typeof item.priceDisplay === 'string' && item.priceDisplay
            ? item.priceDisplay
            : `R$ ${safePrice.toFixed(2).replace('.', ',')}`,
        durationMinutes: safeDuration,
      };
    })
    .filter((s): s is BookedService => s !== null);
}

function mapRowToAppointment(row: AppointmentRow): Appointment {
  const totalPrice = Number(row.total_price);
  const safeTotal = Number.isFinite(totalPrice) ? totalPrice : 0;
  const totalDuration = Number(row.total_duration_minutes);
  const safeDuration = Number.isFinite(totalDuration) && totalDuration > 0 ? Math.round(totalDuration) : 30;
  const startMinutes = Number(row.start_minutes);
  const endMinutes = Number(row.end_minutes);
  const paidAmount =
    row.paid_amount !== null && row.paid_amount !== undefined ? Number(row.paid_amount) : undefined;

  return {
    id: row.id,
    barbershopId: row.barbershop_id || DEFAULT_BARBERSHOP_ID,
    clientName: row.client_name,
    clientPhone: row.client_phone,
    services: mapServicesJson(row.services),
    totalPrice: safeTotal,
    totalPriceDisplay:
      row.total_price_display || `R$ ${safeTotal.toFixed(2).replace('.', ',')}`,
    totalDurationMinutes: safeDuration,
    barberId: row.barber_id || null,
    barberName: row.barber_name || '',
    dateKey: row.date_key,
    dateDisplay: row.date_display || row.date_key,
    time: row.time,
    startMinutes: Number.isFinite(startMinutes) ? startMinutes : 0,
    endMinutes: Number.isFinite(endMinutes) ? endMinutes : safeDuration,
    status: row.status || 'confirmed',
    paymentStatus: row.payment_status || 'pay_at_venue',
    paymentMethod: row.payment_method || undefined,
    paidAmount: paidAmount !== undefined && Number.isFinite(paidAmount) ? paidAmount : undefined,
    paidAt: row.paid_at || undefined,
    paymentDeclaredAt: row.payment_declared_at || undefined,
    refundRequired: row.refund_required === true,
    refundCheckedAt: row.refund_checked_at || undefined,
    createdAt: row.created_at || new Date().toISOString(),
    managementToken: row.management_token || undefined,
    reminderConsent: row.reminder_consent !== false,
    cancelledBy: row.cancelled_by || undefined,
    cancelledAt: row.cancelled_at || undefined,
    completedAt: row.completed_at || undefined,
    updatedAt: row.updated_at || undefined,
  };
}

function translateAppointmentError(error: { code?: string; message?: string } | null): string {
  if (!error) {
    return 'Não foi possível concluir a operação no agendamento. Tente novamente.';
  }

  const code = String(error.code || '');
  const rawMessage = String(error.message || '');
  const lower = rawMessage.toLowerCase();

  // Mensagens de negócio lançadas diretamente pelas RPCs / triggers do Supabase em português
  if (
    rawMessage &&
    (rawMessage.includes('horário') ||
      rawMessage.includes('Horário') ||
      rawMessage.includes('serviço') ||
      rawMessage.includes('Serviço') ||
      rawMessage.includes('profissional') ||
      rawMessage.includes('Profissional') ||
      rawMessage.includes('30 dias') ||
      rawMessage.includes('expediente') ||
      rawMessage.includes('almoço') ||
      rawMessage.includes('bloquead') ||
      rawMessage.includes('folga') ||
      rawMessage.includes('PIX') ||
      rawMessage.includes('Token') ||
      rawMessage.includes('token') ||
      rawMessage.includes('Agendamento') ||
      rawMessage.includes('cancelamento') ||
      rawMessage.includes('passou') ||
      rawMessage.includes('WhatsApp'))
  ) {
    return rawMessage;
  }

  if (code === '23P01' || lower.includes('appointments_no_overlap_per_barber') || lower.includes('exclusion')) {
    return 'Este horário acabou de ser reservado. Por favor, selecione outro horário.';
  }

  if (code === '42501' || lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'Você não tem permissão para acessar ou alterar este agendamento.';
  }

  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('load failed')) {
    return 'Sem conexão com o banco de dados. Verifique sua internet e tente novamente.';
  }

  return 'Erro ao processar agendamento no Supabase. Tente novamente em instantes.';
}

const APPOINTMENT_SELECT_COLUMNS =
  'id, barbershop_id, barber_id, barber_name, client_id, client_name, client_phone, services, total_price, total_price_display, total_duration_minutes, date_key, date_display, time, start_minutes, end_minutes, status, payment_status, payment_method, paid_amount, paid_at, payment_declared_at, refund_required, refund_checked_at, management_token, reminder_consent, cancelled_by, cancelled_at, completed_at, created_at, updated_at';

/**
 * Serviço oficial de agendamentos 100% integrado ao Supabase:
 * - Site público & Área do Cliente utilizam exclusivamente RPCs seguras (create_booking,
 *   get_busy_slots, get_appointments_by_tokens, find_appointment_by_token,
 *   cancel_appointment_by_token, declare_pix_payment_by_token).
 * - Painel Administrativo utiliza leitura/escrita isolada por RLS (barber_id = current_barber_id())
 *   com assinatura Supabase Realtime (postgres_changes).
 * - Nenhum agendamento é persistido no localStorage como fonte definitiva.
 */
class AppointmentService {
  private barberAppointmentsCache = new Map<string, Appointment[]>();
  private clientAuthorizedCache: Appointment[] = [];
  private busySlotsCache = new Map<string, BusySlotRange[]>();
  private inFlightBarberFetch = new Map<string, Promise<{ appointments: Appointment[]; error?: string }>>();
  private realtimeChannels = new Map<string, RealtimeChannel>();

  private emitUpdated(detail?: { barberId?: string; dateKey?: string; scope?: string }): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated', { detail }));
  }

  private getBusyKey(barberId: string, dateKey: string): string {
    return `${barberId}::${dateKey}`;
  }

  private upsertBarberCacheItem(apt: Appointment): void {
    if (!apt.barberId) return;
    const current = this.barberAppointmentsCache.get(apt.barberId) || [];
    const idx = current.findIndex((item) => item.id === apt.id);
    let next: Appointment[];
    if (idx === -1) {
      next = [apt, ...current];
    } else {
      next = [...current];
      next[idx] = apt;
    }
    next.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    this.barberAppointmentsCache.set(apt.barberId, next);
  }

  private removeBarberCacheItem(id: string): string | null {
    for (const [barberId, list] of this.barberAppointmentsCache.entries()) {
      if (list.some((item) => item.id === id)) {
        this.barberAppointmentsCache.set(
          barberId,
          list.filter((item) => item.id !== id)
        );
        return barberId;
      }
    }
    return null;
  }

  private addBusySlotLocally(barberId: string, dateKey: string, startMinutes: number, endMinutes: number): void {
    const key = this.getBusyKey(barberId, dateKey);
    const list = this.busySlotsCache.get(key) || [];
    const exists = list.some(
      (slot) => slot.startMinutes === startMinutes && slot.endMinutes === endMinutes
    );
    if (!exists) {
      this.busySlotsCache.set(key, [...list, { startMinutes, endMinutes }]);
    }
  }

  private removeBusySlotLocally(barberId: string, dateKey: string, startMinutes: number, endMinutes: number): void {
    const key = this.getBusyKey(barberId, dateKey);
    const list = this.busySlotsCache.get(key);
    if (!list) return;
    this.busySlotsCache.set(
      key,
      list.filter((slot) => !(slot.startMinutes === startMinutes && slot.endMinutes === endMinutes))
    );
  }

  /**
   * Retorna os agendamentos carregados em memória do barbeiro autenticado (ou lista consolidada em cache).
   */
  public getAll(barberId?: string): Appointment[] {
    if (barberId) {
      return [...(this.barberAppointmentsCache.get(barberId) || [])];
    }
    const merged: Appointment[] = [];
    for (const list of this.barberAppointmentsCache.values()) {
      merged.push(...list);
    }
    return merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getActive(barberId?: string): Appointment[] {
    return this.getAll(barberId).filter((apt) => apt.status !== 'cancelled');
  }

  public getByPhone(phone: string): Appointment[] {
    const cleanQuery = phone.replace(/\D/g, '');
    const list = this.clientAuthorizedCache.length > 0 ? this.clientAuthorizedCache : this.getAll();
    if (!cleanQuery) return list;
    return list.filter((apt) => apt.clientPhone.replace(/\D/g, '').includes(cleanQuery));
  }

  public getEffectivePaymentStatus(apt: Appointment): PaymentStatus {
    if (apt.paymentStatus) {
      return apt.paymentStatus;
    }
    if (apt.status === 'completed' && apt.paymentMethod && apt.paymentMethod !== 'pendente') {
      return 'paid';
    }
    return 'pay_at_venue';
  }

  public isPaymentConfirmed(apt: Appointment): boolean {
    return this.getEffectivePaymentStatus(apt) === 'paid';
  }

  // ---------------------------------------------------------------------------
  // ETAPA 3.5 — FLUXO PÚBLICO (SLOTS OCUPADOS, NOVO AGENDAMENTO E ÁREA DO CLIENTE)
  // ---------------------------------------------------------------------------

  /**
   * Consulta horários ocupados de um ou mais profissionais em uma data via RPC segura get_busy_slots
   * (sem expor nome, telefone ou dados pessoais de clientes).
   */
  public async fetchBusySlots(barberIds: string[], dateKey: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase || !dateKey) return;
    const uniqueIds = Array.from(new Set(barberIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;

    const client = supabase;
    await Promise.all(
      uniqueIds.map(async (barberId) => {
        try {
          const { data, error } = await client.rpc('get_busy_slots', {
            p_barber_id: barberId,
            p_date_key: dateKey,
          });
          if (error) {
            console.error(`[AppointmentService] Erro ao consultar horários ocupados (${barberId}):`, error);
            return;
          }
          const slots: BusySlotRange[] = Array.isArray(data)
            ? data
                .map((row: any) => ({
                  startMinutes: Number(row.start_minutes),
                  endMinutes: Number(row.end_minutes),
                }))
                .filter(
                  (s) =>
                    Number.isFinite(s.startMinutes) &&
                    Number.isFinite(s.endMinutes) &&
                    s.endMinutes > s.startMinutes
                )
            : [];
          this.busySlotsCache.set(this.getBusyKey(barberId, dateKey), slots);
        } catch (err) {
          console.error(`[AppointmentService] Falha de conexão em get_busy_slots (${barberId}):`, err);
        }
      })
    );

    this.emitUpdated({ dateKey, scope: 'busy_slots' });
  }

  /**
   * Cria um novo agendamento público de forma atômica no PostgreSQL via RPC create_booking.
   * Preços, durações, expediente, bloqueios, limite de 30 dias e anti-sobreposição são validados no banco.
   */
  public async createPublicBooking(
    dto: CreateAppointmentDTO,
    config: BarbershopConfig
  ): Promise<Appointment> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Conexão com o banco de dados não configurada. Tente novamente.');
    }

    const barbershopId = config.barbershopId || DEFAULT_BARBERSHOP_ID;
    const [h, m] = dto.time.split(':').map(Number);
    const startMinutes = h * 60 + m;

    // Resolve o profissional alvo (caso o cliente tenha escolhido "Qualquer profissional")
    let targetBarber: TeamMember | null = dto.barber;
    if (!targetBarber) {
      const candidatePool =
        dto.eligibleBarbers && dto.eligibleBarbers.length > 0
          ? dto.eligibleBarbers
          : config.team;

      // Atualiza horários ocupados antes de escolher o barbeiro livre
      await this.fetchBusySlots(
        candidatePool.map((b) => b.id),
        dto.dateKey
      );

      for (const candidate of candidatePool) {
        const candidateServices = dto.services.map(
          (s) => servicesService.getServiceForBarber(candidate.id, s.id, barbershopId) || s
        );
        const candidateDuration = candidateServices.reduce(
          (sum, s) => sum + (s.durationMinutes || 30),
          0
        );
        const candidateEnd = startMinutes + candidateDuration;
        const scheduleCheck = scheduleService.isIntervalWithinWorkingSchedule(
          candidate.id,
          dto.dateKey,
          startMinutes,
          candidateEnd
        );
        if (
          scheduleCheck.allowed &&
          !this.isBarberBusy(candidate.id, dto.dateKey, startMinutes, candidateEnd)
        ) {
          targetBarber = candidate;
          break;
        }
      }
    }

    if (!targetBarber) {
      throw new Error('Nenhum profissional disponível neste horário. Por favor, selecione outro horário.');
    }

    const resolvedServices = dto.services.map(
      (s) => servicesService.getServiceForBarber(targetBarber!.id, s.id, barbershopId) || s
    );
    const totalDurationMinutes = resolvedServices.reduce(
      (sum, s) => sum + (s.durationMinutes || 30),
      0
    );
    const totalPrice = resolvedServices.reduce((sum, s) => sum + s.price, 0);
    const totalPriceDisplay = `R$ ${totalPrice.toFixed(2).replace('.', ',')}`;

    const initialPaymentStatus: PaymentStatus =
      dto.paymentStatus === 'awaiting_payment' ? 'awaiting_payment' : 'pay_at_venue';

    const { data, error } = await supabase.rpc('create_booking', {
      p_barbershop_id: barbershopId,
      p_barber_id: targetBarber.id,
      p_client_name: dto.clientName.trim(),
      p_client_phone: dto.clientPhone.trim(),
      p_services: resolvedServices.map((s) => ({ id: s.id })),
      p_total_price: Number(totalPrice.toFixed(2)),
      p_total_price_display: totalPriceDisplay,
      p_total_duration_minutes: totalDurationMinutes,
      p_date_key: dto.dateKey,
      p_date_display: dto.dateDisplay,
      p_time: dto.time,
      p_payment_status: initialPaymentStatus,
      p_payment_method: initialPaymentStatus === 'awaiting_payment' ? 'pix' : null,
      p_reminder_consent: dto.reminderConsent !== false,
    });

    if (error || !data) {
      // Atualiza horários ocupados em caso de conflito simultâneo
      void this.fetchBusySlots([targetBarber.id], dto.dateKey);
      throw new Error(translateAppointmentError(error));
    }

    const created = mapRowToAppointment(data as AppointmentRow);

    // Atualiza imediatamente o cache local de slots ocupados e carteira do cliente
    if (created.barberId) {
      this.addBusySlotLocally(created.barberId, created.dateKey, created.startMinutes, created.endMinutes);
    }
    this.clientAuthorizedCache = [
      created,
      ...this.clientAuthorizedCache.filter((a) => a.id !== created.id),
    ];
    this.emitUpdated({ barberId: created.barberId || undefined, dateKey: created.dateKey, scope: 'created' });

    // Mantém sincronização do lembrete com a Evolution API local (quando configurada)
    whatsappService.syncAppointmentReminder(created, config.name);

    return created;
  }

  /**
   * Consulta no Supabase todos os agendamentos autorizados pelos tokens individuais da carteira do cliente.
   */
  public async fetchAuthorizedByTokens(tokenWallet: Record<string, string>): Promise<Appointment[]> {
    const tokens = Array.from(
      new Set(
        Object.values(tokenWallet || {})
          .map((t) => (t || '').trim().toUpperCase())
          .filter((t) => /^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(t))
      )
    );

    if (tokens.length === 0) {
      this.clientAuthorizedCache = [];
      return [];
    }

    if (!isSupabaseConfigured || !supabase) {
      return this.clientAuthorizedCache;
    }

    // RPC limita a 20 tokens por chamada (anti-enumeração) — fazemos lotes seguros de até 20
    const chunks: string[][] = [];
    for (let i = 0; i < tokens.length; i += 20) {
      chunks.push(tokens.slice(i, i + 20));
    }

    const foundMap = new Map<string, Appointment>();
    for (const chunk of chunks) {
      try {
        const { data, error } = await supabase.rpc('get_appointments_by_tokens', {
          p_tokens: chunk,
        });
        if (error) {
          console.error('[AppointmentService] Erro ao buscar reservas pelos tokens:', error);
          continue;
        }
        if (Array.isArray(data)) {
          for (const row of data as AppointmentRow[]) {
            if (row && row.id) {
              foundMap.set(row.id, mapRowToAppointment(row));
            }
          }
        }
      } catch (err) {
        console.error('[AppointmentService] Falha de conexão ao buscar reservas do cliente:', err);
      }
    }

    const list = Array.from(foundMap.values()).sort((a, b) => {
      if (a.dateKey !== b.dateKey) return b.dateKey.localeCompare(a.dateKey);
      return b.startMinutes - a.startMinutes;
    });

    this.clientAuthorizedCache = list;
    return list;
  }

  /**
   * Retorna os agendamentos autorizados já carregados em memória para a carteira atual.
   */
  public getAuthorizedByTokens(tokenWallet: Record<string, string>): Appointment[] {
    const entries = Object.entries(tokenWallet || {});
    if (entries.length === 0) return [];
    return this.clientAuthorizedCache.filter((apt) => {
      if (!apt.managementToken) return false;
      const expected = tokenWallet[apt.id];
      return Boolean(
        expected && expected.trim().toUpperCase() === apt.managementToken.trim().toUpperCase()
      );
    });
  }

  /**
   * Localiza uma reserva específica no Supabase usando exclusivamente seu token individual.
   */
  public async findByManagementToken(token: string): Promise<Appointment | null> {
    const normalized = (token || '').trim().toUpperCase();
    if (!/^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(normalized)) {
      return null;
    }

    if (!isSupabaseConfigured || !supabase) {
      return null;
    }

    try {
      const { data, error } = await supabase.rpc('find_appointment_by_token', {
        p_token: normalized,
      });

      if (error || !data || !(data as AppointmentRow).id) {
        return null;
      }

      const found = mapRowToAppointment(data as AppointmentRow);
      this.clientAuthorizedCache = [
        found,
        ...this.clientAuthorizedCache.filter((a) => a.id !== found.id),
      ];
      return found;
    } catch (err) {
      console.error('[AppointmentService] Erro ao buscar reserva por token:', err);
      return null;
    }
  }

  /**
   * Cancela um agendamento pelo cliente via RPC cancel_appointment_by_token (validação estrita no banco).
   */
  public async cancelByClient(
    id: string,
    managementToken: string
  ): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    const normalizedToken = (managementToken || '').trim().toUpperCase();
    if (!normalizedToken) {
      return { success: false, error: 'Token de gerenciamento da reserva ausente.' };
    }

    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    try {
      const { data, error } = await supabase.rpc('cancel_appointment_by_token', {
        p_appointment_id: id,
        p_management_token: normalizedToken,
      });

      if (error || !data || !(data as AppointmentRow).id) {
        return {
          success: false,
          error: translateAppointmentError(error),
        };
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.clientAuthorizedCache = this.clientAuthorizedCache.map((a) =>
        a.id === updated.id ? updated : a
      );
      if (updated.barberId) {
        this.removeBusySlotLocally(
          updated.barberId,
          updated.dateKey,
          updated.startMinutes,
          updated.endMinutes
        );
        if (this.barberAppointmentsCache.has(updated.barberId)) {
          this.upsertBarberCacheItem(updated);
        }
      }

      this.emitUpdated({ barberId: updated.barberId || undefined, dateKey: updated.dateKey, scope: 'cancelled' });
      whatsappService.syncAppointmentReminder(updated);
      return { success: true, appointment: updated };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao cancelar agendamento pelo cliente:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  /**
   * Declara pagamento PIX pelo cliente via RPC declare_pix_payment_by_token.
   * NÃO marca como pago — altera apenas para "Aguardando verificação".
   */
  public async declarePixPaymentByClient(
    id: string,
    managementToken: string
  ): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    const normalizedToken = (managementToken || '').trim().toUpperCase();
    if (!normalizedToken) {
      return { success: false, error: 'Token de reserva inválido.' };
    }

    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    try {
      const { data, error } = await supabase.rpc('declare_pix_payment_by_token', {
        p_appointment_id: id,
        p_management_token: normalizedToken,
      });

      if (error || !data || !(data as AppointmentRow).id) {
        return {
          success: false,
          error: translateAppointmentError(error),
        };
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.clientAuthorizedCache = this.clientAuthorizedCache.map((a) =>
        a.id === updated.id ? updated : a
      );
      if (updated.barberId && this.barberAppointmentsCache.has(updated.barberId)) {
        this.upsertBarberCacheItem(updated);
      }

      this.emitUpdated({ barberId: updated.barberId || undefined, dateKey: updated.dateKey, scope: 'payment_declared' });
      return { success: true, appointment: updated };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao declarar pagamento PIX:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // ETAPA 3.6 — PAINEL ADMINISTRATIVO (AGENDA, STATUS, FATURAMENTO E REALTIME)
  // ---------------------------------------------------------------------------

  /**
   * Carrega todos os agendamentos do profissional autenticado diretamente de public.appointments (RLS isolado).
   */
  public async fetchBarberAppointments(
    barberId: string,
    forceRefresh: boolean = false
  ): Promise<{ appointments: Appointment[]; error?: string }> {
    if (!barberId) {
      return { appointments: [] };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        appointments: this.getAll(barberId),
        error: 'Conexão com o Supabase não configurada.',
      };
    }

    if (!forceRefresh) {
      const pending = this.inFlightBarberFetch.get(barberId);
      if (pending) return pending;
    }

    const request = (async (): Promise<{ appointments: Appointment[]; error?: string }> => {
      try {
        const { data, error } = await supabase
          .from('appointments')
          .select(APPOINTMENT_SELECT_COLUMNS)
          .eq('barber_id', barberId)
          .order('date_key', { ascending: false })
          .order('start_minutes', { ascending: false });

        if (error) {
          console.error(`[AppointmentService] Erro ao carregar agenda de ${barberId}:`, error);
          return {
            appointments: this.getAll(barberId),
            error: translateAppointmentError(error),
          };
        }

        const mapped = Array.isArray(data)
          ? (data as AppointmentRow[]).map(mapRowToAppointment)
          : [];

        this.barberAppointmentsCache.set(barberId, mapped);
        this.emitUpdated({ barberId, scope: 'barber_fetch' });
        return { appointments: mapped };
      } catch (err: any) {
        console.error(`[AppointmentService] Falha de conexão ao carregar agenda de ${barberId}:`, err);
        return {
          appointments: this.getAll(barberId),
          error: translateAppointmentError(err),
        };
      } finally {
        this.inFlightBarberFetch.delete(barberId);
      }
    })();

    this.inFlightBarberFetch.set(barberId, request);
    return request;
  }

  /**
   * Assina alterações em tempo real (Supabase Realtime) para a agenda do profissional autenticado.
   */
  public subscribeBarberRealtime(barberId: string): () => void {
    if (!barberId || !isSupabaseConfigured || !supabase) {
      return () => {};
    }

    if (this.realtimeChannels.has(barberId)) {
      return () => {};
    }

    const channel = supabase
      .channel(`appointments-live-${barberId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'appointments',
          filter: `barber_id=eq.${barberId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as any)?.id;
            if (oldId) {
              this.removeBarberCacheItem(String(oldId));
              this.emitUpdated({ barberId, scope: 'realtime_delete' });
              return;
            }
          }

          if (payload.new && (payload.new as AppointmentRow).id) {
            const mapped = mapRowToAppointment(payload.new as AppointmentRow);
            this.upsertBarberCacheItem(mapped);
            this.emitUpdated({ barberId, dateKey: mapped.dateKey, scope: 'realtime_upsert' });
            return;
          }

          void this.fetchBarberAppointments(barberId, true);
        }
      )
      .subscribe();

    this.realtimeChannels.set(barberId, channel);

    return () => {
      const active = this.realtimeChannels.get(barberId);
      if (active && supabase) {
        this.realtimeChannels.delete(barberId);
        void supabase.removeChannel(active);
      }
    };
  }

  /**
   * Cria um agendamento manual pelo profissional autenticado diretamente em public.appointments.
   * Protegido por RLS (barber_id = current_barber_id()) e pela trava EXCLUDE USING gist anti-sobreposição.
   */
  public async createByBarber(
    dto: CreateAppointmentDTO,
    config: BarbershopConfig
  ): Promise<Appointment> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Conexão com o banco de dados não configurada.');
    }

    if (!dto.barber?.id) {
      throw new Error('Profissional não identificado para criar o agendamento.');
    }

    const barbershopId = config.barbershopId || DEFAULT_BARBERSHOP_ID;
    const [h, m] = dto.time.split(':').map(Number);
    const startMinutes = h * 60 + m;
    const totalDurationMinutes = dto.services.reduce(
      (sum, s) => sum + (s.durationMinutes || 30),
      0
    );
    const endMinutes = startMinutes + totalDurationMinutes;

    if (totalDurationMinutes <= 0 || endMinutes > 1440) {
      throw new Error('Horário ou duração dos serviços inválidos.');
    }

    const totalPrice = dto.services.reduce((sum, s) => sum + s.price, 0);
    const totalPriceDisplay = `R$ ${totalPrice.toFixed(2).replace('.', ',')}`;
    const id = `apt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const token = clientAreaService.generateManagementToken();

    const bookedServices: BookedService[] = dto.services.map((s) => ({
      id: s.id,
      name: s.name,
      price: s.price,
      priceDisplay: s.priceDisplay,
      durationMinutes: s.durationMinutes || 30,
    }));

    const insertPayload = {
      id,
      barbershop_id: barbershopId,
      barber_id: dto.barber.id,
      barber_name: dto.barber.name,
      client_name: dto.clientName.trim(),
      client_phone: (dto.clientPhone || '').trim() || '(00) 00000-0000',
      services: bookedServices,
      total_price: Number(totalPrice.toFixed(2)),
      total_price_display: totalPriceDisplay,
      total_duration_minutes: totalDurationMinutes,
      date_key: dto.dateKey,
      date_display: dto.dateDisplay,
      time: dto.time,
      start_minutes: startMinutes,
      end_minutes: endMinutes,
      status: 'confirmed' as AppointmentStatus,
      payment_status: (dto.paymentStatus || 'pay_at_venue') as PaymentStatus,
      payment_method: dto.paymentMethod || null,
      management_token: token,
      reminder_consent: dto.reminderConsent !== false,
    };

    const { data, error } = await supabase
      .from('appointments')
      .insert(insertPayload)
      .select(APPOINTMENT_SELECT_COLUMNS)
      .single();

    if (error || !data) {
      throw new Error(translateAppointmentError(error));
    }

    const created = mapRowToAppointment(data as AppointmentRow);
    this.upsertBarberCacheItem(created);
    this.addBusySlotLocally(dto.barber.id, created.dateKey, created.startMinutes, created.endMinutes);
    this.emitUpdated({ barberId: dto.barber.id, dateKey: created.dateKey, scope: 'barber_created' });

    whatsappService.syncAppointmentReminder(created, config.name);
    return created;
  }

  /**
   * Confirmação manual do recebimento pelo barbeiro após conferir sua conta bancária.
   */
  public async confirmPaymentByBarber(
    id: string,
    paymentMethod: PaymentMethod = 'pix',
    paidAmount?: number
  ): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    const existing = this.getAll().find((a) => a.id === id);
    if (existing?.status === 'cancelled') {
      return { success: false, error: 'Não é possível confirmar pagamento de um agendamento cancelado.' };
    }

    const nowIso = new Date().toISOString();
    const amount = paidAmount !== undefined ? paidAmount : existing?.totalPrice ?? 0;

    try {
      const { data, error } = await supabase
        .from('appointments')
        .update({
          payment_status: 'paid',
          payment_method: paymentMethod,
          paid_amount: Number(amount.toFixed(2)),
          paid_at: nowIso,
        })
        .eq('id', id)
        .select(APPOINTMENT_SELECT_COLUMNS)
        .single();

      if (error || !data) {
        return { success: false, error: translateAppointmentError(error) };
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.upsertBarberCacheItem(updated);
      this.emitUpdated({ barberId: updated.barberId || undefined, scope: 'payment_confirmed' });
      return { success: true, appointment: updated };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao confirmar pagamento:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  /**
   * Marca que o reembolso de uma reserva paga e cancelada já foi verificado pelo barbeiro.
   */
  public async markRefundChecked(
    id: string
  ): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    try {
      const { data, error } = await supabase
        .from('appointments')
        .update({ refund_checked_at: new Date().toISOString() })
        .eq('id', id)
        .select(APPOINTMENT_SELECT_COLUMNS)
        .single();

      if (error || !data) {
        return { success: false, error: translateAppointmentError(error) };
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.upsertBarberCacheItem(updated);
      this.emitUpdated({ barberId: updated.barberId || undefined, scope: 'refund_checked' });
      return { success: true, appointment: updated };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao marcar verificação de reembolso:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  /**
   * Atualiza o status de um agendamento ('confirmed', 'completed', 'cancelled') e dados financeiros.
   */
  public async updateStatus(
    id: string,
    status: AppointmentStatus,
    paymentMethod?: PaymentMethod,
    paidAmount?: number
  ): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    const existing = this.getAll().find((a) => a.id === id);
    const nowIso = new Date().toISOString();

    const updatePayload: Record<string, unknown> = { status };

    if (status === 'cancelled') {
      if (existing && this.getEffectivePaymentStatus(existing) === 'paid') {
        updatePayload.refund_required = true;
      }
      updatePayload.cancelled_by = 'barber';
      updatePayload.cancelled_at = nowIso;
    } else if (status === 'completed') {
      updatePayload.completed_at = nowIso;
    } else if (status === 'confirmed') {
      updatePayload.completed_at = null;
      updatePayload.cancelled_at = null;
      updatePayload.cancelled_by = null;
    }

    if (paymentMethod !== undefined) {
      updatePayload.payment_method = paymentMethod;
      if (status === 'completed' && paymentMethod !== 'pendente') {
        const finalPaid =
          paidAmount !== undefined ? paidAmount : existing?.totalPrice ?? 0;
        updatePayload.payment_status = 'paid';
        updatePayload.paid_amount = Number(finalPaid.toFixed(2));
        updatePayload.paid_at = existing?.paidAt || nowIso;
      } else if (
        paymentMethod === 'pendente' &&
        (!existing || this.getEffectivePaymentStatus(existing) !== 'paid')
      ) {
        updatePayload.paid_amount = 0;
        if (!existing?.paymentStatus || existing.paymentStatus === 'pay_at_venue') {
          updatePayload.payment_status = 'awaiting_payment';
        }
      }
    }

    try {
      const { data, error } = await supabase
        .from('appointments')
        .update(updatePayload)
        .eq('id', id)
        .select(APPOINTMENT_SELECT_COLUMNS)
        .single();

      if (error || !data) {
        return { success: false, error: translateAppointmentError(error) };
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.upsertBarberCacheItem(updated);

      if (updated.barberId) {
        if (status === 'cancelled') {
          this.removeBusySlotLocally(
            updated.barberId,
            updated.dateKey,
            updated.startMinutes,
            updated.endMinutes
          );
          // Cancela lembrete pendente no Supabase (melhor esforço)
          void supabase
            .from('whatsapp_reminder_jobs')
            .update({
              appointment_status: 'cancelled',
              reminder_status: 'cancelled',
              skip_reason: 'Cancelado pelo barbeiro',
            })
            .eq('appointment_id', id);
        } else if (status === 'completed') {
          void supabase
            .from('whatsapp_reminder_jobs')
            .update({ appointment_status: 'completed' })
            .eq('appointment_id', id);
        }
      }

      this.emitUpdated({ barberId: updated.barberId || undefined, dateKey: updated.dateKey, scope: `status_${status}` });
      whatsappService.syncAppointmentReminder(updated);
      return { success: true, appointment: updated };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao atualizar status do agendamento:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  public async cancel(id: string): Promise<boolean> {
    const res = await this.updateStatus(id, 'cancelled');
    return res.success;
  }

  public async updatePayment(
    id: string,
    paymentMethod: PaymentMethod,
    status: AppointmentStatus = 'completed'
  ): Promise<boolean> {
    const res = await this.updateStatus(id, status, paymentMethod);
    return res.success;
  }

  /**
   * Reagenda um atendimento para nova data/horário diretamente no Supabase.
   */
  public async reschedule(
    id: string,
    dateKey: string,
    dateDisplay: string,
    time: string
  ): Promise<Appointment | null> {
    if (!isSupabaseConfigured || !supabase) return null;

    const existing = this.getAll().find((a) => a.id === id);
    const [h, m] = time.split(':').map(Number);
    const startMinutes = h * 60 + m;
    const endMinutes = startMinutes + (existing?.totalDurationMinutes || 30);

    try {
      const { data, error } = await supabase
        .from('appointments')
        .update({
          date_key: dateKey,
          date_display: dateDisplay,
          time,
          start_minutes: startMinutes,
          end_minutes: endMinutes,
        })
        .eq('id', id)
        .select(APPOINTMENT_SELECT_COLUMNS)
        .single();

      if (error || !data) {
        console.error('[AppointmentService] Erro ao reagendar atendimento:', error);
        return null;
      }

      const updated = mapRowToAppointment(data as AppointmentRow);
      this.upsertBarberCacheItem(updated);
      this.emitUpdated({ barberId: updated.barberId || undefined, dateKey, scope: 'rescheduled' });
      whatsappService.syncAppointmentReminder(updated);
      return updated;
    } catch (err) {
      console.error('[AppointmentService] Falha ao reagendar atendimento:', err);
      return null;
    }
  }

  /**
   * Exclui permanentemente um agendamento no Supabase (RLS garante que seja do próprio barbeiro).
   */
  public async delete(id: string): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    const existing = this.getAll().find((a) => a.id === id);

    try {
      const { error } = await supabase.from('appointments').delete().eq('id', id);
      if (error) {
        return { success: false, error: translateAppointmentError(error) };
      }

      const affectedBarber = this.removeBarberCacheItem(id) || existing?.barberId || undefined;
      if (existing?.barberId) {
        this.removeBusySlotLocally(
          existing.barberId,
          existing.dateKey,
          existing.startMinutes,
          existing.endMinutes
        );
      }

      this.emitUpdated({ barberId: affectedBarber, dateKey: existing?.dateKey, scope: 'deleted' });
      whatsappService.deleteAppointmentReminder(id);
      return { success: true };
    } catch (err: any) {
      console.error('[AppointmentService] Falha ao excluir agendamento:', err);
      return { success: false, error: translateAppointmentError(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // DISPONIBILIDADE DE HORÁRIOS E UTILITÁRIOS
  // ---------------------------------------------------------------------------

  /**
   * Verifica se um barbeiro está ocupado ou indisponível no intervalo [startMinutes, endMinutes),
   * considerando slots ocupados retornados pelo Supabase, agenda carregada, bloqueios e expediente.
   */
  public isBarberBusy(
    barberId: string,
    dateKey: string,
    startMinutes: number,
    endMinutes: number
  ): boolean {
    // 1. Checa colisão nos slots ocupados retornados por get_busy_slots
    const busySlots = this.busySlotsCache.get(this.getBusyKey(barberId, dateKey)) || [];
    for (const slot of busySlots) {
      if (Math.max(startMinutes, slot.startMinutes) < Math.min(endMinutes, slot.endMinutes)) {
        return true;
      }
    }

    // 2. Checa também agendamentos ativos carregados no painel do barbeiro (caso autenticado)
    const active = (this.barberAppointmentsCache.get(barberId) || []).filter(
      (apt) => apt.status !== 'cancelled' && apt.dateKey === dateKey
    );
    for (const apt of active) {
      if (Math.max(startMinutes, apt.startMinutes) < Math.min(endMinutes, apt.endMinutes)) {
        return true;
      }
    }

    // 3. Checa bloqueios manuais (folga, férias, período ou horário)
    const blockCheck = scheduleService.isIntervalBlockedByBarber(
      barberId,
      dateKey,
      startMinutes,
      endMinutes
    );
    if (blockCheck.blocked) {
      return true;
    }

    // 4. Checa expediente de trabalho (e fora do almoço)
    const [year, month, day] = dateKey.split('-').map(Number);
    const dateObj = new Date(year, month - 1, day);
    const dayOfWeek = dateObj.getDay();

    const intervals = scheduleService.getWorkingIntervalsForDate(barberId, dateKey, dayOfWeek);
    if (intervals.length === 0) {
      return true;
    }

    const fitsInShift = intervals.some(
      (shift) => startMinutes >= shift.startMin && endMinutes <= shift.endMin
    );
    return !fitsInShift;
  }

  public findAvailableBarberForSlot(
    dateKey: string,
    startMinutes: number,
    endMinutes: number,
    team: TeamMember[]
  ): TeamMember | null {
    for (const member of team) {
      const scheduleCheck = scheduleService.isIntervalWithinWorkingSchedule(
        member.id,
        dateKey,
        startMinutes,
        endMinutes
      );
      if (scheduleCheck.allowed && !this.isBarberBusy(member.id, dateKey, startMinutes, endMinutes)) {
        return member;
      }
    }
    return null;
  }

  public isSlotAvailable(
    dateKey: string,
    time: string,
    durationMinutes: number,
    selectedBarber: TeamMember | null,
    team: TeamMember[]
  ): boolean {
    const [h, m] = time.split(':').map(Number);
    const startMin = h * 60 + m;
    const endMin = startMin + durationMinutes;

    if (selectedBarber) {
      return !this.isBarberBusy(selectedBarber.id, dateKey, startMin, endMin);
    }
    const free = this.findAvailableBarberForSlot(dateKey, startMin, endMin, team);
    return free !== null;
  }

  public generateWhatsAppUrl(appointment: Appointment, barbershopPhone: string): string {
    const servicesText = appointment.services.map((s) => s.name).join(', ');

    const message = [
      'Olá! Acabei de realizar um agendamento pelo site da barbearia.',
      '',
      `👤 Cliente: ${appointment.clientName}`,
      '',
      `✂️ Serviços: ${servicesText}`,
      '',
      `💈 Profissional: ${appointment.barberName}`,
      '',
      `📅 Data: ${appointment.dateDisplay}`,
      '',
      `🕒 Horário: ${appointment.time}`,
      '',
      `💰 Valor total: ${appointment.totalPriceDisplay}`,
    ].join('\n');

    const cleanPhone = barbershopPhone.replace(/\D/g, '');
    const targetPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    return `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`;
  }
}

export const appointmentService = new AppointmentService();

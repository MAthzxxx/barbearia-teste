import { BarbershopConfig, ServiceItem, TeamMember } from '../data/barbershopData';
import { scheduleService } from './scheduleService';
import { clientAreaService } from './clientAreaService';
import { cancellationPolicyService } from './cancellationPolicyService';
import { whatsappService } from './whatsappService';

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
  clientName: string;
  clientPhone: string;
  services: BookedService[];
  totalPrice: number;
  totalPriceDisplay: string;
  totalDurationMinutes: number; // Internal duration in minutes
  barberId: string | null;      // Assigned barber ID
  barberName: string;          // Assigned barber name
  dateKey: string;             // "YYYY-MM-DD"
  dateDisplay: string;         // "Seg., 30/11"
  time: string;                // "14:30"
  startMinutes: number;        // Minute of day (e.g. 14*60 + 30 = 870)
  endMinutes: number;          // startMinutes + totalDurationMinutes
  status: AppointmentStatus;
  paymentStatus?: PaymentStatus; // Status financeiro independente do status do agendamento
  paymentMethod?: PaymentMethod; // Registrado ao concluir ou agendar
  paidAmount?: number;          // Valor efetivamente pago (somente após confirmação do barbeiro)
  paidAt?: string;              // ISO timestamp da confirmação manual do pagamento
  paymentDeclaredAt?: string;   // ISO timestamp quando cliente clicou "Já realizei o pagamento"
  refundRequired?: boolean;     // Sinaliza necessidade de verificar reembolso se reserva paga for cancelada
  refundCheckedAt?: string;     // ISO timestamp quando barbeiro marcou reembolso como verificado
  createdAt: string;           // ISO timestamp
  managementToken?: string;    // Token individual para consulta/cancelamento seguro pelo cliente
  reminderConsent?: boolean;   // Consentimento do cliente para receber lembrete automático pelo WhatsApp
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
  dateKey: string;
  dateDisplay: string;
  time: string;
  reminderConsent?: boolean;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
}

const STORAGE_KEY = 'barberstudio_appointments_v1';

/**
 * Service to manage appointment persistence and slot availability.
 * Designed to be easily replaced by a Supabase API Client in the next stage.
 */
class AppointmentService {
  private syncTimerId: number | null = null;
  private broadcastChannel: BroadcastChannel | null = null;
  private lastServerUpdatedAt = '';
  private isSyncing = false;
  private realtimeInitialized = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.initRealtimeSync();
    }
  }

  private getRecordVersionMs(apt: Appointment): number {
    const timestamps = [
      apt.updatedAt,
      apt.cancelledAt,
      apt.completedAt,
      apt.paidAt,
      apt.paymentDeclaredAt,
      apt.refundCheckedAt,
      apt.createdAt,
    ];
    let maxMs = 0;
    for (const ts of timestamps) {
      if (!ts) continue;
      const ms = Date.parse(ts);
      if (!Number.isNaN(ms) && ms > maxMs) {
        maxMs = ms;
      }
    }
    return maxMs;
  }

  private pickNewerAppointment(existing: Appointment | undefined, incoming: Appointment): Appointment {
    if (!existing) return incoming;
    const existingMs = this.getRecordVersionMs(existing);
    const incomingMs = this.getRecordVersionMs(incoming);

    if (incomingMs > existingMs) return incoming;
    if (existingMs > incomingMs) return existing;

    if (incoming.status === 'cancelled' && existing.status !== 'cancelled') return incoming;
    if (existing.status === 'cancelled' && incoming.status !== 'cancelled') return existing;
    if (incoming.status === 'completed' && existing.status === 'confirmed') return incoming;
    return existing;
  }

  private notifyOtherTabs(): void {
    try {
      this.broadcastChannel?.postMessage({ type: 'appointments_updated', ts: Date.now() });
    } catch {
      // ignore
    }
  }

  /**
   * Inicia sincronização em tempo real entre dispositivos diferentes (GET leve com ?since= a cada 1.5s)
   * e entre abas locais (BroadcastChannel), sem ocupar sockets HTTP/1.1 persistentes.
   */
  public initRealtimeSync(): void {
    if (this.realtimeInitialized || typeof window === 'undefined') return;
    this.realtimeInitialized = true;

    // 1. Sincronização inicial (merge bidirecional preservando registros reais)
    void this.syncWithServer(true);

    // 2. BroadcastChannel para atualização instantânea (<10ms) entre abas do mesmo navegador
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel('barberstudio_appointments_sync');
        this.broadcastChannel.onmessage = () => {
          window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
          void this.syncWithServer(false);
        };
      } catch {
        this.broadcastChannel = null;
      }
    }

    // 3. Revalidação ultraleve entre dispositivos diferentes a cada 1.5s enquanto a aba está visível
    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        void this.syncWithServer(false);
      }
    };
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('focus', handleWake);

    this.syncTimerId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.syncWithServer(false);
      }
    }, 1500);

    const cleanup = () => {
      if (this.syncTimerId !== null) {
        window.clearInterval(this.syncTimerId);
        this.syncTimerId = null;
      }
      if (this.broadcastChannel) {
        try {
          this.broadcastChannel.close();
        } catch {
          // ignore
        }
        this.broadcastChannel = null;
      }
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('focus', handleWake);
    };

    window.addEventListener('beforeunload', cleanup);
    const hot = (import.meta as unknown as { hot?: { dispose: (cb: () => void) => void } }).hot;
    if (hot) {
      hot.dispose(cleanup);
    }
  }

  /**
   * Sincroniza agendamentos locais com o servidor persistente (merge sem perda de dados).
   */
  public async syncWithServer(allowInitialPush: boolean = false): Promise<void> {
    if (this.isSyncing || typeof fetch === 'undefined') return;
    this.isSyncing = true;
    try {
      const query =
        !allowInitialPush && this.lastServerUpdatedAt
          ? `?since=${encodeURIComponent(this.lastServerUpdatedAt)}`
          : '';
      const res = await fetch(`/api/appointments${query}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      if (data?.unchanged) {
        return;
      }

      if (typeof data?.updatedAt === 'string') {
        this.lastServerUpdatedAt = data.updatedAt;
      }

      const serverList: Appointment[] = Array.isArray(data?.appointments) ? data.appointments : [];
      const localList = this.getAll();

      const serverById = new Map<string, Appointment>();
      for (const s of serverList) {
        if (s?.id) serverById.set(s.id, s);
      }

      const mergedById = new Map<string, Appointment>();
      for (const s of serverList) {
        if (s?.id) mergedById.set(s.id, s);
      }

      let needsPushToServer = false;
      for (const localApt of localList) {
        if (!localApt?.id) continue;
        const fromServer = serverById.get(localApt.id);
        if (!fromServer) {
          if (allowInitialPush) {
            mergedById.set(localApt.id, localApt);
            needsPushToServer = true;
          }
          // Se não é push inicial e o servidor não possui o item, respeita exclusão remota
        } else {
          const chosen = this.pickNewerAppointment(fromServer, localApt);
          mergedById.set(localApt.id, chosen);
          if (chosen === localApt && this.getRecordVersionMs(localApt) > this.getRecordVersionMs(fromServer)) {
            needsPushToServer = true;
          }
        }
      }

      const mergedList = Array.from(mergedById.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      const prevRaw = localStorage.getItem(STORAGE_KEY) || '[]';
      const nextRaw = JSON.stringify(mergedList);
      if (prevRaw !== nextRaw) {
        localStorage.setItem(STORAGE_KEY, nextRaw);
        window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      }

      if (needsPushToServer && mergedList.length > 0) {
        void fetch('/api/appointments/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointments: mergedList }),
          keepalive: true,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (typeof d?.updatedAt === 'string') {
              this.lastServerUpdatedAt = d.updatedAt;
            }
          })
          .catch(() => {});
      }
    } catch {
      // Silencioso em modo offline/build
    } finally {
      this.isSyncing = false;
    }
  }

  private pushUpsertToServer(appointment: Appointment, reason: string = 'upsert'): void {
    this.notifyOtherTabs();
    if (typeof fetch === 'undefined') return;
    void fetch('/api/appointments/upsert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointment, reason }),
      keepalive: true,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.updatedAt === 'string') {
          this.lastServerUpdatedAt = d.updatedAt;
        }
      })
      .catch(() => {});
  }

  private pushClientCancelToServer(appointment: Appointment, managementToken: string): void {
    this.notifyOtherTabs();
    if (typeof fetch === 'undefined') return;
    void fetch('/api/appointments/cancel-by-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: appointment.id,
        managementToken,
        appointment,
      }),
      keepalive: true,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.updatedAt === 'string') {
          this.lastServerUpdatedAt = d.updatedAt;
        }
      })
      .catch(() => {});
  }

  private pushDeleteToServer(id: string): void {
    this.notifyOtherTabs();
    if (typeof fetch === 'undefined') return;
    void fetch('/api/appointments/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
      keepalive: true,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (typeof d?.updatedAt === 'string') {
          this.lastServerUpdatedAt = d.updatedAt;
        }
      })
      .catch(() => {});
  }
  /**
   * Retrieves all appointments stored locally.
   */
  public getAll(): Appointment[] {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) return [];
      const list: Appointment[] = JSON.parse(data);
      // Sort newest first
      return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } catch (e) {
      console.error('Falha ao ler agendamentos do localStorage:', e);
      return [];
    }
  }

  /**
   * Retrieves active (non-cancelled) appointments for this browser.
   */
  public getActive(): Appointment[] {
    return this.getAll().filter(apt => apt.status !== 'cancelled');
  }

  /**
   * Finds appointments by client phone number.
   */
  public getByPhone(phone: string): Appointment[] {
    const cleanQuery = phone.replace(/\D/g, '');
    if (!cleanQuery) return this.getAll();
    return this.getAll().filter(apt => apt.clientPhone.replace(/\D/g, '').includes(cleanQuery));
  }

  /**
   * Retorna o status financeiro efetivo do agendamento (compatível com registros anteriores)
   */
  public getEffectivePaymentStatus(apt: Appointment): PaymentStatus {
    if (apt.paymentStatus) {
      return apt.paymentStatus;
    }
    if (apt.status === 'completed' && apt.paymentMethod && apt.paymentMethod !== 'pendente') {
      return 'paid';
    }
    return 'pay_at_venue';
  }

  /**
   * Verifica se o pagamento já foi efetivamente confirmado pelo barbeiro
   */
  public isPaymentConfirmed(apt: Appointment): boolean {
    return this.getEffectivePaymentStatus(apt) === 'paid';
  }

  /**
   * Saves a new appointment to localStorage and blocks the reserved slots.
   */
  public create(dto: CreateAppointmentDTO, config: BarbershopConfig): Appointment {
    const all = this.getAll();

    const [h, m] = dto.time.split(':').map(Number);
    const startMinutes = h * 60 + m;

    const totalDurationMinutes = dto.services.reduce(
      (sum, s) => sum + (s.durationMinutes || 30),
      0
    );
    const endMinutes = startMinutes + totalDurationMinutes;

    const totalPrice = dto.services.reduce((sum, s) => sum + s.price, 0);
    const totalPriceDisplay = `R$ ${totalPrice.toFixed(2).replace('.', ',')}`;

    // If "Qualquer profissional" chosen, find the first available barber for this slot
    let assignedBarberId: string | null = dto.barber ? dto.barber.id : null;
    let assignedBarberName: string = dto.barber ? dto.barber.name : 'Qualquer profissional';

    if (!dto.barber) {
      const availableBarber = this.findAvailableBarberForSlot(
        dto.dateKey,
        startMinutes,
        endMinutes,
        config.team
      );
      if (availableBarber) {
        assignedBarberId = availableBarber.id;
        assignedBarberName = `${availableBarber.name} (Disponível)`;
      }
    }

    // Valida expediente, intervalo de almoço, bloqueios e colisão de reservas (respeitando duração total)
    if (assignedBarberId) {
      const scheduleCheck = scheduleService.isIntervalWithinWorkingSchedule(
        assignedBarberId,
        dto.dateKey,
        startMinutes,
        endMinutes
      );
      if (!scheduleCheck.allowed) {
        throw new Error(
          scheduleCheck.reason || 'Este horário não está disponível na agenda do profissional.'
        );
      }

      const hasCollision = all.some(
        (existing) =>
          existing.status !== 'cancelled' &&
          existing.barberId === assignedBarberId &&
          existing.dateKey === dto.dateKey &&
          Math.max(startMinutes, existing.startMinutes) < Math.min(endMinutes, existing.endMinutes)
      );
      if (hasCollision) {
        throw new Error('Este horário acabou de ser reservado. Por favor, selecione outro horário.');
      }
    }

    const initialPaymentStatus: PaymentStatus = dto.paymentStatus || 'pay_at_venue';

    const nowIso = new Date().toISOString();
    const newAppointment: Appointment = {
      id: `apt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      clientName: dto.clientName.trim(),
      clientPhone: dto.clientPhone.trim(),
      services: dto.services.map(s => ({
        id: s.id,
        name: s.name,
        price: s.price,
        priceDisplay: s.priceDisplay,
        durationMinutes: s.durationMinutes || 30,
      })),
      totalPrice,
      totalPriceDisplay,
      totalDurationMinutes,
      barberId: assignedBarberId,
      barberName: assignedBarberName,
      dateKey: dto.dateKey,
      dateDisplay: dto.dateDisplay,
      time: dto.time,
      startMinutes,
      endMinutes,
      status: 'confirmed',
      paymentStatus: initialPaymentStatus,
      paymentMethod: dto.paymentMethod,
      createdAt: nowIso,
      updatedAt: nowIso,
      managementToken: clientAreaService.generateManagementToken(),
      reminderConsent: dto.reminderConsent !== false,
    };

    all.unshift(newAppointment);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
    } catch (e) {
      console.error('Falha ao salvar agendamento:', e);
    }

    // Propaga para o servidor (sincronização imediata entre dispositivos)
    this.pushUpsertToServer(newAppointment, 'created');

    // Agenda lembrete automático na fila persistente do backend
    whatsappService.syncAppointmentReminder(newAppointment, config.name);

    return newAppointment;
  }

  /**
   * Cancels an appointment (uso administrativo / interno).
   */
  public cancel(id: string): boolean {
    return this.updateStatus(id, 'cancelled');
  }

  /**
   * Retorna apenas agendamentos cujos tokens individuais de gerenciamento
   * correspondem exatamente aos tokens autorizados na carteira do cliente.
   */
  public getAuthorizedByTokens(tokenWallet: Record<string, string>): Appointment[] {
    const entries = Object.entries(tokenWallet || {});
    if (entries.length === 0) return [];

    return this.getAll().filter((apt) => {
      if (!apt.managementToken) return false;
      const expectedToken = tokenWallet[apt.id];
      return Boolean(expectedToken && expectedToken.trim().toUpperCase() === apt.managementToken.trim().toUpperCase());
    });
  }

  /**
   * Localiza uma reserva específica utilizando exclusivamente seu token individual de gerenciamento.
   */
  public findByManagementToken(token: string): Appointment | null {
    const normalized = (token || '').trim().toUpperCase();
    if (normalized.length < 8) return null;
    return (
      this.getAll().find(
        (apt) => apt.managementToken && apt.managementToken.trim().toUpperCase() === normalized
      ) || null
    );
  }

  /**
   * Cancela um agendamento solicitado pelo cliente mediante validação estrita do token individual,
   * do status atual (bloqueia duplicados/concluídos) e da política de antecedência do barbeiro.
   */
  public cancelByClient(
    id: string,
    managementToken: string
  ): { success: boolean; appointment?: Appointment; error?: string } {
    const normalizedToken = (managementToken || '').trim().toUpperCase();
    if (!normalizedToken) {
      return { success: false, error: 'Token de gerenciamento da reserva ausente.' };
    }

    const all = this.getAll();
    const index = all.findIndex((a) => a.id === id);
    if (index === -1) {
      return { success: false, error: 'Agendamento não encontrado.' };
    }

    const apt = all[index];
    if (!apt.managementToken || apt.managementToken.trim().toUpperCase() !== normalizedToken) {
      return {
        success: false,
        error: 'Token de gerenciamento inválido. Não é possível cancelar agendamentos de terceiros.',
      };
    }

    const eligibility = cancellationPolicyService.evaluateEligibility(apt);
    if (!eligibility.eligible) {
      return {
        success: false,
        error: eligibility.reason || 'Este agendamento não está elegível para cancelamento.',
      };
    }

    if (this.getEffectivePaymentStatus(apt) === 'paid') {
      apt.refundRequired = true;
    }

    const nowIso = new Date().toISOString();
    apt.status = 'cancelled';
    apt.cancelledBy = 'client';
    apt.cancelledAt = nowIso;
    apt.updatedAt = nowIso;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushClientCancelToServer(apt, normalizedToken);
      whatsappService.syncAppointmentReminder(apt);
      return { success: true, appointment: { ...apt } };
    } catch (e) {
      console.error('Falha ao cancelar agendamento pelo cliente:', e);
      return { success: false, error: 'Erro ao salvar cancelamento no armazenamento.' };
    }
  }

  /**
   * Registra que o cliente declarou ter realizado o pagamento PIX.
   * NÃO confirma o recebimento do valor — apenas altera o status financeiro para "Aguardando verificação".
   */
  public declarePixPaymentByClient(
    id: string,
    managementToken: string
  ): { success: boolean; appointment?: Appointment; error?: string } {
    const normalizedToken = (managementToken || '').trim().toUpperCase();
    const all = this.getAll();
    const index = all.findIndex((a) => a.id === id);
    if (index === -1) {
      return { success: false, error: 'Agendamento não encontrado.' };
    }

    const apt = all[index];
    if (!apt.managementToken || apt.managementToken.trim().toUpperCase() !== normalizedToken) {
      return { success: false, error: 'Token de reserva inválido.' };
    }

    if (apt.status === 'cancelled') {
      return { success: false, error: 'Este agendamento está cancelado.' };
    }

    const currentPayment = this.getEffectivePaymentStatus(apt);
    if (currentPayment === 'paid') {
      return { success: true, appointment: { ...apt } };
    }

    const nowIso = new Date().toISOString();
    apt.paymentStatus = 'awaiting_verification';
    apt.paymentMethod = 'pix';
    apt.paymentDeclaredAt = nowIso;
    apt.updatedAt = nowIso;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushUpsertToServer(apt, 'payment_declared');
      return { success: true, appointment: { ...apt } };
    } catch (e) {
      console.error('Falha ao registrar declaração de pagamento PIX:', e);
      return { success: false, error: 'Erro ao registrar aviso de pagamento.' };
    }
  }

  /**
   * Confirmação manual do recebimento pelo barbeiro após conferir sua conta bancária.
   * Mantém o status do agendamento separado (não conclui automaticamente um atendimento futuro).
   */
  public confirmPaymentByBarber(
    id: string,
    paymentMethod: PaymentMethod = 'pix',
    paidAmount?: number
  ): boolean {
    const all = this.getAll();
    const index = all.findIndex((a) => a.id === id);
    if (index === -1) return false;

    const apt = all[index];
    if (apt.status === 'cancelled') return false;

    const nowIso = new Date().toISOString();
    apt.paymentStatus = 'paid';
    apt.paymentMethod = paymentMethod;
    apt.paidAmount = paidAmount !== undefined ? paidAmount : apt.totalPrice;
    apt.paidAt = nowIso;
    apt.updatedAt = nowIso;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushUpsertToServer(apt, 'payment_confirmed');
      return true;
    } catch (e) {
      console.error('Falha ao confirmar pagamento manualmente:', e);
      return false;
    }
  }

  /**
   * Marca que o reembolso de uma reserva paga e cancelada já foi verificado pelo barbeiro
   */
  public markRefundChecked(id: string): boolean {
    const all = this.getAll();
    const index = all.findIndex((a) => a.id === id);
    if (index === -1) return false;

    const nowIso = new Date().toISOString();
    all[index].refundCheckedAt = nowIso;
    all[index].updatedAt = nowIso;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushUpsertToServer(all[index], 'refund_checked');
      return true;
    } catch (e) {
      console.error('Falha ao marcar verificação de reembolso:', e);
      return false;
    }
  }

  /**
   * Updates an appointment status (e.g. 'completed', 'cancelled', 'confirmed')
   * with optional payment method and paid amount registration.
   */
  public updateStatus(
    id: string, 
    status: AppointmentStatus, 
    paymentMethod?: PaymentMethod,
    paidAmount?: number
  ): boolean {
    const all = this.getAll();
    const index = all.findIndex(a => a.id === id);
    if (index === -1) return false;

    const apt = all[index];
    const nowIso = new Date().toISOString();
    if (status === 'cancelled') {
      if (this.getEffectivePaymentStatus(apt) === 'paid') {
        apt.refundRequired = true;
      }
      apt.cancelledBy = 'barber';
      apt.cancelledAt = nowIso;
    }

    apt.status = status;
    apt.updatedAt = nowIso;
    if (status === 'completed') {
      apt.completedAt = nowIso;
    } else if (status === 'confirmed') {
      delete apt.completedAt;
      delete apt.cancelledAt;
      delete apt.cancelledBy;
    }
    if (paymentMethod !== undefined) {
      apt.paymentMethod = paymentMethod;
      if (status === 'completed' && paymentMethod !== 'pendente') {
        apt.paymentStatus = 'paid';
        apt.paidAmount = paidAmount !== undefined ? paidAmount : apt.totalPrice;
        apt.paidAt = apt.paidAt || new Date().toISOString();
      } else if (paymentMethod === 'pendente' && this.getEffectivePaymentStatus(apt) !== 'paid') {
        apt.paidAmount = 0;
        if (!apt.paymentStatus || apt.paymentStatus === 'pay_at_venue') {
          apt.paymentStatus = 'awaiting_payment';
        }
      }
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushUpsertToServer(apt, `status_${status}`);
      whatsappService.syncAppointmentReminder(apt);
      return true;
    } catch (e) {
      console.error('Falha ao atualizar status do agendamento:', e);
      return false;
    }
  }

  /**
   * Reagenda um atendimento para nova data/horário e recalcula automaticamente o lembrete no backend.
   */
  public reschedule(
    id: string,
    dateKey: string,
    dateDisplay: string,
    time: string
  ): Appointment | null {
    const all = this.getAll();
    const index = all.findIndex((a) => a.id === id);
    if (index === -1) return null;

    const apt = all[index];
    const [h, m] = time.split(':').map(Number);
    const startMinutes = h * 60 + m;
    const endMinutes = startMinutes + (apt.totalDurationMinutes || 30);

    apt.dateKey = dateKey;
    apt.dateDisplay = dateDisplay;
    apt.time = time;
    apt.startMinutes = startMinutes;
    apt.endMinutes = endMinutes;
    apt.updatedAt = new Date().toISOString();

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushUpsertToServer(apt, 'rescheduled');
      whatsappService.syncAppointmentReminder(apt);
      return { ...apt };
    } catch (e) {
      console.error('Falha ao reagendar atendimento:', e);
      return null;
    }
  }

  /**
   * Updates payment details for an appointment directly.
   */
  public updatePayment(
    id: string,
    paymentMethod: PaymentMethod,
    status: AppointmentStatus = 'completed'
  ): boolean {
    return this.updateStatus(id, status, paymentMethod);
  }

  /**
   * Deletes an appointment permanently from storage.
   */
  public delete(id: string): boolean {
    const all = this.getAll();
    const filtered = all.filter(a => a.id !== id);
    if (filtered.length === all.length) return false;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
      window.dispatchEvent(new CustomEvent('barberstudio_appointments_updated'));
      this.pushDeleteToServer(id);
      whatsappService.deleteAppointmentReminder(id);
      return true;
    } catch (e) {
      console.error('Falha ao excluir agendamento:', e);
      return false;
    }
  }

  /**
   * Checks if a specific barber is busy or unavailable at the given time interval,
   * taking into account appointments, working hours, breaks, and manual blocks.
   */
  public isBarberBusy(
    barberId: string,
    dateKey: string,
    startMinutes: number,
    endMinutes: number
  ): boolean {
    // 1. Checa se colide com agendamentos confirmados existentes
    const active = this.getActive().filter(
      apt => apt.dateKey === dateKey && apt.barberId === barberId
    );

    for (const apt of active) {
      // Overlap: Math.max(startA, startB) < Math.min(endA, endB)
      if (Math.max(startMinutes, apt.startMinutes) < Math.min(endMinutes, apt.endMinutes)) {
        return true;
      }
    }

    // 2. Checa se o intervalo está bloqueado por folga, férias ou bloqueio manual do barbeiro
    const blockCheck = scheduleService.isIntervalBlockedByBarber(
      barberId,
      dateKey,
      startMinutes,
      endMinutes
    );
    if (blockCheck.blocked) {
      return true;
    }

    // 3. Checa se o barbeiro está dentro do seu expediente de trabalho (e fora do almoço)
    const [year, month, day] = dateKey.split('-').map(Number);
    const dateObj = new Date(year, month - 1, day);
    const dayOfWeek = dateObj.getDay();

    const intervals = scheduleService.getWorkingIntervalsForDate(barberId, dateKey, dayOfWeek);
    if (intervals.length === 0) {
      // Não trabalha nessa data (folga regular ou dia bloqueado)
      return true;
    }

    // O agendamento precisa caber inteiramente dentro de pelo menos um turno de trabalho
    const fitsInShift = intervals.some(
      shift => startMinutes >= shift.startMin && endMinutes <= shift.endMin
    );

    if (!fitsInShift) {
      return true;
    }

    return false;
  }

  /**
   * Finds a barber who is working and not busy during the given interval.
   */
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

  /**
   * Returns whether a slot is free, considering barber selection and total service duration.
   */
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
      // Check this specific barber
      return !this.isBarberBusy(selectedBarber.id, dateKey, startMin, endMin);
    } else {
      // Any barber available?
      const free = this.findAvailableBarberForSlot(dateKey, startMin, endMin, team);
      return free !== null;
    }
  }

  /**
   * Formats the WhatsApp message specified in requirements.
   */
  public generateWhatsAppUrl(
    appointment: Appointment,
    barbershopPhone: string
  ): string {
    const servicesText = appointment.services.map(s => s.name).join(', ');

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

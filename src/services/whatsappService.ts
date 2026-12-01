import type { Appointment } from './appointmentService';

export type ReminderLeadMinutes = 30 | 60 | 120 | 1440;

export interface WhatsAppReminderSettings {
  barberId: string;
  autoReminderEnabled: boolean;
  reminderMinutesBefore: ReminderLeadMinutes;
  updatedAt: string | null;
}

export interface WhatsAppReminderJob {
  appointmentId: string;
  barberId: string;
  clientName: string;
  clientPhone: string;
  dateKey: string;
  dateDisplay: string;
  time: string;
  scheduledForIso: string;
  leadMinutes: ReminderLeadMinutes;
  appointmentStatus: 'confirmed' | 'completed' | 'cancelled';
  reminderStatus: 'scheduled' | 'sending' | 'sent' | 'skipped' | 'cancelled' | 'failed';
  skipReason?: string;
  sentAt?: string;
  lastError?: string;
}

export const REMINDER_LEAD_OPTIONS: Array<{ minutes: ReminderLeadMinutes; label: string }> = [
  { minutes: 30, label: '30 minutos' },
  { minutes: 60, label: '1 hora' },
  { minutes: 120, label: '2 horas' },
  { minutes: 1440, label: '24 horas' },
];

export interface WhatsAppConnectionState {
  connected: boolean;
  state: 'open' | 'close' | 'connecting';
  instanceName: string;
}

export interface WhatsAppBarberSettings {
  autoSendConfirmation: boolean;
  phone: string;
}

export interface WhatsAppDeliveryLog {
  id: string;
  timestamp: string;
  appointmentId: string;
  clientName: string;
  clientPhone: string;
  barberId: string;
  status: 'enviado' | 'falha' | 'desconectado';
  details?: string;
}

const SETTINGS_KEY_PREFIX = 'barberstudio_whatsapp_settings_';
const LOGS_KEY = 'barberstudio_whatsapp_logs_v1';
const SENT_APPOINTMENTS_KEY = 'barberstudio_whatsapp_sent_apts_v1';
const SENT_CANCELLATIONS_KEY = 'barberstudio_whatsapp_sent_cancels_v1';

class WhatsAppService {
  /**
   * Consulta o status de conexão da instância do barbeiro
   */
  public async getStatus(barberId: string): Promise<WhatsAppConnectionState> {
    try {
      const res = await fetch(`/api/whatsapp/status?barberId=${encodeURIComponent(barberId)}`);
      if (!res.ok) {
        return { connected: false, state: 'close', instanceName: `barber-${barberId}` };
      }
      const data = await res.json();
      return {
        connected: Boolean(data.connected),
        state: data.state || 'close',
        instanceName: data.instanceName || `barber-${barberId}`,
      };
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao verificar status:', err);
      return { connected: false, state: 'close', instanceName: `barber-${barberId}` };
    }
  }

  /**
   * Solicita um código de pareamento real para o WhatsApp do barbeiro
   */
  public async requestPairingCode(
    barberId: string, 
    phone: string
  ): Promise<{ success: boolean; pairingCode?: string; alreadyConnected?: boolean; error?: string }> {
    try {
      const res = await fetch('/api/whatsapp/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barberId, phone }),
      });

      const data = await res.json();
      if (res.ok && data.success && data.alreadyConnected) {
        return { success: true, alreadyConnected: true };
      }
      if (res.ok && data.success && data.pairingCode) {
        // Salva o telefone nas preferências do barbeiro
        this.saveSettings(barberId, { phone });
        return { success: true, pairingCode: data.pairingCode };
      }

      return { 
        success: false, 
        error: data.error || data.details?.message || 'Falha ao solicitar código de pareamento' 
      };
    } catch (err: any) {
      console.error('[WhatsApp Service] Erro ao parear:', err);
      return { success: false, error: 'Erro de conexão com o servidor da Evolution API' };
    }
  }

  /**
   * Desconecta a sessão do WhatsApp do barbeiro
   */
  public async disconnect(barberId: string): Promise<boolean> {
    try {
      const res = await fetch('/api/whatsapp/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barberId }),
      });
      return res.ok;
    } catch (err) {
      console.error('[WhatsApp Service] Erro ao desconectar:', err);
      return false;
    }
  }

  /**
   * Obtém as configurações do barbeiro (ativação de envio automático e telefone)
   */
  public getSettings(barberId: string): WhatsAppBarberSettings {
    try {
      const stored = localStorage.getItem(`${SETTINGS_KEY_PREFIX}${barberId}`);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.error('[WhatsApp Service] Erro ao ler settings:', e);
    }
    // Padrão: ativado
    return { autoSendConfirmation: true, phone: '' };
  }

  /**
   * Salva configurações do barbeiro
   */
  public saveSettings(barberId: string, partial: Partial<WhatsAppBarberSettings>): void {
    try {
      const current = this.getSettings(barberId);
      const updated = { ...current, ...partial };
      localStorage.setItem(`${SETTINGS_KEY_PREFIX}${barberId}`, JSON.stringify(updated));
    } catch (e) {
      console.error('[WhatsApp Service] Erro ao salvar settings:', e);
    }
  }

  /**
   * Envia automaticamente a confirmação do agendamento
   * Protegido contra duplicação e falhas silenciosas
   */
  public async sendAppointmentConfirmation(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<{ sent: boolean; reason?: string }> {
    const barberId = appointment.barberId || 'carlos-silva';

    // 1. Verifica se o barbeiro ativou o envio automático
    const settings = this.getSettings(barberId);
    if (!settings.autoSendConfirmation) {
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status: 'desconectado',
        details: 'Envio automático desativado pelo barbeiro',
      });
      return { sent: false, reason: 'AUTO_SEND_DISABLED' };
    }

    // 2. Verifica deduplicação (impede envio duplicado para o mesmo agendamento)
    if (this.isAlreadySent(appointment.id)) {
      return { sent: false, reason: 'DUPLICATE_PREVENTED' };
    }

    try {
      const res = await fetch('/api/whatsapp/send-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barberId,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          services: appointment.services,
          barberName: appointment.barberName,
          dateDisplay: appointment.dateDisplay,
          time: appointment.time,
          totalPriceDisplay: appointment.totalPriceDisplay,
          barbershopName,
        }),
      });

      const data = await res.json();

      if (res.ok && data.sent) {
        this.markAsSent(appointment.id);
        this.recordLog({
          appointmentId: appointment.id,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          barberId,
          status: 'enviado',
          details: `Enviado com sucesso (ID: ${data.messageId || 'OK'})`,
        });
        return { sent: true };
      }

      // Se não enviou porque está desconectado ou falhou
      const status = data.reason === 'WHATSAPP_NOT_CONNECTED' ? 'desconectado' : 'falha';
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status,
        details: data.message || data.error || 'Falha no envio da mensagem',
      });

      return { sent: false, reason: data.reason || 'FAILED' };
    } catch (err: any) {
      console.error('[WhatsApp Service] Falha ao enviar confirmação:', err);
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status: 'falha',
        details: err?.message || 'Erro de comunicação de rede',
      });
      return { sent: false, reason: 'NETWORK_ERROR' };
    }
  }

  /**
   * Envia automaticamente a notificação de cancelamento pelo WhatsApp conectado ao barbeiro
   * (somente quando o envio automático estiver ativo e com proteção contra duplicidade)
   */
  public async sendAppointmentCancellation(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<{ sent: boolean; reason?: string }> {
    const barberId = appointment.barberId || 'carlos-silva';

    // 1. Verifica se o envio automático está ativo para o barbeiro
    const settings = this.getSettings(barberId);
    if (!settings.autoSendConfirmation) {
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status: 'desconectado',
        details: 'Cancelamento não enviado: envio automático desativado pelo barbeiro',
      });
      return { sent: false, reason: 'AUTO_SEND_DISABLED' };
    }

    // 2. Deduplicação de cancelamento
    if (this.isCancellationAlreadySent(appointment.id)) {
      return { sent: false, reason: 'DUPLICATE_PREVENTED' };
    }

    try {
      const res = await fetch('/api/whatsapp/send-cancellation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barberId,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          services: appointment.services,
          barberName: appointment.barberName,
          dateDisplay: appointment.dateDisplay,
          time: appointment.time,
          totalPriceDisplay: appointment.totalPriceDisplay,
          barbershopName,
        }),
      });

      const data = await res.json();

      if (res.ok && data.sent) {
        this.markCancellationAsSent(appointment.id);
        this.recordLog({
          appointmentId: appointment.id,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          barberId,
          status: 'enviado',
          details: `Notificação de cancelamento enviada (ID: ${data.messageId || 'OK'})`,
        });
        return { sent: true };
      }

      const status = data.reason === 'WHATSAPP_NOT_CONNECTED' ? 'desconectado' : 'falha';
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status,
        details: data.message || data.error || 'Falha no envio da notificação de cancelamento',
      });
      return { sent: false, reason: data.reason || 'FAILED' };
    } catch (err: any) {
      console.error('[WhatsApp Service] Falha ao enviar notificação de cancelamento:', err);
      this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        status: 'falha',
        details: err?.message || 'Erro de comunicação ao notificar cancelamento',
      });
      return { sent: false, reason: 'NETWORK_ERROR' };
    }
  }

  private isCancellationAlreadySent(appointmentId: string): boolean {
    try {
      const raw = localStorage.getItem(SENT_CANCELLATIONS_KEY);
      if (!raw) return false;
      const set: string[] = JSON.parse(raw);
      return set.includes(appointmentId);
    } catch {
      return false;
    }
  }

  private markCancellationAsSent(appointmentId: string): void {
    try {
      const raw = localStorage.getItem(SENT_CANCELLATIONS_KEY);
      const set: string[] = raw ? JSON.parse(raw) : [];
      if (!set.includes(appointmentId)) {
        set.push(appointmentId);
        if (set.length > 500) set.shift();
        localStorage.setItem(SENT_CANCELLATIONS_KEY, JSON.stringify(set));
      }
    } catch {
      // Ignora erro
    }
  }

  /**
   * Verifica se o agendamento já recebeu confirmação
   */
  private isAlreadySent(appointmentId: string): boolean {
    try {
      const raw = localStorage.getItem(SENT_APPOINTMENTS_KEY);
      if (!raw) return false;
      const set: string[] = JSON.parse(raw);
      return set.includes(appointmentId);
    } catch {
      return false;
    }
  }

  /**
   * Marca agendamento como enviado
   */
  private markAsSent(appointmentId: string): void {
    try {
      const raw = localStorage.getItem(SENT_APPOINTMENTS_KEY);
      const set: string[] = raw ? JSON.parse(raw) : [];
      if (!set.includes(appointmentId)) {
        set.push(appointmentId);
        // Limita tamanho do histórico de deduplicação
        if (set.length > 500) set.shift();
        localStorage.setItem(SENT_APPOINTMENTS_KEY, JSON.stringify(set));
      }
    } catch {
      // Ignora erro
    }
  }

  /**
   * Registra log real da tentativa de envio
   */
  private recordLog(log: Omit<WhatsAppDeliveryLog, 'id' | 'timestamp'>): void {
    try {
      const raw = localStorage.getItem(LOGS_KEY);
      const list: WhatsAppDeliveryLog[] = raw ? JSON.parse(raw) : [];
      const newEntry: WhatsAppDeliveryLog = {
        ...log,
        id: `wlog_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
      };
      list.unshift(newEntry);
      // Limita a 50 logs mais recentes
      if (list.length > 50) list.pop();
      localStorage.setItem(LOGS_KEY, JSON.stringify(list));
    } catch (e) {
      console.error('[WhatsApp Service] Erro ao registrar log:', e);
    }
  }

  /**
   * Obtém histórico de logs de envio do barbeiro
   */
  public getLogs(barberId: string): WhatsAppDeliveryLog[] {
    try {
      const raw = localStorage.getItem(LOGS_KEY);
      if (!raw) return [];
      const list: WhatsAppDeliveryLog[] = JSON.parse(raw);
      return list.filter(l => l.barberId === barberId);
    } catch {
      return [];
    }
  }

  /**
   * Obtém preferências, fila pendente e logs reais de lembretes do backend para este barbeiro
   */
  public async getReminderData(barberId: string): Promise<{
    settings: WhatsAppReminderSettings;
    jobs: WhatsAppReminderJob[];
    logs: WhatsAppDeliveryLog[];
  }> {
    const fallback: WhatsAppReminderSettings = {
      barberId,
      autoReminderEnabled: true,
      reminderMinutesBefore: 60,
      updatedAt: null,
    };

    try {
      const res = await fetch(`/api/whatsapp/reminders/settings?barberId=${encodeURIComponent(barberId)}`);
      if (!res.ok) {
        return { settings: fallback, jobs: [], logs: [] };
      }
      const data = await res.json();
      return {
        settings: data?.settings || fallback,
        jobs: Array.isArray(data?.jobs) ? data.jobs : [],
        logs: Array.isArray(data?.logs) ? data.logs : [],
      };
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao carregar configurações de lembretes:', err);
      return { settings: fallback, jobs: [], logs: [] };
    }
  }

  /**
   * Salva as preferências de lembretes automáticos deste barbeiro no backend persistente
   */
  public async saveReminderSettings(
    barberId: string,
    partial: Partial<Pick<WhatsAppReminderSettings, 'autoReminderEnabled' | 'reminderMinutesBefore'>>
  ): Promise<WhatsAppReminderSettings | null> {
    try {
      const res = await fetch('/api/whatsapp/reminders/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barberId, ...partial }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.settings || null;
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao salvar configurações de lembretes:', err);
      return null;
    }
  }

  /**
   * Sincroniza criação, alteração de status ou reagendamento na fila persistente do backend
   */
  public async syncAppointmentReminder(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<void> {
    try {
      await fetch('/api/whatsapp/reminders/sync-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: appointment.id,
          barberId: appointment.barberId || 'carlos-silva',
          barberName: appointment.barberName,
          barbershopName,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          services: appointment.services,
          dateKey: appointment.dateKey,
          dateDisplay: appointment.dateDisplay,
          time: appointment.time,
          status: appointment.status,
          reminderConsent: appointment.reminderConsent !== false,
          createdAt: appointment.createdAt,
        }),
      });
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao sincronizar lembrete no backend:', err);
    }
  }

  /**
   * Cancela lembrete pendente quando um agendamento é excluído
   */
  public async deleteAppointmentReminder(appointmentId: string): Promise<void> {
    try {
      await fetch('/api/whatsapp/reminders/delete-appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId }),
      });
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao remover lembrete no backend:', err);
    }
  }

  /**
   * Aplica máscara de telefone brasileiro: (DD) 9XXXX-XXXX
   */
  public formatPhoneInput(value: string): string {
    const numbers = value.replace(/\D/g, '').slice(0, 11);
    if (!numbers) return '';
    if (numbers.length <= 2) return `(${numbers}`;
    if (numbers.length <= 7) return `(${numbers.slice(0, 2)}) ${numbers.slice(2)}`;
    return `(${numbers.slice(0, 2)}) ${numbers.slice(2, 7)}-${numbers.slice(7)}`;
  }
}

export const whatsappService = new WhatsAppService();

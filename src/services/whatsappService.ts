import type { Appointment } from './appointmentService';
import { supabase, isSupabaseConfigured } from '../utils/supabase';
import { authService } from './authService';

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
  autoReminderEnabled: boolean;
  reminderMinutesBefore: ReminderLeadMinutes;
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
  type?: 'confirmation' | 'reminder' | 'cancellation';
  details?: string;
}

interface BarberWhatsAppSettingsRow {
  barber_id: string;
  instance_name: string;
  phone: string;
  auto_send_confirmation: boolean;
  auto_reminder_enabled: boolean;
  reminder_minutes_before: number;
  updated_at: string;
}

interface ReminderJobRow {
  appointment_id: string;
  barber_id: string;
  client_name: string;
  client_phone: string;
  date_key: string;
  date_display: string;
  time: string;
  scheduled_for: string;
  lead_minutes: number;
  appointment_status: 'confirmed' | 'completed' | 'cancelled';
  reminder_status: 'scheduled' | 'sending' | 'sent' | 'skipped' | 'cancelled' | 'failed';
  skip_reason: string | null;
  sent_at: string | null;
  last_error: string | null;
}

interface DeliveryLogRow {
  id: string;
  barber_id: string;
  appointment_id: string | null;
  message_type: 'confirmation' | 'reminder' | 'cancellation';
  client_name: string;
  client_phone: string;
  status: 'enviado' | 'falha' | 'desconectado';
  details: string | null;
  created_at: string;
}

function normalizeLeadMinutes(val: number): ReminderLeadMinutes {
  if (val === 30 || val === 60 || val === 120 || val === 1440) return val;
  return 60;
}

class WhatsAppService {
  private settingsCache = new Map<string, WhatsAppBarberSettings>();
  private logsCache = new Map<string, WhatsAppDeliveryLog[]>();
  private sentConfirmationIds = new Set<string>();
  private sentCancellationIds = new Set<string>();

  /**
   * Resolve a URL base do backend de integração WhatsApp:
   * - Em produção (Vercel): usa VITE_BACKEND_TUNNEL_URL (Cloudflare Tunnel apontando para server/index.js).
   * - Em desenvolvimento local (localhost): usa o proxy local (/api/whatsapp) se a variável não estiver definida.
   */
  private resolveEndpointUrl(endpointPath: string): string | null {
    const tunnelBase = (import.meta.env.VITE_BACKEND_TUNNEL_URL || '').trim().replace(/\/+$/, '');
    const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;

    if (tunnelBase) {
      if (tunnelBase.endsWith('/api/whatsapp')) {
        return `${tunnelBase}${normalizedPath}`;
      }
      return `${tunnelBase}/api/whatsapp${normalizedPath}`;
    }

    if (typeof window !== 'undefined') {
      const host = window.location.hostname;
      if (host === 'localhost' || host === '127.0.0.1') {
        return `/api/whatsapp${normalizedPath}`;
      }
      return null;
    }

    return `/api/whatsapp${normalizedPath}`;
  }

  /**
   * Obtém o cabeçalho Authorization com o JWT real do profissional autenticado no Supabase Auth.
   */
  private async getRequestHeaders(includeJsonContentType: boolean = false): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (includeJsonContentType) {
      headers['Content-Type'] = 'application/json';
    }

    if (supabase) {
      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data?.session?.access_token;
        if (accessToken) {
          headers['Authorization'] = `Bearer ${accessToken}`;
        }
      } catch {
        // Segue sem header quando visitante público (usa managementToken da reserva)
      }
    }

    return headers;
  }

  private async safeParseJson(res: Response): Promise<any | null> {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return null;
    }
    try {
      return await res.json();
    } catch {
      return null;
    }
  }

  /**
   * Consulta o status de conexão da instância do barbeiro na Evolution API via backend seguro
   */
  public async getStatus(barberId: string): Promise<WhatsAppConnectionState> {
    const url = this.resolveEndpointUrl(`/status?barberId=${encodeURIComponent(barberId)}`);
    if (!url) {
      return { connected: false, state: 'close', instanceName: `barber-${barberId}` };
    }

    try {
      const headers = await this.getRequestHeaders(false);
      const res = await fetch(url, { method: 'GET', headers });
      const data = await this.safeParseJson(res);
      if (!res.ok || !data) {
        return { connected: false, state: 'close', instanceName: `barber-${barberId}` };
      }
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
   * Solicita um código de pareamento real para o WhatsApp do barbeiro via Evolution API
   */
  public async requestPairingCode(
    barberId: string,
    phone: string
  ): Promise<{ success: boolean; pairingCode?: string; alreadyConnected?: boolean; error?: string }> {
    const url = this.resolveEndpointUrl('/pair');
    if (!url) {
      return {
        success: false,
        error:
          'Servidor do WhatsApp não configurado neste domínio. Configure VITE_BACKEND_TUNNEL_URL na Vercel apontando para o Cloudflare Tunnel.',
      };
    }

    try {
      const headers = await this.getRequestHeaders(true);
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ barberId, phone }),
      });

      const data = await this.safeParseJson(res);
      if (!data) {
        return {
          success: false,
          error:
            'Erro de conexão com o servidor da Evolution API. Verifique se o backend local e o Cloudflare Tunnel estão ativos.',
        };
      }

      if (res.ok && data.success && data.alreadyConnected) {
        return { success: true, alreadyConnected: true };
      }
      if (res.ok && data.success && data.pairingCode) {
        void this.saveSettings(barberId, { phone });
        return { success: true, pairingCode: data.pairingCode };
      }

      return {
        success: false,
        error: data.error || data.details?.message || 'Falha ao solicitar código de pareamento',
      };
    } catch (err: any) {
      console.error('[WhatsApp Service] Erro ao parear:', err);
      return {
        success: false,
        error:
          'Erro de conexão com o servidor da Evolution API. Verifique se o backend local e o Cloudflare Tunnel estão ativos.',
      };
    }
  }

  /**
   * Desconecta a sessão do WhatsApp do barbeiro na Evolution API
   */
  public async disconnect(barberId: string): Promise<boolean> {
    const url = this.resolveEndpointUrl('/disconnect');
    if (!url) return false;

    try {
      const headers = await this.getRequestHeaders(true);
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ barberId }),
      });
      return res.ok;
    } catch (err) {
      console.error('[WhatsApp Service] Erro ao desconectar:', err);
      return false;
    }
  }

  /**
   * Retorna as configurações em memória do barbeiro (carregadas de public.barber_whatsapp_settings)
   */
  public getSettings(barberId: string): WhatsAppBarberSettings {
    return (
      this.settingsCache.get(barberId) || {
        autoSendConfirmation: true,
        autoReminderEnabled: true,
        reminderMinutesBefore: 60,
        phone: '',
      }
    );
  }

  /**
   * Carrega configurações individuais de WhatsApp do barbeiro autenticado no Supabase
   */
  public async fetchSettings(barberId: string): Promise<WhatsAppBarberSettings> {
    if (!barberId || !isSupabaseConfigured || !supabase) {
      return this.getSettings(barberId);
    }

    try {
      const { data, error } = await supabase
        .from('barber_whatsapp_settings')
        .select(
          'barber_id, instance_name, phone, auto_send_confirmation, auto_reminder_enabled, reminder_minutes_before, updated_at'
        )
        .eq('barber_id', barberId)
        .maybeSingle();

      if (!error && data) {
        const row = data as BarberWhatsAppSettingsRow;
        const mapped: WhatsAppBarberSettings = {
          autoSendConfirmation: row.auto_send_confirmation !== false,
          autoReminderEnabled: row.auto_reminder_enabled !== false,
          reminderMinutesBefore: normalizeLeadMinutes(row.reminder_minutes_before),
          phone: row.phone || '',
        };
        this.settingsCache.set(barberId, mapped);
        return mapped;
      }
    } catch (err) {
      console.error('[WhatsApp Service] Erro ao buscar settings no Supabase:', err);
    }

    return this.getSettings(barberId);
  }

  /**
   * Salva configurações individuais do barbeiro em public.barber_whatsapp_settings
   */
  public async saveSettings(
    barberId: string,
    partial: Partial<WhatsAppBarberSettings>
  ): Promise<{ success: boolean; settings: WhatsAppBarberSettings; error?: string }> {
    const current = this.getSettings(barberId);
    const merged: WhatsAppBarberSettings = { ...current, ...partial };
    this.settingsCache.set(barberId, merged);

    if (!isSupabaseConfigured || !supabase) {
      return { success: true, settings: merged };
    }

    try {
      const { error } = await supabase.from('barber_whatsapp_settings').upsert(
        {
          barber_id: barberId,
          instance_name: `barber-${barberId}`,
          phone: merged.phone || '',
          auto_send_confirmation: merged.autoSendConfirmation,
          auto_reminder_enabled: merged.autoReminderEnabled,
          reminder_minutes_before: merged.reminderMinutesBefore,
        },
        { onConflict: 'barber_id' }
      );

      if (error) {
        console.error('[WhatsApp Service] Erro ao salvar settings no Supabase:', error);
        return {
          success: false,
          settings: merged,
          error: 'Não foi possível salvar as preferências do WhatsApp no banco de dados.',
        };
      }

      return { success: true, settings: merged };
    } catch (err) {
      console.error('[WhatsApp Service] Falha de conexão ao salvar settings:', err);
      return {
        success: false,
        settings: merged,
        error: 'Erro de conexão ao salvar preferências do WhatsApp.',
      };
    }
  }

  /**
   * Envia automaticamente a confirmação do agendamento via Evolution API (preservando integração)
   */
  public async sendAppointmentConfirmation(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<{ sent: boolean; reason?: string }> {
    const barberId = appointment.barberId || 'carlos-silva';

    const settings = this.getSettings(barberId);
    if (!settings.autoSendConfirmation) {
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'confirmation',
        status: 'desconectado',
        details: 'Envio automático desativado pelo barbeiro',
      });
      return { sent: false, reason: 'AUTO_SEND_DISABLED' };
    }

    if (this.sentConfirmationIds.has(appointment.id)) {
      return { sent: false, reason: 'DUPLICATE_PREVENTED' };
    }

    const url = this.resolveEndpointUrl('/send-confirmation');
    if (!url) {
      return { sent: false, reason: 'WHATSAPP_NOT_CONNECTED' };
    }

    try {
      const headers = await this.getRequestHeaders(true);
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          barberId,
          managementToken: appointment.managementToken,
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

      const data = await this.safeParseJson(res);
      if (!data) {
        return { sent: false, reason: 'NETWORK_ERROR' };
      }

      if (res.ok && data.sent) {
        this.sentConfirmationIds.add(appointment.id);
        void this.recordLog({
          appointmentId: appointment.id,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          barberId,
          type: 'confirmation',
          status: 'enviado',
          details: `Enviado com sucesso (ID: ${data.messageId || 'OK'})`,
        });
        return { sent: true };
      }

      const status = data.reason === 'WHATSAPP_NOT_CONNECTED' ? 'desconectado' : 'falha';
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'confirmation',
        status,
        details: data.message || data.error || 'Falha no envio da mensagem',
      });

      return { sent: false, reason: data.reason || 'FAILED' };
    } catch (err: any) {
      console.error('[WhatsApp Service] Falha ao enviar confirmação:', err);
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'confirmation',
        status: 'falha',
        details: err?.message || 'Erro de comunicação de rede',
      });
      return { sent: false, reason: 'NETWORK_ERROR' };
    }
  }

  /**
   * Envia automaticamente a notificação de cancelamento via Evolution API
   */
  public async sendAppointmentCancellation(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<{ sent: boolean; reason?: string }> {
    const barberId = appointment.barberId || 'carlos-silva';

    const settings = this.getSettings(barberId);
    if (!settings.autoSendConfirmation) {
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'cancellation',
        status: 'desconectado',
        details: 'Cancelamento não enviado: envio automático desativado pelo barbeiro',
      });
      return { sent: false, reason: 'AUTO_SEND_DISABLED' };
    }

    if (this.sentCancellationIds.has(appointment.id)) {
      return { sent: false, reason: 'DUPLICATE_PREVENTED' };
    }

    const url = this.resolveEndpointUrl('/send-cancellation');
    if (!url) {
      return { sent: false, reason: 'WHATSAPP_NOT_CONNECTED' };
    }

    try {
      const headers = await this.getRequestHeaders(true);
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          barberId,
          managementToken: appointment.managementToken,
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

      const data = await this.safeParseJson(res);
      if (!data) {
        return { sent: false, reason: 'NETWORK_ERROR' };
      }

      if (res.ok && data.sent) {
        this.sentCancellationIds.add(appointment.id);
        void this.recordLog({
          appointmentId: appointment.id,
          clientName: appointment.clientName,
          clientPhone: appointment.clientPhone,
          barberId,
          type: 'cancellation',
          status: 'enviado',
          details: `Notificação de cancelamento enviada (ID: ${data.messageId || 'OK'})`,
        });
        return { sent: true };
      }

      const status = data.reason === 'WHATSAPP_NOT_CONNECTED' ? 'desconectado' : 'falha';
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'cancellation',
        status,
        details: data.message || data.error || 'Falha no envio da notificação de cancelamento',
      });
      return { sent: false, reason: data.reason || 'FAILED' };
    } catch (err: any) {
      console.error('[WhatsApp Service] Falha ao enviar notificação de cancelamento:', err);
      void this.recordLog({
        appointmentId: appointment.id,
        clientName: appointment.clientName,
        clientPhone: appointment.clientPhone,
        barberId,
        type: 'cancellation',
        status: 'falha',
        details: err?.message || 'Erro de comunicação ao notificar cancelamento',
      });
      return { sent: false, reason: 'NETWORK_ERROR' };
    }
  }

  /**
   * Registra log de envio em memória e persiste em public.whatsapp_delivery_logs quando o barbeiro está autenticado
   */
  private async recordLog(log: Omit<WhatsAppDeliveryLog, 'id' | 'timestamp'>): Promise<void> {
    const newEntry: WhatsAppDeliveryLog = {
      ...log,
      id: `wlog_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
    };

    const existing = this.logsCache.get(log.barberId) || [];
    this.logsCache.set(log.barberId, [newEntry, ...existing].slice(0, 80));

    // Somente persiste no Supabase se o barbeiro dono estiver autenticado (respeita RLS wa_logs_barber_only)
    const loggedUser = authService.getUser();
    if (!supabase || !loggedUser || loggedUser.barberId !== log.barberId) {
      return;
    }

    try {
      await supabase.from('whatsapp_delivery_logs').insert({
        id: newEntry.id,
        barber_id: log.barberId,
        appointment_id: log.appointmentId || null,
        message_type: log.type || 'confirmation',
        client_name: log.clientName,
        client_phone: log.clientPhone,
        status: log.status,
        details: log.details || null,
      });
    } catch (err) {
      console.warn('[WhatsApp Service] Aviso ao gravar log no Supabase:', err);
    }
  }

  public getLogs(barberId: string): WhatsAppDeliveryLog[] {
    return this.logsCache.get(barberId) || [];
  }

  /**
   * Carrega logs reais persistidos em public.whatsapp_delivery_logs para o barbeiro autenticado
   */
  public async fetchLogsFromSupabase(barberId: string): Promise<WhatsAppDeliveryLog[]> {
    if (!isSupabaseConfigured || !supabase || !barberId) {
      return this.getLogs(barberId);
    }

    try {
      const { data, error } = await supabase
        .from('whatsapp_delivery_logs')
        .select('id, barber_id, appointment_id, message_type, client_name, client_phone, status, details, created_at')
        .eq('barber_id', barberId)
        .order('created_at', { ascending: false })
        .limit(80);

      if (error) {
        console.warn('[WhatsApp Service] Erro ao ler delivery logs no Supabase:', error.message);
        return this.getLogs(barberId);
      }

      const mapped: WhatsAppDeliveryLog[] = ((data || []) as DeliveryLogRow[]).map((row) => ({
        id: row.id,
        barberId: row.barber_id,
        appointmentId: row.appointment_id || '',
        type: row.message_type,
        clientName: row.client_name,
        clientPhone: row.client_phone,
        status: row.status,
        details: row.details || undefined,
        timestamp: row.created_at,
      }));

      this.logsCache.set(barberId, mapped);
      return mapped;
    } catch (err) {
      console.error('[WhatsApp Service] Falha ao buscar logs no Supabase:', err);
      return this.getLogs(barberId);
    }
  }

  /**
   * Obtém preferências, fila de lembretes e logs combinando Supabase + proxy local da Evolution API
   */
  public async getReminderData(barberId: string): Promise<{
    settings: WhatsAppReminderSettings;
    jobs: WhatsAppReminderJob[];
    logs: WhatsAppDeliveryLog[];
  }> {
    const dbSettings = await this.fetchSettings(barberId);
    const dbLogs = await this.fetchLogsFromSupabase(barberId);

    let dbJobs: WhatsAppReminderJob[] = [];
    if (isSupabaseConfigured && supabase) {
      try {
        const { data } = await supabase
          .from('whatsapp_reminder_jobs')
          .select(
            'appointment_id, barber_id, client_name, client_phone, date_key, date_display, time, scheduled_for, lead_minutes, appointment_status, reminder_status, skip_reason, sent_at, last_error'
          )
          .eq('barber_id', barberId)
          .order('scheduled_for', { ascending: false })
          .limit(100);

        dbJobs = ((data || []) as ReminderJobRow[]).map((row) => ({
          appointmentId: row.appointment_id,
          barberId: row.barber_id,
          clientName: row.client_name,
          clientPhone: row.client_phone,
          dateKey: row.date_key,
          dateDisplay: row.date_display,
          time: row.time,
          scheduledForIso: row.scheduled_for,
          leadMinutes: normalizeLeadMinutes(row.lead_minutes),
          appointmentStatus: row.appointment_status,
          reminderStatus: row.reminder_status,
          skipReason: row.skip_reason || undefined,
          sentAt: row.sent_at || undefined,
          lastError: row.last_error || undefined,
        }));
      } catch {
        // Segue com fallback
      }
    }

    const settings: WhatsAppReminderSettings = {
      barberId,
      autoReminderEnabled: dbSettings.autoReminderEnabled,
      reminderMinutesBefore: dbSettings.reminderMinutesBefore,
      updatedAt: null,
    };

    // Mescla logs/jobs do agendador local da Evolution API quando disponível
    const reminderSettingsUrl = this.resolveEndpointUrl(
      `/reminders/settings?barberId=${encodeURIComponent(barberId)}`
    );
    if (reminderSettingsUrl) {
      try {
        const headers = await this.getRequestHeaders(false);
        const res = await fetch(reminderSettingsUrl, { method: 'GET', headers });
        const proxyData = await this.safeParseJson(res);
        if (res.ok && proxyData) {
          const proxyLogs: WhatsAppDeliveryLog[] = Array.isArray(proxyData?.logs)
            ? proxyData.logs
            : [];
          const proxyJobs: WhatsAppReminderJob[] = Array.isArray(proxyData?.jobs)
            ? proxyData.jobs
            : [];

          const jobsMap = new Map<string, WhatsAppReminderJob>();
          for (const j of [...proxyJobs, ...dbJobs]) {
            jobsMap.set(j.appointmentId, j);
          }

          const logsMap = new Map<string, WhatsAppDeliveryLog>();
          for (const l of [...dbLogs, ...proxyLogs]) {
            logsMap.set(l.id, l);
          }

          return {
            settings,
            jobs: Array.from(jobsMap.values()),
            logs: Array.from(logsMap.values()).sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            ),
          };
        }
      } catch {
        // Em produção sem túnel ativo, usa os dados do Supabase sem erro
      }
    }

    return {
      settings,
      jobs: dbJobs,
      logs: dbLogs,
    };
  }

  /**
   * Salva preferências de lembretes automáticos no Supabase e sincroniza com o proxy local da Evolution API
   */
  public async saveReminderSettings(
    barberId: string,
    partial: Partial<Pick<WhatsAppReminderSettings, 'autoReminderEnabled' | 'reminderMinutesBefore'>>
  ): Promise<WhatsAppReminderSettings | null> {
    const saved = await this.saveSettings(barberId, partial);

    const url = this.resolveEndpointUrl('/reminders/settings');
    if (url) {
      try {
        const headers = await this.getRequestHeaders(true);
        await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({ barberId, ...partial }),
        });
      } catch {
        // Proxy local opcional em ambiente remoto
      }
    }

    return {
      barberId,
      autoReminderEnabled: saved.settings.autoReminderEnabled,
      reminderMinutesBefore: saved.settings.reminderMinutesBefore,
      updatedAt: new Date().toISOString(),
    };
  }

  /**
   * Sincroniza lembrete na fila da Evolution API local
   */
  public async syncAppointmentReminder(
    appointment: Appointment,
    barbershopName: string = 'Barber Studio'
  ): Promise<void> {
    const url = this.resolveEndpointUrl('/reminders/sync-appointment');
    if (!url) return;

    try {
      const headers = await this.getRequestHeaders(true);
      await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: appointment.id,
          barberId: appointment.barberId || 'carlos-silva',
          barberName: appointment.barberName,
          barbershopName,
          managementToken: appointment.managementToken,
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
    } catch {
      // Proxy local indisponível — o job no Supabase já foi criado/atualizado pelo banco
    }
  }

  public async deleteAppointmentReminder(appointmentId: string): Promise<void> {
    const url = this.resolveEndpointUrl('/reminders/delete-appointment');
    if (!url) return;

    try {
      const headers = await this.getRequestHeaders(true);
      await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ appointmentId }),
      });
    } catch {
      // Proxy local indisponível — CASCADE no Supabase já remove o job
    }
  }

  public formatPhoneInput(value: string): string {
    const numbers = value.replace(/\D/g, '').slice(0, 11);
    if (!numbers) return '';
    if (numbers.length <= 2) return `(${numbers}`;
    if (numbers.length <= 7) return `(${numbers.slice(0, 2)}) ${numbers.slice(2)}`;
    return `(${numbers.slice(0, 2)}) ${numbers.slice(2, 7)}-${numbers.slice(7)}`;
  }
}

export const whatsappService = new WhatsAppService();

import { supabase, isSupabaseConfigured } from '../utils/supabase';

export type CancellationMinNoticeMinutes = 0 | 30 | 60 | 120 | 1440;

export interface CancellationPolicyOption {
  minutes: CancellationMinNoticeMinutes;
  label: string;
  shortLabel: string;
}

export const CANCELLATION_POLICY_OPTIONS: CancellationPolicyOption[] = [
  {
    minutes: 0,
    label: 'A qualquer momento antes do atendimento',
    shortLabel: 'A qualquer momento antes',
  },
  {
    minutes: 30,
    label: 'Até 30 minutos antes',
    shortLabel: 'Até 30 min antes',
  },
  {
    minutes: 60,
    label: 'Até 1 hora antes',
    shortLabel: 'Até 1 hora antes',
  },
  {
    minutes: 120,
    label: 'Até 2 horas antes',
    shortLabel: 'Até 2 horas antes',
  },
  {
    minutes: 1440,
    label: 'Até 24 horas antes',
    shortLabel: 'Até 24 horas antes',
  },
];

export const CANCELLATION_POLICY_UPDATED_EVENT = 'barberstudio_cancellation_policy_updated';

export interface CancellationEligibilityResult {
  eligible: boolean;
  reason?: string;
  minNoticeMinutes: CancellationMinNoticeMinutes;
  policyLabel: string;
}

function normalizeNoticeMinutes(raw: number): CancellationMinNoticeMinutes {
  const num = Number(raw);
  if (CANCELLATION_POLICY_OPTIONS.some((o) => o.minutes === num)) {
    return num as CancellationMinNoticeMinutes;
  }
  return 0;
}

class CancellationPolicyService {
  private cacheByBarber = new Map<string, CancellationMinNoticeMinutes>();

  private emitUpdated(barberId?: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent(CANCELLATION_POLICY_UPDATED_EVENT, { detail: { barberId } })
    );
  }

  public getPolicy(barberId: string | null | undefined): CancellationMinNoticeMinutes {
    if (!barberId) return 0;
    return this.cacheByBarber.get(barberId) ?? 0;
  }

  public async fetchPolicy(
    barberId: string
  ): Promise<{ minutes: CancellationMinNoticeMinutes; error?: string }> {
    if (!barberId) return { minutes: 0 };
    if (!isSupabaseConfigured || !supabase) {
      return { minutes: this.getPolicy(barberId), error: 'Supabase não configurado.' };
    }

    try {
      const { data, error } = await supabase
        .from('barber_cancellation_policies')
        .select('barber_id, min_notice_minutes')
        .eq('barber_id', barberId)
        .maybeSingle();

      if (error) {
        console.error('[CancellationPolicy] Erro ao carregar política:', error);
        return {
          minutes: this.getPolicy(barberId),
          error: 'Não foi possível carregar a política de cancelamento.',
        };
      }

      const minutes = data ? normalizeNoticeMinutes(data.min_notice_minutes) : 0;
      this.cacheByBarber.set(barberId, minutes);
      this.emitUpdated(barberId);
      return { minutes };
    } catch (err) {
      console.error('[CancellationPolicy] Falha de conexão:', err);
      return {
        minutes: this.getPolicy(barberId),
        error: 'Erro de conexão ao carregar política de cancelamento.',
      };
    }
  }

  public async fetchPublicPolicies(barberIds: string[]): Promise<void> {
    if (!isSupabaseConfigured || !supabase || barberIds.length === 0) return;

    try {
      const { data, error } = await supabase
        .from('barber_cancellation_policies')
        .select('barber_id, min_notice_minutes')
        .in('barber_id', barberIds);

      if (error) return;

      for (const row of data || []) {
        this.cacheByBarber.set(row.barber_id, normalizeNoticeMinutes(row.min_notice_minutes));
      }
      this.emitUpdated();
    } catch (err) {
      console.error('[CancellationPolicy] Falha ao carregar políticas públicas:', err);
    }
  }

  public async savePolicy(
    barberId: string,
    minutes: CancellationMinNoticeMinutes
  ): Promise<{ success: boolean; error?: string }> {
    const safeId = barberId.trim();
    if (!safeId) return { success: false, error: 'Profissional inválido.' };

    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Conexão com o Supabase não configurada.' };
    }

    try {
      const { error } = await supabase
        .from('barber_cancellation_policies')
        .upsert(
          {
            barber_id: safeId,
            min_notice_minutes: minutes,
          },
          { onConflict: 'barber_id' }
        );

      if (error) {
        console.error('[CancellationPolicy] Erro ao salvar política:', error);
        return {
          success: false,
          error:
            error.code === '42501'
              ? 'Você só tem permissão para editar sua própria política de cancelamento.'
              : 'Não foi possível salvar a política de cancelamento.',
        };
      }

      this.cacheByBarber.set(safeId, minutes);
      this.emitUpdated(safeId);
      return { success: true };
    } catch (err) {
      console.error('[CancellationPolicy] Falha de conexão ao salvar política:', err);
      return { success: false, error: 'Erro de conexão ao salvar a política de cancelamento.' };
    }
  }

  public getPolicyLabel(minutes: CancellationMinNoticeMinutes): string {
    return (
      CANCELLATION_POLICY_OPTIONS.find((o) => o.minutes === minutes)?.label ||
      CANCELLATION_POLICY_OPTIONS[0].label
    );
  }

  public getAppointmentStartTimestamp(dateKey: string, time: string): number {
    const [year, month, day] = dateKey.split('-').map(Number);
    const [hours, mins] = time.split(':').map(Number);
    return new Date(year, (month || 1) - 1, day || 1, hours || 0, mins || 0, 0, 0).getTime();
  }

  public isUpcomingAppointment(dateKey: string, time: string, nowMs: number = Date.now()): boolean {
    return this.getAppointmentStartTimestamp(dateKey, time) > nowMs;
  }

  public evaluateEligibility(
    appointment: {
      status: 'confirmed' | 'completed' | 'cancelled';
      barberId: string | null;
      dateKey: string;
      time: string;
    },
    nowMs: number = Date.now()
  ): CancellationEligibilityResult {
    const minNoticeMinutes = this.getPolicy(appointment.barberId);
    const policyLabel = this.getPolicyLabel(minNoticeMinutes);

    if (appointment.status === 'cancelled') {
      return {
        eligible: false,
        reason: 'Este agendamento já foi cancelado.',
        minNoticeMinutes,
        policyLabel,
      };
    }

    if (appointment.status === 'completed') {
      return {
        eligible: false,
        reason: 'Este atendimento já foi concluído e não pode ser cancelado.',
        minNoticeMinutes,
        policyLabel,
      };
    }

    const startMs = this.getAppointmentStartTimestamp(appointment.dateKey, appointment.time);
    if (startMs <= nowMs) {
      return {
        eligible: false,
        reason: 'Este atendimento já atingiu ou passou do horário marcado.',
        minNoticeMinutes,
        policyLabel,
      };
    }

    const diffMinutes = (startMs - nowMs) / 60000;
    if (minNoticeMinutes > 0 && diffMinutes < minNoticeMinutes) {
      return {
        eligible: false,
        reason: `Cancelamento online permitido somente ${policyLabel.toLowerCase()}. Entre em contato diretamente com a barbearia.`,
        minNoticeMinutes,
        policyLabel,
      };
    }

    return {
      eligible: true,
      minNoticeMinutes,
      policyLabel,
    };
  }
}

export const cancellationPolicyService = new CancellationPolicyService();

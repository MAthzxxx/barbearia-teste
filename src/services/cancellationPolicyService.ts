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

const POLICY_KEY_PREFIX = 'barberstudio_cancellation_policy_v1_';

export interface CancellationEligibilityResult {
  eligible: boolean;
  reason?: string;
  minNoticeMinutes: CancellationMinNoticeMinutes;
  policyLabel: string;
}

class CancellationPolicyService {
  public getPolicy(barberId: string | null | undefined): CancellationMinNoticeMinutes {
    const safeId = barberId || 'carlos-silva';
    try {
      const stored = localStorage.getItem(`${POLICY_KEY_PREFIX}${safeId}`);
      if (stored !== null) {
        const parsed = Number(stored) as CancellationMinNoticeMinutes;
        if (CANCELLATION_POLICY_OPTIONS.some((o) => o.minutes === parsed)) {
          return parsed;
        }
      }
    } catch (err) {
      console.error('[CancellationPolicy] Falha ao ler política:', err);
    }
    return 0; // Padrão: a qualquer momento antes do atendimento
  }

  public savePolicy(barberId: string, minutes: CancellationMinNoticeMinutes): void {
    const safeId = barberId || 'carlos-silva';
    try {
      localStorage.setItem(`${POLICY_KEY_PREFIX}${safeId}`, String(minutes));
      window.dispatchEvent(new CustomEvent('barberstudio_cancellation_policy_updated'));
    } catch (err) {
      console.error('[CancellationPolicy] Falha ao salvar política:', err);
    }
  }

  public getPolicyLabel(minutes: CancellationMinNoticeMinutes): string {
    return (
      CANCELLATION_POLICY_OPTIONS.find((o) => o.minutes === minutes)?.label ||
      CANCELLATION_POLICY_OPTIONS[0].label
    );
  }

  /**
   * Calcula o timestamp local exato de início do agendamento
   */
  public getAppointmentStartTimestamp(dateKey: string, time: string): number {
    const [year, month, day] = dateKey.split('-').map(Number);
    const [hours, mins] = time.split(':').map(Number);
    return new Date(year, (month || 1) - 1, day || 1, hours || 0, mins || 0, 0, 0).getTime();
  }

  /**
   * Verifica se o agendamento é futuro (ainda não começou)
   */
  public isUpcomingAppointment(dateKey: string, time: string, nowMs: number = Date.now()): boolean {
    return this.getAppointmentStartTimestamp(dateKey, time) > nowMs;
  }

  /**
   * Avalia se um agendamento pode ser cancelado pelo cliente respeitando status e antecedência mínima do barbeiro
   */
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
        reason: 'Atendimentos já concluídos não podem ser cancelados.',
        minNoticeMinutes,
        policyLabel,
      };
    }

    const startMs = this.getAppointmentStartTimestamp(appointment.dateKey, appointment.time);
    const diffMs = startMs - nowMs;

    if (diffMs <= 0) {
      return {
        eligible: false,
        reason: 'O horário deste atendimento já passou.',
        minNoticeMinutes,
        policyLabel,
      };
    }

    if (minNoticeMinutes > 0 && diffMs < minNoticeMinutes * 60 * 1000) {
      return {
        eligible: false,
        reason: `Cancelamento permitido somente ${policyLabel.toLowerCase()}.`,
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

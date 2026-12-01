import { Appointment, appointmentService, PaymentMethod } from './appointmentService';

export interface FinancialIndicators {
  todayRevenue: number;         // Faturamento efetivamente recebido hoje
  weekRevenue: number;          // Faturamento efetivamente recebido na semana atual (Seg-Dom)
  monthRevenue: number;         // Faturamento efetivamente recebido no mês atual
  yearRevenue: number;          // Faturamento efetivamente recebido no ano vigente
  currentYear: number;          // Ano vigente (ex.: 2026)
  projectedRevenue: number;     // Faturamento previsto (agendamentos confirmados)
  monthClientsServed: number;   // Atendimentos concluídos e pagos no mês vigente
  monthAverageTicket: number;   // Ticket médio no mês vigente
  totalClientsServed: number;   // Total histórico de atendimentos concluídos e pagos
  averageTicket: number;        // Ticket médio histórico por atendimento pago
  pendingPaymentCount: number;  // Atendimentos com pagamento pendente
  pendingPaymentTotal: number;  // Valor total com pagamento pendente
}

export type FinancialPeriodFilter = 'today' | 'last7days' | 'thisMonth' | 'lastMonth' | 'custom';

export interface ChartDataPoint {
  label: string;          // Ex: "Hoje", "30/11", "Nov", etc.
  dateKey?: string;
  receivedAmount: number; // Concluído e pago
  projectedAmount: number;// Confirmado/previsto
}

class BillingService {
  /**
   * Converte uma data local para "YYYY-MM-DD" sem deslocamento de fuso UTC.
   */
  private toLocalDateKey(dateObj: Date): string {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  /**
   * Helper para formatar moeda em Reais.
   */
  public formatCurrency(val: number): string {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  /**
   * Helper para checar se uma data string "YYYY-MM-DD" pertence a hoje.
   */
  public isToday(dateKey: string): boolean {
    const today = this.toLocalDateKey(new Date());
    return dateKey === today;
  }

  /**
   * Helper: retorna o range da semana atual (Segunda-feira a Domingo).
   */
  public getCurrentWeekRange(): { start: string; end: string } {
    const now = new Date();
    const day = now.getDay(); // 0 is Sunday
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);

    const start = this.toLocalDateKey(monday);
    const end = this.toLocalDateKey(sunday);
    return { start, end };
  }

  /**
   * Helper: retorna o range do mês atual ("YYYY-MM-01" até fim do mês).
   */
  public getCurrentMonthRange(): { start: string; end: string } {
    const now = new Date();
    const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  }

  /**
   * Helper: retorna o range do ano vigente ("YYYY-01-01" até "YYYY-12-31").
   */
  public getCurrentYearRange(): { start: string; end: string; year: number } {
    const year = new Date().getFullYear();
    return {
      year,
      start: `${year}-01-01`,
      end: `${year}-12-31`,
    };
  }

  /**
   * Helper: retorna o range do mês anterior.
   */
  public getLastMonthRange(): { start: string; end: string } {
    const now = new Date();
    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const y = prevMonthDate.getFullYear();
    const m = prevMonthDate.getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  }

  /**
   * Retorna os agendamentos pertencentes exclusivamente a um barbeiro.
   */
  public getAppointmentsByBarber(barberId: string): Appointment[] {
    return appointmentService.getAll().filter(apt => apt.barberId === barberId);
  }

  /**
   * Calcula os indicadores financeiros reais do barbeiro.
   */
  public getIndicators(barberId: string): FinancialIndicators {
    const appointments = this.getAppointmentsByBarber(barberId);
    const todayStr = this.toLocalDateKey(new Date());
    const week = this.getCurrentWeekRange();
    const month = this.getCurrentMonthRange();
    const yearRange = this.getCurrentYearRange();

    let todayRevenue = 0;
    let weekRevenue = 0;
    let monthRevenue = 0;
    let yearRevenue = 0;
    let projectedRevenue = 0;
    let monthClientsServed = 0;
    let totalClientsServed = 0;
    let totalRevenueFromServed = 0;
    let pendingPaymentCount = 0;
    let pendingPaymentTotal = 0;

    for (const apt of appointments) {
      if (apt.status === 'cancelled') continue;

      // Só contabiliza como recebido quando o barbeiro confirmou o pagamento ("Pago")
      const effectivePayment = appointmentService.getEffectivePaymentStatus(apt);
      const isPaid = effectivePayment === 'paid';
      const isPending =
        !isPaid &&
        (effectivePayment === 'awaiting_payment' ||
          effectivePayment === 'awaiting_verification' ||
          apt.paymentMethod === 'pendente');
      const isProjected = !isPaid && apt.status === 'confirmed';

      // 1. Receita efetivamente recebida (somente confirmada)
      if (isPaid) {
        const val = apt.paidAmount !== undefined ? apt.paidAmount : apt.totalPrice;
        totalClientsServed += 1;
        totalRevenueFromServed += val;

        if (apt.dateKey === todayStr) {
          todayRevenue += val;
        }
        if (apt.dateKey >= week.start && apt.dateKey <= week.end) {
          weekRevenue += val;
        }
        if (apt.dateKey >= month.start && apt.dateKey <= month.end) {
          monthRevenue += val;
          monthClientsServed += 1;
        }
        if (apt.dateKey >= yearRange.start && apt.dateKey <= yearRange.end) {
          yearRevenue += val;
        }
      }

      // 2. Faturamento previsto (agendamentos confirmados ainda não pagos)
      if (isProjected) {
        projectedRevenue += apt.totalPrice;
      }

      // 3. Pagamento pendente / aguardando verificação
      if (isPending) {
        pendingPaymentCount += 1;
        pendingPaymentTotal += apt.totalPrice;
      }
    }

    const averageTicket = totalClientsServed > 0 ? totalRevenueFromServed / totalClientsServed : 0;
    const monthAverageTicket = monthClientsServed > 0 ? monthRevenue / monthClientsServed : 0;

    return {
      todayRevenue,
      weekRevenue,
      monthRevenue,
      yearRevenue,
      currentYear: yearRange.year,
      projectedRevenue,
      monthClientsServed,
      monthAverageTicket,
      totalClientsServed,
      averageTicket,
      pendingPaymentCount,
      pendingPaymentTotal,
    };
  }

  /**
   * Gera pontos de dados para o gráfico de faturamento com base no período selecionado.
   */
  public getChartData(
    barberId: string, 
    period: FinancialPeriodFilter, 
    customStart?: string, 
    customEnd?: string
  ): ChartDataPoint[] {
    const appointments = this.getAppointmentsByBarber(barberId).filter(a => a.status !== 'cancelled');
    const points: ChartDataPoint[] = [];

    if (period === 'today') {
      const today = new Date().toISOString().split('T')[0];
      const todayApts = appointments.filter(a => a.dateKey === today);

      // Agrupa por faixas horárias do dia (Manhã: até 12h, Tarde: 12h-17h, Noite: 17h+)
      const blocks = [
        { label: '09h - 12h', minStart: 9 * 60, minEnd: 12 * 60 },
        { label: '12h - 15h', minStart: 12 * 60, minEnd: 15 * 60 },
        { label: '15h - 18h', minStart: 15 * 60, minEnd: 18 * 60 },
        { label: '18h - 21h', minStart: 18 * 60, minEnd: 21 * 60 },
      ];

      for (const b of blocks) {
        let rec = 0;
        let proj = 0;
        for (const a of todayApts) {
          if (a.startMinutes >= b.minStart && a.startMinutes < b.minEnd) {
            if (appointmentService.isPaymentConfirmed(a)) {
              rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
            } else if (a.status === 'confirmed') {
              proj += a.totalPrice;
            }
          }
        }
        points.push({ label: b.label, receivedAmount: rec, projectedAmount: proj });
      }

      return points;
    }

    if (period === 'last7days') {
      const now = new Date();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const dateKey = `${y}-${m}-${day}`;
        const weekdayName = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][d.getDay()];
        const label = `${weekdayName} ${day}/${m}`;

        const dayApts = appointments.filter(a => a.dateKey === dateKey);
        let rec = 0;
        let proj = 0;
        for (const a of dayApts) {
          if (appointmentService.isPaymentConfirmed(a)) {
            rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
          } else if (a.status === 'confirmed') {
            proj += a.totalPrice;
          }
        }
        points.push({ label, dateKey, receivedAmount: rec, projectedAmount: proj });
      }
      return points;
    }

    if (period === 'thisMonth' || period === 'lastMonth') {
      const range = period === 'thisMonth' ? this.getCurrentMonthRange() : this.getLastMonthRange();
      const monthApts = appointments.filter(a => a.dateKey >= range.start && a.dateKey <= range.end);

      const [y, m, lastDay] = range.end.split('-').map(Number);
      const startDay = 1;

      // Se for o mês atual, podemos mostrar até o dia de hoje ou todos os dias do mês
      // Gerar dia a dia de todo o mês para representação proporcional
      for (let day = startDay; day <= lastDay; day++) {
        const dKey = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayApts = monthApts.filter(a => a.dateKey === dKey);
        let rec = 0;
        let proj = 0;
        for (const a of dayApts) {
          if (appointmentService.isPaymentConfirmed(a)) {
            rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
          } else if (a.status === 'confirmed') {
            proj += a.totalPrice;
          }
        }
        points.push({ label: `${day}`, dateKey: dKey, receivedAmount: rec, projectedAmount: proj });
      }

      return points;
    }

    if (period === 'custom' && customStart) {
      const effectiveEnd = customEnd || customStart;
      const filtered = appointments.filter(a => a.dateKey >= customStart && a.dateKey <= effectiveEnd);

      // Se for apenas uma data específica (customStart === effectiveEnd)
      if (customStart === effectiveEnd) {
        const blocks = [
          { label: '09h - 12h', minStart: 9 * 60, minEnd: 12 * 60 },
          { label: '12h - 15h', minStart: 12 * 60, minEnd: 15 * 60 },
          { label: '15h - 18h', minStart: 15 * 60, minEnd: 18 * 60 },
          { label: '18h - 21h', minStart: 18 * 60, minEnd: 21 * 60 },
        ];

        for (const b of blocks) {
          let rec = 0;
          let proj = 0;
          for (const a of filtered) {
            if (a.startMinutes >= b.minStart && a.startMinutes < b.minEnd) {
              if (a.status === 'completed' && a.paymentMethod && a.paymentMethod !== 'pendente') {
                rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
              } else if (a.status === 'confirmed') {
                proj += a.totalPrice;
              }
            }
          }
          points.push({ label: b.label, receivedAmount: rec, projectedAmount: proj });
        }
        return points;
      }

      // Intervalo entre duas datas: inclui TODOS os dias do período com valor zero se não houver agendamento
      const [sy, sm, sd] = customStart.split('-').map(Number);
      const [ey, em, ed] = effectiveEnd.split('-').map(Number);
      const startDate = new Date(sy, sm - 1, sd);
      const endDate = new Date(ey, em - 1, ed);
      const dayDiff = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 3600 * 24)) + 1);

      // Se o intervalo for de até 45 dias, gera ponto para CADA dia contínuo
      if (dayDiff <= 45) {
        for (let i = 0; i < dayDiff; i++) {
          const curr = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
          const y = curr.getFullYear();
          const m = String(curr.getMonth() + 1).padStart(2, '0');
          const d = String(curr.getDate()).padStart(2, '0');
          const dKey = `${y}-${m}-${d}`;
          const label = `${d}/${m}`;

          const dayApts = filtered.filter(a => a.dateKey === dKey);
          let rec = 0;
          let proj = 0;
          for (const a of dayApts) {
            if (appointmentService.isPaymentConfirmed(a)) {
              rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
            } else if (a.status === 'confirmed') {
              proj += a.totalPrice;
            }
          }
          points.push({ label, dateKey: dKey, receivedAmount: rec, projectedAmount: proj });
        }
        return points;
      }

      // Se for mais de 45 dias, agrupa por semanas contínuas
      let currentWeekStart = new Date(startDate);
      let weekIndex = 1;
      while (currentWeekStart <= endDate) {
        const currentWeekEnd = new Date(currentWeekStart.getFullYear(), currentWeekStart.getMonth(), currentWeekStart.getDate() + 6);
        const actualEnd = currentWeekEnd > endDate ? endDate : currentWeekEnd;

        const wStartStr = currentWeekStart.toISOString().split('T')[0];
        const wEndStr = actualEnd.toISOString().split('T')[0];
        const label = `Sem ${weekIndex} (${currentWeekStart.getDate()}/${currentWeekStart.getMonth() + 1})`;

        const weekApts = filtered.filter(a => a.dateKey >= wStartStr && a.dateKey <= wEndStr);
        let rec = 0;
        let proj = 0;
        for (const a of weekApts) {
          if (appointmentService.isPaymentConfirmed(a)) {
            rec += (a.paidAmount !== undefined ? a.paidAmount : a.totalPrice);
          } else if (a.status === 'confirmed') {
            proj += a.totalPrice;
          }
        }
        points.push({ label, dateKey: wStartStr, receivedAmount: rec, projectedAmount: proj });

        currentWeekStart = new Date(actualEnd.getFullYear(), actualEnd.getMonth(), actualEnd.getDate() + 1);
        weekIndex++;
      }

      return points;
    }

    return [];
  }

  /**
   * Filtra o histórico financeiro com base em período e forma de pagamento.
   */
  public getFilteredHistory(
    barberId: string,
    period: FinancialPeriodFilter,
    paymentMethodFilter: 'all' | PaymentMethod,
    customStart?: string,
    customEnd?: string
  ): Appointment[] {
    // Preserva no histórico financeiro tanto ativos quanto reservas pagas que foram canceladas (para controle de reembolso)
    let list = this.getAppointmentsByBarber(barberId).filter(
      (a) => a.status !== 'cancelled' || Boolean(a.refundRequired) || appointmentService.isPaymentConfirmed(a)
    );

    // 1. Filtro de Período
    if (period === 'today') {
      const today = new Date().toISOString().split('T')[0];
      list = list.filter(a => a.dateKey === today);
    } else if (period === 'last7days') {
      const now = new Date();
      const past7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7).toISOString().split('T')[0];
      list = list.filter(a => a.dateKey >= past7);
    } else if (period === 'thisMonth') {
      const m = this.getCurrentMonthRange();
      list = list.filter(a => a.dateKey >= m.start && a.dateKey <= m.end);
    } else if (period === 'lastMonth') {
      const m = this.getLastMonthRange();
      list = list.filter(a => a.dateKey >= m.start && a.dateKey <= m.end);
    } else if (period === 'custom' && customStart) {
      const effectiveEnd = customEnd || customStart;
      list = list.filter(a => a.dateKey >= customStart && a.dateKey <= effectiveEnd);
    }

    // 2. Filtro de Forma de Pagamento
    if (paymentMethodFilter !== 'all') {
      list = list.filter(a => a.paymentMethod === paymentMethodFilter);
    }

    // Ordena mais recentes primeiro
    return list.sort((a, b) => {
      if (a.dateKey !== b.dateKey) {
        return b.dateKey.localeCompare(a.dateKey);
      }
      return b.startMinutes - a.startMinutes;
    });
  }
}

export const billingService = new BillingService();

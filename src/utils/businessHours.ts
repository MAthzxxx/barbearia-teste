import { BusinessScheduleDay, BarbershopConfig } from '../data/barbershopData';

export interface BusinessStatus {
  isOpen: boolean;
  statusBadge: string;
  statusDetails: string;
  todaySchedule: BusinessScheduleDay;
  currentDayOfWeek: number; // 0 (Domingo) - 6 (Sábado)
  formattedCurrentTime: string;
}

/**
 * Calcula se a barbearia está aberta no momento considerando o fuso horário 'America/Sao_Paulo'.
 */
export function getBusinessStatus(config: BarbershopConfig): BusinessStatus {
  const timeZone = config.timezone || 'America/Sao_Paulo';

  // Obtém a data/hora atual no fuso horário configurado
  const now = new Date();
  
  // Formatador para extrair dia da semana, horas e minutos no fuso horário da barbearia
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  let weekdayStr = '';
  let hour = 0;
  let minute = 0;

  for (const part of parts) {
    if (part.type === 'weekday') weekdayStr = part.value;
    if (part.type === 'hour') hour = parseInt(part.value, 10);
    if (part.type === 'minute') minute = parseInt(part.value, 10);
  }

  // Mapear weekday para 0 (Domingo) a 6 (Sábado)
  const weekdayMap: Record<string, number> = {
    'Sun': 0,
    'Mon': 1,
    'Tue': 2,
    'Wed': 3,
    'Thu': 4,
    'Fri': 5,
    'Sat': 6,
  };

  const currentDayOfWeek = weekdayMap[weekdayStr] ?? now.getDay();
  const currentTotalMinutes = hour * 60 + minute;

  // Busca o cronograma de hoje
  const todaySchedule = config.schedule.find(s => s.dayOfWeek === currentDayOfWeek) || {
    dayOfWeek: currentDayOfWeek,
    dayLabel: 'Hoje',
    isOpen: false,
    displayHours: 'Fechado',
  };

  let isOpen = false;
  let statusBadge = 'Fechado';
  let statusDetails = '';

  if (todaySchedule.isOpen && todaySchedule.openTime && todaySchedule.closeTime) {
    const [openH, openM] = todaySchedule.openTime.split(':').map(Number);
    const [closeH, closeM] = todaySchedule.closeTime.split(':').map(Number);
    const openMinutes = openH * 60 + openM;
    const closeMinutes = closeH * 60 + closeM;

    if (currentTotalMinutes >= openMinutes && currentTotalMinutes < closeMinutes) {
      isOpen = true;
      statusBadge = 'Aberto agora';
      statusDetails = `Fecha às ${todaySchedule.closeTime}h`;
    } else if (currentTotalMinutes < openMinutes) {
      isOpen = false;
      statusBadge = 'Fechado';
      statusDetails = `Abre hoje às ${todaySchedule.openTime}h`;
    } else {
      isOpen = false;
      statusBadge = 'Fechado';
      
      // Descobrir quando abre no próximo dia aberto
      const nextOpenDay = findNextOpenDay(config.schedule, currentDayOfWeek);
      if (nextOpenDay) {
        statusDetails = `Abre ${nextOpenDay.dayLabel.toLowerCase()} às ${nextOpenDay.openTime}h`;
      } else {
        statusDetails = 'Fechado no momento';
      }
    }
  } else {
    // Hoje está fechado
    isOpen = false;
    statusBadge = 'Fechado hoje';
    const nextOpenDay = findNextOpenDay(config.schedule, currentDayOfWeek);
    if (nextOpenDay) {
      statusDetails = `Abre ${nextOpenDay.dayLabel.toLowerCase()} às ${nextOpenDay.openTime}h`;
    } else {
      statusDetails = 'Fechado hoje';
    }
  }

  const formattedHours = hour.toString().padStart(2, '0');
  const formattedMins = minute.toString().padStart(2, '0');

  return {
    isOpen,
    statusBadge,
    statusDetails,
    todaySchedule,
    currentDayOfWeek,
    formattedCurrentTime: `${formattedHours}:${formattedMins}`,
  };
}

function findNextOpenDay(schedule: BusinessScheduleDay[], currentDay: number): BusinessScheduleDay | undefined {
  for (let i = 1; i <= 7; i++) {
    const checkDay = (currentDay + i) % 7;
    const daySched = schedule.find(s => s.dayOfWeek === checkDay);
    if (daySched && daySched.isOpen) {
      return daySched;
    }
  }
  return undefined;
}

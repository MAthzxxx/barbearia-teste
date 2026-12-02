import fs from 'fs';
import path from 'path';

const ALLOWED_LEAD_MINUTES = [30, 60, 120, 1440];
const DEFAULT_LEAD_MINUTES = 60;
const TIMEZONE = 'America/Sao_Paulo';
const STORE_PATH = path.resolve(process.cwd(), 'server', 'data', 'reminders-store.json');

/**
 * Converte data (YYYY-MM-DD) e horário (HH:mm) no fuso America/Sao_Paulo para epoch UTC (ms)
 */
export function getSaoPauloEpochMs(dateKey, time) {
  const [year, month, day] = String(dateKey || '').split('-').map(Number);
  const [hour, minute] = String(time || '').split(':').map(Number);
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) {
    return NaN;
  }

  const naiveUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const getOffsetMs = (utcMs) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(utcMs));

    const map = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }

    const zonedAsUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour),
      Number(map.minute),
      Number(map.second)
    );
    return zonedAsUtc - utcMs;
  };

  const offset1 = getOffsetMs(naiveUtcMs);
  const candidate = naiveUtcMs - offset1;
  const offset2 = getOffsetMs(candidate);
  return naiveUtcMs - offset2;
}

/**
 * Formata a frase de antecedência em português para o modelo de lembrete
 */
export function formatLeadTimePhrase(minutes) {
  if (minutes === 30) return '30 minutos';
  if (minutes === 60) return '1 hora';
  if (minutes === 120) return '2 horas';
  if (minutes === 1440) return '24 horas';
  if (minutes % 60 === 0 && minutes >= 60) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hora' : `${hours} horas`;
  }
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
}

/**
 * Monta o texto do lembrete adaptado dinamicamente à antecedência configurada
 */
export function buildReminderMessage(job) {
  const servicesText = Array.isArray(job.services)
    ? job.services
        .map((s) => (typeof s === 'string' ? s : s?.name))
        .filter(Boolean)
        .join(' + ')
    : String(job.services || '');

  const leadPhrase = formatLeadTimePhrase(job.leadMinutes);
  const barbershopName = job.barbershopName || 'Barber Studio';

  return (
`Olá, ${job.clientName}! Tudo bem? 💈

Passando para lembrar que seu horário na ${barbershopName} é daqui a ${leadPhrase}!

✂️ Serviço: ${servicesText}
👤 Profissional: ${job.barberName}
📅 Data: ${job.dateDisplay}
🕒 Horário: ${job.time}h

Estamos te esperando! Até já. 🤝`
  );
}

/**
 * Cria o gerenciador persistente de fila e disparos automáticos de lembretes
 */
export function createReminderScheduler({
  callEvolutionApi,
  getInstanceName,
  normalizeBrazilianPhone,
}) {
  let intervalHandle = null;
  let startupHandle = null;
  const inFlightIds = new Set();

  function ensureStoreDir() {
    const dir = path.dirname(STORE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  function loadStore() {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        return {
          barberSettings: parsed?.barberSettings && typeof parsed.barberSettings === 'object' ? parsed.barberSettings : {},
          jobs: Array.isArray(parsed?.jobs) ? parsed.jobs : [],
          deliveryLogs: Array.isArray(parsed?.deliveryLogs) ? parsed.deliveryLogs : [],
        };
      }
    } catch (err) {
      console.error('[Reminder Scheduler] Erro ao ler store persistente:', err.message);
    }
    return { barberSettings: {}, jobs: [], deliveryLogs: [] };
  }

  function saveStore(store) {
    try {
      ensureStoreDir();
      const tmpPath = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch (err) {
      console.error('[Reminder Scheduler] Erro ao persistir store:', err.message);
    }
  }

  function appendDeliveryLog(store, entry) {
    const log = {
      id: `rlog_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: 'reminder',
      ...entry,
    };
    store.deliveryLogs.unshift(log);
    if (store.deliveryLogs.length > 200) {
      store.deliveryLogs = store.deliveryLogs.slice(0, 200);
    }
    return log;
  }

  function getBarberSettingsFromStore(store, barberId) {
    const safeId = barberId || 'carlos-silva';
    const stored = store.barberSettings[safeId];
    return {
      barberId: safeId,
      autoReminderEnabled: stored?.autoReminderEnabled !== undefined ? Boolean(stored.autoReminderEnabled) : true,
      reminderMinutesBefore: ALLOWED_LEAD_MINUTES.includes(Number(stored?.reminderMinutesBefore))
        ? Number(stored.reminderMinutesBefore)
        : DEFAULT_LEAD_MINUTES,
      updatedAt: stored?.updatedAt || null,
    };
  }

  function getBarberSettings(barberId) {
    const store = loadStore();
    return getBarberSettingsFromStore(store, barberId);
  }

  function updateBarberSettings(barberId, partial) {
    const safeId = barberId || 'carlos-silva';
    const store = loadStore();
    const current = getBarberSettingsFromStore(store, safeId);

    const nextEnabled =
      partial.autoReminderEnabled !== undefined
        ? Boolean(partial.autoReminderEnabled)
        : current.autoReminderEnabled;

    const requestedMinutes = Number(partial.reminderMinutesBefore);
    const nextMinutes = ALLOWED_LEAD_MINUTES.includes(requestedMinutes)
      ? requestedMinutes
      : current.reminderMinutesBefore;

    const updated = {
      autoReminderEnabled: nextEnabled,
      reminderMinutesBefore: nextMinutes,
      updatedAt: new Date().toISOString(),
    };

    store.barberSettings[safeId] = updated;

    // Recalcula fila pendente para agendamentos futuros deste barbeiro
    const nowMs = Date.now();
    for (const job of store.jobs) {
      if (job.barberId !== safeId) continue;
      if (job.appointmentStatus !== 'confirmed') continue;
      if (job.reminderStatus === 'sent' || job.sentAt) continue;

      const appointmentAtMs = Date.parse(job.appointmentAtIso);
      if (Number.isNaN(appointmentAtMs) || appointmentAtMs <= nowMs) {
        job.reminderStatus = 'skipped';
        job.skipReason = 'APPOINTMENT_PAST';
        job.updatedAt = new Date().toISOString();
        continue;
      }

      if (!nextEnabled) {
        if (job.reminderStatus === 'scheduled') {
          job.reminderStatus = 'skipped';
          job.skipReason = 'REMINDER_DISABLED';
          job.updatedAt = new Date().toISOString();
        }
        continue;
      }

      if (job.consentGranted === false) continue;

      // Recalcula horário de disparo com a nova antecedência
      const newScheduledMs = appointmentAtMs - nextMinutes * 60_000;
      const createdAtMs = Date.parse(job.createdAt) || nowMs;

      job.leadMinutes = nextMinutes;
      job.scheduledForIso = new Date(newScheduledMs).toISOString();

      if (appointmentAtMs - createdAtMs <= nextMinutes * 60_000 || newScheduledMs <= nowMs) {
        job.reminderStatus = 'skipped';
        job.skipReason = 'BOOKED_WITHIN_LEAD_TIME';
      } else if (
        job.reminderStatus === 'scheduled' ||
        (job.reminderStatus === 'skipped' &&
          (job.skipReason === 'REMINDER_DISABLED' || job.skipReason === 'BOOKED_WITHIN_LEAD_TIME'))
      ) {
        job.reminderStatus = 'scheduled';
        job.skipReason = undefined;
      }
      job.updatedAt = new Date().toISOString();
    }

    saveStore(store);
    return { barberId: safeId, ...updated };
  }

  /**
   * Registra, atualiza (reagendamento) ou cancela um lembrete na fila persistente
   */
  function syncAppointment(payload) {
    const store = loadStore();
    const appointmentId = String(payload?.id || payload?.appointmentId || '').trim();
    if (!appointmentId) {
      return { ok: false, error: 'appointmentId é obrigatório' };
    }

    const nowMs = Date.now();
    const existingIndex = store.jobs.findIndex((j) => j.appointmentId === appointmentId);
    const existing = existingIndex >= 0 ? store.jobs[existingIndex] : null;

    const barberId = payload.barberId || existing?.barberId || 'carlos-silva';
    const settings = getBarberSettingsFromStore(store, barberId);
    const appointmentStatus = payload.status || existing?.appointmentStatus || 'confirmed';
    const dateKey = payload.dateKey || existing?.dateKey || '';
    const dateDisplay = payload.dateDisplay || existing?.dateDisplay || '';
    const time = payload.time || existing?.time || '';
    const consentGranted =
      payload.reminderConsent !== undefined
        ? Boolean(payload.reminderConsent)
        : existing?.consentGranted !== undefined
        ? existing.consentGranted
        : true;

    const appointmentAtMs = getSaoPauloEpochMs(dateKey, time);
    if (Number.isNaN(appointmentAtMs)) {
      return { ok: false, error: 'Data ou horário do agendamento inválido' };
    }

    const isRescheduled = Boolean(
      existing &&
      (existing.dateKey !== dateKey || existing.time !== time || existing.barberId !== barberId)
    );

    // Se já foi enviado para este mesmo horário e não foi reagendado, apenas atualiza status e impede duplicidade
    if (existing && (existing.reminderStatus === 'sent' || existing.sentAt) && !isRescheduled) {
      existing.appointmentStatus = appointmentStatus;
      existing.updatedAt = new Date().toISOString();
      saveStore(store);
      return { ok: true, job: existing };
    }

    const leadMinutes = settings.reminderMinutesBefore;
    const scheduledForMs = appointmentAtMs - leadMinutes * 60_000;
    const referenceCreationMs = isRescheduled
      ? nowMs
      : Date.parse(payload.createdAt || existing?.createdAt || '') || nowMs;

    let reminderStatus = 'scheduled';
    let skipReason;

    if (appointmentStatus === 'cancelled') {
      reminderStatus = 'cancelled';
      skipReason = 'APPOINTMENT_CANCELLED';
    } else if (appointmentStatus === 'completed') {
      reminderStatus = 'cancelled';
      skipReason = 'APPOINTMENT_COMPLETED';
    } else if (!consentGranted) {
      reminderStatus = 'skipped';
      skipReason = 'NO_CONSENT';
    } else if (!settings.autoReminderEnabled) {
      reminderStatus = 'skipped';
      skipReason = 'REMINDER_DISABLED';
    } else if (appointmentAtMs <= nowMs) {
      reminderStatus = 'skipped';
      skipReason = 'APPOINTMENT_PAST';
    } else if (appointmentAtMs - referenceCreationMs <= leadMinutes * 60_000) {
      // Regra: não enviar lembrete redundante se reservado com antecedência menor/igual à configurada
      reminderStatus = 'skipped';
      skipReason = 'BOOKED_WITHIN_LEAD_TIME';
    }

    const jobRecord = {
      appointmentId,
      barberId,
      barberName: payload.barberName || existing?.barberName || 'Barbeiro',
      barbershopName: payload.barbershopName || existing?.barbershopName || 'Barber Studio',
      clientName: payload.clientName || existing?.clientName || 'Cliente',
      clientPhone: payload.clientPhone || existing?.clientPhone || '',
      services: payload.services || existing?.services || [],
      dateKey,
      dateDisplay,
      time,
      appointmentAtIso: new Date(appointmentAtMs).toISOString(),
      scheduledForIso: new Date(scheduledForMs).toISOString(),
      leadMinutes,
      appointmentStatus,
      consentGranted,
      reminderStatus,
      skipReason,
      sentAt: isRescheduled ? undefined : existing?.sentAt,
      messageId: isRescheduled ? undefined : existing?.messageId,
      lastError: isRescheduled ? undefined : existing?.lastError,
      attempts: isRescheduled ? 0 : existing?.attempts || 0,
      createdAt: existing?.createdAt || payload.createdAt || new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
    };

    if (existingIndex >= 0) {
      store.jobs[existingIndex] = jobRecord;
    } else {
      store.jobs.unshift(jobRecord);
    }

    // Limita histórico da fila para manter arquivo leve (preserva sempre todos agendados e recentes)
    if (store.jobs.length > 500) {
      const activeJobs = store.jobs.filter((j) => j.reminderStatus === 'scheduled');
      const otherJobs = store.jobs.filter((j) => j.reminderStatus !== 'scheduled').slice(0, 400);
      store.jobs = [...activeJobs, ...otherJobs];
    }

    saveStore(store);
    return { ok: true, job: jobRecord };
  }

  function deleteAppointment(appointmentId, ownerBarberId = null) {
    const store = loadStore();
    const job = store.jobs.find((j) => j.appointmentId === appointmentId);
    if (!job) return { ok: true, removed: false };
    if (ownerBarberId && job.barberId !== ownerBarberId) {
      return { ok: false, forbidden: true, error: 'Acesso negado a este agendamento.' };
    }

    if (job.reminderStatus !== 'sent') {
      job.appointmentStatus = 'cancelled';
      job.reminderStatus = 'cancelled';
      job.skipReason = 'APPOINTMENT_DELETED';
      job.updatedAt = new Date().toISOString();
      saveStore(store);
    }
    return { ok: true, removed: true };
  }

  function getJobsAndLogsForBarber(barberId) {
    const safeId = barberId || 'carlos-silva';
    const store = loadStore();
    return {
      settings: getBarberSettingsFromStore(store, safeId),
      jobs: store.jobs.filter((j) => j.barberId === safeId).slice(0, 50),
      logs: store.deliveryLogs.filter((l) => l.barberId === safeId).slice(0, 50),
    };
  }

  /**
   * Processa todos os lembretes elegíveis cujo horário de disparo já chegou
   */
  async function processDueReminders() {
    const store = loadStore();
    const nowMs = Date.now();

    const dueIds = store.jobs
      .filter((job) => {
        if (job.reminderStatus !== 'scheduled') return false;
        if (job.sentAt) return false;
        const scheduledMs = Date.parse(job.scheduledForIso);
        return !Number.isNaN(scheduledMs) && scheduledMs <= nowMs;
      })
      .map((j) => j.appointmentId);

    for (const appointmentId of dueIds) {
      if (inFlightIds.has(appointmentId)) continue;
      inFlightIds.add(appointmentId);

      try {
        // Recarrega do disco antes de disparar para proteção máxima contra duplicidade
        const freshStore = loadStore();
        const job = freshStore.jobs.find((j) => j.appointmentId === appointmentId);
        if (!job || job.reminderStatus !== 'scheduled' || job.sentAt) {
          continue;
        }

        const currentNowMs = Date.now();
        const appointmentAtMs = Date.parse(job.appointmentAtIso);
        const barberSettings = getBarberSettingsFromStore(freshStore, job.barberId);

        // Revalida todas as regras antes do envio real
        if (job.appointmentStatus !== 'confirmed') {
          job.reminderStatus = 'cancelled';
          job.skipReason = job.appointmentStatus === 'completed' ? 'APPOINTMENT_COMPLETED' : 'APPOINTMENT_CANCELLED';
          job.updatedAt = new Date().toISOString();
          saveStore(freshStore);
          continue;
        }

        if (job.consentGranted === false) {
          job.reminderStatus = 'skipped';
          job.skipReason = 'NO_CONSENT';
          job.updatedAt = new Date().toISOString();
          saveStore(freshStore);
          continue;
        }

        if (!barberSettings.autoReminderEnabled) {
          job.reminderStatus = 'skipped';
          job.skipReason = 'REMINDER_DISABLED';
          job.updatedAt = new Date().toISOString();
          saveStore(freshStore);
          continue;
        }

        if (Number.isNaN(appointmentAtMs) || currentNowMs >= appointmentAtMs) {
          job.reminderStatus = 'skipped';
          job.skipReason = 'APPOINTMENT_PAST';
          job.updatedAt = new Date().toISOString();
          appendDeliveryLog(freshStore, {
            appointmentId: job.appointmentId,
            barberId: job.barberId,
            clientName: job.clientName,
            clientPhone: job.clientPhone,
            status: 'falha',
            details: 'Lembrete ignorado: horário do atendimento já ultrapassado',
          });
          saveStore(freshStore);
          continue;
        }

        const targetPhone = normalizeBrazilianPhone(job.clientPhone);
        if (!targetPhone) {
          job.reminderStatus = 'failed';
          job.lastError = 'INVALID_PHONE';
          job.updatedAt = new Date().toISOString();
          appendDeliveryLog(freshStore, {
            appointmentId: job.appointmentId,
            barberId: job.barberId,
            clientName: job.clientName,
            clientPhone: job.clientPhone,
            status: 'falha',
            details: 'Lembrete falhou: número de telefone do cliente inválido',
          });
          saveStore(freshStore);
          continue;
        }

        const instanceName = getInstanceName(job.barberId);

        // Verifica status real da instância do barbeiro na Evolution API
        const stateRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connectionState/${instanceName}`,
        });

        const isConnected = stateRes.data?.instance?.state === 'open';
        if (!isConnected) {
          job.reminderStatus = 'failed';
          job.attempts = (job.attempts || 0) + 1;
          job.lastError = 'WHATSAPP_NOT_CONNECTED';
          job.updatedAt = new Date().toISOString();
          appendDeliveryLog(freshStore, {
            appointmentId: job.appointmentId,
            barberId: job.barberId,
            clientName: job.clientName,
            clientPhone: job.clientPhone,
            status: 'desconectado',
            details: 'Lembrete não enviado: WhatsApp do barbeiro desconectado',
          });
          saveStore(freshStore);
          continue;
        }

        // Marca 'sending' em disco antes da requisição externa
        job.reminderStatus = 'sending';
        job.attempts = (job.attempts || 0) + 1;
        job.updatedAt = new Date().toISOString();
        saveStore(freshStore);

        const text = buildReminderMessage(job);
        const sendRes = await callEvolutionApi({
          method: 'POST',
          endpoint: `/message/sendText/${instanceName}`,
          body: {
            number: targetPhone,
            text,
          },
        });

        // Recarrega e grava o resultado real do envio
        const postStore = loadStore();
        const postJob = postStore.jobs.find((j) => j.appointmentId === appointmentId);
        if (!postJob) continue;

        if (sendRes.statusCode === 200 || sendRes.statusCode === 201) {
          const messageId = sendRes.data?.key?.id || 'sent';
          postJob.reminderStatus = 'sent';
          postJob.sentAt = new Date().toISOString();
          postJob.messageId = messageId;
          postJob.lastError = undefined;
          postJob.updatedAt = new Date().toISOString();
          appendDeliveryLog(postStore, {
            appointmentId: postJob.appointmentId,
            barberId: postJob.barberId,
            clientName: postJob.clientName,
            clientPhone: postJob.clientPhone,
            status: 'enviado',
            details: `Lembrete (${formatLeadTimePhrase(postJob.leadMinutes)} antes) enviado com sucesso (ID: ${messageId})`,
          });
          saveStore(postStore);
        } else {
          postJob.reminderStatus = 'failed';
          postJob.lastError = `HTTP_${sendRes.statusCode}`;
          postJob.updatedAt = new Date().toISOString();
          appendDeliveryLog(postStore, {
            appointmentId: postJob.appointmentId,
            barberId: postJob.barberId,
            clientName: postJob.clientName,
            clientPhone: postJob.clientPhone,
            status: 'falha',
            details: `Falha no disparo do lembrete (HTTP ${sendRes.statusCode})`,
          });
          saveStore(postStore);
        }
      } catch (err) {
        console.error('[Reminder Scheduler] Erro ao processar lembrete:', err?.message || err);
        const errStore = loadStore();
        const errJob = errStore.jobs.find((j) => j.appointmentId === appointmentId);
        if (errJob && !errJob.sentAt) {
          errJob.reminderStatus = 'failed';
          errJob.lastError = err?.message || 'UNEXPECTED_ERROR';
          errJob.updatedAt = new Date().toISOString();
          appendDeliveryLog(errStore, {
            appointmentId: errJob.appointmentId,
            barberId: errJob.barberId,
            clientName: errJob.clientName,
            clientPhone: errJob.clientPhone,
            status: 'falha',
            details: `Erro interno ao enviar lembrete: ${err?.message || 'erro desconhecido'}`,
          });
          saveStore(errStore);
        }
      } finally {
        inFlightIds.delete(appointmentId);
      }
    }
  }

  function start() {
    if (intervalHandle) return;
    // Recupera eventuais jobs travados em 'sending' sem sentAt após queda abrupta -> marca failed (nunca reenvia às cegas)
    const store = loadStore();
    let recovered = false;
    for (const job of store.jobs) {
      if (job.reminderStatus === 'sending' && !job.sentAt) {
        job.reminderStatus = 'failed';
        job.lastError = 'INTERRUPTED_DURING_SEND';
        job.updatedAt = new Date().toISOString();
        recovered = true;
      }
    }
    if (recovered) {
      saveStore(store);
    }

    // Verifica elegíveis logo após subir o servidor e depois a cada 1 minuto
    startupHandle = setTimeout(() => {
      processDueReminders();
    }, 3000);

    intervalHandle = setInterval(() => {
      processDueReminders();
    }, 60_000);
  }

  function stop() {
    if (startupHandle) {
      clearTimeout(startupHandle);
      startupHandle = null;
    }
    if (intervalHandle) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
  }

  return {
    start,
    stop,
    getBarberSettings,
    updateBarberSettings,
    syncAppointment,
    deleteAppointment,
    getJobsAndLogsForBarber,
    processDueReminders,
  };
}

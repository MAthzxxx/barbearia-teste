import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'server/data');
const STORE_PATH = path.join(DATA_DIR, 'appointments-store.json');

function ensureStoreDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getRecordVersionMs(apt) {
  if (!apt || typeof apt !== 'object') return 0;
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

function pickNewerAppointment(existing, incoming) {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const existingMs = getRecordVersionMs(existing);
  const incomingMs = getRecordVersionMs(incoming);

  if (incomingMs > existingMs) return incoming;
  if (existingMs > incomingMs) return existing;

  // Em empate de timestamp, preserva cancelamento/conclusão sobre pendente
  if (incoming.status === 'cancelled' && existing.status !== 'cancelled') return incoming;
  if (existing.status === 'cancelled' && incoming.status !== 'cancelled') return existing;
  if (incoming.status === 'completed' && existing.status === 'confirmed') return incoming;
  return existing;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

/**
 * Armazenamento persistente de agendamentos no backend + transmissão em tempo real via SSE
 * para sincronização imediata entre dispositivos diferentes (celular do cliente ↔ dashboard do barbeiro).
 */
export function createAppointmentsStore({ reminderScheduler } = {}) {
  ensureStoreDir();

  let state = {
    appointments: [],
    updatedAt: new Date().toISOString(),
  };

  // Carrega estado persistido do disco
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.appointments)) {
        state = {
          appointments: parsed.appointments,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    console.error('[Appointments Store] Erro ao ler arquivo persistido:', err.message);
  }

  const sseClients = new Set();

  function persist() {
    try {
      ensureStoreDir();
      state.updatedAt = new Date().toISOString();
      fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf8');
    } catch (err) {
      console.error('[Appointments Store] Erro ao salvar agendamentos:', err.message);
    }
  }

  function broadcast(reason, appointmentId = null) {
    const payload = JSON.stringify({
      reason,
      appointmentId,
      updatedAt: state.updatedAt,
    });
    const frame = `event: appointments_updated\ndata: ${payload}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  // Heartbeat para manter conexões SSE vivas em celulares e redes locais
  const heartbeat = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': ping\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, 20_000);
  if (heartbeat.unref) heartbeat.unref();

  function getAll() {
    return [...state.appointments].sort(
      (a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '')
    );
  }

  function mergeBulk(incomingList) {
    if (!Array.isArray(incomingList)) return { changed: false, appointments: getAll() };
    const byId = new Map();
    for (const existing of state.appointments) {
      if (existing?.id) byId.set(existing.id, existing);
    }

    let changed = false;
    for (const incoming of incomingList) {
      if (!incoming?.id) continue;
      const prev = byId.get(incoming.id);
      const chosen = pickNewerAppointment(prev, incoming);
      if (!prev || chosen !== prev) {
        byId.set(incoming.id, chosen);
        changed = true;
      }
    }

    if (changed) {
      state.appointments = Array.from(byId.values());
      persist();
      broadcast('bulk_sync');
    }
    return { changed, appointments: getAll(), updatedAt: state.updatedAt };
  }

  function upsertOne(incoming, reason = 'upsert') {
    if (!incoming || !incoming.id) {
      return { ok: false, error: 'Agendamento inválido.' };
    }
    const normalized = {
      ...incoming,
      updatedAt: incoming.updatedAt || new Date().toISOString(),
    };
    const idx = state.appointments.findIndex((a) => a.id === normalized.id);
    if (idx >= 0) {
      state.appointments[idx] = pickNewerAppointment(state.appointments[idx], normalized);
    } else {
      state.appointments.unshift(normalized);
    }

    const saved = state.appointments.find((a) => a.id === normalized.id);
    persist();

    if (reminderScheduler && saved) {
      try {
        reminderScheduler.syncAppointment(saved);
      } catch (err) {
        console.error('[Appointments Store] Falha ao sincronizar lembrete:', err.message);
      }
    }

    broadcast(reason, normalized.id);
    return { ok: true, appointment: saved, updatedAt: state.updatedAt };
  }

  function cancelByClient({ id, managementToken, appointment }) {
    const normalizedToken = String(managementToken || '').trim().toUpperCase();
    if (!id || !normalizedToken) {
      return { ok: false, statusCode: 400, error: 'ID e token individual da reserva são obrigatórios.' };
    }

    let idx = state.appointments.findIndex((a) => a.id === id);
    if (idx === -1 && appointment && appointment.id === id) {
      // Se o agendamento ainda não estava no store do servidor, incorpora antes de validar o token
      state.appointments.unshift({ ...appointment });
      idx = 0;
    }

    if (idx === -1) {
      return { ok: false, statusCode: 404, error: 'Agendamento não encontrado.' };
    }

    const current = state.appointments[idx];
    const expectedToken = String(current.managementToken || '').trim().toUpperCase();
    if (!expectedToken || expectedToken !== normalizedToken) {
      return { ok: false, statusCode: 403, error: 'Token de gerenciamento inválido.' };
    }

    const nowIso = new Date().toISOString();
    const isPaid =
      current.paymentStatus === 'paid' ||
      appointment?.paymentStatus === 'paid' ||
      (current.paidAmount !== undefined && current.paidAmount > 0 && current.paymentMethod !== 'pendente');

    const updated = {
      ...current,
      status: 'cancelled',
      cancelledBy: 'client',
      cancelledAt: appointment?.cancelledAt || current.cancelledAt || nowIso,
      refundRequired: isPaid ? true : current.refundRequired,
      updatedAt: nowIso,
    };

    state.appointments[idx] = updated;
    persist();

    // Cancela imediatamente qualquer lembrete automático de WhatsApp na fila persistente do backend
    if (reminderScheduler) {
      try {
        reminderScheduler.syncAppointment(updated);
      } catch (err) {
        console.error('[Appointments Store] Erro ao cancelar lembrete do agendamento:', err.message);
      }
    }

    broadcast('client_cancelled', updated.id);
    return { ok: true, statusCode: 200, appointment: updated, updatedAt: state.updatedAt };
  }

  function deleteOne(id) {
    if (!id) return { ok: false };
    const before = state.appointments.length;
    state.appointments = state.appointments.filter((a) => a.id !== id);
    if (state.appointments.length !== before) {
      persist();
      if (reminderScheduler) {
        try {
          reminderScheduler.deleteAppointment(id);
        } catch {
          // ignore
        }
      }
      broadcast('deleted', id);
      return { ok: true, deleted: true, updatedAt: state.updatedAt };
    }
    return { ok: true, deleted: false, updatedAt: state.updatedAt };
  }

  function attachMiddleware(server) {
    server.middlewares.use('/api/appointments', async (req, res) => {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      const pathname = urlObj.pathname;

      // Fecha rapidamente clientes legados de /stream para não ocupar o pool HTTP/1.1 do navegador
      if (req.method === 'GET' && pathname === '/stream') {
        res.statusCode = 204;
        res.end();
        return;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');

      try {
        if (req.method === 'GET' && (pathname === '/' || pathname === '')) {
          const since = urlObj.searchParams.get('since') || '';
          if (since && since === state.updatedAt) {
            res.statusCode = 200;
            res.end(JSON.stringify({ unchanged: true, updatedAt: state.updatedAt }));
            return;
          }
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              unchanged: false,
              appointments: getAll(),
              updatedAt: state.updatedAt,
            })
          );
          return;
        }

        const body = req.method === 'POST' ? await readJsonBody(req) : {};

        if (req.method === 'POST' && pathname === '/sync') {
          const result = mergeBulk(body?.appointments || []);
          res.statusCode = 200;
          res.end(JSON.stringify(result));
          return;
        }

        if (req.method === 'POST' && pathname === '/upsert') {
          const result = upsertOne(body?.appointment || body, body?.reason || 'upsert');
          res.statusCode = result.ok ? 200 : 400;
          res.end(JSON.stringify(result));
          return;
        }

        if (req.method === 'POST' && pathname === '/cancel-by-client') {
          const result = cancelByClient(body || {});
          res.statusCode = result.statusCode || (result.ok ? 200 : 400);
          res.end(JSON.stringify(result));
          return;
        }

        if (req.method === 'POST' && pathname === '/delete') {
          const result = deleteOne(body?.id || body?.appointmentId || '');
          res.statusCode = 200;
          res.end(JSON.stringify(result));
          return;
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'Rota de agendamentos não encontrada' }));
      } catch (err) {
        console.error('[Appointments Store] Erro na API:', err);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: 'Erro interno na sincronização de agendamentos' }));
      }
    });
  }

  return {
    attachMiddleware,
    getAll,
    upsertOne,
    cancelByClient,
    deleteOne,
  };
}

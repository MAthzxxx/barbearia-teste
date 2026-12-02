import fs from 'fs';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import { createReminderScheduler } from './reminderScheduler.js';
import { createAppointmentsStore } from './appointmentsStore.js';

const MAX_BODY_BYTES = 64 * 1024; // 64 KB
const AUTH_CACHE_TTL_MS = 30_000; // 30s cache por token verificado

const DEFAULT_ALLOWED_ORIGINS = [
  'https://barbearia-teste-liart.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];

const VERCEL_PREVIEW_ORIGIN_REGEX = /^https:\/\/barbearia-teste(?:-[a-z0-9-]+)?\.vercel\.app$/i;

/**
 * Carrega variáveis de um arquivo .env simples sem dependências externas.
 */
function parseEnvFile(filePath) {
  const result = {};
  try {
    if (!fs.existsSync(filePath)) return result;
    const content = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (key) result[key] = val;
    }
  } catch (err) {
    console.error(`[WhatsApp Proxy] Aviso ao ler ${filePath}:`, err?.message || err);
  }
  return result;
}

/**
 * Lê a configuração pública do Supabase (URL + chave publishable/anon) usada para
 * validar JWTs reais do Supabase Auth e tokens de reserva (sem service_role).
 */
function getSupabaseConfig() {
  const localEnv = parseEnvFile(path.resolve(process.cwd(), '.env'));
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || localEnv.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const publishableKey = (
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    localEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
    localEnv.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, publishableKey };
}

/**
 * Lê dinamicamente a AUTHENTICATION_API_KEY da Evolution API local.
 * Essa chave permanece estritamente no servidor Node.js e nunca é exposta ao frontend.
 */
function getEvolutionApiKey() {
  if (process.env.EVOLUTION_API_KEY && process.env.EVOLUTION_API_KEY.trim()) {
    return process.env.EVOLUTION_API_KEY.trim();
  }

  try {
    const envPaths = [
      path.resolve(process.cwd(), '../evolution-api/.env'),
      path.resolve(process.cwd(), 'evolution-api/.env'),
      'c:/Users/edian/Desktop/gif hub/evolution-api/.env',
    ];

    for (const p of envPaths) {
      if (fs.existsSync(p)) {
        const parsed = parseEnvFile(p);
        if (parsed.AUTHENTICATION_API_KEY) {
          return parsed.AUTHENTICATION_API_KEY;
        }
      }
    }
  } catch (err) {
    console.error('[WhatsApp Proxy] Erro ao ler chave da Evolution API:', err?.message || err);
  }
  return '';
}

function getEvolutionTarget() {
  return {
    hostname: (process.env.EVOLUTION_API_HOST || '127.0.0.1').trim(),
    port: Number(process.env.EVOLUTION_API_PORT || 8080),
  };
}

/**
 * Helper para realizar chamadas HTTP locais e seguras para a Evolution API no Docker.
 */
export function callEvolutionApi(options) {
  const apiKey = getEvolutionApiKey();
  const target = getEvolutionTarget();

  return new Promise((resolve) => {
    const postData = options.body ? JSON.stringify(options.body) : null;

    const reqOptions = {
      hostname: target.hostname,
      port: target.port,
      path: options.endpoint,
      method: options.method,
      timeout: options.timeoutMs || 15_000,
      headers: {
        apikey: apiKey,
        ...(postData
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(postData),
            }
          : {}),
      },
    };

    const req = http.request(reqOptions, (res) => {
      let rawData = '';
      res.on('data', (chunk) => {
        rawData += chunk;
      });
      res.on('end', () => {
        let parsed = rawData;
        try {
          parsed = JSON.parse(rawData);
        } catch (_) {
          // Mantém string se não for JSON
        }
        resolve({ statusCode: res.statusCode || 500, data: parsed });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Tempo esgotado na comunicação com a Evolution API'));
    });

    req.on('error', (err) => {
      console.error('[WhatsApp Proxy] Erro de rede com Evolution API:', err.message);
      resolve({
        statusCode: 503,
        data: { error: 'Evolution API indisponível ou offline', details: err.message },
      });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

/**
 * Normaliza o ID da instância a partir do ID do barbeiro.
 */
export function getInstanceName(barberId) {
  const safeId = String(barberId || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  return `barber-${safeId}`;
}

/**
 * Normaliza telefone brasileiro para formato DDI 55 + DDD + Número (12 ou 13 dígitos).
 */
export function normalizeBrazilianPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    return digits;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAllowedOriginsList() {
  const localEnv = parseEnvFile(path.resolve(process.cwd(), '.env'));
  const rawExtra = process.env.ALLOWED_ORIGINS || localEnv.ALLOWED_ORIGINS || '';
  const extras = rawExtra
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...extras]));
}

function isOriginAllowed(origin) {
  if (!origin) return true; // Requisições same-origin / healthchecks sem cabeçalho Origin
  const normalized = origin.trim().replace(/\/+$/, '');
  if (getAllowedOriginsList().includes(normalized)) return true;
  if (VERCEL_PREVIEW_ORIGIN_REGEX.test(normalized)) return true;
  return false;
}

export function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');

  if (!origin) {
    return { allowed: true };
  }

  if (!isOriginAllowed(origin)) {
    return { allowed: false, origin };
  }

  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  return { allowed: true, origin };
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
    return { ok: true, body: null };
  }

  let totalBytes = 0;
  const buffers = [];
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      return { ok: false, statusCode: 413, error: 'Payload excede o limite permitido.' };
    }
    buffers.push(chunk);
  }

  const rawBody = Buffer.concat(buffers).toString('utf8');
  if (!rawBody) return { ok: true, body: {} };

  try {
    return { ok: true, body: JSON.parse(rawBody) };
  } catch {
    return { ok: false, statusCode: 400, error: 'JSON inválido.' };
  }
}

const verifiedBarberCache = new Map();

function extractBearerToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 20 ? token : null;
}

/**
 * Autentica o barbeiro validando o JWT real no Supabase Auth e verificando seu vínculo
 * ativo em public.barbers usando o próprio JWT (respeitando RLS barbers_self_read).
 */
async function authenticateBarberRequest(req) {
  const token = extractBearerToken(req);
  if (!token) {
    return { ok: false, statusCode: 401, error: 'Autenticação obrigatória para acessar esta rota.' };
  }

  const { url, publishableKey } = getSupabaseConfig();
  if (!url || !publishableKey) {
    return {
      ok: false,
      statusCode: 500,
      error: 'Configuração do Supabase ausente no servidor local (.env).',
    };
  }

  const cacheKey = crypto.createHash('sha256').update(token).digest('hex');
  const cached = verifiedBarberCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, barber: cached.barber };
  }

  try {
    // 1. Valida o JWT diretamente no Supabase Auth
    const userRes = await fetch(`${url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${token}`,
      },
    });

    if (!userRes.ok) {
      verifiedBarberCache.delete(cacheKey);
      return { ok: false, statusCode: 401, error: 'Sessão expirada ou inválida. Faça login novamente.' };
    }

    const userData = await userRes.json();
    const userId = userData?.id;
    if (!userId) {
      return { ok: false, statusCode: 401, error: 'Usuário não autenticado.' };
    }

    // 2. Consulta o perfil ativo vinculado em public.barbers com o próprio JWT do usuário (RLS)
    const barberRes = await fetch(
      `${url}/rest/v1/barbers?select=id,barbershop_id,name,active&auth_user_id=eq.${encodeURIComponent(
        userId
      )}&active=eq.true&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: publishableKey,
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      }
    );

    if (!barberRes.ok) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Não foi possível validar o perfil do profissional no Supabase.',
      };
    }

    const rows = await barberRes.json();
    const barberRow = Array.isArray(rows) ? rows[0] : null;
    if (!barberRow || !barberRow.id || barberRow.active !== true) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Esta conta não está vinculada a um profissional ativo autorizado.',
      };
    }

    const barber = {
      barberId: String(barberRow.id),
      barbershopId: String(barberRow.barbershop_id || 'barber-studio'),
      name: String(barberRow.name || ''),
      userId: String(userId),
    };

    // Limita tamanho do cache em memória
    if (verifiedBarberCache.size > 200) {
      verifiedBarberCache.clear();
    }
    verifiedBarberCache.set(cacheKey, {
      barber,
      expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
    });

    return { ok: true, barber };
  } catch (err) {
    console.error('[WhatsApp Proxy] Erro ao validar sessão no Supabase:', err?.message || err);
    return {
      ok: false,
      statusCode: 503,
      error: 'Falha ao validar autenticação no Supabase.',
    };
  }
}

/**
 * Valida um agendamento público no Supabase usando exclusivamente seu managementToken (RSV-...).
 * Impede abuso como open relay de spam via Cloudflare Tunnel.
 */
async function verifyPublicAppointmentByToken(managementToken) {
  const normalized = String(managementToken || '').trim().toUpperCase();
  if (!/^RSV-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/.test(normalized)) {
    return null;
  }

  const { url, publishableKey } = getSupabaseConfig();
  if (!url || !publishableKey) return null;

  try {
    const res = await fetch(`${url}/rest/v1/rpc/find_appointment_by_token`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${publishableKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_token: normalized }),
    });

    if (!res.ok) return null;
    const row = await res.json();
    if (!row || !row.id || !row.barber_id) return null;
    return row;
  } catch (err) {
    console.error('[WhatsApp Proxy] Falha ao validar managementToken no Supabase:', err?.message || err);
    return null;
  }
}

/**
 * Verifica se a Evolution API local responde (usado apenas internamente em /health).
 */
export async function checkEvolutionHealth() {
  const res = await callEvolutionApi({
    method: 'GET',
    endpoint: '/instance/fetchInstances',
    timeoutMs: 4000,
  });
  return res.statusCode >= 200 && res.statusCode < 500;
}

/**
 * Handler HTTP compartilhado entre o servidor standalone (Cloudflare Tunnel) e o plugin dev do Vite.
 * Garante autenticação real por JWT do Supabase, isolamento estrito por profissional e CORS seguro.
 */
export function createWhatsAppApiHandler({ reminderScheduler }) {
  return async function handleWhatsAppRequest(req, res, pathnameOverride = null) {
    const cors = applyCorsHeaders(req, res);
    if (!cors.allowed) {
      sendJson(res, 403, { error: 'Origem não autorizada pela política de CORS.' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const rawPathname = pathnameOverride ?? parsedUrl.pathname;
    const pathname = rawPathname.startsWith('/api/whatsapp')
      ? rawPathname.slice('/api/whatsapp'.length) || '/'
      : rawPathname;

    const parsedBody = await readJsonBody(req);
    if (!parsedBody.ok) {
      sendJson(res, parsedBody.statusCode, { error: parsedBody.error });
      return;
    }
    const body = parsedBody.body;

    try {
      // =========================================================================
      // ROTAS EXCLUSIVAS DO BARBEIRO AUTENTICADO (JWT OBRIGATÓRIO + ISOLAMENTO)
      // =========================================================================

      // 1. GET /api/whatsapp/status
      if (req.method === 'GET' && pathname === '/status') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const requestedBarberId = parsedUrl.searchParams.get('barberId');
        if (requestedBarberId && requestedBarberId !== auth.barber.barberId) {
          sendJson(res, 403, { error: 'Acesso negado: você só pode consultar o seu próprio WhatsApp.' });
          return;
        }

        const instanceName = getInstanceName(auth.barber.barberId);
        const stateRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connectionState/${instanceName}`,
        });

        if (stateRes.statusCode === 503) {
          sendJson(res, 503, { error: 'Servidor da Evolution API offline no momento.' });
          return;
        }

        if (stateRes.statusCode === 404) {
          sendJson(res, 200, {
            exists: false,
            connected: false,
            state: 'close',
            instanceName,
          });
          return;
        }

        const state = stateRes.data?.instance?.state || 'close';
        sendJson(res, 200, {
          exists: true,
          connected: state === 'open',
          state,
          instanceName,
        });
        return;
      }

      // 2. POST /api/whatsapp/pair -> Pareamento via Pairing Code (Baileys) isolado por profissional
      if (req.method === 'POST' && pathname === '/pair') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const requestedBarberId = body?.barberId;
        if (requestedBarberId && requestedBarberId !== auth.barber.barberId) {
          sendJson(res, 403, { error: 'Acesso negado: você só pode parear o seu próprio WhatsApp.' });
          return;
        }

        const fullPhone = normalizeBrazilianPhone(body?.phone || '');
        if (!fullPhone) {
          sendJson(res, 400, {
            error: 'Número de WhatsApp inválido. Informe DDD + Número com 10 ou 11 dígitos.',
          });
          return;
        }

        const instanceName = getInstanceName(auth.barber.barberId);

        // Verifica estado atual da instância para evitar conflitos de sessão anterior
        const currentStateRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connectionState/${instanceName}`,
        });

        if (currentStateRes.statusCode === 503) {
          sendJson(res, 503, { error: 'Servidor da Evolution API offline no momento.' });
          return;
        }

        if (currentStateRes.statusCode === 200) {
          const currentState = currentStateRes.data?.instance?.state;
          if (currentState === 'open') {
            sendJson(res, 200, {
              success: true,
              alreadyConnected: true,
              connected: true,
              instanceName,
            });
            return;
          }

          // Remove instância antiga/presa em connecting ou close para sessão Baileys limpa
          await callEvolutionApi({
            method: 'DELETE',
            endpoint: `/instance/delete/${instanceName}`,
          });
          await sleep(600);
        }

        // Cria instância Baileys nova e isolada para o barbeiro autenticado
        const createRes = await callEvolutionApi({
          method: 'POST',
          endpoint: '/instance/create',
          body: {
            instanceName,
            integration: 'WHATSAPP-BAILEYS',
            qrcode: false,
          },
        });

        if (createRes.statusCode !== 200 && createRes.statusCode !== 201) {
          sendJson(res, createRes.statusCode || 500, {
            error: 'Não foi possível preparar a instância do WhatsApp na Evolution API.',
          });
          return;
        }

        await sleep(400);

        // Solicita o código de pareamento real confirmado pelo servidor do WhatsApp
        let connectRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connect/${instanceName}?number=${fullPhone}`,
        });

        let attempts = 0;
        while (
          attempts < 6 &&
          connectRes.statusCode === 200 &&
          !connectRes.data?.pairingCode &&
          connectRes.data?.instance?.state !== 'open'
        ) {
          attempts += 1;
          await sleep(1200);
          connectRes = await callEvolutionApi({
            method: 'GET',
            endpoint: `/instance/connect/${instanceName}?number=${fullPhone}`,
          });
        }

        if (connectRes.statusCode === 200 && connectRes.data?.instance?.state === 'open') {
          sendJson(res, 200, {
            success: true,
            alreadyConnected: true,
            connected: true,
            instanceName,
          });
          return;
        }

        const realCode =
          typeof connectRes.data?.pairingCode === 'string'
            ? connectRes.data.pairingCode.trim()
            : '';

        if (connectRes.statusCode === 200 && realCode.length === 8) {
          sendJson(res, 200, {
            success: true,
            pairingCode: realCode,
            instanceName,
            phone: fullPhone,
          });
          return;
        }

        sendJson(res, connectRes.statusCode === 200 ? 502 : connectRes.statusCode || 500, {
          error:
            'O WhatsApp não confirmou a geração do código de pareamento. Tente gerar um novo código em alguns segundos.',
        });
        return;
      }

      // 3. POST /api/whatsapp/disconnect
      if (req.method === 'POST' && pathname === '/disconnect') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const requestedBarberId = body?.barberId;
        if (requestedBarberId && requestedBarberId !== auth.barber.barberId) {
          sendJson(res, 403, { error: 'Acesso negado: você só pode desconectar o seu próprio WhatsApp.' });
          return;
        }

        const instanceName = getInstanceName(auth.barber.barberId);
        await callEvolutionApi({ method: 'DELETE', endpoint: `/instance/logout/${instanceName}` });
        await callEvolutionApi({ method: 'DELETE', endpoint: `/instance/delete/${instanceName}` });

        sendJson(res, 200, { success: true, message: 'WhatsApp desconectado com sucesso' });
        return;
      }

      // 4. GET /api/whatsapp/reminders/settings
      if (req.method === 'GET' && pathname === '/reminders/settings') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const requestedBarberId = parsedUrl.searchParams.get('barberId');
        if (requestedBarberId && requestedBarberId !== auth.barber.barberId) {
          sendJson(res, 403, { error: 'Acesso negado às configurações de outro profissional.' });
          return;
        }

        const data = reminderScheduler.getJobsAndLogsForBarber(auth.barber.barberId);
        sendJson(res, 200, data);
        return;
      }

      // 5. POST /api/whatsapp/reminders/settings
      if (req.method === 'POST' && pathname === '/reminders/settings') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const requestedBarberId = body?.barberId;
        if (requestedBarberId && requestedBarberId !== auth.barber.barberId) {
          sendJson(res, 403, { error: 'Acesso negado às configurações de outro profissional.' });
          return;
        }

        const updated = reminderScheduler.updateBarberSettings(auth.barber.barberId, {
          autoReminderEnabled: body?.autoReminderEnabled,
          reminderMinutesBefore: body?.reminderMinutesBefore,
        });
        sendJson(res, 200, { success: true, settings: updated });
        return;
      }

      // 6. POST /api/whatsapp/reminders/delete-appointment
      if (req.method === 'POST' && pathname === '/reminders/delete-appointment') {
        const auth = await authenticateBarberRequest(req);
        if (!auth.ok) {
          sendJson(res, auth.statusCode, { error: auth.error });
          return;
        }

        const appointmentId = String(body?.appointmentId || body?.id || '').trim();
        if (!appointmentId) {
          sendJson(res, 400, { error: 'Identificador do agendamento ausente.' });
          return;
        }

        const result = reminderScheduler.deleteAppointment(appointmentId, auth.barber.barberId);
        if (result.forbidden) {
          sendJson(res, 403, { error: result.error });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      // =========================================================================
      // ROTAS DE NOTIFICAÇÃO PROTEGIDAS POR JWT DO BARBEIRO OU TOKEN RSV DO BANCO
      // =========================================================================

      // 7. POST /api/whatsapp/send-confirmation
      if (req.method === 'POST' && pathname === '/send-confirmation') {
        let payload = null;

        const hasBearer = Boolean(extractBearerToken(req));
        if (hasBearer) {
          const auth = await authenticateBarberRequest(req);
          if (!auth.ok) {
            sendJson(res, auth.statusCode, { sent: false, error: auth.error });
            return;
          }
          if (body?.barberId && body.barberId !== auth.barber.barberId) {
            sendJson(res, 403, { sent: false, error: 'Acesso negado à instância de outro profissional.' });
            return;
          }
          payload = {
            barberId: auth.barber.barberId,
            clientName: body?.clientName || 'Cliente',
            clientPhone: body?.clientPhone || '',
            services: body?.services || [],
            barberName: body?.barberName || auth.barber.name || 'Barbeiro',
            dateDisplay: body?.dateDisplay || '',
            time: body?.time || '',
            totalPriceDisplay: body?.totalPriceDisplay || '',
            barbershopName: body?.barbershopName || 'Barber Studio',
          };
        } else {
          const verifiedApt = await verifyPublicAppointmentByToken(body?.managementToken);
          if (!verifiedApt || verifiedApt.status === 'cancelled') {
            sendJson(res, 401, {
              sent: false,
              error: 'Autorização inválida para envio de confirmação.',
            });
            return;
          }
          payload = {
            barberId: verifiedApt.barber_id,
            clientName: verifiedApt.client_name,
            clientPhone: verifiedApt.client_phone,
            services: verifiedApt.services || [],
            barberName: verifiedApt.barber_name,
            dateDisplay: verifiedApt.date_display,
            time: verifiedApt.time,
            totalPriceDisplay: verifiedApt.total_price_display,
            barbershopName: body?.barbershopName || 'Barber Studio',
          };
        }

        const targetPhone = normalizeBrazilianPhone(payload.clientPhone);
        if (!targetPhone) {
          sendJson(res, 400, { sent: false, error: 'Telefone do cliente inválido.' });
          return;
        }

        const instanceName = getInstanceName(payload.barberId);
        const stateRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connectionState/${instanceName}`,
        });

        const isConnected = stateRes.data?.instance?.state === 'open';
        if (!isConnected) {
          sendJson(res, 200, {
            sent: false,
            reason: 'WHATSAPP_NOT_CONNECTED',
            message:
              'O WhatsApp deste barbeiro não está conectado no momento. O agendamento foi salvo normalmente.',
          });
          return;
        }

        const servicesText = Array.isArray(payload.services)
          ? payload.services.map((s) => s.name || s).join(' + ')
          : String(payload.services);

        const message = `Olá, ${payload.clientName}! 💈

Seu agendamento foi confirmado com sucesso!

✂️ Serviço: ${servicesText}
👤 Barbeiro: ${payload.barberName}
📅 Data: ${payload.dateDisplay}
🕒 Horário: ${payload.time}h
💰 Valor total: ${payload.totalPriceDisplay}

Aguardamos você na ${payload.barbershopName}!

Obrigado pela preferência. 🤝`;

        const sendRes = await callEvolutionApi({
          method: 'POST',
          endpoint: `/message/sendText/${instanceName}`,
          body: { number: targetPhone, text: message },
        });

        if (sendRes.statusCode === 200 || sendRes.statusCode === 201) {
          sendJson(res, 200, {
            sent: true,
            messageId: sendRes.data?.key?.id || 'sent',
            targetPhone,
          });
          return;
        }

        sendJson(res, 200, { sent: false, reason: 'SEND_FAILED' });
        return;
      }

      // 8. POST /api/whatsapp/send-cancellation
      if (req.method === 'POST' && pathname === '/send-cancellation') {
        let payload = null;

        const hasBearer = Boolean(extractBearerToken(req));
        if (hasBearer) {
          const auth = await authenticateBarberRequest(req);
          if (!auth.ok) {
            sendJson(res, auth.statusCode, { sent: false, error: auth.error });
            return;
          }
          if (body?.barberId && body.barberId !== auth.barber.barberId) {
            sendJson(res, 403, { sent: false, error: 'Acesso negado à instância de outro profissional.' });
            return;
          }
          payload = {
            barberId: auth.barber.barberId,
            clientName: body?.clientName || 'Cliente',
            clientPhone: body?.clientPhone || '',
            services: body?.services || [],
            barberName: body?.barberName || auth.barber.name || 'Barbeiro',
            dateDisplay: body?.dateDisplay || '',
            time: body?.time || '',
            totalPriceDisplay: body?.totalPriceDisplay || '',
            barbershopName: body?.barbershopName || 'Barber Studio',
          };
        } else {
          const verifiedApt = await verifyPublicAppointmentByToken(body?.managementToken);
          if (!verifiedApt || verifiedApt.status !== 'cancelled') {
            sendJson(res, 401, {
              sent: false,
              error: 'Autorização inválida para envio de cancelamento.',
            });
            return;
          }
          payload = {
            barberId: verifiedApt.barber_id,
            clientName: verifiedApt.client_name,
            clientPhone: verifiedApt.client_phone,
            services: verifiedApt.services || [],
            barberName: verifiedApt.barber_name,
            dateDisplay: verifiedApt.date_display,
            time: verifiedApt.time,
            totalPriceDisplay: verifiedApt.total_price_display,
            barbershopName: body?.barbershopName || 'Barber Studio',
          };
        }

        const targetPhone = normalizeBrazilianPhone(payload.clientPhone);
        if (!targetPhone) {
          sendJson(res, 400, { sent: false, error: 'Telefone do cliente inválido.' });
          return;
        }

        const instanceName = getInstanceName(payload.barberId);
        const stateRes = await callEvolutionApi({
          method: 'GET',
          endpoint: `/instance/connectionState/${instanceName}`,
        });

        const isConnected = stateRes.data?.instance?.state === 'open';
        if (!isConnected) {
          sendJson(res, 200, {
            sent: false,
            reason: 'WHATSAPP_NOT_CONNECTED',
            message:
              'O WhatsApp deste barbeiro não está conectado no momento. O cancelamento foi registrado normalmente.',
          });
          return;
        }

        const servicesText = Array.isArray(payload.services)
          ? payload.services.map((s) => s.name || s).join(' + ')
          : String(payload.services);

        const message = `Olá, ${payload.clientName}! 💈

Confirmamos o cancelamento do seu agendamento.

✂️ Serviço: ${servicesText}
👤 Barbeiro: ${payload.barberName}
📅 Data: ${payload.dateDisplay}
🕒 Horário: ${payload.time}h
💰 Valor total: ${payload.totalPriceDisplay}

Quando quiser reagendar, estamos à disposição na ${payload.barbershopName}! 🤝`;

        const sendRes = await callEvolutionApi({
          method: 'POST',
          endpoint: `/message/sendText/${instanceName}`,
          body: { number: targetPhone, text: message },
        });

        if (sendRes.statusCode === 200 || sendRes.statusCode === 201) {
          sendJson(res, 200, {
            sent: true,
            messageId: sendRes.data?.key?.id || 'sent',
            targetPhone,
          });
          return;
        }

        sendJson(res, 200, { sent: false, reason: 'SEND_FAILED' });
        return;
      }

      // 9. POST /api/whatsapp/reminders/sync-appointment
      if (req.method === 'POST' && pathname === '/reminders/sync-appointment') {
        let syncPayload = null;

        const hasBearer = Boolean(extractBearerToken(req));
        if (hasBearer) {
          const auth = await authenticateBarberRequest(req);
          if (!auth.ok) {
            sendJson(res, auth.statusCode, { ok: false, error: auth.error });
            return;
          }
          if (body?.barberId && body.barberId !== auth.barber.barberId) {
            sendJson(res, 403, { ok: false, error: 'Acesso negado ao agendamento de outro profissional.' });
            return;
          }
          syncPayload = { ...(body || {}), barberId: auth.barber.barberId };
        } else {
          const verifiedApt = await verifyPublicAppointmentByToken(body?.managementToken);
          if (!verifiedApt) {
            sendJson(res, 401, { ok: false, error: 'Autorização inválida para sincronizar lembrete.' });
            return;
          }
          syncPayload = {
            id: verifiedApt.id,
            barberId: verifiedApt.barber_id,
            barberName: verifiedApt.barber_name,
            barbershopName: body?.barbershopName || 'Barber Studio',
            clientName: verifiedApt.client_name,
            clientPhone: verifiedApt.client_phone,
            services: verifiedApt.services || [],
            dateKey: verifiedApt.date_key,
            dateDisplay: verifiedApt.date_display,
            time: verifiedApt.time,
            status: verifiedApt.status,
            reminderConsent: verifiedApt.reminder_consent !== false,
            createdAt: verifiedApt.created_at,
          };
        }

        const result = reminderScheduler.syncAppointment(syncPayload);
        sendJson(res, result.ok ? 200 : 400, result);
        return;
      }

      sendJson(res, 404, { error: 'Rota não encontrada' });
    } catch (err) {
      console.error('[WhatsApp Proxy] Erro interno:', err);
      sendJson(res, 500, { error: 'Erro interno no servidor de integração WhatsApp.' });
    }
  };
}

/**
 * Plugin do Vite para desenvolvimento local (reutiliza exatamente o mesmo handler seguro).
 */
export function evolutionApiProxyPlugin() {
  return {
    name: 'evolution-api-proxy',
    configureServer(server) {
      const reminderScheduler = createReminderScheduler({
        callEvolutionApi,
        getInstanceName,
        normalizeBrazilianPhone,
      });

      const appointmentsStore = createAppointmentsStore({ reminderScheduler });
      appointmentsStore.attachMiddleware(server);
      reminderScheduler.start();
      server.httpServer?.once('close', () => {
        reminderScheduler.stop();
      });

      const handleWhatsAppRequest = createWhatsAppApiHandler({ reminderScheduler });
      server.middlewares.use('/api/whatsapp', (req, res) => {
        void handleWhatsAppRequest(req, res);
      });
    },
  };
}

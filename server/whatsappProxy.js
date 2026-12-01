import fs from 'fs';
import path from 'path';
import http from 'http';
import { createReminderScheduler } from './reminderScheduler.js';
import { createAppointmentsStore } from './appointmentsStore.js';

/**
 * Lê dinamicamente a AUTHENTICATION_API_KEY do arquivo .env da Evolution API
 */
function getEvolutionApiKey() {
  try {
    const envPaths = [
      path.resolve(process.cwd(), '../evolution-api/.env'),
      path.resolve(process.cwd(), 'evolution-api/.env'),
      'c:/Users/edian/Desktop/gif hub/evolution-api/.env',
    ];

    for (const p of envPaths) {
      if (fs.existsSync(p)) {
        const content = fs.readFileSync(p, 'utf8');
        const match = content.match(/AUTHENTICATION_API_KEY=([^\r\n]+)/);
        if (match && match[1].trim()) {
          return match[1].trim();
        }
      }
    }
  } catch (err) {
    console.error('[WhatsApp Proxy] Erro ao ler chave da Evolution API:', err);
  }
  return '';
}

/**
 * Helper para realizar chamadas HTTP seguras para a Evolution API local
 */
function callEvolutionApi(options) {
  const apiKey = getEvolutionApiKey();

  return new Promise((resolve) => {
    const postData = options.body ? JSON.stringify(options.body) : null;

    const reqOptions = {
      hostname: '127.0.0.1',
      port: 8080,
      path: options.endpoint,
      method: options.method,
      headers: {
        'apikey': apiKey,
        ...(postData ? {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
        } : {}),
      },
    };

    const req = http.request(reqOptions, (res) => {
      let rawData = '';
      res.on('data', (chunk) => { rawData += chunk; });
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

    req.on('error', (err) => {
      console.error('[WhatsApp Proxy] Erro de rede com Evolution API:', err.message);
      resolve({ statusCode: 503, data: { error: 'Evolution API indisponível ou offline', details: err.message } });
    });

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

/**
 * Normaliza o ID da instância a partir do ID do barbeiro
 */
function getInstanceName(barberId) {
  const safeId = (barberId || 'carlos-silva').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return `barber-${safeId}`;
}

/**
 * Normaliza telefone brasileiro para formato DDI 55 + DDD + Número (12 ou 13 dígitos)
 * Evita corromper telefones com DDD 55 (RS)
 */
function normalizeBrazilianPhone(rawPhone) {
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

/**
 * Plugin do Vite que atua como Backend Proxy seguro para a Evolution API
 * Protege a API Key mantendo-a restrita ao servidor Node.js
 */
export function evolutionApiProxyPlugin() {
  return {
    name: 'evolution-api-proxy',
    configureServer(server) {
      // Inicia agendador persistente de lembretes no backend (independente do dashboard aberto)
      const reminderScheduler = createReminderScheduler({
        callEvolutionApi,
        getInstanceName,
        normalizeBrazilianPhone,
      });

      // Inicia sincronização persistente + SSE de agendamentos entre dispositivos diferentes
      const appointmentsStore = createAppointmentsStore({ reminderScheduler });
      appointmentsStore.attachMiddleware(server);
      reminderScheduler.start();
      server.httpServer?.once('close', () => {
        reminderScheduler.stop();
      });

      server.middlewares.use('/api/whatsapp', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');

        const parsedUrl = new URL(req.url || '/', 'http://localhost');
        const pathname = parsedUrl.pathname;

        let body = null;
        if (req.method === 'POST') {
          const buffers = [];
          for await (const chunk of req) {
            buffers.push(chunk);
          }
          const rawBody = Buffer.concat(buffers).toString('utf8');
          try {
            body = rawBody ? JSON.parse(rawBody) : {};
          } catch (e) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'JSON inválido' }));
            return;
          }
        }

        try {
          // 1. GET /api/whatsapp/status?barberId=...
          if (req.method === 'GET' && pathname === '/status') {
            const barberId = parsedUrl.searchParams.get('barberId') || 'carlos-silva';
            const instanceName = getInstanceName(barberId);

            const stateRes = await callEvolutionApi({
              method: 'GET',
              endpoint: `/instance/connectionState/${instanceName}`,
            });

            if (stateRes.statusCode === 404) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                exists: false,
                connected: false,
                state: 'close',
                instanceName,
              }));
              return;
            }

            const state = stateRes.data?.instance?.state || 'close';
            res.statusCode = 200;
            res.end(JSON.stringify({
              exists: true,
              connected: state === 'open',
              state,
              instanceName,
            }));
            return;
          }

          // 2. POST /api/whatsapp/pair -> Inicia pareamento limpo via Pairing Code (Baileys)
          if (req.method === 'POST' && pathname === '/pair') {
            const barberId = body?.barberId || 'carlos-silva';
            const fullPhone = normalizeBrazilianPhone(body?.phone || '');

            if (!fullPhone) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Número de WhatsApp inválido. Informe DDD + Número com 10 ou 11 dígitos.' }));
              return;
            }

            const instanceName = getInstanceName(barberId);

            // 1. Verifica estado atual da instância para evitar conflitos de sessão anterior
            const currentStateRes = await callEvolutionApi({
              method: 'GET',
              endpoint: `/instance/connectionState/${instanceName}`,
            });

            if (currentStateRes.statusCode === 200) {
              const currentState = currentStateRes.data?.instance?.state;
              if (currentState === 'open') {
                res.statusCode = 200;
                res.end(JSON.stringify({
                  success: true,
                  alreadyConnected: true,
                  connected: true,
                  instanceName,
                }));
                return;
              }

              // Remove instância antiga/presa em connecting ou close para garantir sessão Baileys 100% limpa
              await callEvolutionApi({
                method: 'DELETE',
                endpoint: `/instance/delete/${instanceName}`,
              });
              await sleep(600);
            }

            // 2. Cria uma instância Baileys nova e isolada para o barbeiro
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
              res.statusCode = createRes.statusCode || 500;
              res.end(JSON.stringify({
                error: 'Não foi possível preparar a instância do WhatsApp na Evolution API.',
                details: createRes.data,
              }));
              return;
            }

            await sleep(400);

            // 3. Solicita o código de pareamento real confirmado pelo servidor do WhatsApp
            let connectRes = await callEvolutionApi({
              method: 'GET',
              endpoint: `/instance/connect/${instanceName}?number=${fullPhone}`,
            });

            // Aguarda até 6 tentativas caso o handshake WebSocket + companion_hello leve mais que 2s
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
              res.statusCode = 200;
              res.end(JSON.stringify({
                success: true,
                alreadyConnected: true,
                connected: true,
                instanceName,
              }));
              return;
            }

            const realCode = typeof connectRes.data?.pairingCode === 'string'
              ? connectRes.data.pairingCode.trim()
              : '';

            if (connectRes.statusCode === 200 && realCode.length === 8) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                success: true,
                pairingCode: realCode,
                instanceName,
                phone: fullPhone,
              }));
              return;
            }

            res.statusCode = connectRes.statusCode === 200 ? 502 : (connectRes.statusCode || 500);
            res.end(JSON.stringify({
              error: 'O WhatsApp não confirmou a geração do código de pareamento. Tente gerar um novo código em alguns segundos.',
              details: connectRes.data,
            }));
            return;
          }

          // 3. POST /api/whatsapp/disconnect -> Desconecta/Logout do WhatsApp
          if (req.method === 'POST' && pathname === '/disconnect') {
            const barberId = body?.barberId || 'carlos-silva';
            const instanceName = getInstanceName(barberId);

            await callEvolutionApi({
              method: 'DELETE',
              endpoint: `/instance/logout/${instanceName}`,
            });

            await callEvolutionApi({
              method: 'DELETE',
              endpoint: `/instance/delete/${instanceName}`,
            });

            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, message: 'WhatsApp desconectado com sucesso' }));
            return;
          }

          // 4. POST /api/whatsapp/send-confirmation -> Envio automático de confirmação
          if (req.method === 'POST' && pathname === '/send-confirmation') {
            const barberId = body?.barberId || 'carlos-silva';
            const clientName = body?.clientName || 'Cliente';
            const clientPhone = (body?.clientPhone || '').replace(/\D/g, '');
            const services = body?.services || [];
            const barberName = body?.barberName || 'Barbeiro';
            const dateDisplay = body?.dateDisplay || '';
            const time = body?.time || '';
            const totalPriceDisplay = body?.totalPriceDisplay || '';
            const barbershopName = body?.barbershopName || 'Barber Studio';

            if (!clientPhone || clientPhone.length < 10) {
              res.statusCode = 400;
              res.end(JSON.stringify({ sent: false, error: 'Telefone do cliente inválido' }));
              return;
            }

            const instanceName = getInstanceName(barberId);

            // Verifica se o WhatsApp do barbeiro está online
            const stateRes = await callEvolutionApi({
              method: 'GET',
              endpoint: `/instance/connectionState/${instanceName}`,
            });

            const isConnected = stateRes.data?.instance?.state === 'open';
            if (!isConnected) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                sent: false,
                reason: 'WHATSAPP_NOT_CONNECTED',
                message: 'O WhatsApp deste barbeiro não está conectado no momento. O agendamento foi salvo normalmente.',
              }));
              return;
            }

            const targetPhone = normalizeBrazilianPhone(clientPhone);
            if (!targetPhone) {
              res.statusCode = 400;
              res.end(JSON.stringify({ sent: false, error: 'Telefone do cliente inválido' }));
              return;
            }

            const servicesText = Array.isArray(services)
              ? services.map((s) => s.name || s).join(' + ')
              : String(services);

            // Template exato solicitado pelo usuário
            const message = 
`Olá, ${clientName}! 💈

Seu agendamento foi confirmado com sucesso!

✂️ Serviço: ${servicesText}
👤 Barbeiro: ${barberName}
📅 Data: ${dateDisplay}
🕒 Horário: ${time}h
💰 Valor total: ${totalPriceDisplay}

Aguardamos você na ${barbershopName}!

Obrigado pela preferência. 🤝`;

            const sendRes = await callEvolutionApi({
              method: 'POST',
              endpoint: `/message/sendText/${instanceName}`,
              body: {
                number: targetPhone,
                text: message,
              },
            });

            if (sendRes.statusCode === 200 || sendRes.statusCode === 201) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                sent: true,
                messageId: sendRes.data?.key?.id || 'sent',
                targetPhone,
              }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              sent: false,
              reason: 'SEND_FAILED',
              details: sendRes.data,
            }));
            return;
          }

          // 5. POST /api/whatsapp/send-cancellation -> Notificação automática de cancelamento ao cliente
          if (req.method === 'POST' && pathname === '/send-cancellation') {
            const barberId = body?.barberId || 'carlos-silva';
            const clientName = body?.clientName || 'Cliente';
            const clientPhone = (body?.clientPhone || '').replace(/\D/g, '');
            const services = body?.services || [];
            const barberName = body?.barberName || 'Barbeiro';
            const dateDisplay = body?.dateDisplay || '';
            const time = body?.time || '';
            const totalPriceDisplay = body?.totalPriceDisplay || '';
            const barbershopName = body?.barbershopName || 'Barber Studio';

            const targetPhone = normalizeBrazilianPhone(clientPhone);
            if (!targetPhone) {
              res.statusCode = 400;
              res.end(JSON.stringify({ sent: false, error: 'Telefone do cliente inválido' }));
              return;
            }

            const instanceName = getInstanceName(barberId);

            // Verifica se o WhatsApp do barbeiro está conectado
            const stateRes = await callEvolutionApi({
              method: 'GET',
              endpoint: `/instance/connectionState/${instanceName}`,
            });

            const isConnected = stateRes.data?.instance?.state === 'open';
            if (!isConnected) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                sent: false,
                reason: 'WHATSAPP_NOT_CONNECTED',
                message: 'O WhatsApp deste barbeiro não está conectado no momento. O cancelamento foi registrado normalmente.',
              }));
              return;
            }

            const servicesText = Array.isArray(services)
              ? services.map((s) => s.name || s).join(' + ')
              : String(services);

            const message =
`Olá, ${clientName}! 💈

Confirmamos o cancelamento do seu agendamento.

✂️ Serviço: ${servicesText}
👤 Barbeiro: ${barberName}
📅 Data: ${dateDisplay}
🕒 Horário: ${time}h
💰 Valor total: ${totalPriceDisplay}

Quando quiser reagendar, estamos à disposição na ${barbershopName}! 🤝`;

            const sendRes = await callEvolutionApi({
              method: 'POST',
              endpoint: `/message/sendText/${instanceName}`,
              body: {
                number: targetPhone,
                text: message,
              },
            });

            if (sendRes.statusCode === 200 || sendRes.statusCode === 201) {
              res.statusCode = 200;
              res.end(JSON.stringify({
                sent: true,
                messageId: sendRes.data?.key?.id || 'sent',
                targetPhone,
              }));
              return;
            }

            res.statusCode = 200;
            res.end(JSON.stringify({
              sent: false,
              reason: 'SEND_FAILED',
              details: sendRes.data,
            }));
            return;
          }

          // 6. GET /api/whatsapp/reminders/settings?barberId=... -> Preferências, fila e logs reais do barbeiro
          if (req.method === 'GET' && pathname === '/reminders/settings') {
            const barberId = parsedUrl.searchParams.get('barberId') || 'carlos-silva';
            const data = reminderScheduler.getJobsAndLogsForBarber(barberId);
            res.statusCode = 200;
            res.end(JSON.stringify(data));
            return;
          }

          // 7. POST /api/whatsapp/reminders/settings -> Salva preferências individuais de lembretes do barbeiro
          if (req.method === 'POST' && pathname === '/reminders/settings') {
            const barberId = body?.barberId || 'carlos-silva';
            const updated = reminderScheduler.updateBarberSettings(barberId, {
              autoReminderEnabled: body?.autoReminderEnabled,
              reminderMinutesBefore: body?.reminderMinutesBefore,
            });
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, settings: updated }));
            return;
          }

          // 8. POST /api/whatsapp/reminders/sync-appointment -> Sincroniza criação, status ou reagendamento na fila persistente
          if (req.method === 'POST' && pathname === '/reminders/sync-appointment') {
            const result = reminderScheduler.syncAppointment(body || {});
            res.statusCode = result.ok ? 200 : 400;
            res.end(JSON.stringify(result));
            return;
          }

          // 9. POST /api/whatsapp/reminders/delete-appointment -> Remove/cancela lembrete pendente de agendamento excluído
          if (req.method === 'POST' && pathname === '/reminders/delete-appointment') {
            const appointmentId = body?.appointmentId || body?.id || '';
            const result = reminderScheduler.deleteAppointment(appointmentId);
            res.statusCode = 200;
            res.end(JSON.stringify(result));
            return;
          }

          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Rota não encontrada' }));
        } catch (err) {
          console.error('[WhatsApp Proxy] Erro interno:', err);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Erro interno no proxy do WhatsApp', details: err?.message }));
        }
      });
    },
  };
}

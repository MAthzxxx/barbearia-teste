import http from 'http';
import { createReminderScheduler } from './reminderScheduler.js';
import {
  applyCorsHeaders,
  callEvolutionApi,
  checkEvolutionHealth,
  createWhatsAppApiHandler,
  getInstanceName,
  normalizeBrazilianPhone,
} from './whatsappProxy.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.WHATSAPP_SERVER_PORT || process.env.PORT || 3001);

const reminderScheduler = createReminderScheduler({
  callEvolutionApi,
  getInstanceName,
  normalizeBrazilianPhone,
});

const handleWhatsAppRequest = createWhatsAppApiHandler({ reminderScheduler });

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = parsedUrl.pathname;

  // Endpoint seguro de healthcheck (sem expor chaves nem painel da Evolution API)
  if (pathname === '/health' && (req.method === 'GET' || req.method === 'OPTIONS')) {
    const cors = applyCorsHeaders(req, res);
    if (!cors.allowed) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Origem não autorizada.' }));
      return;
    }
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const evolutionOnline = await checkEvolutionHealth();
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        ok: true,
        service: 'barber-studio-whatsapp-backend',
        evolutionOnline,
        timestamp: new Date().toISOString(),
      })
    );
    return;
  }

  // Somente rotas protegidas /api/whatsapp/* são expostas — o painel /manager da Evolution API NUNCA é exposto
  if (pathname === '/api/whatsapp' || pathname.startsWith('/api/whatsapp/')) {
    await handleWhatsAppRequest(req, res, pathname);
    return;
  }

  res.statusCode = 404;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: 'Rota não encontrada.' }));
});

reminderScheduler.start();

server.listen(PORT, HOST, () => {
  console.log(`[WhatsApp Backend] Servidor seguro rodando em http://${HOST}:${PORT}`);
  console.log('[WhatsApp Backend] Rotas ativas: GET /health e /api/whatsapp/* (protegidas por JWT Supabase + isolamento por profissional)');
});

function shutdown() {
  reminderScheduler.stop();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

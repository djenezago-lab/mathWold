import 'dotenv/config';
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { configureCors } from './config/cors.js';
import { MathWorldRoom } from './rooms/MathWorldRoom.js';

const PORT = Number(process.env.PORT ?? 2567);
const HOST = process.env.HOST ?? '0.0.0.0';

async function bootstrapStandaloneServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const cors = configureCors(process.env.CORS_ORIGIN);
  app.use(cors.expressMiddleware);

  app.get('/', (_req, res) => {
    res.json({
      ok: true,
      service: 'mathworld-multiplayer',
      room: 'MathWorldRoom',
      maxClients: 20,
    });
  });

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'mathworld-multiplayer',
      room: 'MathWorldRoom',
      maxClients: 20,
    });
  });

  const httpServer = createServer(app);
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 5000,
      pingMaxRetries: 3,
      beforeUpgrade: cors.beforeUpgrade,
    }),
    greet: false,
  });

  gameServer.define('MathWorldRoom', MathWorldRoom);

  const shutdown = async () => {
    await gameServer.gracefullyShutdown(false);
    process.exit(0);
  };
  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });

  await gameServer.listen(PORT, HOST);
  const corsLabel = cors.restricted
    ? `CORS limitato a: ${cors.allowedOrigins.join(', ')}`
    : 'CORS aperto (CORS_ORIGIN non impostata)';
  console.log(`[MathWorld Multiplayer] Server Colyseus attivo su ${HOST}:${PORT} (stanza: MathWorldRoom, ${corsLabel})`);
}

bootstrapStandaloneServer().catch((err) => {
  console.error('[MathWorld Multiplayer] Errore avvio server:', err);
  process.exit(1);
});

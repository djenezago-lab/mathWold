import 'dotenv/config';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { configureCors } from './multiplayer/src/config/cors.js';
import { MathWorldRoom } from './multiplayer/src/rooms/MathWorldRoom.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function resolveListenPort(): number {
  const rawPort = process.env.PORT;
  const nginxPort = process.env.NGINX_PORT;
  const defaultAppPort = process.env.DEFAULT_APP_PORT;

  // Quando Nginx ascolta già su NGINX_PORT (es. 8080) e fa proxy verso DEFAULT_APP_PORT (3000),
  // evitare di riusare la porta occupata da Nginx previene crash EADDRINUSE in avvio.
  if (nginxPort && rawPort && rawPort === nginxPort) {
    return Number(defaultAppPort ?? 3000);
  }

  return Number(rawPort ?? defaultAppPort ?? 3000);
}

function resolveDistDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '..', 'dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

async function startServer() {
  const port = resolveListenPort();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const cors = configureCors(process.env.CORS_ORIGIN);

  app.get('/api/health', cors.expressMiddleware, (_req, res) => {
    res.json({
      ok: true,
      service: 'mathworld',
      room: 'MathWorldRoom',
      maxClients: 20,
      mode: IS_PRODUCTION ? 'production' : 'development',
    });
  });

  if (!IS_PRODUCTION) {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    if (distDir) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      app.get('/', (_req, res) => {
        res.status(503).json({
          ok: false,
          error: 'Build frontend non trovata (esegui npm run build).',
        });
      });
    }
  }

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

  await gameServer.listen(port, '0.0.0.0');
  console.log(`[MathWorld] App + Colyseus (MathWorldRoom) attivi sulla porta ${port} (${IS_PRODUCTION ? 'production' : 'development'})`);
}

startServer().catch((err) => {
  console.error('[MathWorld] Errore avvio server:', err);
  process.exit(1);
});

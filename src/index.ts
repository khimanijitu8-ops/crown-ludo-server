import http from 'http';
import https from 'https';
import { Server as ColyseusServer, matchMaker } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { config, ServerConfig } from './config';
import { db } from './database/db';
import { redis } from './redis/redisClient';
import { runMigrations } from './database/migrate';
import { createExpressApp } from './api/app';
import { GameWebSocketServer } from './websocket/wsServer';
import { roomManager } from './rooms/roomManager';
import { LudoColyseusRoom } from './colyseus/rooms/LudoColyseusRoom';
import { ColyseusMatchmakerService } from './colyseus/matchmaking/ColyseusMatchmakerService';

export interface GameServerInstance {
  server: http.Server;
  wsServer: GameWebSocketServer;
  colyseusServer: ColyseusServer;
  port: number;
  close: (callback?: () => void) => void;
}

export function createGameServer(customConfig: Partial<ServerConfig> = {}): GameServerInstance {
  // Apply any custom overrides (e.g. from test harnesses)
  if (customConfig.port !== undefined) config.port = customConfig.port;
  if (customConfig.jwtSecret !== undefined) config.jwtSecret = customConfig.jwtSecret;
  if (customConfig.authRequired !== undefined) config.authRequired = customConfig.authRequired;
  if (customConfig.isProduction !== undefined) config.isProduction = customConfig.isProduction;

  // Fail-closed security rule check
  if (config.isProduction && !config.jwtSecret) {
    const msg = 'FATAL_AUTH_CONFIG_ERROR: Production environment requires JWT secret.';
    console.error(msg);
    throw new Error(msg);
  }

  const app = createExpressApp();
  const server = http.createServer(app);
  const wsServer = new GameWebSocketServer();

  // Single-Port Colyseus Transport configuration
  const colyseusTransport = new WebSocketTransport({
    noServer: true,
    maxPayload: 4096, // 4KB frame limit for Colyseus
    pingInterval: 25000,
    pingMaxRetries: 2,
  });

  colyseusTransport.attachToServer(server, {
    filter: (req) => !!(req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus'))),
  });

  const colyseusServer = new ColyseusServer({
    transport: colyseusTransport,
    greet: false,
  });

  // Register Colyseus rooms
  colyseusServer.define('ludo_room', LudoColyseusRoom);
  colyseusServer.define('ludo_2p', LudoColyseusRoom, { playerCount: 2 });
  colyseusServer.define('ludo_3p', LudoColyseusRoom, { playerCount: 3 });
  colyseusServer.define('ludo_4p', LudoColyseusRoom, { playerCount: 4 });
  colyseusServer.define('ludo_quickmatch', LudoColyseusRoom).filterBy(['playerCount', 'isPrivate']);
  colyseusServer.define('ludo_private', LudoColyseusRoom, { isPrivate: true });

  // Bind Colyseus routes to shared HTTP server
  (colyseusServer as any).bindRoutes();
  matchMaker.accept().catch((err) => {
    console.warn('[Colyseus] MatchMaker accept notice:', err.message);
  });

  // Unified single-port upgrade routing dispatcher
  server.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    const isColyseus = !!(url && (url.includes('sessionId=') || url.startsWith('/colyseus')));
    if (isColyseus) {
      // Handled by Colyseus transport upgrade listener
      return;
    }

    const isRawWs = url === '/' || url === '' || url.startsWith('/ws');
    if (isRawWs) {
      wsServer.handleUpgrade(req, socket, head);
      return;
    }

    // Fail-closed for unknown/unauthorized upgrade paths
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  });

  const closeInstance = (callback?: () => void) => {
    wsServer.close();
    roomManager.close();
    colyseusServer
      .gracefullyShutdown()
      .catch((err: any) => {
        console.warn('[Colyseus] Graceful shutdown notice:', err.message);
      })
      .finally(() => {
        server.close(() => {
          db.close().finally(() => {
            redis.close().finally(() => {
              if (callback) callback();
            });
          });
        });
      });
  };

  return {
    server,
    wsServer,
    colyseusServer,
    port: config.port,
    close: closeInstance,
  };
}

export async function startServer(): Promise<GameServerInstance> {
  console.log('👑 ==============================================================');
  console.log('👑 CROWN LUDO 3D — PRODUCTION BACKEND INITIALIZING');
  console.log(`👑 Environment: ${config.env.toUpperCase()} | Port: ${config.port}`);
  console.log('👑 Single-Port Multiplexing: HTTP, Colyseus & Legacy WS Active');
  console.log('👑 ==============================================================');

  // Initialize DB and run migrations
  await db.init();
  await runMigrations();

  // Initialize Redis
  await redis.init();

  const instance = createGameServer();
  await matchMaker.accept();

  instance.server.listen(config.port, '0.0.0.0', () => {
    console.log(`🚀 [Crown Ludo Server] Unified Single-Port online at http://0.0.0.0:${config.port}`);
    console.log(`📊 Health Endpoint: http://0.0.0.0:${config.port}/health`);
    console.log(`🎮 Colyseus Matchmake: http://0.0.0.0:${config.port}/matchmake`);
    console.log(`📡 Legacy WebSocket: ws://0.0.0.0:${config.port}/ws`);
  });

  // Keep-alive self-ping to prevent Render Free tier from spinning down (10m interval < 15m cutoff)
  const KEEP_ALIVE_URL = process.env.KEEP_ALIVE_URL || 'https://crown-ludo-server.onrender.com/health';
  const KEEP_ALIVE_INTERVAL = 10 * 60 * 1000;
  const keepAliveTimer = setInterval(() => {
    https
      .get(KEEP_ALIVE_URL, (res) => {
        console.log(`💓 [KeepAlive] Ping to ${KEEP_ALIVE_URL} -> HTTP ${res.statusCode}`);
      })
      .on('error', (err) => {
        console.warn(`⚠️ [KeepAlive] Self-ping error: ${err.message}`);
      });
  }, KEEP_ALIVE_INTERVAL);

  const handleTermination = (signal: string) => {
    console.log(`\n🛑 [Server] Received ${signal}. Initiating graceful shutdown...`);
    clearInterval(keepAliveTimer);
    instance.close(() => {
      console.log('✅ [Server] All sockets, rooms, and database pools closed cleanly.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => handleTermination('SIGINT'));
  process.on('SIGTERM', () => handleTermination('SIGTERM'));

  return instance;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('❌ [Server Fatal Startup Error]:', err);
    process.exit(1);
  });
}

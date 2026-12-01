import http from 'http';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { colyseusConfig } from './config/colyseusConfig';
import { LudoColyseusRoom } from './rooms/LudoColyseusRoom';
import { ColyseusMatchmakerService } from './matchmaking/ColyseusMatchmakerService';

export interface ColyseusServerInstance {
  httpServer: http.Server;
  gameServer: Server;
  port: number;
  close: () => Promise<void>;
}

export function createColyseusServer(customPort?: number): ColyseusServerInstance {
  const port = customPort || colyseusConfig.port;

  const httpServer = http.createServer();

  // Intercept HTTP endpoints to avoid header conflicts
  const originalEmit = httpServer.emit;
  httpServer.emit = function (event: string, ...args: any[]) {
    if (event === 'request') {
      const req = args[0] as http.IncomingMessage;
      const res = args[1] as http.ServerResponse;

      if (req && req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', server: 'Colyseus Ludo Prototype', port }));
        return true;
      }

      if (req && req.url && req.url.startsWith('/matchmake/code/')) {
        const code = req.url.split('/matchmake/code/')[1]?.split('?')[0] || '';
        const ip = req.socket?.remoteAddress || 'unknown';
        const result = ColyseusMatchmakerService.getInstance().lookupPrivateRoom(code, ip);
        res.writeHead(result.success ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
        return true;
      }
    }
    return originalEmit.apply(this, [event, ...args] as any);
  };

  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: colyseusConfig.pingIntervalMs,
    }),
  });

  // Register Ludo multiplayer rooms
  gameServer.define('ludo_room', LudoColyseusRoom);
  gameServer.define('ludo_2p', LudoColyseusRoom, { playerCount: 2 });
  gameServer.define('ludo_3p', LudoColyseusRoom, { playerCount: 3 });
  gameServer.define('ludo_4p', LudoColyseusRoom, { playerCount: 4 });

  // Stage 4 additions: Authoritative Quick Match and Private Rooms
  gameServer.define('ludo_quickmatch', LudoColyseusRoom).filterBy(['playerCount', 'isPrivate']);
  gameServer.define('ludo_private', LudoColyseusRoom, { isPrivate: true });

  const close = async (): Promise<void> => {
    try {
      await gameServer.gracefullyShutdown(false);
    } catch (err: any) {
      console.warn('[Colyseus] Graceful shutdown notice:', err.message);
    }
    return new Promise((resolve) => {
      httpServer.close(() => resolve());
    });
  };

  return {
    httpServer,
    gameServer,
    port,
    close,
  };
}

export async function startColyseusServer(customPort?: number): Promise<ColyseusServerInstance> {
  const instance = createColyseusServer(customPort);

  await instance.gameServer.listen(instance.port, colyseusConfig.host);

  console.log('👑 ==============================================================');
  console.log('👑 CROWN LUDO 3D — ISOLATED COLYSEUS SERVER PROTOTYPE ONLINE');
  console.log(`👑 Protocol: WebSocket | Port: ${instance.port} | Host: ${colyseusConfig.host}`);
  console.log(`📊 Health Endpoint: http://localhost:${instance.port}/health`);
  console.log(`🔑 Matchmake Endpoint: http://localhost:${instance.port}/matchmake/code/:code`);
  console.log('👑 ==============================================================');

  return instance;
}

// Allow standalone execution via `ts-node src/colyseus/index.ts` or `node dist/colyseus/index.js`
if (require.main === module) {
  startColyseusServer().catch((err) => {
    console.error('Fatal Colyseus startup error:', err);
    process.exit(1);
  });
}

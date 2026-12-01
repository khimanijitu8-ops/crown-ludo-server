"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createColyseusServer = createColyseusServer;
exports.startColyseusServer = startColyseusServer;
const http_1 = __importDefault(require("http"));
const colyseus_1 = require("colyseus");
const ws_transport_1 = require("@colyseus/ws-transport");
const colyseusConfig_1 = require("./config/colyseusConfig");
const LudoColyseusRoom_1 = require("./rooms/LudoColyseusRoom");
const ColyseusMatchmakerService_1 = require("./matchmaking/ColyseusMatchmakerService");
function createColyseusServer(customPort) {
    const port = customPort || colyseusConfig_1.colyseusConfig.port;
    const httpServer = http_1.default.createServer();
    // Intercept HTTP endpoints to avoid header conflicts
    const originalEmit = httpServer.emit;
    httpServer.emit = function (event, ...args) {
        if (event === 'request') {
            const req = args[0];
            const res = args[1];
            if (req && req.url === '/health') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok', server: 'Colyseus Ludo Prototype', port }));
                return true;
            }
            if (req && req.url && req.url.startsWith('/matchmake/code/')) {
                const code = req.url.split('/matchmake/code/')[1]?.split('?')[0] || '';
                const ip = req.socket?.remoteAddress || 'unknown';
                const result = ColyseusMatchmakerService_1.ColyseusMatchmakerService.getInstance().lookupPrivateRoom(code, ip);
                res.writeHead(result.success ? 200 : 404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(result));
                return true;
            }
        }
        return originalEmit.apply(this, [event, ...args]);
    };
    const gameServer = new colyseus_1.Server({
        transport: new ws_transport_1.WebSocketTransport({
            server: httpServer,
            pingInterval: colyseusConfig_1.colyseusConfig.pingIntervalMs,
        }),
    });
    // Register Ludo multiplayer rooms
    gameServer.define('ludo_room', LudoColyseusRoom_1.LudoColyseusRoom);
    gameServer.define('ludo_2p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 2 });
    gameServer.define('ludo_3p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 3 });
    gameServer.define('ludo_4p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 4 });
    // Stage 4 additions: Authoritative Quick Match and Private Rooms
    gameServer.define('ludo_quickmatch', LudoColyseusRoom_1.LudoColyseusRoom).filterBy(['playerCount', 'isPrivate']);
    gameServer.define('ludo_private', LudoColyseusRoom_1.LudoColyseusRoom, { isPrivate: true });
    const close = async () => {
        try {
            await gameServer.gracefullyShutdown(false);
        }
        catch (err) {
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
async function startColyseusServer(customPort) {
    const instance = createColyseusServer(customPort);
    await instance.gameServer.listen(instance.port, colyseusConfig_1.colyseusConfig.host);
    console.log('👑 ==============================================================');
    console.log('👑 CROWN LUDO 3D — ISOLATED COLYSEUS SERVER PROTOTYPE ONLINE');
    console.log(`👑 Protocol: WebSocket | Port: ${instance.port} | Host: ${colyseusConfig_1.colyseusConfig.host}`);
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

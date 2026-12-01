"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createGameServer = createGameServer;
exports.startServer = startServer;
const http_1 = __importDefault(require("http"));
const https_1 = __importDefault(require("https"));
const colyseus_1 = require("colyseus");
const ws_transport_1 = require("@colyseus/ws-transport");
const config_1 = require("./config");
const db_1 = require("./database/db");
const redisClient_1 = require("./redis/redisClient");
const migrate_1 = require("./database/migrate");
const app_1 = require("./api/app");
const wsServer_1 = require("./websocket/wsServer");
const roomManager_1 = require("./rooms/roomManager");
const LudoColyseusRoom_1 = require("./colyseus/rooms/LudoColyseusRoom");
function createGameServer(customConfig = {}) {
    // Apply any custom overrides (e.g. from test harnesses)
    if (customConfig.port !== undefined)
        config_1.config.port = customConfig.port;
    if (customConfig.jwtSecret !== undefined)
        config_1.config.jwtSecret = customConfig.jwtSecret;
    if (customConfig.authRequired !== undefined)
        config_1.config.authRequired = customConfig.authRequired;
    if (customConfig.isProduction !== undefined)
        config_1.config.isProduction = customConfig.isProduction;
    // Fail-closed security rule check
    if (config_1.config.isProduction && !config_1.config.jwtSecret) {
        const msg = 'FATAL_AUTH_CONFIG_ERROR: Production environment requires JWT secret.';
        console.error(msg);
        throw new Error(msg);
    }
    const app = (0, app_1.createExpressApp)();
    const server = http_1.default.createServer(app);
    const wsServer = new wsServer_1.GameWebSocketServer();
    // Single-Port Colyseus Transport configuration
    const colyseusTransport = new ws_transport_1.WebSocketTransport({
        noServer: true,
        maxPayload: 4096, // 4KB frame limit for Colyseus
        pingInterval: 25000,
        pingMaxRetries: 2,
    });
    colyseusTransport.attachToServer(server, {
        filter: (req) => !!(req.url && (req.url.includes('sessionId=') || req.url.startsWith('/colyseus'))),
    });
    const colyseusServer = new colyseus_1.Server({
        transport: colyseusTransport,
        greet: false,
    });
    // Register Colyseus rooms
    colyseusServer.define('ludo_room', LudoColyseusRoom_1.LudoColyseusRoom);
    colyseusServer.define('ludo_2p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 2 });
    colyseusServer.define('ludo_3p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 3 });
    colyseusServer.define('ludo_4p', LudoColyseusRoom_1.LudoColyseusRoom, { playerCount: 4 });
    colyseusServer.define('ludo_quickmatch', LudoColyseusRoom_1.LudoColyseusRoom).filterBy(['playerCount', 'isPrivate']);
    colyseusServer.define('ludo_private', LudoColyseusRoom_1.LudoColyseusRoom, { isPrivate: true });
    // Bind Colyseus routes to shared HTTP server
    colyseusServer.bindRoutes();
    colyseus_1.matchMaker.accept().catch((err) => {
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
    const closeInstance = (callback) => {
        wsServer.close();
        roomManager_1.roomManager.close();
        colyseusServer
            .gracefullyShutdown()
            .catch((err) => {
            console.warn('[Colyseus] Graceful shutdown notice:', err.message);
        })
            .finally(() => {
            server.close(() => {
                db_1.db.close().finally(() => {
                    redisClient_1.redis.close().finally(() => {
                        if (callback)
                            callback();
                    });
                });
            });
        });
    };
    return {
        server,
        wsServer,
        colyseusServer,
        port: config_1.config.port,
        close: closeInstance,
    };
}
async function startServer() {
    console.log('👑 ==============================================================');
    console.log('👑 CROWN LUDO 3D — PRODUCTION BACKEND INITIALIZING');
    console.log(`👑 Environment: ${config_1.config.env.toUpperCase()} | Port: ${config_1.config.port}`);
    console.log('👑 Single-Port Multiplexing: HTTP, Colyseus & Legacy WS Active');
    console.log('👑 ==============================================================');
    // Initialize DB and run migrations
    await db_1.db.init();
    await (0, migrate_1.runMigrations)();
    // Initialize Redis
    await redisClient_1.redis.init();
    const instance = createGameServer();
    await colyseus_1.matchMaker.accept();
    instance.server.listen(config_1.config.port, '0.0.0.0', () => {
        console.log(`🚀 [Crown Ludo Server] Unified Single-Port online at http://0.0.0.0:${config_1.config.port}`);
        console.log(`📊 Health Endpoint: http://0.0.0.0:${config_1.config.port}/health`);
        console.log(`🎮 Colyseus Matchmake: http://0.0.0.0:${config_1.config.port}/matchmake`);
        console.log(`📡 Legacy WebSocket: ws://0.0.0.0:${config_1.config.port}/ws`);
    });
    // Keep-alive self-ping to prevent Render Free tier from spinning down (10m interval < 15m cutoff)
    const KEEP_ALIVE_URL = process.env.KEEP_ALIVE_URL || 'https://crown-ludo-server.onrender.com/health';
    const KEEP_ALIVE_INTERVAL = 10 * 60 * 1000;
    const keepAliveTimer = setInterval(() => {
        https_1.default
            .get(KEEP_ALIVE_URL, (res) => {
            console.log(`💓 [KeepAlive] Ping to ${KEEP_ALIVE_URL} -> HTTP ${res.statusCode}`);
        })
            .on('error', (err) => {
            console.warn(`⚠️ [KeepAlive] Self-ping error: ${err.message}`);
        });
    }, KEEP_ALIVE_INTERVAL);
    const handleTermination = (signal) => {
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

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthRoutes = void 0;
const express_1 = require("express");
const roomManager_1 = require("../../rooms/roomManager");
const matchmaker_1 = require("../../matchmaking/matchmaker");
const db_1 = require("../../database/db");
const redisClient_1 = require("../../redis/redisClient");
const config_1 = require("../../config");
exports.healthRoutes = (0, express_1.Router)();
// Standard health status endpoint
exports.healthRoutes.get('/', async (req, res) => {
    const metrics = roomManager_1.roomManager.getMetrics();
    const queueSizes = matchmaker_1.matchmaker.getQueueSizes();
    const dbHealth = await db_1.db.checkHealth();
    const redisHealth = await redisClient_1.redis.checkHealth();
    const isDegraded = config_1.config.isProduction && !dbHealth.connected;
    res.status(isDegraded ? 503 : 200).json({
        status: isDegraded ? 'degraded' : 'ok',
        uptime: process.uptime(),
        timestamp: Date.now(),
        environment: config_1.config.env,
        authRequired: config_1.config.authRequired,
        hasJwtSecret: Boolean(config_1.config.jwtSecret),
        version: '2.0.0',
        memory: process.memoryUsage(),
        totalRooms: metrics.totalRooms,
        activeRooms: metrics.activeRooms,
        waitingRooms: metrics.waitingRooms,
        graceRooms: metrics.graceRooms,
        totalConnections: metrics.totalConnections,
        queueSizes,
        database: dbHealth,
        redis: redisHealth,
    });
});
// Liveness probe: returns 200 if the Node.js process is executing
exports.healthRoutes.get('/live', (req, res) => {
    res.status(200).json({ status: 'alive', uptime: process.uptime() });
});
// Readiness probe: verifies essential backend dependencies (PostgreSQL in production)
exports.healthRoutes.get('/ready', async (req, res) => {
    const dbHealth = await db_1.db.checkHealth();
    const redisHealth = await redisClient_1.redis.checkHealth();
    if (config_1.config.isProduction && !dbHealth.connected) {
        res.status(503).json({
            status: 'not_ready',
            reason: 'PostgreSQL database disconnected in production environment',
            database: dbHealth,
            redis: redisHealth,
        });
        return;
    }
    res.status(200).json({
        status: 'ready',
        database: dbHealth,
        redis: redisHealth,
    });
});

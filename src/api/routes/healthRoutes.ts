import { Router, Request, Response } from 'express';
import { roomManager } from '../../rooms/roomManager';
import { matchmaker } from '../../matchmaking/matchmaker';
import { db } from '../../database/db';
import { redis } from '../../redis/redisClient';
import { config } from '../../config';

export const healthRoutes = Router();

// Standard health status endpoint
healthRoutes.get('/', async (req: Request, res: Response): Promise<void> => {
  const metrics = roomManager.getMetrics();
  const queueSizes = matchmaker.getQueueSizes();
  const dbHealth = await db.checkHealth();
  const redisHealth = await redis.checkHealth();

  const isDegraded = config.isProduction && !dbHealth.connected;

  res.status(isDegraded ? 503 : 200).json({
    status: isDegraded ? 'degraded' : 'ok',
    uptime: process.uptime(),
    timestamp: Date.now(),
    environment: config.env,
    authRequired: config.authRequired,
    hasJwtSecret: Boolean(config.jwtSecret),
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
healthRoutes.get('/live', (req: Request, res: Response): void => {
  res.status(200).json({ status: 'alive', uptime: process.uptime() });
});

// Readiness probe: verifies essential backend dependencies (PostgreSQL in production)
healthRoutes.get('/ready', async (req: Request, res: Response): Promise<void> => {
  const dbHealth = await db.checkHealth();
  const redisHealth = await redis.checkHealth();

  if (config.isProduction && !dbHealth.connected) {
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

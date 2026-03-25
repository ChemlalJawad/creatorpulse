// ═══════════════════════════════════════════════════════════════
// CREATORPULSE — API Server
// Fastify + Prisma + Redis
// ═══════════════════════════════════════════════════════════════

import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';

import { authRoutes } from './routes/auth.js';
import { creatorRoutes } from './routes/creators.js';
import { scheduleRoutes } from './routes/schedule.js';
import { optimizeRoutes } from './routes/optimize.js';
import { analyticsRoutes } from './routes/analytics.js';
import { conflictRoutes } from './routes/conflicts.js';

// ─── Initialize ──────────────────────────────────────────────
const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'warn', 'error'] : ['error'],
});

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => Math.min(times * 100, 3000),
});

const app = Fastify({
  logger: {
    level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
    transport: process.env.NODE_ENV === 'development' ? { target: 'pino-pretty' } : undefined,
  },
  trustProxy: true,
});

// ─── Plugins ─────────────────────────────────────────────────
await app.register(cors, {
  origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:5173'],
  credentials: true,
});

await app.register(jwt, {
  secret: process.env.JWT_SECRET || 'dev-secret-change-me',
  sign: { expiresIn: '7d' },
});

await app.register(rateLimit, {
  max: 100,
  timeWindow: '1 minute',
});

// ─── Decorators ──────────────────────────────────────────────
app.decorate('prisma', prisma);
app.decorate('redis', redis);

// Type augmentation
declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    redis: Redis;
  }
}

// ─── Auth hook ───────────────────────────────────────────────
app.decorate('authenticate', async (request: any, reply: any) => {
  try {
    await request.jwtVerify();
  } catch (err) {
    reply.status(401).send({ error: 'Unauthorized' });
  }
});

// ─── Health check ────────────────────────────────────────────
app.get('/health', async () => {
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  const redisOk = await redis.ping().then(() => true).catch(() => false);
  return {
    status: dbOk && redisOk ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    services: { database: dbOk, cache: redisOk },
  };
});

// ─── Routes ──────────────────────────────────────────────────
await app.register(authRoutes, { prefix: '/api/auth' });
await app.register(creatorRoutes, { prefix: '/api/creators' });
await app.register(scheduleRoutes, { prefix: '/api/schedule' });
await app.register(optimizeRoutes, { prefix: '/api/optimize' });
await app.register(analyticsRoutes, { prefix: '/api/analytics' });
await app.register(conflictRoutes, { prefix: '/api/conflicts' });

// ─── Graceful shutdown ───────────────────────────────────────
const shutdown = async () => {
  app.log.info('Shutting down...');
  await app.close();
  await prisma.$disconnect();
  redis.disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// ─── Start ───────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '3001');
const HOST = process.env.HOST || '0.0.0.0';

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`CreatorPulse API running on ${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

export { app, prisma, redis };

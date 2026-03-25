import { FastifyPluginAsync } from 'fastify';
import {
  CachedOptimizationEngine,
  autoOptimize,
  detectConflicts,
  findOptimalSlots,
  computeAudienceOverlap,
} from '../services/optimization-engine.js';

export const optimizeRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.authenticate);

  const engine = new CachedOptimizationEngine(app.prisma, app.redis);

  // Get optimal slots for a creator
  app.get('/slots/:creatorId', async (request) => {
    const { id } = request.user as { id: string };
    const { creatorId } = request.params as { creatorId: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const boosted = await app.prisma.creator.findFirst({
      where: { networkId: user.network.id, isBoosted: true },
    });

    return engine.getOptimalSlots(user.network.id, creatorId, boosted?.id || null);
  });

  // Get overlap matrix
  app.get('/overlap', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');
    return engine.getOverlapMatrix(user.network.id);
  });

  // Auto-optimize entire schedule
  app.post('/auto', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const [creators, schedule] = await Promise.all([
      app.prisma.creator.findMany({ where: { networkId: user.network.id, isActive: true } }),
      app.prisma.scheduleEntry.findMany({
        where: { networkId: user.network.id, publishDate: { gte: new Date() }, status: { not: 'PUBLISHED' } },
      }),
    ]);

    const boosted = creators.find((c) => c.isBoosted);
    const result = autoOptimize(schedule, creators, boosted?.id);

    // Apply changes to database
    for (const move of result.movedEntries) {
      await app.prisma.scheduleEntry.update({
        where: { id: move.entryId },
        data: { publishHour: move.newHour, originalHour: move.oldHour, wasAutoOptimized: true },
      });
    }

    // Invalidate cache
    await engine.invalidateNetwork(user.network.id);

    // Audit log
    await app.prisma.auditLog.create({
      data: {
        userId: id, action: 'optimize.auto', entity: 'network', entityId: user.network.id,
        metadata: { resolvedConflicts: result.resolvedConflicts, savedViews: result.savedViews },
      },
    });

    return result;
  });
};

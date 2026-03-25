import { FastifyPluginAsync } from 'fastify';
import { detectConflicts } from '../services/optimization-engine.js';

export const conflictRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.authenticate);

  // Get active conflicts
  app.get('/', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const [creators, schedule] = await Promise.all([
      app.prisma.creator.findMany({ where: { networkId: user.network.id, isActive: true } }),
      app.prisma.scheduleEntry.findMany({
        where: { networkId: user.network.id, publishDate: { gte: new Date() }, status: { not: 'PUBLISHED' } },
      }),
    ]);

    const conflicts = detectConflicts(schedule, creators);

    return conflicts.map((c) => ({
      ...c,
      creator1: creators.find((cr) => cr.id === c.creator1Id),
      creator2: creators.find((cr) => cr.id === c.creator2Id),
    }));
  });

  // Resolve a conflict by moving the second video
  app.post('/:conflictId/resolve', async (request) => {
    const { entryId, newHour } = request.body as { entryId: string; newHour: number };

    const entry = await app.prisma.scheduleEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new Error('Entry not found');

    const updated = await app.prisma.scheduleEntry.update({
      where: { id: entryId },
      data: { publishHour: newHour, originalHour: entry.publishHour },
    });

    return { resolved: true, entry: updated };
  });
};

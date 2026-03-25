import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const scheduleSchema = z.object({
  creatorId: z.string(),
  title: z.string(),
  type: z.enum(['LONG_FORM', 'SHORT', 'LIVE', 'PREMIERE']).default('LONG_FORM'),
  publishDate: z.string().transform((s) => new Date(s)),
  publishHour: z.number().int().min(0).max(23),
  estimatedViews: z.number().int().optional(),
});

export const scheduleRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.authenticate);

  // Get schedule for date range
  app.get('/', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const { from, to } = request.query as { from?: string; to?: string };
    const startDate = from ? new Date(from) : new Date();
    const endDate = to ? new Date(to) : new Date(Date.now() + 14 * 86400000);

    return app.prisma.scheduleEntry.findMany({
      where: {
        networkId: user.network.id,
        publishDate: { gte: startDate, lte: endDate },
      },
      include: { creator: { select: { id: true, name: true, avatar: true, color: true, niche: true } } },
      orderBy: [{ publishDate: 'asc' }, { publishHour: 'asc' }],
    });
  });

  // Create entry
  app.post('/', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const body = scheduleSchema.parse(request.body);
    const creator = await app.prisma.creator.findUnique({ where: { id: body.creatorId } });

    const entry = await app.prisma.scheduleEntry.create({
      data: {
        ...body,
        networkId: user.network.id,
        estimatedViews: body.estimatedViews || Math.round((creator?.avgViews || 0) * (0.75 + Math.random() * 0.5)),
        estimatedRevenue: (body.estimatedViews || creator?.avgViews || 0) / 1000 * (creator?.cpm || 0),
      },
      include: { creator: true },
    });

    // Invalidate cache
    await app.redis.del(`slots:${user.network.id}:*`);

    // Log
    await app.prisma.auditLog.create({
      data: { userId: id, action: 'schedule.create', entity: 'schedule_entry', entityId: entry.id },
    });

    return entry;
  });

  // Update entry
  app.patch('/:entryId', async (request) => {
    const { entryId } = request.params as { entryId: string };
    const body = scheduleSchema.partial().parse(request.body);

    const entry = await app.prisma.scheduleEntry.update({
      where: { id: entryId },
      data: {
        ...body,
        ...(body.publishHour !== undefined ? { originalHour: undefined } : {}),
      },
    });

    return entry;
  });

  // Move video (quick hour change)
  app.post('/:entryId/move', async (request) => {
    const { entryId } = request.params as { entryId: string };
    const { hour, date } = request.body as { hour: number; date?: string };

    const existing = await app.prisma.scheduleEntry.findUnique({ where: { id: entryId } });
    if (!existing) throw new Error('Entry not found');

    return app.prisma.scheduleEntry.update({
      where: { id: entryId },
      data: {
        publishHour: hour,
        ...(date ? { publishDate: new Date(date) } : {}),
        originalHour: existing.publishHour,
      },
    });
  });

  // Delete
  app.delete('/:entryId', async (request) => {
    const { entryId } = request.params as { entryId: string };
    return app.prisma.scheduleEntry.delete({ where: { id: entryId } });
  });
};

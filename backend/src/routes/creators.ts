import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const creatorSchema = z.object({
  name: z.string().min(1),
  channelId: z.string().optional(),
  channelUrl: z.string().url().optional(),
  avatar: z.string().default('🎬'),
  niche: z.string(),
  color: z.string().default('#00E5CC'),
  subscribers: z.number().int().default(0),
  avgViews: z.number().int().default(0),
  cpm: z.number().default(0),
  ctr: z.number().default(0),
  retentionRate: z.number().default(0),
  peakHours: z.array(z.number()).default([]),
  peakDays: z.array(z.number()).default([]),
  longFormFreq: z.number().int().default(2),
  shortsFreq: z.number().int().default(2),
  audienceGeo: z.record(z.number()).default({}),
});

export const creatorRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.authenticate);

  // List all creators for the user's network
  app.get('/', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network found');

    return app.prisma.creator.findMany({
      where: { networkId: user.network.id, isActive: true },
      orderBy: { subscribers: 'desc' },
    });
  });

  // Get single creator with recent metrics
  app.get('/:creatorId', async (request) => {
    const { creatorId } = request.params as { creatorId: string };
    const creator = await app.prisma.creator.findUnique({
      where: { id: creatorId },
      include: {
        metricsHistory: { orderBy: { date: 'desc' }, take: 30 },
        videos: { where: { publishDate: { gte: new Date() } }, orderBy: { publishDate: 'asc' }, take: 20 },
      },
    });
    if (!creator) return { error: 'Not found' };
    return creator;
  });

  // Create creator
  app.post('/', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network found');

    const body = creatorSchema.parse(request.body);
    return app.prisma.creator.create({
      data: { ...body, networkId: user.network.id },
    });
  });

  // Update creator
  app.patch('/:creatorId', async (request) => {
    const { creatorId } = request.params as { creatorId: string };
    const body = creatorSchema.partial().parse(request.body);
    return app.prisma.creator.update({ where: { id: creatorId }, data: body });
  });

  // Toggle boost
  app.post('/:creatorId/boost', async (request) => {
    const { creatorId } = request.params as { creatorId: string };
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    // Unboost all others first
    await app.prisma.creator.updateMany({
      where: { networkId: user.network.id },
      data: { isBoosted: false },
    });

    const creator = await app.prisma.creator.findUnique({ where: { id: creatorId } });
    if (!creator) throw new Error('Creator not found');

    const updated = await app.prisma.creator.update({
      where: { id: creatorId },
      data: { isBoosted: !creator.isBoosted },
    });

    // Invalidate optimization cache
    await app.redis.del(`slots:${user.network.id}:*`);

    return updated;
  });

  // Delete (soft)
  app.delete('/:creatorId', async (request) => {
    const { creatorId } = request.params as { creatorId: string };
    return app.prisma.creator.update({
      where: { id: creatorId },
      data: { isActive: false },
    });
  });
};

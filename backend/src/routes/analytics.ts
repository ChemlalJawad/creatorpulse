import { FastifyPluginAsync } from 'fastify';
import { forecastRevenue, detectConflicts } from '../services/optimization-engine.js';

export const analyticsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', app.authenticate);

  // Network-wide stats
  app.get('/overview', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const creators = await app.prisma.creator.findMany({
      where: { networkId: user.network.id, isActive: true },
    });

    const weeklyViews = creators.reduce((s, c) => s + c.avgViews * c.longFormFreq + c.avgViews * 0.15 * c.shortsFreq, 0);
    const weeklyRevenue = creators.reduce((s, c) =>
      s + (c.avgViews / 1000 * c.cpm * c.longFormFreq) + (c.avgViews * 0.15 / 1000 * c.cpm * 0.3 * c.shortsFreq), 0);
    const avgCTR = creators.reduce((s, c) => s + c.ctr, 0) / (creators.length || 1);
    const avgRetention = creators.reduce((s, c) => s + c.retentionRate, 0) / (creators.length || 1);
    const totalSubs = creators.reduce((s, c) => s + c.subscribers, 0);

    const schedule = await app.prisma.scheduleEntry.findMany({
      where: { networkId: user.network.id, publishDate: { gte: new Date() } },
    });

    const conflicts = detectConflicts(schedule, creators);
    const lostViews = conflicts.reduce((s, c) => s + c.lostViews, 0);
    const lostRevenue = conflicts.reduce((s, c) => s + c.lostRevenue, 0);
    const healthScore = Math.max(0, 100
      - conflicts.filter((c) => c.severity === 'CRITICAL').length * 20
      - conflicts.filter((c) => c.severity === 'HIGH').length * 12
      - conflicts.filter((c) => c.severity === 'MEDIUM').length * 5);

    return {
      creators: creators.length,
      totalSubs, weeklyViews: Math.round(weeklyViews), weeklyRevenue: Math.round(weeklyRevenue),
      avgCTR: +avgCTR.toFixed(1), avgRetention: +avgRetention.toFixed(0),
      lostViews, lostRevenue: Math.round(lostRevenue),
      conflicts: conflicts.length, healthScore: Math.round(healthScore),
      upcomingVideos: schedule.length,
    };
  });

  // Per-creator forecast
  app.get('/forecast/:creatorId', async (request) => {
    const { creatorId } = request.params as { creatorId: string };
    const { weeks } = request.query as { weeks?: string };
    const creator = await app.prisma.creator.findUnique({ where: { id: creatorId } });
    if (!creator) throw new Error('Creator not found');
    return forecastRevenue(creator, parseInt(weeks || '8'));
  });

  // Comparative leaderboard
  app.get('/leaderboard', async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({ where: { id }, include: { network: true } });
    if (!user?.network) throw new Error('No network');

    const creators = await app.prisma.creator.findMany({
      where: { networkId: user.network.id, isActive: true },
    });

    return creators.map((c) => ({
      id: c.id, name: c.name, avatar: c.avatar, niche: c.niche, color: c.color,
      subscribers: c.subscribers, avgViews: c.avgViews, cpm: c.cpm, ctr: c.ctr,
      retention: c.retentionRate,
      revPerVideo: Math.round(c.avgViews / 1000 * c.cpm),
      weeklyRevenue: Math.round(c.avgViews / 1000 * c.cpm * c.longFormFreq),
      score: Math.round(
        (c.ctr / 15 * 30) + (c.retentionRate / 100 * 30) +
        (Math.min(c.cpm, 25) / 25 * 20) + (Math.min(c.avgViews, 2000000) / 2000000 * 20)
      ),
    })).sort((a, b) => b.score - a.score);
  });
};

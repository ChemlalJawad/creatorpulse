// ═══════════════════════════════════════════════════════════════
// DATABASE SEED — Demo data for CreatorPulse
// Run: npx tsx prisma/seed.ts
// ═══════════════════════════════════════════════════════════════

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const CREATORS_SEED = [
  {
    name: 'Luna Gaming', avatar: '🎮', niche: 'Gaming', color: '#E53EFF',
    subscribers: 4200000, avgViews: 820000, cpm: 12.4, ctr: 8.2, retentionRate: 62,
    peakHours: [17, 18, 19], peakDays: [3, 4], longFormFreq: 3, shortsFreq: 2,
    audienceGeo: { FR: 45, US: 25, BE: 15, CA: 10, other: 5 },
  },
  {
    name: 'TechVibe', avatar: '⚡', niche: 'Tech', color: '#00E5CC',
    subscribers: 2800000, avgViews: 540000, cpm: 18.6, ctr: 7.1, retentionRate: 55,
    peakHours: [13, 14, 15], peakDays: [1, 2], longFormFreq: 2, shortsFreq: 3,
    audienceGeo: { FR: 30, US: 35, DE: 15, UK: 12, other: 8 },
  },
  {
    name: 'CuisineMax', avatar: '🍳', niche: 'Cuisine', color: '#F5A623',
    subscribers: 1900000, avgViews: 390000, cpm: 14.2, ctr: 9.5, retentionRate: 71,
    peakHours: [11, 12, 13], peakDays: [5, 6], longFormFreq: 2, shortsFreq: 1,
    audienceGeo: { FR: 60, BE: 15, CH: 10, CA: 8, other: 7 },
  },
  {
    name: 'FitWarrior', avatar: '💪', niche: 'Fitness', color: '#FF4757',
    subscribers: 3100000, avgViews: 610000, cpm: 11.8, ctr: 6.8, retentionRate: 58,
    peakHours: [6, 7, 8], peakDays: [0, 2], longFormFreq: 4, shortsFreq: 3,
    audienceGeo: { FR: 35, US: 30, UK: 15, DE: 10, other: 10 },
  },
  {
    name: 'VlogSquad', avatar: '📸', niche: 'Vlog', color: '#5352ED',
    subscribers: 5600000, avgViews: 1200000, cpm: 9.4, ctr: 11.2, retentionRate: 48,
    peakHours: [18, 19, 20], peakDays: [4, 5], longFormFreq: 3, shortsFreq: 2,
    audienceGeo: { FR: 50, BE: 20, CH: 10, CA: 10, other: 10 },
  },
  {
    name: 'ScienceHub', avatar: '🔬', niche: 'Éducation', color: '#2ED573',
    subscribers: 1400000, avgViews: 280000, cpm: 22.1, ctr: 5.9, retentionRate: 74,
    peakHours: [14, 15, 16], peakDays: [2, 3], longFormFreq: 1, shortsFreq: 2,
    audienceGeo: { FR: 40, US: 20, DE: 15, UK: 15, other: 10 },
  },
  {
    name: 'MeloZone', avatar: '🎵', niche: 'Musique', color: '#FF6B81',
    subscribers: 3800000, avgViews: 720000, cpm: 8.2, ctr: 10.1, retentionRate: 52,
    peakHours: [19, 20, 21], peakDays: [4, 5], longFormFreq: 2, shortsFreq: 4,
    audienceGeo: { FR: 55, BE: 15, CH: 10, MA: 10, other: 10 },
  },
  {
    name: 'ComedyKing', avatar: '😂', niche: 'Humour', color: '#FFA502',
    subscribers: 6200000, avgViews: 1800000, cpm: 7.8, ctr: 13.4, retentionRate: 45,
    peakHours: [20, 21, 22], peakDays: [5, 6], longFormFreq: 2, shortsFreq: 3,
    audienceGeo: { FR: 65, BE: 15, CH: 8, CA: 7, other: 5 },
  },
];

async function main() {
  console.log('🌱 Seeding CreatorPulse database...\n');

  // ─── Create demo user ──────────────────────────────────────
  const password = await bcrypt.hash('demo2026!', 12);

  const user = await prisma.user.upsert({
    where: { email: 'demo@creatorpulse.io' },
    update: {},
    create: {
      email: 'demo@creatorpulse.io',
      password,
      name: 'Demo Manager',
      role: 'ADMIN',
      network: {
        create: {
          name: 'WebMedia Network',
          slug: 'webmedia-network',
          timezone: 'Europe/Paris',
        },
      },
    },
    include: { network: true },
  });

  console.log(`✓ User: ${user.email}`);
  console.log(`✓ Network: ${user.network!.name}\n`);

  // ─── Create creators ───────────────────────────────────────
  const createdCreators = [];

  for (const seed of CREATORS_SEED) {
    const creator = await prisma.creator.create({
      data: {
        networkId: user.network!.id,
        ...seed,
        audienceAge: { '13-17': 8, '18-24': 32, '25-34': 35, '35-44': 15, '45+': 10 },
      },
    });
    createdCreators.push(creator);
    console.log(`  ✓ Creator: ${creator.avatar} ${creator.name} (${creator.niche})`);
  }

  console.log(`\n✓ ${createdCreators.length} creators created\n`);

  // ─── Generate schedule ─────────────────────────────────────
  let entryCount = 0;
  const baseDate = new Date();

  for (const creator of createdCreators) {
    for (let week = 0; week < 2; week++) {
      // Long-form videos
      const usedDays = new Set<number>();
      for (let v = 0; v < creator.longFormFreq; v++) {
        let day: number;
        do { day = Math.floor(Math.random() * 7); } while (usedDays.has(day));
        usedDays.add(day);

        const pubDate = new Date(baseDate);
        pubDate.setDate(pubDate.getDate() + week * 7 + day);
        const hour = creator.peakHours[Math.floor(Math.random() * creator.peakHours.length)];
        const offsetHour = Math.max(6, Math.min(23, hour + Math.floor(Math.random() * 3) - 1));
        const estViews = Math.round(creator.avgViews * (0.75 + Math.random() * 0.5));

        await prisma.scheduleEntry.create({
          data: {
            networkId: user.network!.id,
            creatorId: creator.id,
            title: `${creator.name} — Vidéo ${week * creator.longFormFreq + v + 1}`,
            type: 'LONG_FORM',
            status: week * 7 + day < 2 ? 'PUBLISHED' : week * 7 + day < 5 ? 'READY' : 'PLANNED',
            publishDate: pubDate,
            publishHour: offsetHour,
            estimatedViews: estViews,
            estimatedRevenue: estViews / 1000 * creator.cpm,
            slotScore: 50 + Math.random() * 40,
          },
        });
        entryCount++;
      }

      // Shorts
      for (let s = 0; s < creator.shortsFreq; s++) {
        const day = Math.floor(Math.random() * 7);
        const pubDate = new Date(baseDate);
        pubDate.setDate(pubDate.getDate() + week * 7 + day);
        const hour = [9, 12, 19, 21][Math.floor(Math.random() * 4)];
        const estViews = Math.round(creator.avgViews * 0.15 * (0.5 + Math.random()));

        await prisma.scheduleEntry.create({
          data: {
            networkId: user.network!.id,
            creatorId: creator.id,
            title: `${creator.name} — Short ${week * creator.shortsFreq + s + 1}`,
            type: 'SHORT',
            status: week * 7 + day < 2 ? 'PUBLISHED' : 'PLANNED',
            publishDate: pubDate,
            publishHour: hour,
            estimatedViews: estViews,
            estimatedRevenue: estViews / 1000 * creator.cpm * 0.3,
            slotScore: 40 + Math.random() * 30,
          },
        });
        entryCount++;
      }
    }

    // Metrics history (last 30 days)
    for (let d = 30; d >= 0; d--) {
      const date = new Date();
      date.setDate(date.getDate() - d);
      const noise = 0.9 + Math.random() * 0.2;
      const growth = 1 + (30 - d) * 0.001;

      await prisma.metricsSnapshot.create({
        data: {
          creatorId: creator.id,
          date,
          subscribers: Math.round(creator.subscribers * growth * noise),
          avgViews: Math.round(creator.avgViews * noise),
          cpm: +(creator.cpm * (0.95 + Math.random() * 0.1)).toFixed(2),
          ctr: +(creator.ctr * noise).toFixed(1),
          retention: +(creator.retentionRate * noise).toFixed(1),
          revenue: Math.round(creator.avgViews / 1000 * creator.cpm * creator.longFormFreq * noise),
        },
      });
    }
  }

  console.log(`✓ ${entryCount} schedule entries created`);
  console.log(`✓ ${createdCreators.length * 31} metrics snapshots created`);

  console.log('\n══════════════════════════════════════════');
  console.log('  🎉 Seed complete!');
  console.log('  Login: demo@creatorpulse.io / demo2026!');
  console.log('══════════════════════════════════════════\n');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

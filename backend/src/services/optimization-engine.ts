// ═══════════════════════════════════════════════════════════════
// OPTIMIZATION ENGINE — Scheduling & Anti-Cannibalization
// ═══════════════════════════════════════════════════════════════

import { PrismaClient, Creator, ScheduleEntry } from '@prisma/client';
import Redis from 'ioredis';

// ─── Types ───────────────────────────────────────────────────
interface SlotScore {
  dayOffset: number;
  dayName: string;
  date: string;
  hour: number;
  score: number;
  factors: ScoreFactor[];
}

interface ScoreFactor {
  name: string;
  impact: number;
  description: string;
}

interface ConflictResult {
  entry1Id: string;
  entry2Id: string;
  creator1Id: string;
  creator2Id: string;
  date: Date;
  hourGap: number;
  overlapScore: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  lostViews: number;
  lostRevenue: number;
}

interface OptimizationResult {
  movedEntries: { entryId: string; oldHour: number; newHour: number; reason: string }[];
  resolvedConflicts: number;
  savedViews: number;
  savedRevenue: number;
}

// ─── Constants ───────────────────────────────────────────────
const CACHE_TTL = 300; // 5 min
const CONFLICT_WINDOW_HOURS = 4;
const OVERLAP_THRESHOLD = 0.18;

const PEAK_WINDOWS = {
  weekday_long: { start: 14, end: 19, bonus: 8 },
  weekday_short: { start: 9, end: 12, bonus: 6 },
  weekend_long: { start: 9, end: 12, bonus: 8 },
  weekend_short: { start: 19, end: 22, bonus: 6 },
};

// ═══════════════════════════════════════════════════════════════
// AUDIENCE OVERLAP CALCULATOR
// ═══════════════════════════════════════════════════════════════

export function computeAudienceOverlap(
  creator1: Creator,
  creator2: Creator
): number {
  if (creator1.id === creator2.id) return 1;

  const geo1 = creator1.audienceGeo as Record<string, number>;
  const geo2 = creator2.audienceGeo as Record<string, number>;

  // Geographic overlap (Jaccard-like)
  const allKeys = new Set([...Object.keys(geo1), ...Object.keys(geo2)]);
  let geoOverlap = 0;
  allKeys.forEach((key) => {
    geoOverlap += Math.min(geo1[key] || 0, geo2[key] || 0);
  });

  // Niche penalty: same niche = higher cannibalization risk
  const nicheFactor = creator1.niche === creator2.niche ? 1.5 : 1.0;

  // Subscriber size similarity (closer sizes = more competition)
  const sizeRatio = Math.min(creator1.subscribers, creator2.subscribers) /
    Math.max(creator1.subscribers, creator2.subscribers, 1);
  const sizeFactor = 0.7 + sizeRatio * 0.3;

  const rawOverlap = (geoOverlap / 100) * nicheFactor * sizeFactor;
  return Math.min(1, Math.max(0, rawOverlap));
}

// ═══════════════════════════════════════════════════════════════
// SLOT SCORING ENGINE
// ═══════════════════════════════════════════════════════════════

export function computeSlotScore(
  creator: Creator,
  dayOfWeek: number,        // 0=Mon, 6=Sun
  hour: number,             // 0-23
  allCreators: Creator[],
  schedule: ScheduleEntry[],
  boostedCreatorId?: string | null,
  targetDate?: string
): SlotScore {
  let score = 50;
  const factors: ScoreFactor[] = [];

  // ── Factor 1: Peak Hour Match ──
  const peakHours = creator.peakHours || [];
  if (peakHours.includes(hour)) {
    score += 20;
    factors.push({ name: 'peak_hour', impact: 20, description: 'Créneau dans la fenêtre peak du créateur' });
  } else if (peakHours.some((h) => Math.abs(h - hour) === 1)) {
    score += 10;
    factors.push({ name: 'near_peak', impact: 10, description: 'À 1h du pic d\'audience' });
  }

  // ── Factor 2: Peak Day Match ──
  const peakDays = creator.peakDays || [];
  if (peakDays.includes(dayOfWeek)) {
    score += 15;
    factors.push({ name: 'peak_day', impact: 15, description: 'Jour de pic du créateur' });
  }

  // ── Factor 3: Algorithm Indexing Window ──
  // YouTube needs 2-3h to process before peak traffic
  const peakCenter = peakHours[Math.floor(peakHours.length / 2)] || 17;
  if (hour >= peakCenter - 3 && hour <= peakCenter - 1) {
    score += 12;
    factors.push({ name: 'indexing_window', impact: 12, description: 'Fenêtre d\'indexation YouTube (2-3h avant pic)' });
  }

  // ── Factor 4: General Time-of-Day ──
  const isWeekend = dayOfWeek >= 5;
  if (!isWeekend && hour >= 14 && hour <= 19) {
    score += 8;
    factors.push({ name: 'weekday_prime', impact: 8, description: 'Prime time semaine (14-19h)' });
  }
  if (isWeekend && hour >= 9 && hour <= 12) {
    score += 8;
    factors.push({ name: 'weekend_morning', impact: 8, description: 'Matinée weekend (9-12h)' });
  }

  // ── Factor 5: Cannibalization Penalty ──
  const sameDayEntries = schedule.filter((v) => {
    if (!targetDate) return false;
    const entryDate = v.publishDate instanceof Date
      ? v.publishDate.toISOString().slice(0, 10)
      : String(v.publishDate).slice(0, 10);
    return entryDate === targetDate && v.creatorId !== creator.id;
  });

  let totalCanibPenalty = 0;
  sameDayEntries.forEach((entry) => {
    const hourGap = Math.abs(entry.publishHour - hour);
    if (hourGap < CONFLICT_WINDOW_HOURS) {
      const otherCreator = allCreators.find((c) => c.id === entry.creatorId);
      if (otherCreator) {
        const overlap = computeAudienceOverlap(creator, otherCreator);
        const penalty = overlap * 50 * (1 - hourGap / CONFLICT_WINDOW_HOURS);
        totalCanibPenalty += penalty;
      }
    }
  });

  if (totalCanibPenalty > 0) {
    score -= totalCanibPenalty;
    factors.push({
      name: 'cannibalization',
      impact: -Math.round(totalCanibPenalty),
      description: `Cannibalisation avec ${sameDayEntries.length} vidéo(s) proche(s)`,
    });
  }

  // ── Factor 6: Boost Mode ──
  if (boostedCreatorId && boostedCreatorId !== creator.id) {
    const boostedCreator = allCreators.find((c) => c.id === boostedCreatorId);
    if (boostedCreator) {
      const boostedEntries = schedule.filter((v) => {
        if (!targetDate) return false;
        const entryDate = v.publishDate instanceof Date
          ? v.publishDate.toISOString().slice(0, 10)
          : String(v.publishDate).slice(0, 10);
        return entryDate === targetDate && v.creatorId === boostedCreatorId;
      });

      boostedEntries.forEach((bv) => {
        if (Math.abs(bv.publishHour - hour) < 5) {
          const overlap = computeAudienceOverlap(creator, boostedCreator);
          const penalty = overlap * 80;
          score -= penalty;
          factors.push({
            name: 'boost_penalty',
            impact: -Math.round(penalty),
            description: `Zone protégée pour ${boostedCreator.name}`,
          });
        }
      });
    }
  }

  const dayNames = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

  return {
    dayOffset: dayOfWeek,
    dayName: dayNames[dayOfWeek],
    date: targetDate || '',
    hour,
    score: Math.max(0, Math.min(100, Math.round(score))),
    factors,
  };
}

// ═══════════════════════════════════════════════════════════════
// CONFLICT DETECTOR
// ═══════════════════════════════════════════════════════════════

export function detectConflicts(
  schedule: ScheduleEntry[],
  creators: Creator[]
): ConflictResult[] {
  const conflicts: ConflictResult[] = [];
  const byDate: Record<string, ScheduleEntry[]> = {};

  schedule.forEach((entry) => {
    const dateStr = entry.publishDate instanceof Date
      ? entry.publishDate.toISOString().slice(0, 10)
      : String(entry.publishDate).slice(0, 10);
    if (!byDate[dateStr]) byDate[dateStr] = [];
    byDate[dateStr].push(entry);
  });

  Object.entries(byDate).forEach(([date, entries]) => {
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i], b = entries[j];
        if (a.creatorId === b.creatorId) continue;

        const hourGap = Math.abs(a.publishHour - b.publishHour);
        if (hourGap >= CONFLICT_WINDOW_HOURS) continue;

        const c1 = creators.find((c) => c.id === a.creatorId);
        const c2 = creators.find((c) => c.id === b.creatorId);
        if (!c1 || !c2) continue;

        const overlap = computeAudienceOverlap(c1, c2);
        if (overlap < OVERLAP_THRESHOLD) continue;

        const avgViews = (c1.avgViews + c2.avgViews) / 2;
        const avgCpm = (c1.cpm + c2.cpm) / 2;
        const lostViews = Math.round(avgViews * overlap * 0.3);
        const lostRevenue = Math.round(lostViews / 1000 * avgCpm);

        let severity: ConflictResult['severity'] = 'LOW';
        if (overlap > 0.5) severity = 'CRITICAL';
        else if (overlap > 0.35) severity = 'HIGH';
        else if (overlap > 0.25) severity = 'MEDIUM';

        conflicts.push({
          entry1Id: a.id,
          entry2Id: b.id,
          creator1Id: a.creatorId,
          creator2Id: b.creatorId,
          date: new Date(date),
          hourGap,
          overlapScore: overlap,
          severity,
          lostViews,
          lostRevenue,
        });
      }
    }
  });

  return conflicts.sort((a, b) => b.overlapScore - a.overlapScore);
}

// ═══════════════════════════════════════════════════════════════
// AUTO-OPTIMIZER
// ═══════════════════════════════════════════════════════════════

export function autoOptimize(
  schedule: ScheduleEntry[],
  creators: Creator[],
  boostedCreatorId?: string | null
): OptimizationResult {
  const result: OptimizationResult = {
    movedEntries: [],
    resolvedConflicts: 0,
    savedViews: 0,
    savedRevenue: 0,
  };

  const mutableSchedule = schedule.map((s) => ({ ...s }));
  const conflicts = detectConflicts(mutableSchedule, creators);

  conflicts.forEach((conflict) => {
    // Move the lower-priority video (smaller channel, or non-boosted)
    const moveEntryId = boostedCreatorId === conflict.creator1Id
      ? conflict.entry2Id
      : boostedCreatorId === conflict.creator2Id
        ? conflict.entry1Id
        : (creators.find((c) => c.id === conflict.creator1Id)?.subscribers || 0) >=
          (creators.find((c) => c.id === conflict.creator2Id)?.subscribers || 0)
          ? conflict.entry2Id
          : conflict.entry1Id;

    const entry = mutableSchedule.find((s) => s.id === moveEntryId);
    if (!entry) return;

    const creator = creators.find((c) => c.id === entry.creatorId);
    if (!creator) return;

    const oldHour = entry.publishHour;

    // Find best alternative hour
    let bestHour = entry.publishHour;
    let bestScore = -1;

    const dateStr = entry.publishDate instanceof Date
      ? entry.publishDate.toISOString().slice(0, 10)
      : String(entry.publishDate).slice(0, 10);
    const dayOfWeek = new Date(dateStr).getDay();
    const adjustedDay = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    for (let h = 6; h <= 23; h++) {
      if (Math.abs(h - oldHour) < 2) continue; // Must actually move
      const slotResult = computeSlotScore(creator, adjustedDay, h, creators, mutableSchedule, boostedCreatorId, dateStr);
      if (slotResult.score > bestScore) {
        bestScore = slotResult.score;
        bestHour = h;
      }
    }

    if (bestHour !== oldHour) {
      entry.publishHour = bestHour;
      result.movedEntries.push({
        entryId: entry.id,
        oldHour,
        newHour: bestHour,
        reason: `Overlap ${Math.round(conflict.overlapScore * 100)}% avec ${conflict.creator1Id === entry.creatorId ? conflict.creator2Id : conflict.creator1Id}`,
      });
      result.resolvedConflicts++;
      result.savedViews += conflict.lostViews;
      result.savedRevenue += conflict.lostRevenue;
    }
  });

  return result;
}

// ═══════════════════════════════════════════════════════════════
// OPTIMAL SLOTS FINDER
// ═══════════════════════════════════════════════════════════════

export function findOptimalSlots(
  creator: Creator,
  allCreators: Creator[],
  schedule: ScheduleEntry[],
  boostedCreatorId: string | null,
  daysAhead: number = 14,
  topN: number = 10
): SlotScore[] {
  const slots: SlotScore[] = [];
  const baseDate = new Date();

  for (let d = 0; d < daysAhead; d++) {
    const targetDate = new Date(baseDate);
    targetDate.setDate(targetDate.getDate() + d);
    const dateStr = targetDate.toISOString().slice(0, 10);
    const dayOfWeek = targetDate.getDay();
    const adjustedDay = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

    for (let h = 6; h <= 23; h++) {
      const result = computeSlotScore(
        creator, adjustedDay, h, allCreators, schedule, boostedCreatorId, dateStr
      );
      slots.push(result);
    }
  }

  return slots.sort((a, b) => b.score - a.score).slice(0, topN);
}

// ═══════════════════════════════════════════════════════════════
// REVENUE FORECASTER
// ═══════════════════════════════════════════════════════════════

export function forecastRevenue(
  creator: Creator,
  weeks: number = 8
): { week: string; longForm: number; shorts: number; total: number }[] {
  const baseLong = (creator.avgViews / 1000) * creator.cpm * creator.longFormFreq;
  const baseShort = (creator.avgViews * 0.15 / 1000) * (creator.cpm * 0.3) * creator.shortsFreq;

  return Array.from({ length: weeks }, (_, w) => {
    // Simple growth model with seasonal variance
    const growthFactor = 1 + (w * 0.01);
    const seasonal = 1 + Math.sin((w / weeks) * Math.PI * 2) * 0.05;
    const noise = 0.95 + Math.random() * 0.1;

    const longForm = Math.round(baseLong * growthFactor * seasonal * noise);
    const shorts = Math.round(baseShort * growthFactor * noise);

    return {
      week: `S${w + 1}`,
      longForm,
      shorts,
      total: longForm + shorts,
    };
  });
}

// ═══════════════════════════════════════════════════════════════
// CACHED ENGINE (Redis)
// ═══════════════════════════════════════════════════════════════

export class CachedOptimizationEngine {
  constructor(
    private prisma: PrismaClient,
    private redis: Redis
  ) {}

  async getOverlapMatrix(networkId: string): Promise<Record<string, number>> {
    const cacheKey = `overlap:${networkId}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const creators = await this.prisma.creator.findMany({
      where: { networkId, isActive: true },
    });

    const matrix: Record<string, number> = {};
    for (let i = 0; i < creators.length; i++) {
      for (let j = i + 1; j < creators.length; j++) {
        const key = `${creators[i].id}:${creators[j].id}`;
        matrix[key] = computeAudienceOverlap(creators[i], creators[j]);
      }
    }

    await this.redis.setex(cacheKey, CACHE_TTL, JSON.stringify(matrix));
    return matrix;
  }

  async getOptimalSlots(
    networkId: string,
    creatorId: string,
    boostedId: string | null
  ): Promise<SlotScore[]> {
    const cacheKey = `slots:${networkId}:${creatorId}:${boostedId || 'none'}`;
    const cached = await this.redis.get(cacheKey);
    if (cached) return JSON.parse(cached);

    const [creator, allCreators, schedule] = await Promise.all([
      this.prisma.creator.findUnique({ where: { id: creatorId } }),
      this.prisma.creator.findMany({ where: { networkId, isActive: true } }),
      this.prisma.scheduleEntry.findMany({
        where: {
          networkId,
          publishDate: { gte: new Date() },
          status: { not: 'PUBLISHED' },
        },
      }),
    ]);

    if (!creator) return [];

    const slots = findOptimalSlots(creator, allCreators, schedule, boostedId);
    await this.redis.setex(cacheKey, CACHE_TTL, JSON.stringify(slots));
    return slots;
  }

  async invalidateNetwork(networkId: string) {
    const keys = await this.redis.keys(`*:${networkId}:*`);
    if (keys.length > 0) await this.redis.del(...keys);
    const overlapKey = `overlap:${networkId}`;
    await this.redis.del(overlapKey);
  }
}

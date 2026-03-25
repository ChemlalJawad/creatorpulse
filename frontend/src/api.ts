// ═══════════════════════════════════════════════════════════════
// API CLIENT — Typed HTTP layer for CreatorPulse backend
// ═══════════════════════════════════════════════════════════════

const API_BASE = import.meta.env.VITE_API_URL || '/api';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem('cp_token');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, err.error || 'Unknown error');
  }

  return res.json();
}

// ─── Types ───────────────────────────────────────────────────
export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'MANAGER' | 'VIEWER';
}

export interface Network {
  id: string;
  name: string;
  slug: string;
  timezone: string;
}

export interface Creator {
  id: string;
  networkId: string;
  name: string;
  channelId?: string;
  channelUrl?: string;
  avatar: string;
  niche: string;
  color: string;
  subscribers: number;
  avgViews: number;
  cpm: number;
  ctr: number;
  retentionRate: number;
  peakHours: number[];
  peakDays: number[];
  longFormFreq: number;
  shortsFreq: number;
  audienceGeo: Record<string, number>;
  audienceAge: Record<string, number>;
  isBoosted: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleEntry {
  id: string;
  networkId: string;
  creatorId: string;
  title: string;
  type: 'LONG_FORM' | 'SHORT' | 'LIVE' | 'PREMIERE';
  status: 'IDEA' | 'PLANNED' | 'IN_PRODUCTION' | 'READY' | 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED';
  publishDate: string;
  publishHour: number;
  estimatedViews: number;
  estimatedRevenue: number;
  actualViews?: number;
  actualRevenue?: number;
  slotScore: number;
  wasAutoOptimized: boolean;
  originalHour?: number;
  creator?: Pick<Creator, 'id' | 'name' | 'avatar' | 'color' | 'niche'>;
}

export interface Conflict {
  entry1Id: string;
  entry2Id: string;
  creator1Id: string;
  creator2Id: string;
  date: string;
  hourGap: number;
  overlapScore: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  lostViews: number;
  lostRevenue: number;
  creator1?: Creator;
  creator2?: Creator;
}

export interface SlotScore {
  dayOffset: number;
  dayName: string;
  date: string;
  hour: number;
  score: number;
  factors: { name: string; impact: number; description: string }[];
}

export interface NetworkStats {
  creators: number;
  totalSubs: number;
  weeklyViews: number;
  weeklyRevenue: number;
  avgCTR: number;
  avgRetention: number;
  lostViews: number;
  lostRevenue: number;
  conflicts: number;
  healthScore: number;
  upcomingVideos: number;
}

export interface ForecastPoint {
  week: string;
  longForm: number;
  shorts: number;
  total: number;
}

export interface OptimizationResult {
  movedEntries: { entryId: string; oldHour: number; newHour: number; reason: string }[];
  resolvedConflicts: number;
  savedViews: number;
  savedRevenue: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  avatar: string;
  niche: string;
  color: string;
  subscribers: number;
  avgViews: number;
  cpm: number;
  ctr: number;
  retention: number;
  revPerVideo: number;
  weeklyRevenue: number;
  score: number;
}

// ─── AUTH ────────────────────────────────────────────────────
export const auth = {
  register: (data: { email: string; password: string; name: string; networkName: string }) =>
    request<{ user: User; network: Network; token: string }>('POST', '/auth/register', data),

  login: (data: { email: string; password: string }) =>
    request<{ user: User; network: Network; token: string }>('POST', '/auth/login', data),

  me: () => request<User & { network: Network }>('GET', '/auth/me'),
};

// ─── CREATORS ────────────────────────────────────────────────
export const creators = {
  list: () => request<Creator[]>('GET', '/creators'),

  get: (id: string) =>
    request<Creator & { metricsHistory: any[]; videos: ScheduleEntry[] }>('GET', `/creators/${id}`),

  create: (data: Partial<Creator>) => request<Creator>('POST', '/creators', data),

  update: (id: string, data: Partial<Creator>) => request<Creator>('PATCH', `/creators/${id}`, data),

  toggleBoost: (id: string) => request<Creator>('POST', `/creators/${id}/boost`),

  delete: (id: string) => request<Creator>('DELETE', `/creators/${id}`),
};

// ─── SCHEDULE ────────────────────────────────────────────────
export const schedule = {
  list: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    return request<ScheduleEntry[]>('GET', `/schedule${qs ? '?' + qs : ''}`);
  },

  create: (data: {
    creatorId: string;
    title: string;
    type?: string;
    publishDate: string;
    publishHour: number;
    estimatedViews?: number;
  }) => request<ScheduleEntry>('POST', '/schedule', data),

  update: (id: string, data: Partial<ScheduleEntry>) =>
    request<ScheduleEntry>('PATCH', `/schedule/${id}`, data),

  move: (id: string, hour: number, date?: string) =>
    request<ScheduleEntry>('POST', `/schedule/${id}/move`, { hour, date }),

  delete: (id: string) => request<void>('DELETE', `/schedule/${id}`),
};

// ─── OPTIMIZATION ────────────────────────────────────────────
export const optimize = {
  slots: (creatorId: string) => request<SlotScore[]>('GET', `/optimize/slots/${creatorId}`),

  overlap: () => request<Record<string, number>>('GET', '/optimize/overlap'),

  auto: () => request<OptimizationResult>('POST', '/optimize/auto'),
};

// ─── CONFLICTS ───────────────────────────────────────────────
export const conflicts = {
  list: () => request<Conflict[]>('GET', '/conflicts'),

  resolve: (conflictId: string, entryId: string, newHour: number) =>
    request<{ resolved: boolean }>('POST', `/conflicts/${conflictId}/resolve`, { entryId, newHour }),
};

// ─── ANALYTICS ───────────────────────────────────────────────
export const analytics = {
  overview: () => request<NetworkStats>('GET', '/analytics/overview'),

  forecast: (creatorId: string, weeks?: number) =>
    request<ForecastPoint[]>('GET', `/analytics/forecast/${creatorId}${weeks ? '?weeks=' + weeks : ''}`),

  leaderboard: () => request<LeaderboardEntry[]>('GET', '/analytics/leaderboard'),
};

// ─── Health ──────────────────────────────────────────────────
export const health = () =>
  fetch(`${API_BASE.replace('/api', '')}/health`).then((r) => r.json());

export default { auth, creators, schedule, optimize, conflicts, analytics, health };

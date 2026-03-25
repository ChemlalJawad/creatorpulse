// ═══════════════════════════════════════════════════════════════
// ZUSTAND STORE — Global state management
// ═══════════════════════════════════════════════════════════════

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User, Network, Creator, ScheduleEntry, Conflict, NetworkStats } from './api';

// ─── Auth Store ──────────────────────────────────────────────
interface AuthState {
  user: User | null;
  network: Network | null;
  token: string | null;
  isAuthenticated: boolean;

  login: (user: User, network: Network, token: string) => void;
  logout: () => void;
  setUser: (user: User) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      network: null,
      token: null,
      isAuthenticated: false,

      login: (user, network, token) => {
        localStorage.setItem('cp_token', token);
        set({ user, network, token, isAuthenticated: true });
      },

      logout: () => {
        localStorage.removeItem('cp_token');
        set({ user: null, network: null, token: null, isAuthenticated: false });
      },

      setUser: (user) => set({ user }),
    }),
    { name: 'cp-auth' }
  )
);

// ─── App Store ───────────────────────────────────────────────
interface AppState {
  // Navigation
  activeTab: string;
  setActiveTab: (tab: string) => void;

  // Creators
  creators: Creator[];
  setCreators: (creators: Creator[]) => void;
  selectedCreatorId: string | null;
  selectCreator: (id: string | null) => void;
  boostedCreatorId: string | null;
  setBoostedCreator: (id: string | null) => void;

  // Schedule
  schedule: ScheduleEntry[];
  setSchedule: (entries: ScheduleEntry[]) => void;
  weekOffset: number;
  setWeekOffset: (offset: number) => void;

  // Conflicts
  conflicts: Conflict[];
  setConflicts: (conflicts: Conflict[]) => void;

  // Stats
  stats: NetworkStats | null;
  setStats: (stats: NetworkStats) => void;

  // UI
  isMobileMenuOpen: boolean;
  toggleMobileMenu: () => void;
  notifications: Notification[];
  addNotification: (msg: string, color?: string) => void;
  removeNotification: (id: string) => void;

  // Optimization target
  optimizeTargetId: string | null;
  setOptimizeTarget: (id: string | null) => void;
}

interface Notification {
  id: string;
  msg: string;
  color: string;
  ts: number;
}

export const useAppStore = create<AppState>((set, get) => ({
  // Navigation
  activeTab: 'home',
  setActiveTab: (tab) => set({ activeTab: tab, selectedCreatorId: null }),

  // Creators
  creators: [],
  setCreators: (creators) => set({ creators }),
  selectedCreatorId: null,
  selectCreator: (id) => set({ selectedCreatorId: id }),
  boostedCreatorId: null,
  setBoostedCreator: (id) => set({ boostedCreatorId: id }),

  // Schedule
  schedule: [],
  setSchedule: (entries) => set({ schedule: entries }),
  weekOffset: 0,
  setWeekOffset: (offset) => set({ weekOffset: offset }),

  // Conflicts
  conflicts: [],
  setConflicts: (conflicts) => set({ conflicts }),

  // Stats
  stats: null,
  setStats: (stats) => set({ stats }),

  // UI
  isMobileMenuOpen: false,
  toggleMobileMenu: () => set((s) => ({ isMobileMenuOpen: !s.isMobileMenuOpen })),
  notifications: [],
  addNotification: (msg, color = '#00E5CC') => {
    const id = Math.random().toString(36).slice(2, 8);
    set((s) => ({
      notifications: [...s.notifications, { id, msg, color, ts: Date.now() }],
    }));
    // Auto-remove after 4s
    setTimeout(() => {
      set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) }));
    }, 4000);
  },
  removeNotification: (id) =>
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

  // Optimization
  optimizeTargetId: null,
  setOptimizeTarget: (id) => set({ optimizeTargetId: id }),
}));

// ─── Selectors (derived state) ───────────────────────────────
export const useBoostedCreator = () => {
  const { creators, boostedCreatorId } = useAppStore();
  return creators.find((c) => c.id === boostedCreatorId) || null;
};

export const useSelectedCreator = () => {
  const { creators, selectedCreatorId } = useAppStore();
  return creators.find((c) => c.id === selectedCreatorId) || null;
};

export const useCreatorById = (id: string | null) => {
  const { creators } = useAppStore();
  return id ? creators.find((c) => c.id === id) || null : null;
};

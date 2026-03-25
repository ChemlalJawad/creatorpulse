// ═══════════════════════════════════════════════════════════════
// HOOKS — Data fetching & business logic
// ═══════════════════════════════════════════════════════════════

import { useEffect, useCallback, useRef } from 'react';
import { useAppStore, useAuthStore } from './store';
import api from './api';
import type { Creator, ScheduleEntry } from './api';

// ─── Responsive breakpoint hook ──────────────────────────────
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = React.useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches
  );

  React.useEffect(() => {
    const mq = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
    mq.addEventListener('change', handler);
    setMatches(mq.matches);
    return () => mq.removeEventListener('change', handler);
  }, [query]);

  return matches;
}

import React from 'react';

export const useIsMobile = () => useMediaQuery('(max-width: 768px)');
export const useIsTablet = () => useMediaQuery('(max-width: 1024px)');

// ─── Auto-refresh data ───────────────────────────────────────
export function useDataLoader() {
  const { isAuthenticated } = useAuthStore();
  const { setCreators, setSchedule, setConflicts, setStats, setBoostedCreator } = useAppStore();
  const intervalRef = useRef<ReturnType<typeof setInterval>>();

  const loadAll = useCallback(async () => {
    if (!isAuthenticated) return;

    try {
      const [creatorsData, scheduleData, conflictsData, statsData] = await Promise.allSettled([
        api.creators.list(),
        api.schedule.list(),
        api.conflicts.list(),
        api.analytics.overview(),
      ]);

      if (creatorsData.status === 'fulfilled') {
        setCreators(creatorsData.value);
        const boosted = creatorsData.value.find((c: Creator) => c.isBoosted);
        if (boosted) setBoostedCreator(boosted.id);
      }
      if (scheduleData.status === 'fulfilled') setSchedule(scheduleData.value);
      if (conflictsData.status === 'fulfilled') setConflicts(conflictsData.value);
      if (statsData.status === 'fulfilled') setStats(statsData.value);
    } catch (err) {
      console.error('Data load error:', err);
    }
  }, [isAuthenticated, setCreators, setSchedule, setConflicts, setStats, setBoostedCreator]);

  useEffect(() => {
    loadAll();
    // Refresh every 30s
    intervalRef.current = setInterval(loadAll, 30000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [loadAll]);

  return { refresh: loadAll };
}

// ─── Creator actions ─────────────────────────────────────────
export function useCreatorActions() {
  const { addNotification, setBoostedCreator, boostedCreatorId } = useAppStore();
  const { refresh } = useDataLoader();

  const toggleBoost = useCallback(async (creatorId: string) => {
    try {
      const updated = await api.creators.toggleBoost(creatorId);
      setBoostedCreator(updated.isBoosted ? updated.id : null);
      addNotification(
        updated.isBoosted ? `Boost activé: ${updated.name}` : 'Boost désactivé',
        updated.isBoosted ? updated.color : '#00E5CC'
      );
      await refresh();
    } catch (err) {
      addNotification('Erreur lors du boost', '#FF4757');
    }
  }, [setBoostedCreator, addNotification, refresh]);

  const createCreator = useCallback(async (data: Partial<Creator>) => {
    try {
      const created = await api.creators.create(data);
      addNotification(`${created.name} ajouté au réseau`, created.color);
      await refresh();
      return created;
    } catch (err) {
      addNotification('Erreur lors de la création', '#FF4757');
      throw err;
    }
  }, [addNotification, refresh]);

  const updateCreator = useCallback(async (id: string, data: Partial<Creator>) => {
    try {
      const updated = await api.creators.update(id, data);
      addNotification(`${updated.name} mis à jour`, updated.color);
      await refresh();
      return updated;
    } catch (err) {
      addNotification('Erreur lors de la mise à jour', '#FF4757');
      throw err;
    }
  }, [addNotification, refresh]);

  return { toggleBoost, createCreator, updateCreator };
}

// ─── Schedule actions ────────────────────────────────────────
export function useScheduleActions() {
  const { addNotification } = useAppStore();
  const { refresh } = useDataLoader();

  const createEntry = useCallback(async (data: Parameters<typeof api.schedule.create>[0]) => {
    try {
      const entry = await api.schedule.create(data);
      addNotification('Vidéo planifiée', '#00E5CC');
      await refresh();
      return entry;
    } catch (err) {
      addNotification('Erreur de planification', '#FF4757');
      throw err;
    }
  }, [addNotification, refresh]);

  const moveEntry = useCallback(async (id: string, hour: number, date?: string) => {
    try {
      await api.schedule.move(id, hour, date);
      addNotification('Vidéo déplacée', '#00E5CC');
      await refresh();
    } catch (err) {
      addNotification('Erreur de déplacement', '#FF4757');
    }
  }, [addNotification, refresh]);

  const deleteEntry = useCallback(async (id: string) => {
    try {
      await api.schedule.delete(id);
      addNotification('Vidéo supprimée', '#F5A623');
      await refresh();
    } catch (err) {
      addNotification('Erreur de suppression', '#FF4757');
    }
  }, [addNotification, refresh]);

  return { createEntry, moveEntry, deleteEntry };
}

// ─── Optimization actions ────────────────────────────────────
export function useOptimizationActions() {
  const { addNotification } = useAppStore();
  const { refresh } = useDataLoader();

  const autoOptimize = useCallback(async () => {
    try {
      const result = await api.optimize.auto();
      addNotification(
        `${result.resolvedConflicts} conflit(s) résolu(s) · +${formatNum(result.savedViews)} vues sauvées`,
        '#00E5CC'
      );
      await refresh();
      return result;
    } catch (err) {
      addNotification('Erreur d\'optimisation', '#FF4757');
      throw err;
    }
  }, [addNotification, refresh]);

  const resolveConflict = useCallback(async (conflictId: string, entryId: string, newHour: number) => {
    try {
      await api.conflicts.resolve(conflictId, entryId, newHour);
      addNotification('Conflit résolu', '#00E5CC');
      await refresh();
    } catch (err) {
      addNotification('Erreur de résolution', '#FF4757');
    }
  }, [addNotification, refresh]);

  return { autoOptimize, resolveConflict };
}

// ─── Utils ───────────────────────────────────────────────────
function formatNum(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K';
  return String(n);
}

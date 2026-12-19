// The order (and visibility) of the cards on the Today page. Saved per device, per person.
import { useCallback, useState } from 'react';

export const TODAY_SECTIONS = [
  { key: 'stats', label: 'Expiring / low / chores counts' },
  { key: 'quickadd', label: 'Quick add' },
  { key: 'me', label: 'Habits, check-in and level (one line)' },
  { key: 'food', label: 'Food today' },
  { key: 'skincare', label: 'Skincare and journal (side by side)' },
  { key: 'workout', label: 'Workout' },
  { key: 'water', label: 'Calories and water (side by side)' },
  { key: 'low', label: 'Running low' },
  { key: 'expiring', label: 'Use soon' },
  { key: 'chores', label: 'Chores today' },
  { key: 'groceries', label: 'Groceries this month' },
] as const;

export type TodayKey = (typeof TODAY_SECTIONS)[number]['key'];
export interface TodayLayout {
  order: TodayKey[];
  hidden: TodayKey[];
}

const ALL = TODAY_SECTIONS.map((s) => s.key) as TodayKey[];

/** Clean a saved layout: drop unknown keys, add any new sections at the end in their default spot. */
export function normalizeLayout(saved: unknown): TodayLayout {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof TodayLayout, unknown>>;
  const isKey = (k: unknown): k is TodayKey => typeof k === 'string' && (ALL as string[]).includes(k);
  const raw = Array.isArray(s.order) ? [...(s.order as unknown[])] : [];
  // Check-in, Level and Habits moved to the Me tab; Today shows one summary line where the first of them was.
  const OLD_ME = ['checkin', 'game', 'habits'];
  const firstOld = raw.findIndex((k) => typeof k === 'string' && OLD_ME.includes(k));
  if (firstOld >= 0 && !raw.includes('me')) raw.splice(firstOld, 0, 'me');
  const order = [...new Set(raw.filter(isKey))];
  for (const k of ALL) if (!order.includes(k)) order.push(k);
  const rawHidden = Array.isArray(s.hidden) ? [...(s.hidden as unknown[])] : [];
  if (OLD_ME.every((k) => rawHidden.includes(k)) && !rawHidden.includes('me')) rawHidden.push('me');
  const hidden = [...new Set(rawHidden.filter(isKey))];
  return { order, hidden };
}

/** Move one key up (-1) or down (+1). */
export function moveKey(order: TodayKey[], key: TodayKey, dir: -1 | 1): TodayKey[] {
  const i = order.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

const storeKey = (memberId: string) => `rumah.today.${memberId || 'default'}`;

function read(memberId: string) {
  try {
    return normalizeLayout(JSON.parse(localStorage.getItem(storeKey(memberId)) || 'null'));
  } catch {
    return normalizeLayout(null);
  }
}

export function useTodayLayout(memberId: string) {
  const [layout, setLayout] = useState<TodayLayout>(() => read(memberId));
  const [loadedFor, setLoadedFor] = useState(memberId);
  if (loadedFor !== memberId) {
    // Switched person on a shared phone: load their layout.
    setLoadedFor(memberId);
    setLayout(read(memberId));
  }
  const save = useCallback(
    (change: (l: TodayLayout) => TodayLayout) => {
      // Always build on the latest saved layout, so quick taps don't undo each other.
      const next = change(read(memberId));
      setLayout(next);
      try {
        localStorage.setItem(storeKey(memberId), JSON.stringify(next));
      } catch {
        /* private mode */
      }
    },
    [memberId],
  );
  return [layout, save] as const;
}

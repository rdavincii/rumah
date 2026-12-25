// The order (and visibility) of what is on the Today page. Saved per device, per person.
import { useCallback, useState } from 'react';

export const TODAY_SECTIONS = [
  { key: 'day', label: 'Your day' },
  { key: 'todo', label: 'To-dos' },
  { key: 'shelf', label: 'Stock' },
  { key: 'groceries', label: 'Shopping list and groceries' },
] as const;

/** What is on the "Your day" board. */
export const TRACKERS = [
  { key: 'food', label: 'Food' },
  { key: 'water', label: 'Water' },
  { key: 'habits', label: 'Habits' },
  { key: 'skincare', label: 'Skincare' },
  { key: 'journal', label: 'Journal' },
  { key: 'workout', label: 'Workout' },
] as const;

export type TodayKey = (typeof TODAY_SECTIONS)[number]['key'];
export type TrackerKey = (typeof TRACKERS)[number]['key'];
export interface TodayLayout {
  order: TodayKey[];
  hidden: TodayKey[];
  trackers: TrackerKey[];
  /** Trackers that are hidden. */
  off: TrackerKey[];
}

const ALL = TODAY_SECTIONS.map((s) => s.key) as TodayKey[];
const ALL_TRACKERS = TRACKERS.map((s) => s.key) as TrackerKey[];

/** Where the cards of the older Today page live now. The counts and the quick-add box became part of other things. */
const MOVED: Record<string, TodayKey> = {
  me: 'day', food: 'day', skincare: 'day', workout: 'day', water: 'day', checkin: 'day', game: 'day', habits: 'day',
  low: 'shelf', expiring: 'shelf', chores: 'todo', groceries: 'groceries',
};
const TRACKER_OF: Record<string, TrackerKey[]> = {
  me: ['habits'], habits: ['habits'], food: ['food'], water: ['water'], skincare: ['skincare', 'journal'], workout: ['workout'],
};

const pick = <K extends string>(raw: unknown[], all: readonly K[]) => [...new Set(raw.filter((k): k is K => (all as readonly unknown[]).includes(k)))];
const complete = <K extends string>(order: K[], all: readonly K[]) => [...order, ...all.filter((k) => !order.includes(k))];

/** Clean a saved layout: drop unknown keys, add new ones at the end, and carry over a layout from the older page. */
export function normalizeLayout(saved: unknown): TodayLayout {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof TodayLayout, unknown>>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  if (Array.isArray(s.trackers)) {
    return {
      order: complete(pick(list(s.order), ALL), ALL),
      hidden: pick(list(s.hidden), ALL),
      trackers: complete(pick(list(s.trackers), ALL_TRACKERS), ALL_TRACKERS),
      off: pick(list(s.off), ALL_TRACKERS),
    };
  }
  const order = list(s.order).filter((k): k is string => typeof k === 'string');
  const gone = new Set(list(s.hidden));
  const off = pick(order.concat([...gone] as string[]).flatMap((k) => (gone.has(k) ? TRACKER_OF[k] ?? [] : [])), ALL_TRACKERS);
  const hiddenIf: [TodayKey, boolean][] = [
    ['day', off.length === ALL_TRACKERS.length],
    ['todo', gone.has('chores')],
    ['shelf', gone.has('low') && gone.has('expiring')],
    ['groceries', gone.has('groceries')],
  ];
  return {
    order: complete(pick(order.map((k) => MOVED[k]), ALL), ALL),
    hidden: hiddenIf.filter(([, h]) => h).map(([k]) => k),
    trackers: complete(pick(order.flatMap((k) => TRACKER_OF[k] ?? []), ALL_TRACKERS), ALL_TRACKERS),
    off,
  };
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

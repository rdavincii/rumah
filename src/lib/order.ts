/**
 * User-chosen order for menus, page sections and lists.
 *
 * Where orders are saved (decided per list):
 * - Habits already have a synced `sort_order` column, so dragging habits writes that
 *   (see `reorderHabits` in lib/me/actions) and the order follows the person to every device.
 * - Workout routine days and exercises live inside the routine's synced `days` JSON, so their
 *   order is saved with the routine.
 * - Everything else (tab bar, page sections, shopping list, chores, personal to-dos, routines list,
 *   skincare products, inventory / money categories, shops) has no order column in Google Sheets.
 *   Adding one would need a sheet schema change for every household, so these orders are stored
 *   per device in localStorage as a list of ids (`rumah.order.<list>`). Ids that are not in the
 *   saved list (new items) keep their natural place, and deleted ids are simply ignored.
 */
import { useCallback, useSyncExternalStore } from 'react';

/** Move the element at `from` to index `to` (both clamped). Returns a new array. */
export function moveItem<T>(arr: readonly T[], from: number, to: number): T[] {
  const next = [...arr];
  if (from < 0 || from >= next.length) return next;
  const t = Math.max(0, Math.min(next.length - 1, to));
  const [x] = next.splice(from, 1);
  next.splice(t, 0, x as T);
  return next;
}

/** Move one id up (-1) or down (+1). Returns the same array when it can't move. */
export function moveId<K extends string>(order: readonly K[], id: K, dir: -1 | 1): K[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order as K[];
  return moveItem(order, i, j);
}

/**
 * Sort `items` by a saved id order. Items the saved order knows about fill the slots that known
 * items occupy in the natural list, in saved order; unknown (new) items stay exactly where the
 * natural order put them. So a new chore still shows up in its usual place.
 */
export function applyOrder<T>(items: readonly T[], order: readonly string[] | null | undefined, getId: (t: T) => string): T[] {
  if (!order || order.length === 0 || items.length < 2) return [...items];
  const rank = new Map<string, number>();
  order.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  const known = items.filter((t) => rank.has(getId(t))).sort((a, b) => rank.get(getId(a))! - rank.get(getId(b))!);
  if (known.length === 0) return [...items];
  let k = 0;
  return items.map((t) => (rank.has(getId(t)) ? known[k++]! : t));
}

/**
 * Merge a newly arranged (possibly partial, e.g. filtered or one group) list of ids into the
 * full saved order. The ids in `next` take the slots they held before, in their new sequence;
 * ids not seen before are appended.
 */
export function mergeOrder(saved: readonly string[], next: readonly string[]): string[] {
  const inNext = new Set(next);
  const base = [...new Set([...saved, ...next])];
  let k = 0;
  return base.map((id) => (inNext.has(id) ? next[k++]! : id));
}

/** Drop ids that no longer exist (keeps saved orders from growing forever). */
export function pruneOrder(order: readonly string[], existing: Iterable<string>): string[] {
  const ok = new Set(existing);
  return order.filter((id) => ok.has(id));
}

// ---------------------------------------------------------------------------
// Sections: order + hidden, for "Arrange" sheets on every tab page.
// ---------------------------------------------------------------------------

export interface SectionLayout<K extends string = string> {
  order: K[];
  hidden: K[];
}

/** Clean a saved layout: drop unknown keys, add any new sections at their default spot. */
export function normalizeSections<K extends string>(saved: unknown, all: readonly K[]): SectionLayout<K> {
  const s = (saved && typeof saved === 'object' ? saved : {}) as { order?: unknown; hidden?: unknown };
  const isKey = (k: unknown): k is K => typeof k === 'string' && (all as readonly string[]).includes(k);
  const order = Array.isArray(s.order) ? [...new Set(s.order.filter(isKey))] : [];
  // New sections go right after the section that comes before them by default.
  all.forEach((k, i) => {
    if (order.includes(k)) return;
    const prev = i > 0 ? order.indexOf(all[i - 1]!) : -1;
    order.splice(prev + 1, 0, k);
  });
  const hidden = Array.isArray(s.hidden) ? [...new Set(s.hidden.filter(isKey))] : [];
  return { order, hidden };
}

/** Position of a section for CSS `order`, or null when hidden. */
export function sectionSlot<K extends string>(layout: SectionLayout<K>, key: K): number | null {
  if (layout.hidden.includes(key)) return null;
  const i = layout.order.indexOf(key);
  return i < 0 ? layout.order.length : i;
}

export function toggleHidden<K extends string>(layout: SectionLayout<K>, key: K): SectionLayout<K> {
  return { ...layout, hidden: layout.hidden.includes(key) ? layout.hidden.filter((h) => h !== key) : [...layout.hidden, key] };
}

// ---------------------------------------------------------------------------
// Device storage (localStorage) with same-tab change events, so e.g. the tab bar
// updates the moment its order is changed from Settings.
// ---------------------------------------------------------------------------

const EVENT = 'rumah:order';
const cache = new Map<string, { raw: string | null; value: unknown }>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function readStored<T>(key: string, parse: (v: unknown) => T): T {
  const raw = readRaw(key);
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let v: unknown = null;
  try {
    v = raw ? JSON.parse(raw) : null;
  } catch {
    v = null;
  }
  const value = parse(v);
  cache.set(key, { raw, value });
  return value;
}

export function writeStored(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or full: keep it for this session only */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

export const parseIds = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** A saved id order for one list, per device. `save(ids)` merges a partial list into the saved one. */
export function useListOrder(list: string) {
  const key = `rumah.order.${list}`;
  const order = useSyncExternalStore(subscribe, () => readStored(key, parseIds), () => [] as string[]);
  const save = useCallback(
    (ids: readonly string[], existing?: Iterable<string>) => {
      let next = mergeOrder(readStored(key, parseIds), ids);
      if (existing) next = pruneOrder(next, [...existing, ...ids]);
      writeStored(key, next);
    },
    [key],
  );
  const reset = useCallback(() => writeStored(key, null), [key]);
  return { order, save, reset };
}

/** Order + hidden sections for one page, per device. */
export function useSectionLayout<K extends string>(storageKey: string, all: readonly K[]) {
  const parse = useCallback((v: unknown) => normalizeSections(v, all), [all]);
  const layout = useSyncExternalStore(subscribe, () => readStored(storageKey, parse), () => normalizeSections(null, all));
  const save = useCallback(
    (change: (l: SectionLayout<K>) => SectionLayout<K>) => writeStored(storageKey, change(readStored(storageKey, parse))),
    [storageKey, parse],
  );
  return [layout, save] as const;
}

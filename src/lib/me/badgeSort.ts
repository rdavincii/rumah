/** Sorting for the Badges & garden page. Pure, so it is easy to test. */
import { applyOrder } from '@/lib/order';

export type BadgeSort = 'custom' | 'earned' | 'name';

export const BADGE_SORTS: readonly BadgeSort[] = ['custom', 'earned', 'name'];

export const BADGE_SORT_KEY = 'rumah.badges.sort';

export const parseBadgeSort = (v: unknown): BadgeSort => (BADGE_SORTS.includes(v as BadgeSort) ? (v as BadgeSort) : 'custom');

interface SortOpts<T> {
  getId: (t: T) => string;
  getName: (t: T) => string;
  /** Lower comes first for "earned first" (e.g. 0 = earned, 1 = not yet; or minus days grown). */
  rank: (t: T) => number;
  /** Saved drag order (ids). */
  order: readonly string[];
}

/**
 * Order a list by the chosen mode.
 * - custom: the saved drag order (new items keep their natural place).
 * - earned: by rank, ties keep the custom order.
 * - name: A to Z, ties keep the custom order.
 */
export function sortByMode<T>(items: readonly T[], mode: BadgeSort, { getId, getName, rank, order }: SortOpts<T>): T[] {
  const custom = applyOrder(items, order, getId);
  if (mode === 'custom') return custom;
  const pos = new Map(custom.map((t, i) => [getId(t), i]));
  const tie = (a: T, b: T) => pos.get(getId(a))! - pos.get(getId(b))!;
  if (mode === 'earned') return [...custom].sort((a, b) => rank(a) - rank(b) || tie(a, b));
  return [...custom].sort((a, b) => getName(a).localeCompare(getName(b), undefined, { sensitivity: 'base' }) || tie(a, b));
}

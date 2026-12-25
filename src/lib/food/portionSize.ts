// Small, Normal or Big for one food in a meal. The numbers saved with the food always include the size.
import { PORTION_FACTOR } from './foods';
import type { MealComponent, Portion } from './types';

/** The exact normal helping behind a small or big one, so going back and forth never drifts from rounding. */
const normal = new WeakMap<MealComponent, MealComponent>();

const r1 = (n: number) => Math.round(n * 10) / 10;

/** The food with its numbers multiplied; how many of it there are stays the same. */
export function timesPart(c: MealComponent, k: number): MealComponent {
  const m = (v: number | null) => (v == null ? null : r1(v * k));
  return { ...c, kcal: c.kcal == null ? null : Math.round(c.kcal * k), proteinG: m(c.proteinG), carbsG: m(c.carbsG), fatG: m(c.fatG) };
}

export const sizeOf = (c: Pick<MealComponent, 'size'>): Portion => c.size ?? 'regular';

export function setSize(c: MealComponent, size: Portion): MealComponent {
  const now = sizeOf(c);
  if (now === size) return c;
  const plain = now === 'regular' ? c : (normal.get(c) ?? timesPart(c, 1 / PORTION_FACTOR[now]));
  const { size: _size, ...base } = plain;
  void _size;
  if (size === 'regular') return base;
  const next: MealComponent = { ...timesPart(base, PORTION_FACTOR[size]), size };
  normal.set(next, base);
  return next;
}

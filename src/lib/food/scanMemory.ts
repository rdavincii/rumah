// What the person changed after earlier photo scans, read back from their own saved meals.
// A food keeps the name the scan gave it (`seen`), so a renamed food, another size or typed calories
// can be put right the next time the scan says the same thing. Nothing extra is stored anywhere.
import type { Meal, MealComponent } from './types';

export const seenKey = (s: string | undefined | null) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

type MealLike = Pick<Meal, 'memberId' | 'ts' | 'components' | 'foodName'>;

/** How each scanned food ended up the last time, newest first; the person's own meals count before anyone else's. */
export function scanFixes(meals: readonly MealLike[], memberId: string): Map<string, MealComponent> {
  const out = new Map<string, MealComponent>();
  const mine = (m: MealLike) => Number(m.memberId === memberId);
  const sorted = meals.filter((m) => m.components?.some((c) => c.seen)).sort((a, b) => mine(b) - mine(a) || b.ts - a.ts);
  for (const m of sorted)
    for (const c of m.components!) {
      const key = seenKey(c.seen);
      if (key && !out.has(key)) out.set(key, c);
    }
  return out;
}

export const wasRenamed = (c: MealComponent) => !!c.seen && seenKey(c.name) !== seenKey(c.seen);

export interface ScanHints {
  /** Foods this person logs often, as they call them. */
  usual: string[];
  /** Foods an earlier scan got wrong. */
  wrong: { seen: string; name: string }[];
}

const DAYS = 120;

/** What to tell the reader before it looks at a new photo. */
export function scanHints(meals: readonly MealLike[], memberId: string, now: number): ScanHints {
  const count = new Map<string, { name: string; n: number }>();
  for (const m of meals) {
    if (m.memberId !== memberId || m.ts < now - DAYS * 86_400_000) continue;
    for (const name of m.components?.length ? m.components.map((c) => c.name) : [m.foodName]) {
      const key = seenKey(name);
      if (!key) continue;
      const had = count.get(key);
      if (had) had.n++;
      else count.set(key, { name: name.trim().slice(0, 60), n: 1 });
    }
  }
  const usual = [...count.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 30).map((x) => x.name);
  const wrong = [...scanFixes(meals, memberId).values()].filter(wasRenamed).slice(0, 15).map((c) => ({ seen: c.seen!, name: c.name }));
  return { usual, wrong };
}

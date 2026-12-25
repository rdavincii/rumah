// "Eat this again": the things you eat most around this time of day, logged with one tap.
import type { Op } from '../types';
import { newId } from '../ops';
import type { Meal, MealType } from './types';

const key = (m: Pick<Meal, 'foodName'>) => (m.foodName ?? '').trim().toLowerCase();

/** Your most eaten foods, this meal of the day first. One entry per food: its latest meal with calories. */
export function usuals(meals: readonly Meal[], mealType: MealType, now: number, limit = 4, days = 45): Meal[] {
  const by = new Map<string, { last: Meal; score: number }>();
  for (const m of meals) {
    const k = key(m);
    if (!k || m.ts > now || m.ts < now - days * 86400000) continue;
    const add = m.mealType === mealType ? 3 : 1;
    const cur = by.get(k);
    if (!cur) by.set(k, { last: m, score: add });
    else {
      cur.score += add;
      const better = (m.kcal != null) === (cur.last.kcal != null) ? m.ts > cur.last.ts : m.kcal != null;
      if (better) cur.last = m;
    }
  }
  return [...by.values()]
    .sort((a, b) => b.score - a.score || b.last.ts - a.last.ts)
    .slice(0, limit)
    .map((x) => x.last);
}

/** The same food and amount as a new meal now. Its price, receipt, photo and stock link belong to the old meal and stay there. */
export function againOps(m: Meal, memberId: string, ts: number, mealType: MealType, id = newId()): Op[] {
  return [
    {
      t: 'upsert',
      table: 'meals',
      row: {
        id,
        memberId,
        ts,
        mealType,
        foodName: m.foodName,
        servingLabel: m.servingLabel,
        quantity: m.quantity,
        ...(m.unit ? { unit: m.unit } : {}),
        portion: m.portion,
        ...(m.kcal != null ? { kcal: m.kcal } : {}),
        ...(m.proteinG != null ? { proteinG: m.proteinG } : {}),
        ...(m.carbsG != null ? { carbsG: m.carbsG } : {}),
        ...(m.fatG != null ? { fatG: m.fatG } : {}),
        nutritionSource: m.nutritionSource,
        confidence: m.confidence,
        ...(m.components?.length ? { components: m.components.map(({ itemId: _i, eventId: _e, ...c }) => c) } : {}),
      },
    },
  ];
}

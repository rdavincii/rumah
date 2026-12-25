import { describe, expect, it } from 'vitest';
import { againOps, usuals } from '@/lib/food/again';
import type { Meal } from '@/lib/food/types';

const NOW = Date.parse('2026-12-25T04:00:00Z');
const DAY = 86400000;
const meal = (p: Partial<Meal>): Meal => ({
  id: Math.random().toString(36), memberId: 'a', ts: NOW - DAY, mealType: 'Lunch', foodName: 'Nasi lemak', servingLabel: '1 plate',
  quantity: 1, portion: 'regular', nutritionSource: 'manual', confidence: 'high', ...p,
});

describe('usuals', () => {
  it('puts what you eat at this time of day first and keeps the latest one with calories', () => {
    const meals = [
      meal({ foodName: 'Kopi O', mealType: 'Breakfast' }),
      meal({ foodName: 'Kopi O', mealType: 'Breakfast' }),
      meal({ foodName: 'Nasi lemak', kcal: 640, ts: NOW - 3 * DAY }),
      meal({ foodName: 'nasi lemak ', ts: NOW - DAY }),
    ];
    const u = usuals(meals, 'Lunch', NOW);
    expect(u.map((m) => m.foodName)).toEqual(['Nasi lemak', 'Kopi O']);
    expect(u[0]!.kcal).toBe(640);
  });
  it('ignores old, future and nameless meals', () => {
    expect(usuals([meal({ ts: NOW - 60 * DAY }), meal({ ts: NOW + DAY }), meal({ foodName: ' ' })], 'Lunch', NOW)).toEqual([]);
  });
});

describe('againOps', () => {
  it('copies the food, not the price, receipt, photo or stock link', () => {
    const [op] = againOps(meal({ kcal: 640, expenseId: 'e', itemId: 'i', eventId: 'v', photoUrl: 'p', priceSen: 500, components: [{ name: 'Rice', kcal: 300, proteinG: 5, carbsG: 60, fatG: 2, itemId: 'i', eventId: 'v' }] }), 'b', NOW, 'Dinner', 'new');
    const row = (op as { row: Record<string, unknown> }).row;
    expect(row).toMatchObject({ id: 'new', memberId: 'b', ts: NOW, mealType: 'Dinner', foodName: 'Nasi lemak', kcal: 640 });
    for (const k of ['expenseId', 'itemId', 'eventId', 'photoUrl', 'priceSen']) expect(row).not.toHaveProperty(k);
    expect(row.components).toEqual([{ name: 'Rice', kcal: 300, proteinG: 5, carbsG: 60, fatG: 2 }]);
  });
});

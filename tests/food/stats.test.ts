import { describe, expect, it } from 'vitest';
import { zonedToEpoch } from '@/lib/food/time';
import {
  bmr,
  budgetProgress,
  calculateSuggestedTargetDate,
  categoryTotals,
  periodRange,
  spendSeries,
  suggestMacros,
  suggestedCalories,
  targetsFor,
} from '@/lib/food/stats';

const TZ = 'Asia/Kuala_Lumpur';
const TODAY = '2026-11-13'; // a Friday
const at = (day: string, sen: number, category = 'Food & Drinks') => ({ ts: Date.parse(day + 'T12:00:00+08:00'), amountSen: sen, category });

describe('spendSeries', () => {
  it('sums per day, oldest first, and keeps empty days as 0', () => {
    const r = spendSeries([at('2026-11-13', 500), at('2026-11-13', 250), at('2026-11-11', 1000)], TODAY, 3, TZ);
    expect(r.map((x) => [x.day, x.sen, x.count])).toEqual([['2026-11-11', 1000, 1], ['2026-11-12', 0, 0], ['2026-11-13', 750, 2]]);
  });
});

describe('categoryTotals', () => {
  it('groups by category, biggest first, and puts blanks in Other', () => {
    const r = categoryTotals([at(TODAY, 100, 'Transport'), at(TODAY, 300), { ts: zonedToEpoch(TODAY, 9, 0, TZ), amountSen: 50 }], TODAY, TODAY, TZ);
    expect(r).toEqual([{ category: 'Food & Drinks', sen: 300 }, { category: 'Transport', sen: 100 }, { category: 'Other', sen: 50 }]);
  });
});

describe('budgets', () => {
  it('period ranges', () => {
    expect(periodRange('daily', TODAY)).toEqual({ start: TODAY, end: TODAY });
    expect(periodRange('weekly', TODAY)).toEqual({ start: '2026-11-09', end: '2026-11-15' });
    expect(periodRange('monthly', TODAY)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(periodRange('monthly', '2028-02-10').end).toBe('2028-02-29');
  });
  it('progress levels and category filter', () => {
    const spends = [at(TODAY, 4000), at('2026-11-10', 3000, 'Transport'), at('2026-10-30', 9999)];
    const month = budgetProgress({ id: 'b', period: 'monthly', limitSen: 10000 }, spends, TODAY, TZ);
    expect(month).toMatchObject({ spentSen: 7000, remainingSen: 3000, level: 'ok' });
    const food = budgetProgress({ id: 'c', period: 'weekly', category: 'Food & Drinks', limitSen: 5000 }, spends, TODAY, TZ);
    expect(food).toMatchObject({ spentSen: 4000, level: 'warn' });
    const day = budgetProgress({ id: 'd', period: 'daily', limitSen: 3000 }, spends, TODAY, TZ);
    expect(day.level).toBe('over');
    expect(budgetProgress({ id: 'e', period: 'daily', limitSen: 0 }, spends, TODAY, TZ).ratio).toBe(0);
  });
});

describe('targets', () => {
  it('Mifflin-St Jeor BMR and goal-adjusted calories', () => {
    const p = { id: 'm', age: 30, heightCm: 175, currentWeightKg: 70, gender: 'male' as const, activityLevel: 'moderate' as const };
    expect(bmr(p)).toBe(1648.75);
    expect(suggestedCalories(p)).toBe(Math.round(1648.75 * 1.55));
    expect(suggestedCalories({ ...p, weightGoal: 'lose' })).toBe(Math.round(1648.75 * 1.55 - 500));
    expect(suggestedCalories({ ...p, gender: 'female', weightGoal: 'gain' })).toBe(Math.round((1648.75 - 166) * 1.55 + 350));
    expect(suggestedCalories({ id: 'x' })).toBeNull();
  });
  it('macro suggestion and target date', () => {
    expect(suggestMacros(2000, 70)).toEqual({ proteinTarget: 126, fatTarget: 63, carbsTarget: Math.round((2000 - 126 * 4 - 63 * 9) / 4) });
    expect(calculateSuggestedTargetDate(70, 65, '2026-01-01')).toBe('2026-03-12');
    expect(calculateSuggestedTargetDate(70, 70, '2026-01-01')).toBe('2026-01-01');
  });
  it('falls back to defaults', () => {
    expect(targetsFor(undefined)).toEqual({ kcal: 2000, protein: 75, carbs: 250, fat: 65 });
    expect(targetsFor({ id: 'm', kcalTarget: 1800 }).kcal).toBe(1800);
  });
});

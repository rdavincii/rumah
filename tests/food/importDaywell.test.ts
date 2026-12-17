import { describe, expect, it } from 'vitest';
import { applyOps } from '@/lib/ops';
import { emptyTables } from '@/lib/types';
import { planDaywellImport } from '@/lib/food/importDaywell';

const ME = 'm-aiman';

// Hand-written fixture shaped like Daywell's AppState (src/lib/types.ts there).
const backup = {
  version: 1,
  expenses: [
    { id: 'e1', ts: 1760000000000, item: 'Nasi lemak', merchant: 'Kedai Mak Cik', category: 'Food & Drinks', amountSen: 550, currency: 'MYR', source: 'text', transcript: 'nasi lemak rm5.50' },
    { id: 'e2', ts: 1760003600000, item: 'Grab', category: 'Transport', amountSen: 1230, currency: 'MYR', source: 'manual' },
    { id: 'bad', item: 'No time or amount' },
  ],
  meals: [
    {
      id: 'm1', ts: 1760000000000, mealType: 'Breakfast', foodName: 'Nasi lemak', servingLabel: '1 plate', quantity: 1, portion: 'regular',
      kcal: 550, proteinG: 14, carbsG: 70, fatG: 22, nutritionSource: 'reference-estimate', confidence: 'medium', expenseId: 'e1', source: 'text',
    },
    {
      id: 'm2', ts: 1760010000000, mealType: 'Lunch', foodName: 'Mystery soup', servingLabel: '1 bowl', quantity: 1, portion: 'regular',
      kcal: null, proteinG: null, carbsG: null, fatG: null, nutritionSource: 'unknown', confidence: 'none', source: 'manual',
    },
    { id: 'm3', mealType: 'Dinner' },
  ],
  settings: {
    displayName: 'Aiman', currency: 'MYR', timezone: 'Asia/Kuala_Lumpur',
    kcalTarget: 1900, proteinTarget: 90, carbsTarget: 220, fatTarget: 60,
    dailyBudgetSen: 4000, monthlyBudgetSen: 120000, categoryBudgetsSen: { 'Food & Drinks': 50000, Transport: 0 },
    theme: 'dark', aiEnabled: true, voiceLang: 'ms-MY',
    currentWeightKg: 78, targetWeightKg: 72, weightGoal: 'lose', age: 31, heightCm: 172, gender: 'male', activityLevel: 'light',
  },
  savedKeys: ['k1'],
  weightLogs: [
    { ts: 1759900000000, weightKg: 78.4 },
    { ts: 1760000000000, weightKg: 78.1 },
    { ts: 1760100000000, weightKg: -1 },
  ],
  streak: 3,
  lastActiveDay: '2025-10-09',
  customFoods: [
    { key: 'my-oats', name: 'My oats', aliases: ['oats'], serving: '1 bowl', kcal: 320, proteinG: 12, carbsG: 50, fatG: 8, kcalLow: 280, kcalHigh: 360, mine: true },
    {
      key: 'recipe-sambal', name: 'Sambal', aliases: [], serving: '1 serving', kcal: 120, proteinG: 2, carbsG: 8, fatG: 9, kcalLow: 100, kcalHigh: 140,
      note: 'makes 4 serving', ingredients: [{ name: 'Chilli', qty: 2, serving: '10 g', kcal: 8, proteinG: 0.4, carbsG: 1.8, fatG: 0.1 }],
    },
  ],
};

const text = JSON.stringify(backup);

describe('planDaywellImport', () => {
  it('maps every table and counts rows', () => {
    const plan = planDaywellImport(text, ME);
    expect(plan.counts).toEqual({ expenses: 2, meals: 2, weights: 2, foods: 2, foodProfiles: 1, budgets: 3 });
    expect(plan.skipped).toBe(3); // bad expense, bad meal, negative weight
    expect(plan.ops.every((o) => o.t === 'upsert')).toBe(true);
  });

  it('writes rows for this member with deterministic ids', () => {
    const t = applyOps(emptyTables(), planDaywellImport(text, ME).ops);
    const e1 = t.expenses.find((e) => e.id === `dw-${ME}-e-e1`);
    expect(e1).toMatchObject({ memberId: ME, scope: 'personal', amountSen: 550, category: 'Food & Drinks', merchant: 'Kedai Mak Cik' });
    const m1 = t.meals.find((m) => m.id === `dw-${ME}-m-m1`);
    expect(m1).toMatchObject({ memberId: ME, kcal: 550, expenseId: `dw-${ME}-e-e1`, mealType: 'Breakfast' });
    const m2 = t.meals.find((m) => m.id === `dw-${ME}-m-m2`);
    expect(m2?.kcal ?? undefined).toBeUndefined(); // unknown stays unknown
    expect(m2?.expenseId || undefined).toBeUndefined();
    expect(t.weights.map((w) => w.weightKg).sort()).toEqual([78.1, 78.4]);
    expect(t.weights.every((w) => w.memberId === ME)).toBe(true);
  });

  it('keeps custom foods shared and recipes intact', () => {
    const t = applyOps(emptyTables(), planDaywellImport(text, ME).ops);
    const oats = t.foods.find((f) => f.key === 'my-oats');
    expect(oats?.id).toBe('dw-food-my-oats');
    expect(oats?.memberId || '').toBe('');
    expect(oats?.aliases).toEqual(['oats']);
    const sambal = t.foods.find((f) => f.key === 'recipe-sambal');
    expect(sambal?.ingredients).toHaveLength(1);
    expect(sambal?.note).toBe('makes 4 serving');
  });

  it('imports the profile and personal budgets', () => {
    const t = applyOps(emptyTables(), planDaywellImport(text, ME).ops);
    expect(t.foodProfiles[0]).toMatchObject({ id: ME, kcalTarget: 1900, voiceLang: 'ms-MY', weightGoal: 'lose', heightCm: 172, aiEnabled: true });
    const budgets = t.budgets.map((b) => `${b.period}|${b.category ?? ''}|${b.limitSen}|${b.memberId}`).sort();
    expect(budgets).toEqual([`daily||4000|${ME}`, `monthly|Food & Drinks|50000|${ME}`, `monthly||120000|${ME}`]);
  });

  it('importing twice does not duplicate anything', () => {
    const plan = planDaywellImport(text, ME);
    const once = applyOps(emptyTables(), plan.ops);
    const twice = applyOps(once, planDaywellImport(text, ME).ops);
    for (const k of ['expenses', 'meals', 'weights', 'foods', 'foodProfiles', 'budgets'] as const) {
      expect(twice[k].length).toBe(once[k].length);
    }
  });

  it('gives different ids to different members', () => {
    const a = planDaywellImport(text, 'a').ops.map((o) => (o.t === 'upsert' ? o.row.id : ''));
    const b = planDaywellImport(text, 'b').ops.map((o) => (o.t === 'upsert' ? o.row.id : ''));
    const overlap = a.filter((id) => b.includes(id));
    expect(overlap.every((id) => id.startsWith('dw-food-'))).toBe(true);
  });

  it('throws a readable error on a bad file', () => {
    expect(() => planDaywellImport('not json', ME)).toThrow(/couldn't be read/);
    expect(() => planDaywellImport('[1,2]', ME)).toThrow(/isn't a Daywell backup/);
    expect(() => planDaywellImport('{"hello":1}', ME)).toThrow(/isn't a Daywell backup/);
    expect(() => planDaywellImport('{"meals":"x"}', ME)).toThrow(/damaged/);
    expect(() => planDaywellImport(text, '')).toThrow(/who/);
  });

  it('accepts an almost empty backup', () => {
    const plan = planDaywellImport('{"expenses":[],"meals":[]}', ME);
    expect(plan.ops).toHaveLength(0);
    expect(plan.skipped).toBe(0);
  });
});

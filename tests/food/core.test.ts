import { describe, expect, it } from 'vitest';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Tables } from '@/lib/types';
import { formatRM, parseToSen, rmToSen, senToInput } from '@/lib/food/money';
import { dayKey, fromFormFields, toFormFields, weekStart, zonedToEpoch } from '@/lib/food/time';
import { parseQuickLog } from '@/lib/food/parser';
import {
  deleteExpenseOps,
  deleteMealOps,
  draftsToOps,
  duplicateMealOps,
  saveFoodOps,
  toCSV,
  updateMealOps,
} from '@/lib/food/ops';
import { averageIntake, calorieTrend, insights, mealStreak, nutritionOnDay, spendInMonth, spendOnDay } from '@/lib/food/stats';

const TZ = 'Asia/Kuala_Lumpur';
const NOW = Date.UTC(2026, 9, 22, 3, 55); // 2026-10-22 11:55 KL
const TODAY = '2026-10-22';
const opts = { now: NOW, tz: TZ };
const ME = 'm1';

function save(tables: Tables = emptyTables(), text: string) {
  const drafts = parseQuickLog(text, opts);
  return { tables: applyOps(tables, draftsToOps(drafts, { memberId: ME, source: 'text', transcript: text })), drafts };
}

describe('money', () => {
  it('formats and parses without float drift', () => {
    expect(formatRM(350)).toBe('RM 3.50');
    expect(formatRM(123456)).toBe('RM 1,234.56');
    expect(parseToSen('3.5')).toBe(350);
    expect(parseToSen('RM 5')).toBe(500);
    expect(parseToSen('0.1')).toBe(10);
    expect(parseToSen('abc')).toBeNull();
    expect(parseToSen('0.10')! + parseToSen('0.20')!).toBe(30);
    expect(senToInput(350)).toBe('3.50');
  });
  it('converts Rumah purchase RM floats to sen safely', () => {
    expect(rmToSen(12.3)).toBe(1230);
    expect(rmToSen(0.1 + 0.2)).toBe(30);
    expect(rmToSen(19.99)).toBe(1999);
    expect(rmToSen(undefined)).toBe(0);
    expect(rmToSen(Number.NaN)).toBe(0);
  });
});

describe('timezone', () => {
  it('uses Asia/Kuala_Lumpur day boundaries, not UTC', () => {
    const t = Date.UTC(2026, 9, 21, 17, 0); // 01:00 on the 22nd in KL
    expect(dayKey(t, TZ)).toBe('2026-10-22');
    expect(dayKey(t, 'UTC')).toBe('2026-10-21');
  });
  it('round-trips form fields', () => {
    const ts = zonedToEpoch('2026-10-22', 8, 15, TZ);
    expect(toFormFields(ts, TZ)).toEqual({ date: '2026-10-22', time: '08:15' });
    expect(fromFormFields('2026-10-22', '08:15', TZ)).toBe(ts);
    expect(fromFormFields('2026-10-22', '25:00', TZ)).toBeNull();
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-10-22')).toBe('2026-10-19');
  });
});

describe('parser', () => {
  it('A: "Nasi Lemak RM5" -> expense RM5 Food & Drinks + estimated meal', () => {
    const d = parseQuickLog('Nasi Lemak RM5', opts);
    expect(d).toHaveLength(1);
    expect(d[0]!.expense).toMatchObject({ amountSen: 500, category: 'Food & Drinks' });
    expect(d[0]!.meal?.foodName).toBe('Nasi lemak');
    expect(d[0]!.meal?.kcal).toBeGreaterThan(0);
    expect(d[0]!.meal?.nutritionSource).toBe('reference-estimate');
  });
  it('B: two purchases, bought-only is NOT counted as eaten', () => {
    const d = parseQuickLog('I bought chicken rice for RM8 and iced Milo for RM3.50', opts);
    expect(d).toHaveLength(2);
    expect(d.map((x) => x.expense?.amountSen)).toEqual([800, 350]);
    expect(d.every((x) => x.meal && !x.meal.eaten)).toBe(true);
  });
  it('C: "Petrol RM50" -> Transport, no meal', () => {
    const d = parseQuickLog('Petrol RM50', opts);
    expect(d[0]!.expense).toMatchObject({ amountSen: 5000, category: 'Transport' });
    expect(d[0]!.meal).toBeNull();
  });
  it('D: food without a price -> meal only, no invented expense; quantities parsed', () => {
    const d = parseQuickLog('I ate two boiled eggs and a banana', opts);
    expect(d).toHaveLength(2);
    expect(d.every((x) => x.expense === null)).toBe(true);
    expect(d[0]!.meal).toMatchObject({ quantity: 2, eaten: true });
    expect(d[0]!.meal?.kcal).toBe(156);
    expect(d[1]!.meal?.foodName).toBe('Banana');
  });
  it('E: "Bought lunch for RM12" -> expense only, no calories invented', () => {
    const d = parseQuickLog('Bought lunch for RM12', opts);
    expect(d).toHaveLength(1);
    expect(d[0]!.expense).toMatchObject({ amountSen: 1200, category: 'Food & Drinks' });
    expect(d[0]!.meal).toBeNull();
    expect(d[0]!.warnings.join(' ')).toMatch(/no calories/i);
  });
  it('voice example with number words and per-clause intent', () => {
    const d = parseQuickLog(
      'I had nasi lemak for five ringgit this morning, then bought chicken rice for eight ringgit at lunch.',
      opts,
    );
    expect(d).toHaveLength(2);
    expect(d[0]!.expense?.amountSen).toBe(500);
    expect(d[0]!.meal?.eaten).toBe(true);
    expect(d[0]!.meal?.mealType).toBe('Breakfast');
    expect(d[1]!.expense?.amountSen).toBe(800);
    expect(d[1]!.meal?.eaten).toBe(false);
  });
  it('supports Bahasa Melayu', () => {
    const d = parseQuickLog('Beli roti canai RM2.50', opts);
    expect(d[0]!.expense?.amountSen).toBe(250);
    expect(d[0]!.meal?.foodName).toBe('Roti canai');
  });
  it('never fabricates a price', () => {
    expect(parseQuickLog('I ate satay', opts)[0]!.expense).toBeNull();
  });
  it('unknown food keeps calories null instead of guessing', () => {
    const d = parseQuickLog('I ate kuih bahulu', opts);
    expect(d[0]!.meal?.kcal).toBeNull();
    expect(d[0]!.meal?.nutritionSource).toBe('unknown');
  });
  it('no price and no food -> nothing saved', () => {
    expect(parseQuickLog('hello there', opts)).toHaveLength(0);
  });
});

describe('ops and totals', () => {
  it('1. Nasi Lemak RM5 records expense and nutrition for the member', () => {
    const { tables } = save(emptyTables(), 'Nasi Lemak RM5');
    expect(tables.expenses).toHaveLength(1);
    expect(tables.meals).toHaveLength(1);
    expect(tables.meals[0]!.expenseId).toBe(tables.expenses[0]!.id);
    expect(tables.meals[0]!.memberId).toBe(ME);
    expect(tables.expenses[0]).toMatchObject({ memberId: ME, scope: 'personal' });
    expect(spendOnDay(tables.expenses, TODAY, TZ)).toBe(500);
    expect(nutritionOnDay(tables.meals, TODAY, TZ).kcal).toBe(550);
  });
  it('household scope is kept', () => {
    const drafts = parseQuickLog('Groceries RM40', opts);
    const t = applyOps(emptyTables(), draftsToOps(drafts, { memberId: ME, scope: 'household', source: 'text' }));
    expect(t.expenses[0]).toMatchObject({ scope: 'household', category: 'Groceries', amountSen: 4000 });
  });
  it('2. Petrol adds no calories', () => {
    const { tables } = save(emptyTables(), 'Petrol RM50');
    expect(tables.meals).toHaveLength(0);
    expect(nutritionOnDay(tables.meals, TODAY, TZ).kcal).toBe(0);
    expect(spendOnDay(tables.expenses, TODAY, TZ)).toBe(5000);
  });
  it('3. purchased-but-not-eaten leaves calories unchanged', () => {
    const { tables } = save(emptyTables(), 'I bought chicken rice for RM8');
    expect(spendOnDay(tables.expenses, TODAY, TZ)).toBe(800);
    expect(nutritionOnDay(tables.meals, TODAY, TZ).kcal).toBe(0);
  });
  it('4. several items in one sentence -> separate records', () => {
    const { tables } = save(emptyTables(), 'I had chicken rice for RM8 and teh tarik for RM2.50');
    expect(tables.expenses).toHaveLength(2);
    expect(tables.meals).toHaveLength(2);
    expect(spendOnDay(tables.expenses, TODAY, TZ)).toBe(1050);
  });
  it('5. editing meal calories updates totals; null clears to unknown', () => {
    let { tables } = save(emptyTables(), 'Nasi Lemak RM5');
    const id = tables.meals[0]!.id;
    tables = applyOps(tables, updateMealOps(id, { kcal: 450, nutritionSource: 'manual' }));
    expect(nutritionOnDay(tables.meals, TODAY, TZ).kcal).toBe(450);
    tables = applyOps(tables, updateMealOps(id, { kcal: null }));
    expect(tables.meals[0]!.kcal).toBeUndefined();
    expect(nutritionOnDay(tables.meals, TODAY, TZ).mealsWithoutKcal).toBe(1);
  });
  it('6. editing an expense updates financial totals', () => {
    let { tables } = save(emptyTables(), 'Nasi Lemak RM5');
    tables = applyOps(tables, [{ t: 'upsert', table: 'expenses', row: { id: tables.expenses[0]!.id, amountSen: 650 } }]);
    expect(spendOnDay(tables.expenses, TODAY, TZ)).toBe(650);
    expect(spendInMonth(tables.expenses, '2026-10', TZ)).toBe(650);
  });
  it('7. deleting linked records stays consistent', () => {
    const base = save(emptyTables(), 'Nasi Lemak RM5').tables;
    const exp = base.expenses[0]!;
    const meal = base.meals[0]!;
    const a = applyOps(base, deleteExpenseOps(exp.id, base.meals));
    expect(a.expenses).toHaveLength(0);
    expect(a.meals).toHaveLength(1);
    expect(a.meals[0]!.expenseId).toBeUndefined();
    const b = applyOps(base, deleteExpenseOps(exp.id, base.meals, true));
    expect(b.meals).toHaveLength(0);
    const c = applyOps(base, deleteMealOps(meal));
    expect(c.expenses).toHaveLength(1);
    expect(nutritionOnDay(c.meals, TODAY, TZ).kcal).toBe(0);
    const dd = applyOps(base, deleteMealOps(meal, true));
    expect(dd.expenses).toHaveLength(0);
  });
  it('duplicating a meal copies it without the spend link', () => {
    const base = save(emptyTables(), 'Nasi Lemak RM5').tables;
    const t = applyOps(base, duplicateMealOps(base.meals[0]!, NOW + 1000));
    expect(t.meals).toHaveLength(2);
    expect(t.meals[1]!.expenseId).toBeUndefined();
    expect(t.meals[1]!.id).not.toBe(t.meals[0]!.id);
    expect(spendOnDay(t.expenses, TODAY, TZ)).toBe(500);
  });
  it('saving a food twice updates the same row', () => {
    const food = { key: 'mine-x', name: 'X', aliases: [], serving: '1 serving', kcal: 100, proteinG: 1, carbsG: 2, fatG: 3, kcalLow: 80, kcalHigh: 120, mine: true };
    let t = applyOps(emptyTables(), saveFoodOps(food, ME, []));
    t = applyOps(t, saveFoodOps({ ...food, kcal: 120 }, ME, t.foods));
    expect(t.foods).toHaveLength(1);
    expect(t.foods[0]).toMatchObject({ kcal: 120, memberId: ME });
  });
  it('18. late-night record lands on the KL day', () => {
    const late = Date.UTC(2026, 9, 21, 17, 30); // 01:30 on 22nd in KL
    const spends = [{ ts: late, amountSen: 700, category: 'Food & Drinks' }];
    expect(spendOnDay(spends, '2026-10-22', TZ)).toBe(700);
    expect(spendOnDay(spends, '2026-10-21', TZ)).toBe(0);
  });
  it('trend leaves empty days as null and averages only logged days', () => {
    const { tables } = save(emptyTables(), 'Nasi Lemak RM5');
    const t = calorieTrend(tables.meals, TODAY, TZ);
    expect(t).toHaveLength(7);
    expect(t.filter((x) => x.kcal === null)).toHaveLength(6);
    expect(averageIntake(t)).toEqual({ avg: 550, days: 1 });
    expect(calorieTrend(tables.meals, TODAY, TZ, 30)).toHaveLength(30);
  });
  it('insights only appear when records support them', () => {
    expect(insights([], [], TODAY, TZ, 2000)).toEqual([]);
    const { tables } = save(emptyTables(), 'Nasi Lemak RM5');
    expect(insights([], tables.meals, TODAY, TZ, 600)).toEqual(["You're approaching your calorie target."]);
    expect(insights([], tables.meals, TODAY, TZ, 500)).toEqual(['You are over your calorie target today.']);
  });
  it('streak counts consecutive days with meals', () => {
    const day = (d: string) => ({ ts: zonedToEpoch(d, 12, 0, TZ) });
    expect(mealStreak([], TODAY, TZ)).toBe(0);
    expect(mealStreak([day('2026-10-22'), day('2026-10-21'), day('2026-10-20'), day('2026-10-18')], TODAY, TZ)).toBe(3);
    // nothing yet today: streak still counts up to yesterday
    expect(mealStreak([day('2026-10-21'), day('2026-10-20')], TODAY, TZ)).toBe(2);
    expect(mealStreak([day('2026-10-19')], TODAY, TZ)).toBe(0);
  });
  it('CSV export escapes commas', () => {
    const csv = toCSV([{ ts: NOW, item: 'Nasi, ayam', category: 'Food & Drinks', amountSen: 500, scope: 'personal' }]);
    expect(csv).toContain('"Nasi, ayam"');
    expect(csv).toContain('5.00');
  });
});

describe('parser bare prices', () => {
  it('treats a bare 2-decimal number as a price', () => {
    const drafts = parseQuickLog('nasi lemak rm5 and teh tarik 2.50', opts);
    const teh = drafts.find((d) => /teh tarik/i.test(d.text));
    expect(teh?.expense?.amountSen).toBe(250);
  });
});

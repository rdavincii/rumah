import { describe, expect, it } from 'vitest';
import { isEatenFood, mealTypeAtHour, planReceiptMeals, receiptMealLines, splitSen, type ReceiptMealLine } from '@/lib/food/fromReceipt';
import type { Expense } from '@/lib/food/types';
import type { Op } from '@/lib/types';

const TZ = 'Asia/Kuala_Lumpur';
// 2026-12-18 13:05 in Kuala Lumpur (UTC+8).
const LUNCH = Date.UTC(2026, 11, 18, 5, 5);

let n = 0;
const ids = () => `id${++n}`;

const spend = (over: Partial<Expense> = {}): Expense => ({
  id: 'sp1',
  memberId: 'm1',
  scope: 'personal',
  ts: LUNCH,
  item: 'Nasi Dagang Ayam, Teh tarik +1 more',
  merchant: 'Kedai Kak Yah',
  category: 'Food & Drinks',
  amountSen: 2000,
  currency: 'MYR',
  paymentMethod: 'TNG eWallet',
  account: 'TnG',
  location: 'Bangsar',
  source: 'receipt',
  ...over,
});

const line = (name: string, amountSen: number, over: Partial<ReceiptMealLine> = {}): ReceiptMealLine => ({
  key: name,
  name,
  qty: 1,
  amountSen,
  on: true,
  servingLabel: '1 plate',
  kcal: 600,
  proteinG: 25,
  carbsG: 80,
  fatG: 18,
  nutritionSource: 'ai',
  confidence: 'medium',
  ...over,
});

const rows = (ops: Op[], table: string) => ops.filter((o): o is Extract<Op, { t: 'upsert' }> => o.t === 'upsert' && o.table === table).map((o) => o.row as Record<string, unknown>);

describe('isEatenFood', () => {
  it.each(['Nasi Dagang Ayam', 'Teh tarik', 'Teh O Ais', 'Kopi panas', 'Roti canai', 'Mee goreng mamak', 'Iced latte', 'Chicken chop', 'Set A', 'Burger ayam special'])(
    '%s is food you eat',
    (name) => expect(isEatenFood(name)).toBe(true),
  );
  it.each(['Beras 5kg', 'Minyak masak 2L', 'Milo 1kg', 'Telur gred A x30', 'Ayam segar', 'Gardenia roti', 'Air mineral 1.5L', 'Service charge 10%', 'SST 6%', 'Rounding adj', 'Detergent', 'Plastic bag'])(
    '%s is not',
    (name) => expect(isEatenFood(name)).toBe(false),
  );
  it('trusts a grocery category from the reader, and Food & Drinks for odd names', () => {
    expect(isEatenFood('Nasi lemak', 'pantry')).toBe(false);
    expect(isEatenFood('Special no. 3', 'Food & Drinks')).toBe(true);
    expect(isEatenFood('Special no. 3')).toBe(false);
  });
});

describe('receiptMealLines', () => {
  it('keeps only food lines, switched on, with prices in sen', () => {
    const ls = receiptMealLines(
      {
        items: [
          { name: 'Nasi Dagang Ayam', qty: 1, unitPrice: 12, total: 12 },
          { name: 'Beras 5kg', qty: 1, unitPrice: 26.9, total: 26.9 },
          { name: 'Teh tarik', qty: 2, unitPrice: 2.5, total: 5 },
        ],
      },
      ids,
    );
    expect(ls.map((l) => [l.name, l.qty, l.amountSen, l.on])).toEqual([
      ['Nasi Dagang Ayam', 1, 1200, true],
      ['Teh tarik', 2, 500, true],
    ]);
  });
});

describe('mealTypeAtHour', () => {
  it('matches Food', () => {
    expect([8, 13, 17, 21].map(mealTypeAtHour)).toEqual(['Breakfast', 'Lunch', 'Snack', 'Dinner']);
  });
});

describe('splitSen', () => {
  it('adds up exactly', () => {
    const p = splitSen(1000, [1, 1, 1]);
    expect(p.reduce((s, x) => s + x, 0)).toBe(1000);
    expect(p).toEqual([334, 333, 333]);
    expect(splitSen(2180, [1200, 500])).toEqual([1539, 641]);
  });
});

describe('planReceiptMeals', () => {
  it('one meal that is the whole receipt links to the receipt spend', () => {
    const plan = planReceiptMeals({ spend: spend({ amountSen: 1200 }), lines: [line('Nasi Dagang Ayam', 1200)], receiptLineCount: 1, memberId: 'm1', tz: TZ, newId: ids });
    const ex = rows(plan.ops, 'expenses');
    const meals = rows(plan.ops, 'meals');
    expect(ex).toHaveLength(1);
    expect(ex[0]).toMatchObject({ id: 'sp1', amountSen: 1200, paymentMethod: 'TNG eWallet' });
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({
      id: plan.mealIds[0],
      memberId: 'm1',
      ts: LUNCH,
      mealType: 'Lunch',
      foodName: 'Nasi Dagang Ayam',
      servingLabel: '1 plate',
      quantity: 1,
      unit: 'serving',
      portion: 'regular',
      kcal: 600,
      proteinG: 25,
      carbsG: 80,
      fatG: 18,
      nutritionSource: 'ai',
      expenseId: 'sp1',
      source: 'receipt',
    });
  });

  it('meals take their own line spends; the receipt spend keeps the rest', () => {
    const plan = planReceiptMeals({
      spend: spend({ amountSen: 4390, category: 'Groceries' }),
      lines: [line('Nasi Dagang Ayam', 1200), line('Teh tarik', 500)],
      receiptLineCount: 3,
      memberId: 'm1',
      tz: TZ,
      restItem: 'Beras 5kg',
      newId: ids,
    });
    const ex = rows(plan.ops, 'expenses');
    const meals = rows(plan.ops, 'meals');
    expect(plan.spendSen).toBe(2690);
    expect(ex[0]).toMatchObject({ id: 'sp1', amountSen: 2690, item: 'Beras 5kg', category: 'Groceries' });
    expect(ex.slice(1).map((e) => [e.item, e.amountSen, e.category, e.paymentMethod, e.account, e.location, e.merchant, e.source])).toEqual([
      ['Nasi Dagang Ayam', 1200, 'Food & Drinks', 'TNG eWallet', 'TnG', 'Bangsar', 'Kedai Kak Yah', 'receipt'],
      ['Teh tarik', 500, 'Food & Drinks', 'TNG eWallet', 'TnG', 'Bangsar', 'Kedai Kak Yah', 'receipt'],
    ]);
    // Each meal links to its own line's spend.
    expect(meals.map((m) => m.expenseId)).toEqual([ex[1]!.id, ex[2]!.id]);
    expect(meals.map((m) => m.id)).toEqual(plan.mealIds);
    const total = ex.reduce((s, e) => s + Number(e.amountSen), 0);
    expect(total).toBe(4390);
  });

  it('everything eaten: the total (with tax) is shared over the meals, no leftover spend', () => {
    const plan = planReceiptMeals({ spend: spend({ amountSen: 1890 }), lines: [line('Nasi Dagang Ayam', 1200), line('Teh tarik', 500)], receiptLineCount: 2, memberId: 'm1', tz: TZ, newId: ids });
    const ex = rows(plan.ops, 'expenses');
    expect(ex.some((e) => e.id === 'sp1')).toBe(false);
    expect(ex.reduce((s, e) => s + Number(e.amountSen), 0)).toBe(1890);
    expect(rows(plan.ops, 'meals')).toHaveLength(2);
    expect(plan.spendSen).toBe(0);
  });

  it('switched-off lines are not logged', () => {
    const plan = planReceiptMeals({ spend: spend(), lines: [line('Teh tarik', 500, { on: false })], receiptLineCount: 2, memberId: 'm1', tz: TZ, newId: ids });
    expect(rows(plan.ops, 'meals')).toHaveLength(0);
    expect(rows(plan.ops, 'expenses')).toEqual([expect.objectContaining({ id: 'sp1', amountSen: 2000 })]);
  });

  it('unknown nutrition stays empty (never invented)', () => {
    const plan = planReceiptMeals({
      spend: spend({ amountSen: 500 }),
      lines: [line('Teh tarik', 500, { kcal: null, proteinG: null, carbsG: null, fatG: null, nutritionSource: 'unknown', confidence: 'none' })],
      receiptLineCount: 1,
      memberId: 'm1',
      tz: TZ,
      newId: ids,
    });
    const m = rows(plan.ops, 'meals')[0]!;
    expect('kcal' in m).toBe(false);
    expect(m.nutritionSource).toBe('unknown');
  });
});

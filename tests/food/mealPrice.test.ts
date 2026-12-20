import { describe, expect, it } from 'vitest';
import {
  cameFromReceipt,
  deleteReceiptLineMealOps,
  isReceiptLineMeal,
  mealLinePriceOps,
  mealPrice,
  mealPrices,
  updateMealOps,
} from '@/lib/food/ops';
import { photoScanTotals } from '@/lib/food/photoMacros';
import type { Expense, ExpenseLine } from '@/lib/food/types';
import type { Op } from '@/lib/types';

const lines = (): ExpenseLine[] => [
  { name: 'Nasi lemak', qty: 1, totalSen: 800, kind: 'meal', mealId: 'm1' },
  { name: 'Teh tarik', qty: 1, totalSen: 300, kind: 'meal', mealId: 'm2' },
  { name: 'Milo 1kg', qty: 1, totalSen: 2500, kind: 'grocery', itemId: 'i1' },
  { name: 'SST', qty: 1, totalSen: 100, kind: 'other' },
];
const receipt = (over: Partial<Expense> = {}): Expense => ({
  id: 'e1', ts: 0, item: 'Receipt', category: 'Food & Drinks', amountSen: 3700, currency: 'MYR', memberId: 'a', scope: 'personal', lines: lines(), ...over,
});
const m1 = { id: 'm1', expenseId: 'e1', priceSen: 800 };

const expRow = (ops: Op[]) => (ops.find((o) => o.t === 'upsert' && o.table === 'expenses') as Extract<Op, { t: 'upsert' }> | undefined)?.row as
  | (Partial<Expense> & { id: string })
  | undefined;
const mealRow = (ops: Op[]) => (ops.find((o) => o.t === 'upsert' && o.table === 'meals') as Extract<Op, { t: 'upsert' }> | undefined)?.row;

describe('mealPrice', () => {
  it('uses the meal own price before the linked spend', () => {
    expect(mealPrice(m1, receipt())).toBe(800);
  });
  it('falls back to the linked spend amount', () => {
    expect(mealPrice({ expenseId: 'e9' }, { id: 'e9', amountSen: 1250 })).toBe(1250);
  });
  it('is null without a spend, or for a spend that is not the linked one', () => {
    expect(mealPrice({}, undefined)).toBeNull();
    expect(mealPrice({ expenseId: 'e9' }, undefined)).toBeNull();
    expect(mealPrice({ expenseId: 'e9' }, { id: 'other', amountSen: 1 })).toBeNull();
  });
  it('ignores a stale own price once the meal is unlinked', () => {
    expect(mealPrice({ expenseId: '', priceSen: 800 }, undefined)).toBeNull();
    expect(mealPrice({ priceSen: 800 }, undefined)).toBeNull();
  });
  it('keeps a free (0) receipt line as RM 0.00', () => {
    expect(mealPrice({ expenseId: 'e1', priceSen: 0 }, receipt())).toBe(0);
  });
  it('maps prices for a list of meals', () => {
    const map = mealPrices(
      [m1, { id: 'm3', expenseId: 'e2' }, { id: 'm4' }],
      [receipt(), { id: 'e2', amountSen: 990 }],
    );
    expect([...map.entries()]).toEqual([['m1', 800], ['m3', 990]]);
  });
});

describe('isReceiptLineMeal', () => {
  it('is true for a meal with its own price or a line on its spend', () => {
    expect(isReceiptLineMeal(m1, receipt())).toBe(true);
    expect(isReceiptLineMeal({ id: 'm2', expenseId: 'e1' }, receipt())).toBe(true);
  });
  it('is false for a plain single spend or another spend', () => {
    expect(isReceiptLineMeal({ id: 'm9', expenseId: 'e5' }, { id: 'e5', amountSen: 500 })).toBe(false);
    expect(isReceiptLineMeal(m1, receipt({ id: 'e2' }))).toBe(false);
    expect(isReceiptLineMeal(m1, undefined)).toBe(false);
  });
});

describe('mealLinePriceOps', () => {
  it('moves the difference onto the line, the receipt total and the meal price', () => {
    const ops = mealLinePriceOps(m1, 950, receipt());
    const e = expRow(ops)!;
    expect(e.amountSen).toBe(3850);
    expect(e.lines!.find((l) => l.mealId === 'm1')!.totalSen).toBe(950);
    expect(e.lines!.reduce((s, l) => s + l.totalSen, 0)).toBe(3850);
    expect(mealRow(ops)).toEqual({ id: 'm1', priceSen: 950 });
  });
  it('lowers the total when the price goes down', () => {
    const e = expRow(mealLinePriceOps(m1, 500, receipt()))!;
    expect(e.amountSen).toBe(3400);
    expect(e.lines!.find((l) => l.mealId === 'm1')!.totalSen).toBe(500);
  });
  it('does nothing when the price is unchanged', () => {
    expect(mealLinePriceOps(m1, 800, receipt())).toEqual([]);
  });
  it('changes only the payment method when that is all that changed', () => {
    expect(mealLinePriceOps(m1, 800, receipt({ paymentMethod: 'Cash' }), { paymentMethod: 'TNG' })).toEqual([
      { t: 'upsert', table: 'expenses', row: { id: 'e1', paymentMethod: 'TNG' } },
    ]);
  });
  it('adjusts a receipt without lines by the difference only', () => {
    const ops = mealLinePriceOps(m1, 1000, receipt({ lines: undefined }));
    expect(expRow(ops)).toEqual({ id: 'e1', amountSen: 3900 });
    expect(mealRow(ops)).toEqual({ id: 'm1', priceSen: 1000 });
  });
  it('a line meal without its own price stands for the whole receipt', () => {
    const r = receipt({ amountSen: 900, lines: [{ name: 'Nasi', qty: 1, totalSen: 800, kind: 'meal', mealId: 'm1' }, { name: 'SST', qty: 1, totalSen: 100, kind: 'other' }] });
    const ops = mealLinePriceOps({ id: 'm1', expenseId: 'e1' }, 1000, r);
    const e = expRow(ops)!;
    expect(e.amountSen).toBe(1000);
    expect(e.lines![0]!.totalSen).toBe(900);
    expect(mealRow(ops)).toBeUndefined();
  });
  it('clearing the price takes the meal off the receipt', () => {
    const ops = mealLinePriceOps(m1, null, receipt());
    const e = expRow(ops)!;
    expect(e.amountSen).toBe(2900);
    expect(e.lines!.some((l) => l.mealId === 'm1')).toBe(false);
    expect(mealRow(ops)).toEqual({ id: 'm1', expenseId: '', priceSen: '' });
  });
  it('clearing the last real line deletes the receipt spend', () => {
    const r = receipt({ amountSen: 900, lines: [{ name: 'Nasi', qty: 1, totalSen: 800, kind: 'meal', mealId: 'm1' }, { name: 'SST', qty: 1, totalSen: 100, kind: 'other' }] });
    const ops = mealLinePriceOps(m1, 0, r);
    expect(ops[0]).toEqual({ t: 'delete', table: 'expenses', id: 'e1' });
    expect(mealRow(ops)).toEqual({ id: 'm1', expenseId: '', priceSen: '' });
  });
});

describe('deleteReceiptLineMealOps', () => {
  it('deletes the meal, drops its line and lowers the total', () => {
    const ops = deleteReceiptLineMealOps(m1, receipt());
    expect(ops[0]).toEqual({ t: 'delete', table: 'meals', id: 'm1' });
    const e = expRow(ops)!;
    expect(e.amountSen).toBe(2900);
    expect(e.lines!.map((l) => l.name)).toEqual(['Teh tarik', 'Milo 1kg', 'SST']);
    expect(mealRow(ops)).toBeUndefined();
  });
  it('uses the meal price when it has no line of its own', () => {
    const e = expRow(deleteReceiptLineMealOps({ id: 'm7', expenseId: 'e1', priceSen: 400 }, receipt({ lines: undefined })))!;
    expect(e).toEqual({ id: 'e1', amountSen: 3300 });
  });
  it('deletes the spend when nothing but tax would be left', () => {
    const r = receipt({ amountSen: 900, lines: [{ name: 'Nasi', qty: 1, totalSen: 800, kind: 'meal', mealId: 'm1' }, { name: 'SST', qty: 1, totalSen: 100, kind: 'other' }] });
    expect(deleteReceiptLineMealOps(m1, r)).toEqual([
      { t: 'delete', table: 'meals', id: 'm1' },
      { t: 'delete', table: 'expenses', id: 'e1' },
    ]);
  });
});

describe('meal helpers', () => {
  it('updateMealOps clears priceSen with an empty cell', () => {
    expect(updateMealOps('m1', { priceSen: null })[0]).toEqual({ t: 'upsert', table: 'meals', row: { id: 'm1', priceSen: '' } });
  });
  it('cameFromReceipt', () => {
    expect(cameFromReceipt({ source: 'receipt' })).toBe(true);
    expect(cameFromReceipt({ source: 'text', expenseId: 'e1' })).toBe(true);
    expect(cameFromReceipt({ source: 'text' })).toBe(false);
  });
  it('photoScanTotals adds up the items and needs calories', () => {
    expect(
      photoScanTotals({
        kind: 'meal',
        items: [
          { name: 'Rice', servings: 1, kcal: 300, proteinG: 5, carbsG: 65, fatG: 1 },
          { name: 'Chicken', servings: 1, kcal: 250.4, proteinG: 20.04, carbsG: null, fatG: 18 },
        ],
      }),
    ).toEqual({ kcal: 550, proteinG: 25, carbsG: 65, fatG: 19 });
    expect(photoScanTotals({ kind: 'none', items: [] })).toBeNull();
    expect(photoScanTotals({ kind: 'meal', items: [{ name: 'x', servings: 1, kcal: null, proteinG: null, carbsG: null, fatG: null }] })).toBeNull();
  });
});

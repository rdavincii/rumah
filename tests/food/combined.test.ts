import { describe, expect, it } from 'vitest';
import { parsePhotoScan } from '@/lib/food/ai';
import { nameFromComponents, scanToDraft, setComponentKcal, sumComponents, withComponents } from '@/lib/food/combined';
import { draftsToOps, mealPriceOps } from '@/lib/food/ops';
import { foodsToRemember } from '@/lib/food/myFoods';

const TZ = 'Asia/Kuala_Lumpur';
const NOW = Date.parse('2026-12-17T05:00:00Z'); // 1 pm in KL

const scanReply = {
  kind: 'meal',
  mealName: 'Nasi lemak with fried chicken',
  items: [
    { name: 'Coconut rice', servings: 1, kcal: 350, proteinG: 6, carbsG: 55, fatG: 12 },
    { name: 'Fried chicken', servings: 1, kcal: 290, proteinG: 25, carbsG: 8, fatG: 18 },
    { name: 'Sambal', servings: 1, kcal: 60, proteinG: 1, carbsG: 6, fatG: 4 },
  ],
  priceRM: 9.5,
  merchant: 'Kedai Ali',
};

describe('parsePhotoScan', () => {
  it('reads a meal with parts and a price', () => {
    const s = parsePhotoScan(JSON.stringify(scanReply));
    expect(s.kind).toBe('meal');
    expect(s.items).toHaveLength(3);
    expect(s.priceSen).toBe(950);
    expect(s.merchant).toBe('Kedai Ali');
  });
  it('spots receipts and junk', () => {
    expect(parsePhotoScan({ kind: 'receipt' }).kind).toBe('receipt');
    expect(parsePhotoScan('not json').kind).toBe('none');
    expect(parsePhotoScan({ kind: 'meal', items: [] }).kind).toBe('none');
  });
  it('drops impossible numbers', () => {
    const s = parsePhotoScan({ kind: 'meal', items: [{ name: 'X', kcal: -5 }, { name: 'Y', kcal: 99999 }] });
    expect(s.items.map((i) => i.kcal)).toEqual([null, null]);
  });
});

describe('combined meals', () => {
  it('scan becomes ONE meal whose totals are the sum of its parts', () => {
    const d = scanToDraft(parsePhotoScan(scanReply), [], NOW, TZ);
    expect(d.meal?.components).toHaveLength(3);
    expect(d.item).toBe('Nasi lemak with fried chicken');
    expect(d.meal?.kcal).toBe(sumComponents(d.meal!.components!).kcal);
    expect(d.meal?.mealType).toBe('Lunch');
    expect(d.expense?.amountSen).toBe(950);
  });
  it('editing a part updates the totals', () => {
    const d = scanToDraft(parsePhotoScan(scanReply), [], NOW, TZ);
    const parts = d.meal!.components!.map((c) => (c.name === 'Sambal' ? setComponentKcal(c, 120) : c));
    const e = withComponents(d, parts.filter((c) => c.name !== 'Fried chicken'));
    expect(e.meal?.kcal).toBe(350 + 120);
    expect(e.meal?.nutritionSource).toBe('manual');
  });
  it('scaling a part keeps macros in proportion', () => {
    const c = setComponentKcal({ name: 'a', kcal: 100, proteinG: 10, carbsG: 5, fatG: 2 }, 200);
    expect(c).toMatchObject({ kcal: 200, proteinG: 20, carbsG: 10, fatG: 4 });
  });
  it('names a meal from its parts', () => {
    expect(nameFromComponents([{ name: 'Rice' }, { name: 'Egg' }, { name: 'Sambal' }] as never)).toBe('Rice, Egg & Sambal');
  });
  it('saves one meal row (with parts) linked to one spend', () => {
    const d = scanToDraft(parsePhotoScan(scanReply), [], NOW, TZ);
    const ops = draftsToOps([d], { memberId: 'm1', source: 'image' });
    const meals = ops.filter((o) => o.t === 'upsert' && o.table === 'meals');
    const spends = ops.filter((o) => o.t === 'upsert' && o.table === 'expenses');
    expect(meals).toHaveLength(1);
    expect(spends).toHaveLength(1);
    const meal = (meals[0] as { row: Record<string, unknown> }).row;
    expect(meal.expenseId).toBe((spends[0] as { row: { id: string } }).row.id);
    expect(Array.isArray(meal.components)).toBe(true);
  });
  it('no price = no spend', () => {
    const d = scanToDraft(parsePhotoScan({ ...scanReply, priceRM: undefined }), [], NOW, TZ);
    const ops = draftsToOps([d], { memberId: 'm1', source: 'image' });
    expect(ops.filter((o) => o.t === 'upsert' && o.table === 'expenses')).toHaveLength(0);
  });
  it('combined meals are not added to My foods', () => {
    const d = withComponents(scanToDraft(parsePhotoScan(scanReply), [], NOW, TZ), [{ name: 'x', kcal: 100, proteinG: 1, carbsG: 1, fatG: 1 }]);
    expect(foodsToRemember([d], [])).toHaveLength(0);
  });
});

describe('mealPriceOps', () => {
  const meal = { id: 'meal1', ts: NOW, foodName: 'Laksa', memberId: 'm1' };
  it('adds a linked spend', () => {
    const ops = mealPriceOps(meal, 800, undefined);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ table: 'expenses', row: { amountSen: 800, category: 'Food & Drinks' } });
    expect(ops[1]).toMatchObject({ table: 'meals', row: { id: 'meal1' } });
  });
  it('updates, keeps or removes an existing spend', () => {
    const ex = { id: 'e1', amountSen: 800 };
    expect(mealPriceOps({ ...meal, expenseId: 'e1' }, 800, ex)).toEqual([]);
    expect(mealPriceOps({ ...meal, expenseId: 'e1' }, 900, ex)[0]).toMatchObject({ row: { id: 'e1', amountSen: 900 } });
    const rm = mealPriceOps({ ...meal, expenseId: 'e1' }, null, ex);
    expect(rm[0]).toEqual({ t: 'delete', table: 'expenses', id: 'e1' });
    expect(rm[1]).toMatchObject({ row: { id: 'meal1', expenseId: '' } });
  });
  it('carries the payment method', () => {
    expect(mealPriceOps(meal, 800, undefined, { paymentMethod: 'QR' })[0]).toMatchObject({ row: { paymentMethod: 'QR' } });
    const ex = { id: 'e1', amountSen: 800, paymentMethod: 'QR' };
    expect(mealPriceOps({ ...meal, expenseId: 'e1' }, 800, ex, { paymentMethod: 'QR' })).toEqual([]);
    expect(mealPriceOps({ ...meal, expenseId: 'e1' }, 800, ex, { paymentMethod: 'Cash' })[0]).toMatchObject({
      row: { id: 'e1', paymentMethod: 'Cash' },
    });
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Item, type Tables } from '@/lib/types';
import { classifyReceiptLine } from '@/lib/receipt';
import { estimateLineMeal, planReceiptSave, type ReviewLine } from '@/lib/receiptSave';
import {
  barcodeFoodRow,
  consumeWithMealOps,
  deleteUseOps,
  eatLogPref,
  isFoodItem,
  itemFood,
  mealFromUse,
  portionsUsed,
  setEatLogPref,
  stockNutrition,
} from '@/lib/food/stockMeals';
import type { FoodRef } from '@/lib/food/model';
import type { FoodRow } from '@/lib/food/types';

const TZ = 'Asia/Kuala_Lumpur';
const ME = 'm-aiman';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Gardenia bread',
  category: 'fresh',
  unit: 'loaf',
  qty: 1,
  lowThreshold: 0,
  useStep: 2,
  usesPerUnit: 14,
  portionName: 'slice',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});

const bread: FoodRef = {
  key: 'off-955', name: 'Gardenia Original', aliases: [], serving: '1 slice (30 g)', servingG: 30,
  kcal: 75, proteinG: 2.5, carbsG: 14, fatG: 1, kcalLow: 75, kcalHigh: 75, source: 'web',
};

describe('receipt line classification', () => {
  it('keeps groceries as stock', () => {
    for (const n of ['Gardenia bread', 'Telur gred A 10s', 'Dettol shower gel', 'Beras 5kg', 'Milo 1kg'])
      expect(classifyReceiptLine(n).kind).toBe('stock');
  });
  it('marks takeaway food and drinks as not stock, food category', () => {
    for (const n of ['Nasi lemak ayam', 'Teh tarik ais', 'Kopi O panas', 'McChicken combo', 'Iced latte', 'Mee goreng mamak']) {
      const c = classifyReceiptLine(n);
      expect(c, n).toEqual({ kind: 'notStock', expenseCategory: 'Food & Drinks', food: true });
    }
  });
  it('marks services as not stock with a money category', () => {
    expect(classifyReceiptLine('Parking 2 hours')).toEqual({ kind: 'notStock', expenseCategory: 'Transport', food: false });
    expect(classifyReceiptLine('Hotlink top up RM30')).toMatchObject({ kind: 'notStock', expenseCategory: 'Bills & Utilities' });
    expect(classifyReceiptLine('Panadol 10s')).toMatchObject({ kind: 'notStock', expenseCategory: 'Healthcare' });
  });
  it('uses the category from the receipt reader when given', () => {
    expect(classifyReceiptLine('Something', 'Food & Drinks')).toMatchObject({ kind: 'notStock', food: true });
    expect(classifyReceiptLine('Nasi lemak frozen pack', 'frozen').kind).toBe('stock');
    expect(classifyReceiptLine('Mystery', 'Groceries').kind).toBe('stock');
  });
});

describe('saving a receipt never counts a line twice', () => {
  const lines: ReviewLine[] = [
    { key: 'a', name: 'Gardenia bread', qty: 1, totalSen: 430, kind: 'grocery', itemId: 'i1' },
    { key: 'b', name: 'Dish sponge', qty: 2, totalSen: 380, kind: 'grocery', addNew: true },
    { key: 'c', name: 'Plastic bag', qty: 1, totalSen: 20, kind: 'other' },
    { key: 'd', name: 'Nasi lemak ayam', qty: 1, totalSen: 850, kind: 'meal', log: true, nutrition: { servingLabel: '1 plate', kcal: 640, proteinG: null, carbsG: null, fatG: null, nutritionSource: 'reference-estimate', confidence: 'medium' } },
    { key: 'e', name: 'Parking', qty: 1, totalSen: 300, kind: 'other' },
  ];
  const run = () => {
    const base: Tables = { ...emptyTables(), items: [item()] };
    const plan = planReceiptSave({ lines, store: 'Lotus', date: '2026-12-10', memberId: ME, scope: 'personal', category: '', items: base.items, shopping: [], tz: TZ, now: Date.UTC(2026, 11, 17, 4) });
    return { plan, t: applyOps(base, plan.ops) };
  };

  it('saves one spend for the whole receipt, its lines adding up', () => {
    const { plan, t } = run();
    expect(t.expenses).toHaveLength(1);
    const e = t.expenses[0]!;
    expect(e.amountSen).toBe(430 + 380 + 20 + 850 + 300);
    expect(e.lines!.reduce((s, l) => s + l.totalSen, 0)).toBe(e.amountSen);
    expect(e).toMatchObject({ memberId: ME, merchant: 'Lotus', receiptId: plan.receiptId, source: 'receipt', scope: 'personal' });
    // Grocery purchases carry the receipt (Money counts the spend and skips them).
    expect(t.purchases).toHaveLength(2);
    expect(t.purchases.every((p) => p.receiptId === plan.receiptId)).toBe(true);
    expect(t.purchases.map((p) => p.name)).not.toContain('Nasi lemak ayam');
    expect(t.receipts[0]).toMatchObject({ id: plan.receiptId, total: 19.8, itemCount: 5 });
  });

  it('logs the meal with its own price, linked to the receipt spend', () => {
    const { plan, t } = run();
    expect(plan.meals).toBe(1);
    expect(t.meals).toHaveLength(1);
    expect(t.meals[0]).toMatchObject({ memberId: ME, expenseId: plan.expenseId, foodName: 'Nasi lemak ayam', source: 'receipt', priceSen: 850 });
    expect(t.meals[0]!.kcal).toBeGreaterThan(300);
  });

  it('adds stock for matched and new items', () => {
    const { plan, t } = run();
    expect(plan.added).toBe(1);
    expect(t.items.find((i) => i.id === 'i1')!.qty).toBe(2);
    expect(t.items.find((i) => i.name === 'Dish sponge')!.qty).toBe(2);
  });

  it('leaves calories unknown when the food is not known', () => {
    const m = estimateLineMeal('Chef special xyz', 1);
    expect(m.kcal).toBeUndefined();
    expect(m.nutritionSource).toBe('unknown');
  });
});

describe('eating from stock', () => {
  it('knows food items and remembers the choice per item', () => {
    expect(isFoodItem({ category: 'pantry' })).toBe(true);
    expect(isFoodItem({ category: 'skincare' })).toBe(false);
    expect(eatLogPref(item())).toBe(true);
    expect(eatLogPref(item({ id: 'x', category: 'cleaning' }))).toBe(false);
    setEatLogPref('i1', false);
    expect(eatLogPref(item())).toBe(false);
    setEatLogPref('x', true);
    expect(eatLogPref(item({ id: 'x', category: 'cleaning' }))).toBe(true);
  });

  it('counts portions', () => {
    expect(portionsUsed(item(), 2 / 14)).toBe(2);
    expect(portionsUsed(item({ usesPerUnit: undefined }), 1)).toBe(1);
  });

  it('builds a meal from a usage event with item and event links', () => {
    const m = mealFromUse({ item: item(), event: { id: 'ev1', qty: 2 / 14, at: '2026-12-17T00:30:00Z' }, memberId: ME, food: bread, tz: TZ });
    expect(m).toMatchObject({
      memberId: ME, itemId: 'i1', eventId: 'ev1', foodName: 'Gardenia bread', quantity: 2, servingLabel: '1 slice',
      kcal: 150, proteinG: 5, mealType: 'Breakfast', nutritionSource: 'inventory', source: 'inventory',
    });
  });

  it('uses grams for weighed items and never invents per-100 g portions', () => {
    const per100: FoodRef = { ...bread, serving: '100 g', servingG: undefined, kcal: 250 };
    const rice = item({ unit: 'g', usesPerUnit: undefined, portionName: undefined, qty: 1000 });
    expect(stockNutrition(rice, 150, per100).kcal).toBe(375);
    expect(stockNutrition(item(), 1 / 14, per100).kcal).toBeUndefined();
    expect(stockNutrition(item(), 1 / 14, null)).toEqual({ confidence: 'none' });
  });

  it('commits the use and the meal together, so one undo removes both', () => {
    const base: Tables = { ...emptyTables(), items: [item()] };
    const { ops, meal } = consumeWithMealOps(item(), { memberId: ME }, { logMeal: true, memberId: ME, food: bread, tz: TZ });
    const t = applyOps(base, ops);
    expect(t.items[0]!.qty).toBeCloseTo(12 / 14, 3);
    expect(t.events).toHaveLength(1);
    expect(t.meals).toHaveLength(1);
    expect(t.meals[0]!.eventId).toBe(t.events[0]!.id);
    expect(meal!.kcal).toBe(150);
    const off = consumeWithMealOps(item(), { memberId: ME }, { logMeal: false, memberId: ME, food: bread, tz: TZ });
    expect(off.meal).toBeNull();
    expect(off.ops.some((o) => o.t === 'upsert' && o.table === 'meals')).toBe(false);
  });

  it('finds saved nutrition by barcode, and saves a lookup once', () => {
    const rows: FoodRow[] = [];
    const row = barcodeFoodRow(bread, '9556-001', rows);
    expect(row).toMatchObject({ id: 'bc-9556001', barcode: '9556001', kcal: 75 });
    expect(barcodeFoodRow(bread, '9556001', [row]).id).toBe('bc-9556001');
    expect(itemFood(item({ barcode: '9556001' }), [row])?.kcal).toBe(75);
    expect(itemFood(item({ barcode: '123' }), [row])).toBeNull();
  });

  it('removing a use puts stock back and can remove or unlink the meal', () => {
    const base: Tables = { ...emptyTables(), items: [item()] };
    const t = applyOps(base, consumeWithMealOps(item(), { memberId: ME }, { logMeal: true, memberId: ME, food: bread, tz: TZ }).ops);
    const ev = t.events[0]!;
    const both = applyOps(t, deleteUseOps(ev, t.meals, true));
    expect(both.events).toHaveLength(0);
    expect(both.meals).toHaveLength(0);
    expect(both.items[0]!.qty).toBeCloseTo(1, 5);
    const keep = applyOps(t, deleteUseOps(ev, t.meals, false));
    expect(keep.meals).toHaveLength(1);
    expect(keep.meals[0]!.eventId || undefined).toBeUndefined();
  });
});

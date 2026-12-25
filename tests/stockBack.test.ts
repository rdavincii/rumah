// Stock and money stay right when the same shopping is recorded twice, or when a record is deleted.
import { describe, expect, it } from 'vitest';
import { buyItem, consumeItem } from '@/lib/actions';
import { applyOps, invertOps } from '@/lib/ops';
import { emptyTables, type Item, type Purchase, type Tables } from '@/lib/types';
import { planReceiptSave, type ReviewLine } from '@/lib/receiptSave';
import { deleteMealOps, deleteReceiptLineMealOps, duplicateMealOps } from '@/lib/food/ops';
import { mealStockBackOps, mealUse, stockUseOps } from '@/lib/food/inventoryParts';
import { deleteUseOps } from '@/lib/food/stockMeals';
import { receiptSpendDeleteOps, spendEntries, unbuyOps } from '@/pages/money/model';
import type { Expense, Meal } from '@/lib/food/types';

const TZ = 'Asia/Kuala_Lumpur';
const NOW = new Date('2026-12-10T04:00:00Z');
const DAY = '2026-12-10';
const item = (o: Partial<Item>): Item => ({ id: 'milo', name: 'Milo', category: 'pantry', unit: 'pack', qty: 1, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01T00:00:00Z', ...o }) as Item;
const start = (...items: Item[]): Tables => ({ ...emptyTables(), items });
const tap = (t: Tables, qty: number, unitPrice: number, date = DAY) => applyOps(t, buyItem(t.items[0]!, { qty, unitPrice, store: 'Lotus', date }, { memberId: 'm1', now: NOW }));
const line = (o: Partial<ReviewLine> = {}): ReviewLine => ({ key: 'a', name: 'Milo 1kg', qty: 1, totalSen: 2190, kind: 'grocery', itemId: 'milo', ...o });
const scan = (t: Tables, lines: ReviewLine[], date = DAY) =>
  planReceiptSave({ lines, store: 'Lotus', date, tz: TZ, now: NOW.getTime(), memberId: 'm1', scope: 'household', category: '', items: t.items, shopping: [], purchases: t.purchases });
const spent = (t: Tables) => spendEntries(t.purchases, t.expenses, TZ).reduce((s, e) => s + e.sen, 0);

describe('tapped Bought, then scanned the receipt', () => {
  it('counts the stock and the money once, with the receipt price', () => {
    const t = tap(start(item({})), 1, 20);
    const p = scan(t, [line()]);
    const after = applyOps(t, p.ops);
    expect(after.items[0]).toMatchObject({ qty: 2, defaultPrice: 21.9 });
    expect(after.purchases).toHaveLength(1);
    expect(after.purchases[0]).toMatchObject({ total: 21.9, receiptId: p.receiptId });
    expect(after.events.filter((e) => e.type === 'bought')).toHaveLength(1);
    expect(spent(after)).toBe(2190);
    expect(p).toMatchObject({ already: 1, restocked: 0 });
    // One Undo goes back to the tapped purchase exactly.
    expect(applyOps(after, invertOps(t, p.ops))).toEqual(t);
  });
  it('adds only the packs the receipt has on top', () => {
    const t = tap(start(item({})), 1, 20);
    const after = applyOps(t, scan(t, [line({ qty: 3, totalSen: 6000 })]).ops);
    expect(after.items[0]!.qty).toBe(4);
    expect(after.purchases).toHaveLength(1);
    expect(after.purchases[0]).toMatchObject({ qty: 3, unitPrice: 20, total: 60 });
  });
  it('splits the price over two taps and never takes stock away', () => {
    const t = tap(tap(start(item({ qty: 0 })), 1, 5), 1, 5);
    const after = applyOps(t, scan(t, [line({ qty: 2, totalSen: 1001 })]).ops);
    expect(after.items[0]!.qty).toBe(2);
    expect(after.purchases.reduce((s, p) => s + Math.round(p.total * 100), 0)).toBe(1001);
    const weighed = tap(start(item({ qty: 0 })), 1, 5);
    expect(applyOps(weighed, scan(weighed, [line({ qty: 0.45, totalSen: 700 })]).ops).items[0]!.qty).toBe(1);
  });
  it('another day, or a purchase already on a receipt, is a new purchase', () => {
    const t = tap(start(item({})), 1, 20, '2026-12-08');
    expect(applyOps(t, scan(t, [line()]).ops).items[0]!.qty).toBe(3);
    const first = applyOps(start(item({})), scan(start(item({})), [line()]).ops);
    expect(applyOps(first, scan(first, [line()]).ops).items[0]!.qty).toBe(3);
  });
  it('two receipt lines of one item use the tapped purchase once', () => {
    const t = tap(start(item({ qty: 0 })), 1, 20);
    const after = applyOps(t, scan(t, [line(), line({ key: 'b' })]).ops);
    expect(after.items[0]!.qty).toBe(2);
    expect(after.purchases).toHaveLength(2);
  });
});

describe('deleting a receipt spend', () => {
  const del = (t: Tables) => receiptSpendDeleteOps(t.expenses[0] as Expense, t);
  it('takes back the stock and the history it added', () => {
    const t0 = start(item({}));
    const t = applyOps(t0, scan(t0, [line({ qty: 2, totalSen: 4380 })]).ops);
    const after = applyOps(t, del(t));
    expect(after.items[0]!.qty).toBe(1);
    expect(after.purchases).toEqual([]);
    expect(after.events).toEqual([]);
  });
  it('never goes below zero when some was used already', () => {
    const t0 = start(item({ qty: 0 }));
    let t = applyOps(t0, scan(t0, [line({ qty: 2, totalSen: 4380 })]).ops);
    t = applyOps(t, consumeItem(t.items[0]!, { memberId: 'm1', now: NOW }, 1.5));
    expect(applyOps(t, del(t)).items[0]!.qty).toBe(0);
  });
  it('also covers packs the receipt added on top of a tap', () => {
    const t0 = tap(start(item({ qty: 0 })), 1, 20);
    const t = applyOps(t0, scan(t0, [line({ qty: 3, totalSen: 6000 })]).ops);
    const after = applyOps(t, del(t));
    expect(after.items[0]!.qty).toBe(0);
    expect(after.events).toEqual([]);
  });
  it('older history without a link goes only when exactly one entry fits', () => {
    const p = { id: 'p1', itemId: 'milo', name: 'Milo', category: 'pantry', qty: 1, unitPrice: 5, total: 5, date: DAY } as Purchase;
    const ev = (id: string) => ({ id, itemId: 'milo', type: 'bought' as const, qty: 1, at: '2026-12-10T05:00:00Z' });
    const dels = (events: ReturnType<typeof ev>[]) => unbuyOps([p], [item({})], events).filter((o) => o.t === 'delete');
    expect(dels([ev('x')])).toHaveLength(1);
    expect(dels([ev('x'), ev('y')])).toHaveLength(0);
  });
});

describe('deleting a meal', () => {
  const meal = (o: Partial<Meal>): Meal => ({ id: 'meal1', memberId: 'm1', ts: NOW.getTime(), mealType: 'lunch', foodName: 'Toast', servingLabel: '', quantity: 1, unit: 'serving', portion: 'regular', nutritionSource: 'manual', confidence: 'high', source: 'text', ...o }) as Meal;
  const eaten = () => {
    const t = start(item({ id: 'bread', name: 'Gardenia', unit: 'loaf', usesPerUnit: 10 }));
    const r = stockUseOps([{ name: 'Gardenia', kcal: 80, qty: 2, itemId: 'bread' } as never], undefined, t.items, { memberId: 'm1', now: NOW });
    return applyOps(t, [...r.ops, { t: 'upsert', table: 'meals', row: { ...meal({ components: r.parts }) } as never }]);
  };
  it('puts back exactly what its foods took, once', () => {
    const t = eaten();
    expect(t.items[0]!.qty).toBeCloseTo(0.8);
    const m = t.meals[0]!;
    const after = applyOps(t, [...deleteMealOps(m), ...mealStockBackOps(m, t)]);
    expect(after.items[0]!.qty).toBeCloseTo(1);
    expect(after.events).toEqual([]);
    // The use was removed on the item page already (that gave the stock back).
    const gone = applyOps(t, deleteUseOps(t.events[0]!, [], false));
    expect(mealStockBackOps(m, gone)).toEqual([]);
  });
  it('deleting a "Log again" copy gives nothing back', () => {
    const t = eaten();
    const t2 = applyOps(t, duplicateMealOps(t.meals[0]!, NOW.getTime() + 1));
    expect(mealStockBackOps(t2.meals[1]!, t2)).toEqual([]);
    expect(mealStockBackOps(t2.meals[0]!, t2)).not.toEqual([]);
  });
  it('knows the "Used" tap behind a meal, unless someone else’s meal counts it too', () => {
    const t = applyOps(start(item({})), consumeItem(item({}), { memberId: 'm1', now: NOW }));
    const m = meal({ eventId: t.events[0]!.id });
    expect(mealUse(m, { ...t, meals: [m] })?.item.id).toBe('milo');
    expect(mealUse(m, { ...t, meals: [m, meal({ id: 'other', eventId: m.eventId })] })).toBeNull();
  });
  it('a meal taken off a receipt keeps the receipt total in step', () => {
    const spend = { id: 'e', amountSen: 1500, receiptId: 'r', lines: [{ name: 'Nasi', qty: 1, totalSen: 1000, kind: 'meal' as const, mealId: 'meal1' }, { name: 'Milo', qty: 1, totalSen: 500, kind: 'grocery' as const }] };
    expect(deleteReceiptLineMealOps(meal({ expenseId: 'e', priceSen: 1000 }), spend)).toContainEqual({ t: 'upsert', table: 'receipts', row: { id: 'r', total: 5, itemCount: 1 } });
    expect(deleteReceiptLineMealOps(meal({ expenseId: 'e', priceSen: 1000 }), { ...spend, amountSen: 1000, lines: [spend.lines[0]!] })).toContainEqual({ t: 'delete', table: 'receipts', id: 'r' });
  });
});

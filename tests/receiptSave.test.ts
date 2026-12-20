// The one receipt flow: review lines -> ONE spend with lines + restock + meals + shopping ticks.
import { describe, expect, it } from 'vitest';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Item, type Purchase, type ShoppingEntry, type Tables } from '@/lib/types';
import { findDuplicateReceipt, type ParsedReceipt } from '@/lib/receipt';
import { buildDraftLines, defaultReceiptCategory, planReceiptSave, receiptGroup, toReviewLines, type ReviewLine } from '@/lib/receiptSave';
import { adjustmentLine, linesTotalSen, receiptSpendDeleteOps, spendEntries } from '@/pages/money/model';
import type { Expense, Meal } from '@/lib/food/types';

const TZ = 'Asia/Kuala_Lumpur';
const ME = 'm1';
const NOW = Date.UTC(2026, 11, 17, 4);

const item = (over: Partial<Item>): Item => ({ id: 'x', name: 'x', category: 'pantry', unit: 'pack', qty: 0, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01T00:00:00Z', ...over }) as Item;
const oat = item({ id: 'oat', name: "Munchy's Oatkrunch", qty: 1 });
const prego = item({ id: 'prego', name: 'Prego Spaghetti Sauce', unit: 'jar', receiptNames: ['prego spag sauce 300g'] });

let seq = 0;
const ids = () => `id${++seq}`;

const grocery: ParsedReceipt = {
  store: 'Lotus',
  date: '2026-12-10',
  total: 21.1,
  items: [
    { name: 'OATKRUNCH 208G', qty: 1, unitPrice: 8.99, total: 8.99, category: 'pantry' },
    { name: 'Prego spaghetti sauce', rawName: 'PREGO SPAG SAUCE 300G', qty: 2, unitPrice: 6.5, total: 13, category: 'pantry' },
    { name: 'Discount Prego', qty: 1, unitPrice: -2, total: -2, discount: true },
    { name: 'Plastic bag', qty: 1, unitPrice: 0.2, total: 0.2 },
    { name: 'SST 6%', qty: 1, unitPrice: 0.91, total: 0.91 },
  ],
};

const plan = (lines: ReviewLine[], over: Partial<Parameters<typeof planReceiptSave>[0]> = {}) =>
  planReceiptSave({ lines, store: 'Lotus', date: '2026-12-10', tz: TZ, now: NOW, memberId: ME, scope: 'household', category: '', items: [oat, prego], shopping: [], newId: ids, ...over });

describe('review lines from a parsed receipt', () => {
  const drafts = buildDraftLines(grocery, [oat, prego], [], ids);

  it('spreads the discount into the item it follows (net prices) and keeps the total', () => {
    expect(drafts.map((d) => d.name)).not.toContain('Discount Prego');
    const p = drafts.find((d) => d.name.startsWith('Prego'))!;
    expect(p.amountSen).toBe(1100);
    expect(drafts.reduce((s, d) => s + d.amountSen, 0)).toBe(2110);
  });

  it('groups lines and matches: learned name exact, fuzzy asks first, fees are Other', () => {
    const by = Object.fromEntries(drafts.map((d) => [d.name, d]));
    expect(by['Prego spaghetti sauce']).toMatchObject({ kind: 'grocery', itemId: 'prego', how: 'learned', confirm: false });
    expect(by['OATKRUNCH 208G']).toMatchObject({ kind: 'grocery', itemId: 'oat', how: 'fuzzy', confirm: true, packG: 208 });
    expect(by['Plastic bag']!.kind).toBe('other');
    expect(by['SST 6%']!.kind).toBe('other');
  });

  it('puts takeaway food in Meals and services in Other', () => {
    expect(receiptGroup('Nasi lemak ayam')).toBe('meal');
    expect(receiptGroup('Teh tarik ais')).toBe('meal');
    expect(receiptGroup('Parking 2 hours')).toBe('other');
    expect(receiptGroup('Gardenia bread')).toBe('grocery');
    expect(receiptGroup('Nasi lemak ayam', undefined, true)).toBe('grocery');
  });

  it('keeps a discount it cannot place as an Other line', () => {
    const d = buildDraftLines({ items: [{ name: 'Member discount', qty: 1, unitPrice: -1, total: -1, discount: true }, { name: 'Service charge', qty: 1, unitPrice: 2, total: 2 }] }, [], [], ids);
    expect(d.find((x) => x.name === 'Discount')).toMatchObject({ kind: 'other', amountSen: -100 });
  });
});

describe('saving a receipt', () => {
  const lines: ReviewLine[] = [
    { key: 'g1', name: 'OATKRUNCH 208G', rawName: 'OATKRUNCH 208G', qty: 1, totalSen: 899, kind: 'grocery', itemId: 'oat', learn: true, packG: 208 },
    { key: 'g2', name: 'Prego spaghetti sauce', qty: 2, totalSen: 1100, kind: 'grocery', itemId: 'prego' },
    { key: 'g3', name: 'Dish sponge 3s', rawName: 'DISH SPONGE 3S', qty: 1, totalSen: 450, kind: 'grocery', addNew: true },
    { key: 'g4', name: 'Kopiko candy', qty: 1, totalSen: 150, kind: 'grocery' },
    { key: 'm1', name: 'Nasi lemak ayam', qty: 1, totalSen: 850, kind: 'meal', log: true, nutrition: { servingLabel: '1 plate', kcal: 640, proteinG: 20, carbsG: 80, fatG: 25, nutritionSource: 'reference-estimate', confidence: 'medium' } },
    { key: 'm2', name: 'Teh tarik', qty: 1, totalSen: 250, kind: 'meal', log: false },
    { key: 'o1', name: 'SST 6%', qty: 1, totalSen: 91, kind: 'other' },
  ];
  const shopping: ShoppingEntry[] = [
    { id: 's1', itemId: 'oat', name: "Munchy's Oatkrunch", qty: 1, addedBy: ME, addedAt: '2026-12-01T00:00:00Z' } as unknown as ShoppingEntry,
    { id: 's2', itemId: 'other', name: 'Milk', qty: 1, addedBy: ME, addedAt: '2026-12-01T00:00:00Z' } as unknown as ShoppingEntry,
  ];
  const run = () => {
    const base: Tables = { ...emptyTables(), items: [oat, prego], shopping };
    const p = plan(lines, { shopping, paymentMethod: 'Maybank card' });
    return { p, t: applyOps(base, p.ops) };
  };

  it('writes ONE spend whose lines add up to its amount', () => {
    const { p, t } = run();
    expect(t.expenses).toHaveLength(1);
    const e = t.expenses[0]!;
    expect(e.amountSen).toBe(899 + 1100 + 450 + 150 + 850 + 250 + 91);
    expect(linesTotalSen(e.lines)).toBe(e.amountSen);
    expect(e).toMatchObject({ source: 'receipt', receiptId: p.receiptId, merchant: 'Lotus', paymentMethod: 'Maybank card', scope: 'household' });
    expect(e.lines!.map((l) => l.kind)).toEqual(['grocery', 'grocery', 'grocery', 'grocery', 'meal', 'meal', 'other']);
    expect(t.receipts).toEqual([expect.objectContaining({ id: p.receiptId, total: 37.9, itemCount: 7 })]);
  });

  it('defaults the category from the lines, or uses the pick', () => {
    expect(run().t.expenses[0]!.category).toBe('Groceries');
    expect(plan(lines, { category: 'Shopping' }).ops.find((o) => o.t === 'upsert' && o.table === 'expenses')!).toMatchObject({ row: { category: 'Shopping' } });
    expect(defaultReceiptCategory([{ kind: 'meal', totalSen: 900 }, { kind: 'grocery', totalSen: 300 }])).toBe('Food & Drinks');
    expect(defaultReceiptCategory([{ kind: 'grocery', totalSen: 900 }, { kind: 'other', totalSen: 50 }])).toBe('Groceries');
  });

  it('restocks matched items (purchase with unit price, store, receipt, bought event, last price)', () => {
    const { p, t } = run();
    expect(t.items.find((i) => i.id === 'oat')!.qty).toBe(2);
    expect(t.items.find((i) => i.id === 'prego')!.qty).toBe(2);
    const pp = t.purchases.find((x) => x.itemId === 'prego')!;
    expect(pp).toMatchObject({ qty: 2, unitPrice: 5.5, total: 11, store: 'Lotus', date: '2026-12-10', receiptId: p.receiptId, paymentMethod: 'Maybank card' });
    expect(t.items.find((i) => i.id === 'prego')).toMatchObject({ defaultPrice: 5.5, defaultStore: 'Lotus' });
    expect(t.events.filter((ev) => ev.type === 'bought').map((ev) => ev.itemId).sort()).toEqual([expect.any(String), 'oat', 'prego'].sort());
    expect(p.restocked).toBe(3);
  });

  it('fills packG when empty, learns the confirmed receipt name', () => {
    const { t } = run();
    const o = t.items.find((i) => i.id === 'oat')!;
    expect(o.packG).toBe(208);
    expect(o.receiptNames).toContain('oatkrunch 208g');
  });

  it('adds new lines as items that need details, and leaves unticked ones on the spend only', () => {
    const { p, t } = run();
    expect(p.added).toBe(1);
    const sponge = t.items.find((i) => i.name === 'Dish sponge 3s')!;
    expect(sponge).toMatchObject({ needsDetails: true, qty: 1, defaultStore: 'Lotus' });
    expect(sponge.receiptNames).toEqual(['dish sponge 3s']);
    expect(t.items.some((i) => i.name === 'Kopiko candy')).toBe(false);
    expect(t.purchases.some((x) => x.name === 'Kopiko candy')).toBe(false);
    expect(t.expenses[0]!.lines!.find((l) => l.name === 'Kopiko candy')).toMatchObject({ kind: 'grocery', totalSen: 150 });
  });

  it('ticks off the shopping list entries of restocked items', () => {
    const { t } = run();
    expect(t.shopping.map((s) => s.id)).toEqual(['s2']);
  });

  it('logs meals with their own price, linked to the receipt spend', () => {
    const { p, t } = run();
    expect(p.meals).toBe(1);
    expect(t.meals).toHaveLength(1);
    expect(t.meals[0]).toMatchObject({ foodName: 'Nasi lemak ayam', priceSen: 850, expenseId: p.expenseId, source: 'receipt', kcal: 640, memberId: ME });
    expect(p.mealIds.m1).toBe(t.meals[0]!.id);
    const line = t.expenses[0]!.lines!.find((l) => l.name === 'Nasi lemak ayam')!;
    expect(line.mealId).toBe(t.meals[0]!.id);
    // Not logged: stays a meal line on the spend, no meal row.
    expect(t.expenses[0]!.lines!.find((l) => l.name === 'Teh tarik')!.mealId).toBeUndefined();
  });

  it('links a meal that is already logged instead of adding one', () => {
    const meal: Meal = { id: 'meal1', memberId: ME, ts: NOW, mealType: 'Lunch', foodName: 'Nasi dagang', servingLabel: '1 plate', quantity: 1, unit: 'serving', portion: 'regular', nutritionSource: 'manual', confidence: 'high', kcal: 600 } as Meal;
    const base: Tables = { ...emptyTables(), meals: [meal] };
    const p = plan([{ key: 'k', name: 'Nasi dagang', qty: 1, totalSen: 900, kind: 'meal', linkMealId: 'meal1' }], { items: [] });
    const t = applyOps(base, p.ops);
    expect(t.meals).toHaveLength(1);
    expect(t.meals[0]).toMatchObject({ id: 'meal1', kcal: 600, priceSen: 900, expenseId: p.expenseId });
    expect(t.expenses[0]!.lines![0]!.mealId).toBe('meal1');
    expect(p.meals).toBe(0);
  });

  it('round-trips the review screen lines', () => {
    const drafts = buildDraftLines(grocery, [oat, prego], [], ids);
    const p = plan(toReviewLines(drafts));
    expect(p.amountSen).toBe(2110);
    // A first-time fuzzy match that wasn't confirmed doesn't learn the name.
    const oatOps = p.ops.filter((o) => o.t === 'upsert' && o.table === 'items' && (o.row as { id: string }).id === 'oat');
    expect(oatOps.some((o) => 'receiptNames' in (o as { row: object }).row)).toBe(false);
  });
});

describe('already saved and Money totals', () => {
  it('warns when the same store, date and total was saved before', () => {
    const p = plan([{ key: 'a', name: 'Milo 1kg', qty: 1, totalSen: 2190, kind: 'grocery', itemId: 'oat' }]);
    const t = applyOps({ ...emptyTables(), items: [oat] }, p.ops);
    expect(findDuplicateReceipt(t, { store: 'LOTUS', date: '2026-12-10', totalSen: 2190, tz: TZ })).toMatchObject({ date: '2026-12-10', totalSen: 2190 });
    expect(findDuplicateReceipt(t, { store: 'Lotus', date: '2026-12-10', totalSen: 2390, tz: TZ })).toBeNull();
    expect(findDuplicateReceipt(t, { store: 'Lotus', date: '2026-12-11', totalSen: 2190, tz: TZ })).toBeNull();
  });

  it('counts a receipt once in Money (the spend, not its grocery purchases)', () => {
    const p = plan([
      { key: 'a', name: 'Milo 1kg', qty: 1, totalSen: 2190, kind: 'grocery', itemId: 'oat' },
      { key: 'b', name: 'Bag', qty: 1, totalSen: 20, kind: 'other' },
    ]);
    const t = applyOps({ ...emptyTables(), items: [oat] }, p.ops);
    const old: Purchase = { id: 'old', itemId: 'oat', name: 'Oat', qty: 1, unitPrice: 9, total: 9, date: '2026-12-01', receiptId: 'r-old' } as Purchase;
    const entries = spendEntries([...t.purchases, old], t.expenses, TZ);
    expect(entries.reduce((s, e) => s + e.sen, 0)).toBe(2210 + 900);
  });

  it('deleting the receipt spend also removes its purchases and receipt row', () => {
    const p = plan([{ key: 'a', name: 'Milo 1kg', qty: 1, totalSen: 2190, kind: 'grocery', itemId: 'oat' }]);
    const t = applyOps({ ...emptyTables(), items: [oat] }, p.ops);
    const e = t.expenses[0]! as Expense;
    const ops = receiptSpendDeleteOps(e, t);
    expect(ops).toEqual(expect.arrayContaining([{ t: 'delete', table: 'purchases', id: t.purchases[0]!.id }, { t: 'delete', table: 'receipts', id: p.receiptId }]));
    // A plain spend: nothing extra.
    expect(receiptSpendDeleteOps({ id: 'e', receiptId: undefined, lines: undefined }, t)).toEqual([]);
  });

  it('an edited total gets an adjustment line so the lines add up again', () => {
    const lines = [{ name: 'A', qty: 1, totalSen: 1000, kind: 'grocery' as const }];
    const adj = adjustmentLine(1250 - linesTotalSen(lines));
    expect(adj).toEqual({ name: 'Adjustment', qty: 1, totalSen: 250, kind: 'other' });
    expect(linesTotalSen([...lines, adj])).toBe(1250);
    expect(adjustmentLine(-50).name).toBe('Discount');
  });
});

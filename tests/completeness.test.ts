import { describe, expect, it } from 'vitest';
import { itemsWithUsage, missingDetails, missingLabel, needsDetails, usageKnown } from '@/lib/completeness';
import { guessUnit, isFeeLine } from '@/lib/receipt';
import { planReceiptSave } from '@/lib/receiptSave';
import { buildMembers, buildSampleData } from '@/lib/seed';
import type { Item, ItemEvent } from '@/lib/types';

const full = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Beras wangi',
  category: 'pantry',
  locationId: 'l1',
  unit: 'kg',
  qty: 5,
  lowThreshold: 1,
  useStep: 1,
  lifetimeDays: 30,
  unitKcal: 3600,
  defaultPrice: 28,
  imageUrl: 'x.jpg',
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});

describe('missingDetails', () => {
  it('a complete item is missing nothing', () => {
    expect(missingDetails(full())).toEqual([]);
    expect(needsDetails(full())).toBe(false);
  });

  it('lists what is missing, most useful first', () => {
    const it1 = full({ category: 'other', locationId: '', lifetimeDays: undefined, unitKcal: undefined, defaultPrice: undefined, imageUrl: '' });
    // "other" is not a food category, so nutrition is not asked for.
    expect(missingDetails(it1)).toEqual(['category', 'location', 'usage', 'price', 'photo']);
    expect(missingLabel(missingDetails(full({ unitKcal: 0, lifetimeDays: 0 })))).toBe('Missing: usage, nutrition');
    expect(missingLabel([])).toBe('');
  });

  it('nutrition only for food categories', () => {
    expect(missingDetails(full({ category: 'fresh', unitKcal: undefined }))).toEqual(['nutrition']);
    expect(missingDetails(full({ category: 'beverages', unitKcal: undefined }))).toEqual(['nutrition']);
    expect(missingDetails(full({ category: 'cleaning', unitKcal: undefined }))).toEqual([]);
  });

  it('usage is known from an estimate, routine, portions, uses per pack or history', () => {
    const bare = full({ lifetimeDays: undefined });
    expect(usageKnown(bare)).toBe(false);
    expect(usageKnown(bare, true)).toBe(true);
    expect(usageKnown({ ...bare, routine: 'am' })).toBe(true);
    expect(usageKnown({ ...bare, usesPerUnit: 14 })).toBe(true);
    expect(usageKnown({ ...bare, usesPerPack: 60 })).toBe(true);
    expect(missingDetails(bare, { hasHistory: true })).toEqual([]);
    const ev = (type: ItemEvent['type'], itemId: string): ItemEvent => ({ id: type + itemId, itemId, type, qty: 1, at: '' });
    expect([...itemsWithUsage([ev('bought', 'a'), ev('used', 'b'), ev('opened', 'c'), ev('counted', 'd')])].sort()).toEqual(['b', 'c', 'd']);
  });

  it('a missing photo alone does not need details; the receipt flag always does; archived never', () => {
    expect(needsDetails(full({ imageUrl: '' }))).toBe(false);
    expect(needsDetails(full({ needsDetails: true }))).toBe(true);
    expect(needsDetails(full({ locationId: '' }))).toBe(true);
    expect(needsDetails(full({ locationId: '', archived: true }))).toBe(false);
  });

  it('the sample household is mostly complete (the badge stays quiet)', () => {
    const t = buildSampleData(buildMembers(['A', 'B']), new Date('2026-12-16T12:00:00'));
    const hist = itemsWithUsage(t.events);
    const flagged = t.items.filter((i) => needsDetails(i, missingDetails(i, { hasHistory: hist.has(i.id) })));
    expect(flagged.length).toBeLessThanOrEqual(Math.ceil(t.items.length / 2));
  });
});

describe('receipt: new items', () => {
  it('guesses a unit from the name', () => {
    expect(guessUnit('Susu segar 1L')).toBe('bottle');
    expect(guessUnit('Beras wangi 5kg')).toBe('pack');
    expect(guessUnit('Sardin ayam brand')).toBe('can');
    expect(guessUnit('Telur gred A')).toBe('pcs');
    expect(guessUnit('Bawang')).toBe('pcs');
  });

  it('spots fees, tax and bags', () => {
    expect(['SST 6%', 'Rounding adj', 'Beg plastik', 'Service charge 10%', 'Delivery fee'].every(isFeeLine)).toBe(true);
    expect(['Milo 1kg', 'Telur gred A', 'Roti Gardenia'].some(isFeeLine)).toBe(false);
  });

  it('creates new lines as flagged items with price, store and category, and links the purchase', () => {
    const plan = planReceiptSave({
      lines: [
        { key: 'a', name: 'Serum vitamin C', qty: 1, totalSen: 3990, kind: 'grocery', addNew: true, category: 'skincare' },
        { key: 'b', name: 'Tepung gandum 1kg', qty: 2, totalSen: 700, kind: 'grocery', addNew: true },
        { key: 'c', name: 'Beg plastik', qty: 1, totalSen: 20, kind: 'other' },
      ],
      store: 'Lotus',
      date: '2026-12-16',
      memberId: 'm1',
      scope: 'household',
      category: 'Groceries',
      items: [],
      shopping: [],
      tz: 'Asia/Kuala_Lumpur',
      now: new Date('2026-12-16T12:00:00').getTime(),
    });
    expect(plan.added).toBe(2);
    const rows = (table: string) => plan.ops.flatMap((o) => (o.t === 'upsert' && o.table === table ? [o.row as Record<string, unknown>] : []));
    const created = rows('items').filter((r) => 'name' in r) as unknown as Item[];
    expect(created.map((i) => [i.name, i.category, i.unit, i.needsDetails, i.defaultStore])).toEqual([
      ['Serum vitamin C', 'skincare', 'pcs', true, 'Lotus'],
      ['Tepung gandum 1kg', 'pantry', 'pack', true, 'Lotus'],
    ]);
    const purchases = rows('purchases');
    expect(purchases.find((p) => p.name === 'Tepung gandum 1kg')?.itemId).toBe(created[1]!.id);
    // The bag is an Other line on the spend, not a purchase.
    expect(purchases.find((p) => p.name === 'Beg plastik')).toBeUndefined();
    expect(plan.lines.find((l) => l.name === 'Beg plastik')).toMatchObject({ kind: 'other', totalSen: 20 });
    // buyItem stores the price on the new item.
    expect(rows('items').find((r) => r.id === created[0]!.id && 'defaultPrice' in r)?.defaultPrice).toBe(39.9);
  });
});

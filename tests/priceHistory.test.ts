import { describe, expect, it } from 'vitest';
import { cheapestLabel, priceChange, priceChangeLabel, priceChangeNote, priceHistory } from '@/lib/priceHistory';
import type { Purchase } from '@/lib/types';

let n = 0;
const p = (date: string, unitPrice: number, store?: string, extra: Partial<Purchase> = {}): Purchase => ({
  id: `p${++n}`,
  itemId: 'milo',
  name: 'Milo',
  category: 'beverages',
  qty: 1,
  unitPrice,
  total: unitPrice,
  date,
  store,
  ...extra,
});

const now = new Date('2026-12-20T12:00:00');

describe('priceHistory', () => {
  const purchases = [
    p('2026-03-01', 6.5, 'Mydin'), // older than 6 months: not in the cheapest window
    p('2026-09-10', 7.49, "Lotus's"),
    p('2026-10-02', 8.2, 'AEON'),
    p('2026-11-15', 7.9, "Lotus's"),
    p('2026-12-18', 8.4, 'AEON'),
    p('2026-12-19', 3, 'AEON', { itemId: 'other' }),
    p('2026-12-19', 0, 'AEON'), // no price: ignored
  ];

  it('gives the last price, the change since the one before, and the cheapest shop lately', () => {
    const h = priceHistory(purchases, 'milo', { now });
    expect(h.points.map((x) => x.unitPrice)).toEqual([8.4, 7.9, 8.2, 7.49, 6.5]);
    expect(h.last).toMatchObject({ date: '2026-12-18', store: 'AEON', unitPrice: 8.4 });
    expect(h.previous?.unitPrice).toBe(7.9);
    expect(h.change).toEqual({ amount: 0.5, pct: 6.3, dir: 'up', from: 7.9 });
    expect(h.cheapest).toEqual({ store: "Lotus's", unitPrice: 7.49, date: '2026-09-10' });
    expect(h.storesSeen).toBe(2);
    expect(cheapestLabel(h.cheapest!)).toBe("Cheapest at Lotus's, RM 7.49");
    expect(priceChangeLabel(h.change!)).toBe('Up RM 0.50 (6.3%)');
  });

  it('has no cheapest line with only one shop, and no change with one purchase', () => {
    const h = priceHistory([p('2026-12-01', 5, 'AEON'), p('2026-12-10', 5, 'aeon')], 'milo', { now });
    expect(h.cheapest).toBeNull();
    expect(h.change).toBeNull();
    const one = priceHistory([p('2026-12-01', 5, 'AEON')], 'milo', { now });
    expect(one.last?.unitPrice).toBe(5);
    expect(one.previous).toBeUndefined();
    expect(priceHistory([], 'milo').points).toEqual([]);
  });

  it('keeps list order for two purchases on the same day', () => {
    const h = priceHistory([p('2026-12-10', 5, 'A'), p('2026-12-10', 4, 'B')], 'milo', { now });
    expect(h.last?.unitPrice).toBe(4);
    expect(h.change).toMatchObject({ dir: 'down', amount: -1, pct: -20 });
    expect(priceChangeLabel(h.change!, { pct: false })).toBe('Down RM 1.00');
  });
});

describe('priceChange', () => {
  it('ignores sub-sen noise and missing prices', () => {
    expect(priceChange(7.9, 7.901)).toBeNull();
    expect(priceChange(0, 5)).toBeNull();
    expect(priceChange(2, 2.5)).toEqual({ amount: 0.5, pct: 25, dir: 'up', from: 2 });
  });
});

describe('priceChangeNote', () => {
  const purchases = [p('2026-11-01', 7.9, "Lotus's"), p('2026-12-01', 8.4, 'AEON', { receiptId: 'r9' })];
  it('compares a review line with the last purchase', () => {
    expect(priceChangeNote(purchases, 'milo', 8.9)).toBe('Up RM 0.50 since last time');
    expect(priceChangeNote(purchases, 'milo', 8.1)).toBe('Down RM 0.30 since last time');
    expect(priceChangeNote(purchases, 'milo', 8.4)).toBe('');
  });
  it('skips the receipt being edited, unknown items and missing prices', () => {
    expect(priceChangeNote(purchases, 'milo', 8.4, { excludeReceiptId: 'r9' })).toBe('Up RM 0.50 since last time');
    expect(priceChangeNote(purchases, 'nope', 8.4)).toBe('');
    expect(priceChangeNote(purchases, undefined, 8.4)).toBe('');
    expect(priceChangeNote(purchases, 'milo', 0)).toBe('');
  });
});

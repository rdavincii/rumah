import { describe, expect, it } from 'vitest';
import { buyItem } from '@/lib/actions';
import { forecast } from '@/lib/predict';
import { endTripOps, purchaseTimes, skipActive, skipTripOps, tripFinished, unskipOps } from '@/lib/shoppingTrip';
import type { Item, ItemEvent, ShoppingEntry } from '@/lib/types';

const NOW = new Date('2026-12-16T12:00:00');
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Milk',
  category: 'pantry',
  unit: 'carton',
  qty: 0,
  lowThreshold: 1,
  useStep: 1,
  createdAt: at(-2000),
  ...over,
});
const bought = (h: number, itemId = 'other'): ItemEvent => ({ id: `b${h}`, itemId, type: 'bought', qty: 1, at: at(h) });

describe('skipActive', () => {
  it('is off without a skip', () => {
    expect(skipActive(item(), [], NOW)).toBe(false);
  });

  it('holds until a purchase after the skip, through the day of that purchase', () => {
    const it1 = item({ skipTripAt: at(-48) });
    expect(skipActive(it1, [], NOW)).toBe(true);
    // A purchase before the skip does not end it.
    expect(skipActive(it1, purchaseTimes([bought(-72)]), NOW)).toBe(true);
    // Shopping today: still skipped while you are at the shop.
    expect(skipActive(it1, purchaseTimes([bought(-1)]), NOW)).toBe(true);
    // The trip was yesterday: it is back.
    expect(skipActive(it1, purchaseTimes([bought(-24)]), NOW)).toBe(false);
  });

  it('keeps a skipped item off the auto list until then', () => {
    const it1 = item({ skipTripAt: at(-2) });
    expect(forecast(item(), [], { now: NOW }).needsRestock).toBe(true);
    const f = forecast(it1, [], { now: NOW, purchases: [] });
    expect(f.skipped).toBe(true);
    expect(f.needsRestock).toBe(false);
    const later = new Date(NOW.getTime() + 2 * 86_400_000);
    expect(forecast(it1, [], { now: later, purchases: [at(1)] }).needsRestock).toBe(true);
  });

  it('without every purchase, only its own purchases count', () => {
    const it1 = item({ skipTripAt: at(-50) });
    expect(forecast(it1, [bought(-30, 'other')], { now: NOW }).skipped).toBe(true);
    expect(forecast(it1, [bought(-30, 'i1')], { now: NOW }).skipped).toBe(false);
  });
});

describe('ops', () => {
  const shopping: ShoppingEntry[] = [
    { id: 's1', itemId: 'i1', qty: 1, checked: false, createdAt: at(-5) },
    { id: 's2', text: 'Bread', qty: 1, checked: false, createdAt: at(-5) },
  ];

  it('skip sets the time and takes its list entry off', () => {
    expect(skipTripOps(item(), shopping, NOW)).toEqual([
      { t: 'upsert', table: 'items', row: { id: 'i1', skipTripAt: NOW.toISOString() } },
      { t: 'delete', table: 'shopping', id: 's1' },
    ]);
  });

  it('unskip and end of trip clear it', () => {
    expect(unskipOps(item())).toEqual([{ t: 'upsert', table: 'items', row: { id: 'i1', skipTripAt: '' } }]);
    const ops = endTripOps([item({ skipTripAt: at(-1) }), item({ id: 'i2' }), item({ id: 'i3', skipTripAt: at(-3) })]);
    expect(ops.map((o) => (o as { row: { id: string } }).row.id)).toEqual(['i1', 'i3']);
  });

  it('buying the item clears its skip', () => {
    const ops = buyItem(item({ skipTripAt: at(-1) }), { qty: 1, unitPrice: 0 }, { memberId: 'm1' });
    const patch = ops.find((o) => o.t === 'upsert' && o.table === 'items');
    expect((patch as { row: Record<string, unknown> }).row.skipTripAt).toBe('');
  });
});

describe('tripFinished', () => {
  const skipped = [item({ skipTripAt: at(-5) })];
  it('needs an empty list and a purchase since the skip', () => {
    expect(tripFinished(2, skipped, [at(-1)])).toBe(false);
    expect(tripFinished(0, skipped, [])).toBe(false);
    expect(tripFinished(0, skipped, [at(-10)])).toBe(false);
    expect(tripFinished(0, skipped, [at(-1)])).toBe(true);
    expect(tripFinished(0, [], [at(-1)])).toBe(false);
  });
});

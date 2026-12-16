import { describe, expect, it } from 'vitest';
import { forecast, historyRate, suggestedBuyQty, daysLeftLabel } from '@/lib/predict';
import type { Item, ItemEvent } from '@/lib/types';

const NOW = new Date('2026-12-16T12:00:00');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Rice',
  category: 'pantry',
  unit: 'kg',
  qty: 5,
  lowThreshold: 1,
  useStep: 1,
  createdAt: daysAgo(100),
  ...over,
});
let n = 0;
const ev = (type: ItemEvent['type'], qty: number, ago: number, itemId = 'i1'): ItemEvent => ({
  id: `e${n++}`,
  itemId,
  type,
  qty,
  at: daysAgo(ago),
});

describe('historyRate', () => {
  it('returns null without enough history', () => {
    expect(historyRate([], NOW)).toBeNull();
    expect(historyRate([ev('bought', 5, 2), ev('used', 1, 1)], NOW)).toBeNull(); // span < 3 days
  });

  it('ignores consumption at the very first event and divides by the span', () => {
    const r = historyRate([ev('used', 9, 30), ev('bought', 10, 30), ev('used', 2, 20), ev('used', 2, 10), ev('finished', 2, 5)], NOW);
    // first event (used 9 at day 30) only marks the start. 2 + 2 + 2 = 6 over 30 days.
    expect(r?.spanDays).toBeCloseTo(30);
    // second event at same time is a bought (not consumption): 6 units / 30 days
    expect(r?.rate).toBeCloseTo(6 / 30);
  });

  it('counts downward stock corrections as usage but not expired', () => {
    const r = historyRate([ev('bought', 10, 20), ev('adjusted', -4, 10), ev('adjusted', 3, 8), ev('expired', 3, 5)], NOW);
    expect(r?.rate).toBeCloseTo(4 / 20);
  });

  it('ignores events older than the window', () => {
    expect(historyRate([ev('bought', 5, 400), ev('used', 5, 300)], NOW)).toBeNull();
  });
});

describe('forecast', () => {
  it('uses history rate for status and dates', () => {
    const events = [ev('bought', 10, 40), ev('used', 5, 30), ev('used', 5, 1)]; // 10 over 40d = 0.25/day
    const f = forecast(item({ qty: 1.5, lowThreshold: 0 }), events, { now: NOW, defaultBufferDays: 2 });
    expect(f.rateSource).toBe('history');
    expect(f.daysLeft).toBeCloseTo(6);
    expect(f.status).toBe('soon'); // 6 <= 2 + 7
    expect(f.needsRestock).toBe(false);
    expect(f.buyBy!.getTime()).toBeCloseTo(NOW.getTime() + 4 * 86_400_000, -3);
  });

  it('falls back to lifetime estimate and blends with short history', () => {
    const est = forecast(item({ qty: 2, lifetimeDays: 10 }), [], { now: NOW });
    expect(est.rateSource).toBe('estimate');
    expect(est.daysLeft).toBeCloseTo(20);

    const blend = forecast(item({ qty: 2, lifetimeDays: 10 }), [ev('bought', 4, 7), ev('used', 2, 1)], { now: NOW });
    expect(blend.rateSource).toBe('blend');
    // hist = 2/7, est = 0.1, w = 7/21
    expect(blend.ratePerDay).toBeCloseTo((2 / 7) * (1 / 3) + 0.1 * (2 / 3));
  });

  it('marks out / low and restock needs, honouring snooze and archive', () => {
    expect(forecast(item({ qty: 0 }), [], { now: NOW }).status).toBe('out');
    const low = forecast(item({ qty: 1, lowThreshold: 1 }), [], { now: NOW });
    expect(low.status).toBe('low');
    expect(low.needsRestock).toBe(true);
    expect(forecast(item({ qty: 0, snoozeUntil: '2026-12-20' }), [], { now: NOW }).needsRestock).toBe(false);
    expect(forecast(item({ qty: 0, snoozeUntil: '2026-12-10' }), [], { now: NOW }).needsRestock).toBe(true);
    expect(forecast(item({ qty: 0, archived: true }), [], { now: NOW }).needsRestock).toBe(false);
  });

  it('flags expiring and expired stock', () => {
    expect(forecast(item({ expiryDate: '2026-12-18' }), [], { now: NOW }).expiry).toBe('expiring');
    expect(forecast(item({ expiryDate: '2026-12-15' }), [], { now: NOW }).expiry).toBe('expired');
    expect(forecast(item({ expiryDate: '2026-12-30' }), [], { now: NOW }).expiry).toBeNull();
    expect(forecast(item({ qty: 0, expiryDate: '2026-12-15' }), [], { now: NOW }).expiry).toBeNull();
  });

  it('computes purchase cadence and only uses own events', () => {
    const events = [ev('bought', 1, 60), ev('bought', 1, 30), ev('bought', 1, 0), ev('bought', 1, 5, 'other')];
    const f = forecast(item(), events, { now: NOW });
    expect(f.avgDaysBetweenPurchases).toBeCloseTo(30);
    expect(f.lastBought).toBe(events[2]!.at);
  });
});

describe('helpers', () => {
  it('suggests enough until the next usual purchase', () => {
    const it1 = item({ qty: 0, lowThreshold: 0 });
    expect(suggestedBuyQty(it1, forecast(it1, [], { now: NOW }))).toBe(1);
    const it2 = item({ qty: 0, lifetimeDays: 7 });
    expect(suggestedBuyQty(it2, forecast(it2, [], { now: NOW }))).toBe(2); // 14 days / 7
    const milk = item({ qty: 0, category: 'fresh', lifetimeDays: 2 });
    expect(suggestedBuyQty(milk, forecast(milk, [], { now: NOW }))).toBe(4); // capped at a week
  });

  it('labels days left', () => {
    expect(daysLeftLabel(forecast(item({ qty: 0 }), [], { now: NOW }))).toBe('Out of stock');
    expect(daysLeftLabel(forecast(item({ qty: 4, lifetimeDays: 1 }), [], { now: NOW }))).toBe('~4 days left');
    expect(daysLeftLabel(forecast(item(), [], { now: NOW }))).toBe('No usage data yet');
  });
});

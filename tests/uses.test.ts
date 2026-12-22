import { describe, expect, it } from 'vitest';
import { forecast } from '@/lib/predict';
import { countUseOps, packUses, predictUses, useRate, usesLeftLabel } from '@/lib/uses';
import { skincareCountId, skincareCountOps } from '@/lib/me/skincareUsage';
import type { Item, ItemEvent } from '@/lib/types';

const NOW = new Date('2026-12-16T12:00:00');
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  name: 'Serum',
  category: 'pantry',
  unit: 'bottle',
  qty: 1,
  lowThreshold: 0,
  useStep: 1,
  createdAt: daysAgo(200),
  countUses: true,
  ...over,
});
let n = 0;
const ev = (type: ItemEvent['type'], qty: number, ago: number, itemId = 'i1'): ItemEvent => ({ id: `e${n++}`, itemId, type, qty, at: daysAgo(ago) });
const uses = (count: number, fromAgo: number, toAgo: number): ItemEvent[] =>
  Array.from({ length: count }, (_, k) => ev('counted', 1, fromAgo - ((fromAgo - toAgo) * k) / Math.max(1, count - 1)));

describe('packUses', () => {
  it('counts uses on the pack in use and records finished packs', () => {
    const events = [...uses(30, 100, 70), ev('finished', 1, 69), ...uses(40, 68, 30), ev('finished', 1, 29), ...uses(5, 10, 1)];
    expect(packUses(item(), events)).toEqual({ current: 5, packs: [30, 40] });
  });

  it('a thrown-away pack resets the count but is not history', () => {
    const events = [...uses(10, 20, 15), ev('expired', 1, 14), ...uses(3, 5, 1)];
    expect(packUses(item(), events)).toEqual({ current: 3, packs: [] });
  });

  it('a stock drop ends a whole-unit pack, but not a portion item', () => {
    const events = [...uses(12, 20, 10), ev('used', 1, 9), ...uses(2, 5, 1)];
    expect(packUses(item(), events)).toEqual({ current: 2, packs: [12] });
    expect(packUses(item({ usesPerUnit: 30 }), events)).toEqual({ current: 14, packs: [] });
  });

  it('ignores other items and empty packs', () => {
    const events = [ev('finished', 1, 50), ...uses(4, 10, 1), ev('counted', 9, 2, 'other')];
    expect(packUses(item(), events)).toEqual({ current: 4, packs: [] });
  });
});

describe('useRate', () => {
  it('needs two uses, and is uses / days since the first in the window', () => {
    expect(useRate('i1', [ev('counted', 1, 3)], NOW)).toBeNull();
    expect(useRate('i1', uses(10, 10, 1), NOW)).toBeCloseTo(1);
  });

  it('only looks at the last 28 days and at least one day', () => {
    expect(useRate('i1', [...uses(50, 90, 40), ...uses(14, 14, 1)], NOW)).toBeCloseTo(1);
    expect(useRate('i1', [ev('counted', 3, 0.1)], NOW)).toBeCloseTo(3);
  });
});

describe('predictUses', () => {
  it('averages finished packs and divides by the recent rate', () => {
    // packs of 30 and 50 -> 40 per pack; 6 uses on this one over 6 days (1 a day).
    const events = [...uses(30, 150, 120), ev('finished', 1, 119), ...uses(50, 110, 60), ev('finished', 1, 59), ...uses(6, 6, 1)];
    const p = predictUses(item({ qty: 2 }), events, NOW);
    expect(p.perPack).toBe(40);
    expect(p.perPackSource).toBe('history');
    expect(p.ratePerDay).toBeCloseTo(1);
    // (40 - 6) on this pack + 1 spare * 40 = 74
    expect(p.usesLeft).toBe(74);
    expect(p.daysLeft).toBeCloseTo(74);
    expect(p.runOutDate!.getTime()).toBeCloseTo(NOW.getTime() + 74 * DAY, -4);
  });

  it('only the last five packs count', () => {
    const events: ItemEvent[] = [];
    [100, 10, 10, 10, 10, 10].forEach((count, k) => {
      events.push(...uses(count, 300 - k * 40, 270 - k * 40), ev('finished', 1, 265 - k * 40));
    });
    expect(predictUses(item(), events, NOW).perPack).toBe(10);
  });

  it('falls back to "Uses per pack", then portions', () => {
    const events = uses(4, 4, 1);
    expect(predictUses(item({ usesPerPack: 20 }), events, NOW)).toMatchObject({ perPack: 20, perPackSource: 'estimate', usesLeft: 16 });
    expect(predictUses(item({ usesPerUnit: 10 }), events, NOW)).toMatchObject({ perPack: 10, usesLeft: 6 });
    expect(predictUses(item(), events, NOW)).toMatchObject({ perPack: null, usesLeft: null, runOutDate: null });
  });

  it('uses the routine when there are no taps yet, and 0 left when out', () => {
    const p = predictUses(item({ usesPerPack: 60, routine: 'both' }), [], NOW);
    expect(p.rateSource).toBe('routine');
    expect(p.ratePerDay).toBe(2);
    expect(p.daysLeft).toBeCloseTo(30);
    expect(predictUses(item({ qty: 0, usesPerPack: 60 }), [], NOW).usesLeft).toBe(0);
  });

  it('never goes below zero on an over-used pack', () => {
    expect(predictUses(item({ usesPerPack: 5 }), uses(8, 8, 1), NOW).usesLeft).toBe(0);
  });

  it('scales partial packPercent (e.g. 80%) for remaining uses and first finished pack', () => {
    // 100 uses per pack, currently at 80% when starting -> 80 uses capacity, 10 used -> 70 left
    const p1 = predictUses(item({ usesPerPack: 100, packPercent: 80 }), uses(10, 10, 1), NOW);
    expect(p1.usesLeft).toBe(70);
    // Finished first pack that started at 80% after 40 uses -> full pack estimated at 40 * (100/80) = 50 uses
    const p2 = predictUses(item({ packPercent: 80 }), [...uses(40, 50, 10), ev('finished', 1, 9)], NOW);
    expect(p2.perPack).toBe(50);
  });

  it('label', () => {
    const p = predictUses(item({ usesPerPack: 20 }), uses(10, 10, 1), NOW);
    expect(usesLeftLabel(p, () => '26 Dec')).toBe('About 10 uses left, runs out around 26 Dec');
    expect(usesLeftLabel(predictUses(item(), [], NOW), () => 'x')).toBe('');
  });
});

describe('forecast with counted uses', () => {
  it('runs out from uses left, and needs restock a few days before', () => {
    // 20 per pack, 18 used at 1 a day -> 2 days left: inside the 7-day buffer for days-in-use items.
    const it1 = item({ usesPerPack: 20, usageMode: 'duration', openedAt: daysAgo(18) });
    const f = forecast(it1, uses(18, 18, 0.5), { now: NOW });
    expect(f.uses?.usesLeft).toBe(2);
    expect(f.daysLeft).toBeCloseTo(2 / (18 / 18), 0);
    expect(f.status).toBe('low');
    expect(f.needsRestock).toBe(true);
    expect(f.unit?.progress).toBeCloseTo(0.9);
  });

  it('leaves the normal forecast alone when the item does not count uses', () => {
    const f = forecast(item({ countUses: false, usesPerPack: 20 }), uses(18, 18, 0.5), { now: NOW });
    expect(f.uses).toBeNull();
  });

  it('counted events do not count as stock use', () => {
    const plain = forecast(item({ qty: 3, countUses: false, lowThreshold: 0 }), [ev('bought', 3, 40), ...uses(30, 30, 1)], { now: NOW });
    expect(plain.ratePerDay).toBeNull();
  });

  it('+1 op', () => {
    expect(countUseOps(item(), { memberId: 'm1', now: NOW }, 1, 'x')).toEqual([
      { t: 'upsert', table: 'events', row: { id: 'x', itemId: 'i1', type: 'counted', qty: 1, memberId: 'm1', at: NOW.toISOString() } },
    ]);
  });
});

describe('skincare routine tick counts a use', () => {
  const base = {
    memberId: 'm1',
    period: 'am' as const,
    date: '2026-12-16',
    today: '2026-12-16',
    now: NOW,
  };
  const serum = item({ id: 's1', ownerId: 'm1' });
  const toner = item({ id: 't1', countUses: false });

  it('adds one counted use to linked "Count uses" products only, once', () => {
    const ops = skincareCountOps({ ...base, items: [serum, toner], events: [], done: true, linkedItemIds: ['s1', 't1'] });
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ t: 'upsert', table: 'events', row: { id: skincareCountId('m1', 's1', '2026-12-16', 'am'), itemId: 's1', type: 'counted', qty: 1 } });
    const again = skincareCountOps({ ...base, items: [serum], events: [{ ...(ops[0] as unknown as { row: ItemEvent }).row }], done: true, linkedItemIds: ['s1'] });
    expect(again).toEqual([]);
  });

  it('un-ticking takes the use back', () => {
    const id = skincareCountId('m1', 's1', '2026-12-16', 'am');
    const ops = skincareCountOps({ ...base, items: [serum], events: [{ id, itemId: 's1', type: 'counted', qty: 1, at: NOW.toISOString() }], done: false, linkedItemIds: [] });
    expect(ops).toEqual([{ t: 'delete', table: 'events', id }]);
  });
});

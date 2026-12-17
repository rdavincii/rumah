import { describe, expect, it } from 'vitest';
import { deleteItemOps, finishUnit, openItem } from '@/lib/actions';
import { applyOps } from '@/lib/ops';
import { durationPerUnit, forecast, isDurationItem, unitLifespans } from '@/lib/predict';
import { reminderRows } from '@/lib/reminders';
import { buildSampleData, sampleDataOps } from '@/lib/seed';
import { emptyTables, type Item, type ItemEvent, type Tables } from '@/lib/types';

const NOW = new Date('2026-12-16T12:00:00');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const serum = (over: Partial<Item> = {}): Item => ({
  id: 's1',
  name: 'Serum',
  category: 'skincare',
  unit: 'bottle',
  qty: 1,
  lowThreshold: 0,
  useStep: 1,
  createdAt: daysAgo(200),
  ...over,
});
let n = 0;
const ev = (type: ItemEvent['type'], ago: number, qty = 1, itemId = 's1'): ItemEvent => ({ id: `e${n++}`, itemId, type, qty, at: daysAgo(ago) });

describe('days-in-use (skincare) tracking', () => {
  it('treats skincare as duration by default and respects an explicit mode', () => {
    expect(isDurationItem(serum())).toBe(true);
    expect(isDurationItem(serum({ usageMode: 'count' }))).toBe(false);
    expect(isDurationItem(serum({ category: 'bath', usageMode: 'duration' }))).toBe(true);
    expect(isDurationItem(serum({ category: 'pantry' }))).toBe(false);
  });

  it('estimates from routine and uses per bottle before any history', () => {
    const item = serum({ routine: 'both', usesPerUnit: 120, openedAt: daysAgo(20) });
    const f = forecast(item, [], { now: NOW });
    expect(f.mode).toBe('duration');
    expect(f.unit?.daysPerUnit).toBe(60); // 120 uses / 2 per day
    expect(f.rateSource).toBe('estimate');
    expect(f.daysLeft).toBeCloseTo(40);
    expect(f.unit?.progress).toBeCloseTo(20 / 60);
  });

  it('learns how long a bottle lasts from opened → finished', () => {
    const events = [ev('opened', 150), ev('finished', 100), ev('opened', 100), ev('finished', 40), ev('opened', 40)];
    expect(unitLifespans(events)).toEqual([50, 60]);
    const item = serum({ qty: 2, openedAt: daysAgo(40), lifetimeDays: 90 });
    const f = forecast(item, events, { now: NOW });
    expect(f.rateSource).toBe('history');
    expect(f.unit?.daysPerUnit).toBe(55);
    // 15 days left in the open bottle + one spare of 55.
    expect(f.daysLeft).toBeCloseTo(70);
  });

  it('blends a single finished bottle with the estimate', () => {
    expect(durationPerUnit(serum({ lifetimeDays: 90 }), [30])).toEqual({ days: 60, source: 'blend' });
  });

  it('warns when the use-within period after opening is ending', () => {
    const f = forecast(serum({ openedAt: daysAgo(170), paoMonths: 6, lifetimeDays: 365 }), [], { now: NOW });
    expect(f.openExpiry).not.toBeNull();
    expect(f.expiry).toBe('expiring');
    const old = forecast(serum({ openedAt: daysAgo(200), paoMonths: 6, lifetimeDays: 365 }), [], { now: NOW });
    expect(old.expiry).toBe('expired');
  });

  it('flags restock a week ahead by default', () => {
    const f = forecast(serum({ openedAt: daysAgo(55), lifetimeDays: 60 }), [], { now: NOW, defaultBufferDays: 2 });
    expect(f.status).toBe('low');
    expect(f.needsRestock).toBe(true);
  });
});

describe('open / finish actions', () => {
  const ctx = { memberId: 'm1', now: NOW };
  const run = (item: Item, ops: ReturnType<typeof finishUnit>) => {
    const t = empty();
    t.items = [item];
    return applyOps(t, ops);
  };

  it('finishing one opens the next spare automatically', () => {
    const item = serum({ qty: 2, openedAt: daysAgo(30) });
    const after = run(item, finishUnit(item, ctx));
    expect(after.items[0]!.qty).toBe(1);
    expect(after.items[0]!.openedAt).toBeTruthy();
    expect(after.items[0]!.openedAt).not.toBe(item.openedAt);
    expect(after.events.map((e) => e.type)).toEqual(['finished', 'opened']);
  });

  it('finishing the last one clears the opened date', () => {
    const item = serum({ qty: 1, openedAt: daysAgo(30) });
    const after = run(item, finishUnit(item, ctx));
    expect(after.items[0]!.qty).toBe(0);
    expect(after.items[0]!.openedAt).toBeFalsy();
  });

  it('opening records an event and the date', () => {
    const item = serum({ qty: 1 });
    const after = run(item, openItem(item, ctx));
    expect(after.items[0]!.openedAt).toBe(NOW.toISOString());
    expect(after.events.map((e) => e.type)).toEqual(['opened']);
    expect(openItem(serum({ qty: 0 }), ctx)).toEqual([]);
  });
});

const empty = (): Tables => ({
  ...emptyTables(),
  members: [],
  locations: [],
  items: [],
  events: [],
  purchases: [],
  receipts: [],
  shopping: [],
  chores: [],
  choreLog: [],
});

describe('removing data', () => {
  it('deletes an item with its events and shopping entries', () => {
    const t = empty();
    t.items = [serum()];
    t.events = [ev('opened', 3), ev('bought', 5, 1, 'other')];
    t.shopping = [{ id: 'sh1', itemId: 's1', qty: 1, createdAt: daysAgo(1) }];
    const after = applyOps(t, deleteItemOps(serum(), t));
    expect(after.items).toHaveLength(0);
    expect(after.events.map((e) => e.itemId)).toEqual(['other']);
    expect(after.shopping).toHaveLength(0);
  });

  it('removes sample data but keeps people, locations and your own items', () => {
    const members = [{ id: 'm1', name: 'Syamim', color: '#000' }];
    const t = buildSampleData(members, NOW);
    t.items.push(serum({ id: 'mine', name: 'Cosmoderm Serum' }));
    t.events.push(ev('opened', 2, 0, 'mine'));
    const summary = sampleDataOps(t);
    expect(summary.items).toBeGreaterThan(10);
    const after = applyOps(t, summary.ops);
    expect(after.items.map((i) => i.id)).toEqual(['mine']);
    expect(after.events.every((e) => e.itemId === 'mine')).toBe(true);
    expect(after.chores).toHaveLength(0);
    expect(after.purchases.filter((p) => p.itemId)).toHaveLength(0);
    expect(after.members).toHaveLength(1);
    expect(after.locations.length).toBe(t.locations.length);
    expect(sampleDataOps(after).ops).toHaveLength(0);
  });
});

describe('reminder snapshot', () => {
  it('only includes items that can trigger a reminder', () => {
    const due = serum({ openedAt: daysAgo(55), lifetimeDays: 60, ownerId: 'm1' });
    const idle = serum({ id: 'x', category: 'household', usageMode: 'count' });
    const rows = reminderRows(
      [
        { item: due, f: forecast(due, [], { now: NOW }) },
        { item: idle, f: forecast(idle, [], { now: NOW }) },
      ],
      new Set(['s1']),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 's1', owner: 'm1', restock: true, onList: true });
    expect(rows[0]!.buyBy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

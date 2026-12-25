import { describe, it, expect, beforeEach } from 'vitest';
import { FakeServer, makeDevice, USER, type Device } from './helpers/fakeDevice';
import * as A from '@/lib/me/actions';
import {
  countUsageOn, inRoutine, memberSkincare, routineItems, skincareOpenId, skincareUsageId, skincareUsageOps,
} from '@/lib/me/skincareUsage';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Item, type ItemEvent, type Tables } from '@/lib/types';

const TODAY = '2026-10-22'; // a Thursday
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-10-22T07:30:00Z');

const item = (o: Partial<Item>): Item => ({
  id: 'i-' + Math.random().toString(36).slice(2), name: 'Cleanser', category: 'skincare', unit: 'bottle', qty: 2, lowThreshold: 0, useStep: 1,
  createdAt: '2026-01-01T00:00:00Z', usageMode: 'count', usesPerUnit: 100, routine: 'both', ...o,
} as Item);

function run(tables: Tables, period: 'am' | 'pm', done: boolean, date = TODAY, memberId = USER) {
  const ops = skincareUsageOps({ items: tables.items, events: tables.events, memberId, period, date, done, today: TODAY, now: NOW });
  return { ops, tables: applyOps(tables, ops) };
}
const withItems = (...items: Item[]): Tables => ({ ...emptyTables(), items });

describe('which products are in the routine', () => {
  it('matches slot and weekdays', () => {
    expect(inRoutine({ routine: 'am' }, 'am', 4)).toBe(true);
    expect(inRoutine({ routine: 'am' }, 'pm', 4)).toBe(false);
    expect(inRoutine({ routine: 'both' }, 'pm', 4)).toBe(true);
    expect(inRoutine({ routine: undefined }, 'am', 4)).toBe(false);
    expect(inRoutine({ routine: 'pm', routineDays: 'Mon,Wed,Fri' }, 'pm', 3)).toBe(true);
    expect(inRoutine({ routine: 'pm', routineDays: 'Mon,Wed,Fri' }, 'pm', 4)).toBe(false);
  });
  it('only the member\'s own and shared skincare, not archived', () => {
    const mine = item({ ownerId: USER }), shared = item({}), theirs = item({ ownerId: OTHER }), old = item({ archived: true }), food = item({ category: 'food' as Item['category'] });
    expect(memberSkincare([mine, shared, theirs, old, food], USER).map(i => i.id)).toEqual([mine.id, shared.id]);
    const retinol = item({ routine: 'pm', routineDays: 'Mon,Wed,Fri' });
    expect(routineItems([retinol], USER, 'pm', TODAY)).toEqual([]);          // Thursday
    expect(routineItems([retinol], USER, 'pm', '2026-10-21')).toHaveLength(1); // Wednesday
  });
  it('the switch defaults on', () => {
    expect(countUsageOn(undefined)).toBe(true);
    expect(countUsageOn({})).toBe(true);
    expect(countUsageOn({ count_usage: false })).toBe(false);
  });
});

describe('usage ops', () => {
  it('a count item: one portion used, with a deterministic event id', () => {
    const c = item({ qty: 1, usesPerUnit: 100 });
    const { ops, tables } = run(withItems(c), 'am', true);
    const ev = tables.events.find(e => e.id === skincareUsageId(USER, c.id, TODAY, 'am'))!;
    expect(ev).toMatchObject({ itemId: c.id, type: 'used', memberId: USER, at: NOW.toISOString() });
    expect(ev.qty).toBeCloseTo(0.01);
    expect(tables.items[0]!.qty).toBeCloseTo(0.99);
    expect(ops.filter(o => o.t === 'inc')).toHaveLength(1);
  });
  it('re-ticking does not count twice; un-ticking removes it and gives the stock back', () => {
    const c = item({ qty: 1 });
    let t = run(withItems(c), 'am', true).tables;
    const again = run(t, 'am', true);
    expect(again.ops).toEqual([]);
    t = run(t, 'am', false).tables;
    expect(t.events).toHaveLength(0);
    expect(t.items[0]!.qty).toBeCloseTo(1);
  });
  it('am and pm are counted separately for a "both" product', () => {
    const c = item({ qty: 1 });
    let t = run(withItems(c), 'am', true).tables;
    t = run(t, 'pm', true).tables;
    expect(t.events).toHaveLength(2);
    expect(t.items[0]!.qty).toBeCloseTo(0.98);
    t = run(t, 'am', false).tables;
    expect(t.events.map(e => e.id)).toEqual([skincareUsageId(USER, c.id, TODAY, 'pm')]);
  });
  it('skips other members\' products, products for the other slot, days off and empty stock', () => {
    const t = withItems(
      item({ ownerId: OTHER }), item({ routine: 'pm' }), item({ routine: 'am', routineDays: 'Mon' }), item({ qty: 0 }),
    );
    expect(run(t, 'am', true).ops).toEqual([]);
  });
  it('a duration item (skincare default): no stock change, a zero-quantity use, and opens a unit if none is open', () => {
    const d = item({ usageMode: undefined, qty: 2, openedAt: undefined });
    const { tables } = run(withItems(d), 'pm', true);
    expect(tables.items[0]!.qty).toBe(2);
    expect(tables.events.find(e => e.type === 'used')).toMatchObject({ id: skincareUsageId(USER, d.id, TODAY, 'pm'), qty: 0 });
    const opened = tables.events.find(e => e.type === 'opened')!;
    expect(opened.id).toBe(skincareOpenId(USER, d.id, TODAY, 'pm'));
    expect(tables.items[0]!.openedAt).toBe(opened.at);
    // un-tick closes it again
    const back = run(tables, 'pm', false).tables;
    expect(back.events).toHaveLength(0);
    expect(back.items[0]!.openedAt).toBeFalsy();
    expect(back.items[0]!.qty).toBe(2);
  });
  it('a duration item already open is left open', () => {
    const d = item({ usageMode: 'duration', openedAt: '2026-10-01T00:00:00Z' });
    const { tables } = run(withItems(d), 'am', true);
    expect(tables.events.map(e => e.type)).toEqual(['used']);
    expect(run(tables, 'am', false).tables.items[0]!.openedAt).toBe('2026-10-01T00:00:00Z');
  });
  it('back-dated ticks use a typical time on that day', () => {
    const c = item({});
    const { tables } = run(withItems(c), 'pm', true, '2026-10-21');
    expect(tables.events[0]!.at).toBe(new Date('2026-10-21T21:00:00').toISOString());
  });
  it('same ids on every device, so two phones ticking offline make one event', () => {
    const c = item({});
    const a = run(withItems(c), 'am', true).ops, b = run(withItems(c), 'am', true).ops;
    const id = (ops: typeof a) => (ops.find(o => o.t === 'upsert' && o.table === 'events') as unknown as { row: ItemEvent }).row.id;
    expect(id(a)).toBe(id(b));
  });
});

describe('ticking the skincare habit logs usage', () => {
  let server: FakeServer, dev: Device;
  const ctx = (): A.Ctx => ({ engine: dev.engine, userId: USER, today: TODAY, weekStart: 1, gamification: true, weeklyGoalDays: 5 });
  beforeEach(async () => { server = new FakeServer(); dev = await makeDevice(server); });

  it('logSkincare done / none, from the skincare page or Today', () => {
    const c = item({ id: 'cleanser', qty: 1, routine: 'am' });
    server.commit([{ t: 'upsert', table: 'items', row: { ...c } }]);
    A.logSkincare(ctx(), 'am', TODAY, 'done');
    expect(server.tables.events).toHaveLength(1);
    expect(server.tables.items[0]!.qty).toBeCloseTo(0.99);
    A.logSkincare(ctx(), 'am', TODAY, 'irritated'); // still done: no second use
    expect(server.tables.events).toHaveLength(1);
    A.logSkincare(ctx(), 'am', TODAY, 'none');
    expect(server.tables.events).toHaveLength(0);
    expect(server.tables.items[0]!.qty).toBeCloseTo(1);
  });
  it('the habit list tick (toggleHabit) does the same', () => {
    server.commit([{ t: 'upsert', table: 'items', row: { ...item({ id: 'serum', qty: 1, routine: 'pm' }) } }]);
    const { pm } = A.ensureSkincareHabits(ctx());
    expect(A.toggleHabit(ctx(), pm, TODAY)).toBe('done');
    expect(server.tables.events).toHaveLength(1);
    expect(A.toggleHabit(ctx(), pm, TODAY)).toBe('cleared');
    expect(server.tables.events).toHaveLength(0);
  });
  describe('while irritated skin settles', () => {
    const add = (o: Partial<Item>) => server.commit([{ t: 'upsert', table: 'items', row: { ...item({ qty: 1, ...o }) } }]);
    const usedOn = (id: string) => server.tables.events.filter(e => e.itemId === id && e.type === 'used').length;
    beforeEach(() => {
      add({ id: 'ret', name: 'Retinol 0.3% serum', routine: 'pm' });
      add({ id: 'cream', name: 'Moisturiser', routine: 'pm' });
    });
    it('a paused night does not count the retinol, but counts the rest', () => {
      A.logSkincare(ctx(), 'am', TODAY, 'irritated');
      A.logSkincare(ctx(), 'pm', TODAY, 'done');
      expect(usedOn('ret')).toBe(0);
      expect(usedOn('cream')).toBe(1);
      A.logSkincare(ctx(), 'pm', TODAY, 'none');
      expect(server.tables.items.map(i => i.qty)).toEqual([1, 1]);
    });
    it('two nights later is still paused, three is not', () => {
      A.logSkincare(ctx(), 'pm', '2026-10-19', 'irritated');
      A.logSkincare(ctx(), 'pm', '2026-10-21', 'done');
      expect(usedOn('ret')).toBe(1); // only the 19th, the night that stung
      A.logSkincare(ctx(), 'pm', TODAY, 'done');
      expect(usedOn('ret')).toBe(2);
    });
    it('the night that stung did use the retinol', () => {
      A.logSkincare(ctx(), 'pm', TODAY, 'irritated');
      expect(usedOn('ret')).toBe(1);
    });
    it('a retinol step linked to a product rests too', () => {
      add({ id: 'linked', name: 'Night serum', routine: undefined, countUses: true });
      A.setSkincareRoutines(ctx(), { am: [], pm: [{ id: 's1', title: 'Retinol', kind: 'treatment', active: 'retinol', itemId: 'linked' }], bath: [] });
      A.logSkincare(ctx(), 'am', TODAY, 'irritated');
      A.logSkincare(ctx(), 'pm', TODAY, 'done');
      expect(server.tables.events.filter(e => e.itemId === 'linked')).toEqual([]);
    });
  });
  it('other habits never log usage', () => {
    server.commit([{ t: 'upsert', table: 'items', row: { ...item({ id: 'x', qty: 1 }) } }]);
    const h = A.createHabit(ctx(), { name: 'Read', category: 'learning', icon: 'book-open', frequency_type: 'daily' });
    A.toggleHabit(ctx(), h, TODAY);
    expect(server.tables.events).toHaveLength(0);
  });
  it('the switch turns it off', () => {
    server.commit([{ t: 'upsert', table: 'items', row: { ...item({ id: 'x', qty: 1, routine: 'am' }) } }]);
    A.ensureSkincareHabits(ctx());
    A.setSkincare(ctx(), { count_usage: false });
    expect(A.skincarePrefs(ctx()).countUsage).toBe(false);
    A.logSkincare(ctx(), 'am', TODAY, 'done');
    expect(server.tables.events).toHaveLength(0);
  });
  it('a habit linked to an inventory item deducts 1 use and logs a meal when eatLog is on, and undoes cleanly', () => {
    const shake = item({
      id: 'shake',
      name: 'Protein Shake',
      category: 'beverages',
      unit: 'tub',
      qty: 1,
      usesPerUnit: 20,
      portionName: 'scoop',
      unitKcal: 2400,
      unitProteinG: 480,
      routine: undefined,
    });
    server.commit([{ t: 'upsert', table: 'items', row: { ...shake } }]);
    const h = A.createHabit(ctx(), { name: 'Drink protein', category: 'health', icon: 'sparkles', frequency_type: 'daily', item_id: 'shake' });
    expect(A.toggleHabit(ctx(), h, TODAY)).toBe('done');
    expect(server.tables.items.find(i => i.id === 'shake')!.qty).toBeCloseTo(0.95);
    expect(server.tables.meals).toHaveLength(1);
    expect(server.tables.meals[0]!.kcal).toBe(120);
    expect(A.toggleHabit(ctx(), h, TODAY)).toBe('cleared');
    expect(server.tables.items.find(i => i.id === 'shake')!.qty).toBeCloseTo(1);
    expect(server.tables.meals).toHaveLength(0);
  });
});

describe('one use is never a whole bottle', () => {
  it('a bottle without portions keeps its stock when the routine is ticked', () => {
    const wash = item({ usesPerUnit: undefined, qty: 2, routine: 'both' }); // count mode, no portions
    const r1 = run(withItems(wash), 'am', true);
    const r2 = run(r1.tables, 'pm', true);
    expect(r2.tables.items[0]!.qty).toBe(2);
    expect(r2.tables.events.filter((e) => e.type === 'used').map((e) => e.qty)).toEqual([0, 0]);
    // and un-ticking takes the marker away without touching stock
    const r3 = run(r2.tables, 'pm', false);
    expect(r3.tables.items[0]!.qty).toBe(2);
    expect(r3.tables.events).toHaveLength(1);
  });

  it('a "Count uses" product with uses per pack does not lose stock or end its pack on each tick', () => {
    const serum = item({ usesPerUnit: undefined, countUses: true, usesPerPack: 60, qty: 2, routine: 'am' });
    let t = withItems(serum);
    for (const d of ['2026-10-19', '2026-10-20', '2026-10-21', TODAY]) t = run(t, 'am', true, d).tables;
    expect(t.items[0]!.qty).toBe(2);
    expect(t.events.every((e: ItemEvent) => e.qty === 0)).toBe(true);
  });

  it('a product split into portions still gives up one portion', () => {
    const cleanser = item({ usesPerUnit: 100, qty: 2 });
    expect(run(withItems(cleanser), 'am', true).tables.items[0]!.qty).toBeCloseTo(1.99, 5);
  });
});

import { describe, expect, it } from 'vitest';
import { applyOps, invertOps, normalizeRow, normalizeTables, tablesToOps } from '@/lib/ops';
import { consumeItem, buyItem, finishItem, adjustItem, expireItem, completeChoreOps } from '@/lib/actions';
import { choreStatus, completeChore, frequencyLabel, nextAssignee } from '@/lib/chores';
import { guessCategory, matchItem } from '@/lib/receipt';
import { buildMembers, buildSampleData } from '@/lib/seed';
import { emptyTables, type Chore, type Item, type Member, type Tables } from '@/lib/types';

const NOW = new Date('2026-12-16T12:00:00');

const rice: Item = { id: 'i1', name: 'Beras Basmati', brand: 'Faiza', category: 'pantry', unit: 'kg', qty: 5, lowThreshold: 1, useStep: 1, createdAt: NOW.toISOString() };
const withItem = (over: Partial<Item> = {}): Tables => ({ ...emptyTables(), items: [{ ...rice, ...over }] });

describe('applyOps', () => {
  it('upserts as a patch merge, deletes and increments without mutating input', () => {
    const t0 = withItem();
    const t1 = applyOps(t0, [
      { t: 'upsert', table: 'items', row: { id: 'i1', name: 'Rice' } },
      { t: 'inc', table: 'items', id: 'i1', field: 'qty', delta: -1.5 },
      { t: 'upsert', table: 'members', row: { id: 'm1', name: 'Aisyah', color: '#000' } },
    ]);
    expect(t0.items[0]!.name).toBe('Beras Basmati');
    expect(t1.items[0]).toMatchObject({ name: 'Rice', qty: 3.5, brand: 'Faiza' });
    expect(t1.members).toHaveLength(1);
    const t2 = applyOps(t1, [{ t: 'delete', table: 'members', id: 'm1' }]);
    expect(t2.members).toHaveLength(0);
  });

  it('treats an empty string as clearing a field', () => {
    const t = applyOps(withItem({ expiryDate: '2026-12-20' }), [{ t: 'upsert', table: 'items', row: { id: 'i1', expiryDate: '' } }]);
    expect('expiryDate' in t.items[0]!).toBe(false);
  });

  it('ignores inc on a missing row', () => {
    const t = applyOps(withItem(), [{ t: 'inc', table: 'items', id: 'nope', field: 'qty', delta: 1 }]);
    expect(t.items).toHaveLength(1);
  });
});

describe('invertOps', () => {
  it('restores the previous state for every action type', () => {
    const before = { ...withItem(), shopping: [{ id: 's1', itemId: 'i1', qty: 1, createdAt: NOW.toISOString() }] };
    const item = before.items[0]!;
    for (const ops of [
      consumeItem(item, {}),
      finishItem(item, {}),
      buyItem(item, { qty: 2, unitPrice: 30, store: 'Lotus' }, {}, before.shopping),
      adjustItem(item, 2, {}),
      expireItem(item, {}),
    ]) {
      const after = applyOps(before, ops);
      const undone = applyOps(after, invertOps(before, ops));
      expect(undone.items).toEqual(before.items);
      expect(undone.events).toEqual([]);
      expect(undone.purchases).toEqual([]);
      expect(undone.shopping).toEqual(before.shopping);
    }
  });
});

describe('normalizeRow', () => {
  it('coerces sheet values', () => {
    const r = normalizeRow('items', { id: 'x', qty: '3', archived: 'TRUE', barcode: 9556001234567, brand: '', lifetimeDays: '' });
    expect(r).toEqual({ id: 'x', qty: 3, archived: true, barcode: '9556001234567' });
    expect(normalizeRow('items', { id: '' })).toBeNull();
  });

  it('round-trips sample data through tablesToOps', () => {
    const members = buildMembers(['Aisyah', 'Hafiz']);
    const sample = buildSampleData(members, NOW);
    const rebuilt = normalizeTables(applyOps(emptyTables(), tablesToOps(sample)) as never);
    expect(rebuilt.items.length).toBe(sample.items.length);
    expect(rebuilt.events.length).toBe(sample.events.length);
  });
});

describe('actions', () => {
  it('consume never goes below zero and uses the step', () => {
    expect(consumeItem({ ...rice, qty: 0.5 }, {})[1]).toMatchObject({ t: 'inc', delta: -0.5 });
    expect(consumeItem({ ...rice, useStep: 0.25 }, {})[1]).toMatchObject({ delta: -0.25 });
    expect(consumeItem({ ...rice, qty: 0 }, {})).toEqual([]);
  });

  it('buy logs purchase, adds stock, updates defaults and clears the shopping list', () => {
    const shopping = [
      { id: 's1', itemId: 'i1', qty: 1, createdAt: '' },
      { id: 's2', itemId: 'other', qty: 1, createdAt: '' },
    ];
    const t = applyOps({ ...withItem({ snoozeUntil: '2026-12-30' }), shopping }, buyItem(rice, { qty: 2, unitPrice: 27.9, store: "Lotus's", expiryDate: '2027-06-01' }, { memberId: 'm1' }, shopping));
    expect(t.items[0]).toMatchObject({ qty: 7, defaultPrice: 27.9, defaultStore: "Lotus's", expiryDate: '2027-06-01' });
    expect(t.items[0]!.snoozeUntil).toBeUndefined();
    expect(t.purchases[0]).toMatchObject({ total: 55.8, itemId: 'i1', category: 'pantry', memberId: 'm1' });
    expect(t.shopping.map((s) => s.id)).toEqual(['s2']);
  });

  it('adjust records signed delta', () => {
    const ops = adjustItem(rice, 3.5, {});
    expect(ops[0]).toMatchObject({ row: { type: 'adjusted', qty: -1.5 } });
    expect(adjustItem(rice, 5, {})).toEqual([]);
  });
});

describe('chores', () => {
  const members: Member[] = [
    { id: 'a', name: 'A', color: '' },
    { id: 'b', name: 'B', color: '' },
    { id: 'c', name: 'C', color: '' },
  ];
  const chore: Chore = { id: 'c1', name: 'Trash', frequencyDays: 3, nextDue: '2026-12-14', assigneeId: 'c', rotate: true };

  it('status relative to today', () => {
    expect(choreStatus(chore, NOW)).toEqual({ status: 'overdue', days: -2 });
    expect(choreStatus({ ...chore, nextDue: '2026-12-16' }, NOW).status).toBe('today');
    expect(choreStatus({ ...chore, nextDue: '2026-12-17' }, NOW).status).toBe('upcoming');
  });

  it('completion schedules from today and rotates', () => {
    expect(completeChore(chore, members, NOW)).toMatchObject({ nextDue: '2026-12-19', assigneeId: 'a' });
    expect(completeChore({ ...chore, rotate: false }, members, NOW).assigneeId).toBe('c');
    expect(nextAssignee(members, undefined)).toBe('a');
    const ops = completeChoreOps(chore, members, { memberId: 'b', now: NOW });
    expect(ops[0]).toMatchObject({ table: 'choreLog', row: { choreId: 'c1', memberId: 'b' } });
  });

  it('labels frequencies', () => {
    expect(frequencyLabel(1)).toBe('Daily');
    expect(frequencyLabel(21)).toBe('Every 3 weeks');
    expect(frequencyLabel(10)).toBe('Every 10 days');
  });
});

describe('receipt matching', () => {
  const items: Item[] = [
    rice,
    { ...rice, id: 'i2', name: 'Dishwashing liquid', brand: 'Sunlight' },
    { ...rice, id: 'i3', name: 'Shampoo', brand: 'Head & Shoulders' },
    { ...rice, id: 'i4', name: 'Old milk', archived: true },
  ];

  it('matches abbreviated receipt lines', () => {
    expect(matchItem('SUNLIGHT DISHWASH LIQ 900ML', items)?.item.id).toBe('i2');
    expect(matchItem('FAIZA BERAS BASMATI 5KG', items)?.item.id).toBe('i1');
    expect(matchItem('H&S SHAMPOO 330ML', items)?.item.id).toBe('i3');
    expect(matchItem('GARDENIA BREAD', items)).toBeNull();
    expect(matchItem('OLD MILK', items)).toBeNull();
  });

  it('guesses categories in English and Malay', () => {
    expect(guessCategory('TELUR GRED A 30S')).toBe('fresh');
    expect(guessCategory('Minyak Masak Buruh 5kg')).toBe('pantry');
    expect(guessCategory('Hada Labo Face Wash')).toBe('skincare');
    expect(guessCategory('Ribeye steak')).toBe('other');
    expect(guessCategory('Dynamo Detergent')).toBe('laundry');
  });
});

import { describe, expect, it } from 'vitest';
import { findAll, PLACES, score } from '@/lib/find';
import { emptyTables, type Tables } from '@/lib/types';

const tables = (p: Partial<Record<keyof Tables, unknown[]>>): Tables => ({ ...emptyTables(), ...p }) as Tables;
const at = Date.parse('2026-12-20T04:00:00Z');

describe('find', () => {
  it('scores the start of the name over the middle, and needs every word', () => {
    expect(score('Susu segar', 'susu')).toBe(3);
    expect(score('Susu segar', 'segar')).toBe(2);
    expect(score('Susu segar', 'ega')).toBe(1);
    expect(score('Susu segar', 'susu kopi')).toBe(0);
    expect(score('Nescafé', 'nescafe')).toBe(3);
  });
  it('finds pages by the words people use', () => {
    const top = (q: string) => findAll(q, tables({}), 'a', 'Asia/Kuala_Lumpur')[0]?.to;
    expect(top('dark')).toBe('/settings');
    expect(top('recipe')).toBe('/food/library');
    expect(top('diary')).toBe('/me/journal');
    expect(findAll('  ', tables({}), 'a', 'Asia/Kuala_Lumpur')).toEqual([]);
  });
  it('finds only your own habits, meals and personal spends', () => {
    const t = tables({
      items: [{ id: 'i1', name: 'Milo 1kg', category: 'beverages' }, { id: 'i2', name: 'Milo old', archived: true }],
      habits: [{ id: 'h1', user_id: 'a', name: 'Milo before bed', archived_at: null }, { id: 'h2', user_id: 'b', name: 'Milo secret', archived_at: null }],
      meals: [
        { id: 'm1', memberId: 'a', foodName: 'Milo ais', ts: at - 5 }, { id: 'm2', memberId: 'a', foodName: 'milo ais', ts: at },
        { id: 'm3', memberId: 'b', foodName: 'Milo dinosaur', ts: at },
      ],
      expenses: [
        { id: 'e1', memberId: 'b', scope: 'personal', item: 'Milo gift', ts: at }, { id: 'e2', memberId: 'b', scope: 'household', item: 'Milo', merchant: 'Mydin', ts: at },
      ],
    });
    const hits = findAll('milo', t, 'a', 'Asia/Kuala_Lumpur');
    expect(hits.map((h) => h.key).sort()).toEqual(['e2', 'h1', 'i1', 'm2']);
    expect(hits.find((h) => h.key === 'm2')!.to).toBe('/food?day=2026-12-20');
  });
  it('has one entry per page', () => {
    expect(new Set(PLACES.map((p) => p.to)).size).toBe(PLACES.length);
  });
});

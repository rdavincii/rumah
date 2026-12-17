import { describe, expect, it } from 'vitest';
import { mergeTables, normalizeRow } from '@/lib/ops';
import { emptyTables } from '@/lib/types';

describe('normalizeRow for the new tables', () => {
  it('parses JSON columns, types numbers/booleans and drops the change stamp', () => {
    const row = normalizeRow('habits', {
      id: 'h1',
      user_id: 'm1',
      name: 'Read',
      weekdays: '[1,3,5]',
      sort_order: '2',
      version: 1,
      _u: 1700000000000,
    });
    expect(row).toEqual({ id: 'h1', user_id: 'm1', name: 'Read', weekdays: [1, 3, 5], sort_order: 2, version: 1 });
  });

  it('fills defaults for empty JSON columns and ignores bad JSON', () => {
    expect(normalizeRow('profiles', { id: 'm1', reminders: '{oops', gamification_enabled: 'TRUE' })).toEqual({
      id: 'm1',
      reminders: {},
      prompts: {},
      onboarding: {},
      gamification_enabled: true,
    });
    expect(normalizeRow('foods', { id: 'f', name: 'Nasi', kcal: '600' })).toEqual({ id: 'f', name: 'Nasi', kcal: 600, aliases: [] });
  });

  it('keeps money as integer sen numbers', () => {
    expect(normalizeRow('expenses', { id: 'e', amountSen: '1250', ts: 1700000000000, item: 'Teh' })).toEqual({
      id: 'e',
      amountSen: 1250,
      ts: 1700000000000,
      item: 'Teh',
    });
  });
});

describe('mergeTables', () => {
  it('replaces changed rows, adds new ones and removes deleted ones', () => {
    const base = { ...emptyTables(), meals: [{ id: 'a', kcal: 1 }, { id: 'b', kcal: 2 }] as never };
    const out = mergeTables(base, { meals: [{ id: 'b', kcal: 5 }, { id: 'c', kcal: 3 }] }, [{ table: 'meals', id: 'a' }]);
    expect(out.meals).toEqual([
      { id: 'b', kcal: 5 },
      { id: 'c', kcal: 3 },
    ]);
    expect(out.items).toBe(base.items); // untouched tables keep identity
  });

  it('keeps a row that was deleted and then re-created', () => {
    const out = mergeTables(emptyTables(), { habits: [{ id: 'x', name: 'Back' }] }, [{ table: 'habits', id: 'x' }]);
    expect(out.habits.map((h) => h.id)).toEqual(['x']);
  });
});

import { describe, expect, it } from 'vitest';
import { parseBadgeSort, sortByMode } from '@/lib/me/badgeSort';

type B = { id: string; name: string; earned: boolean };
const items: B[] = [
  { id: 'a', name: 'zebra', earned: false },
  { id: 'b', name: 'Apple', earned: true },
  { id: 'c', name: 'mango', earned: false },
  { id: 'd', name: 'banana', earned: true },
];
const opts = (order: string[] = []) => ({ getId: (b: B) => b.id, getName: (b: B) => b.name, rank: (b: B) => (b.earned ? 0 : 1), order });
const ids = (xs: B[]) => xs.map((x) => x.id).join('');

describe('sortByMode', () => {
  it('custom keeps natural order without a saved order', () => {
    expect(ids(sortByMode(items, 'custom', opts()))).toBe('abcd');
  });
  it('custom follows the saved drag order', () => {
    expect(ids(sortByMode(items, 'custom', opts(['d', 'c', 'b', 'a'])))).toBe('dcba');
  });
  it('earned first, ties keep the custom order', () => {
    expect(ids(sortByMode(items, 'earned', opts()))).toBe('bdac');
    expect(ids(sortByMode(items, 'earned', opts(['d', 'c', 'b', 'a'])))).toBe('dbca');
  });
  it('name A to Z ignores case', () => {
    expect(ids(sortByMode(items, 'name', opts()))).toBe('bdca');
  });
  it('does not mutate the input', () => {
    const copy = [...items];
    sortByMode(items, 'name', opts());
    expect(items).toEqual(copy);
  });
});

describe('parseBadgeSort', () => {
  it('falls back to custom', () => {
    expect(parseBadgeSort('name')).toBe('name');
    expect(parseBadgeSort('bogus')).toBe('custom');
    expect(parseBadgeSort(null)).toBe('custom');
  });
});

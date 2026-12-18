import { describe, expect, it } from 'vitest';
import { applyOrder, mergeOrder, moveId, moveItem, normalizeSections, parseIds, pruneOrder, sectionSlot, toggleHidden } from '@/lib/order';

const id = (s: string) => s;

describe('moveItem', () => {
  it('moves forward and backward', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });
  it('clamps the target and ignores a bad source', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('does not mutate the input', () => {
    const arr = ['a', 'b', 'c'];
    moveItem(arr, 0, 2);
    expect(arr).toEqual(['a', 'b', 'c']);
  });
});

describe('moveId', () => {
  it('moves one step up or down', () => {
    expect(moveId(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveId(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
  });
  it('stays put at the edges or for unknown ids', () => {
    const o = ['a', 'b'];
    expect(moveId(o, 'a', -1)).toBe(o);
    expect(moveId(o, 'b', 1)).toBe(o);
    expect(moveId(o, 'z' as string, 1)).toBe(o);
  });
});

describe('applyOrder', () => {
  it('returns a copy when there is no saved order', () => {
    const items = ['a', 'b'];
    const out = applyOrder(items, null, id);
    expect(out).toEqual(items);
    expect(out).not.toBe(items);
    expect(applyOrder(items, [], id)).toEqual(items);
  });
  it('sorts by the saved order', () => {
    expect(applyOrder(['a', 'b', 'c'], ['c', 'a', 'b'], id)).toEqual(['c', 'a', 'b']);
  });
  it('keeps unknown (new) items in their natural slot', () => {
    // n is new: it stays 2nd; known items fill the other slots in saved order.
    expect(applyOrder(['a', 'n', 'b', 'c'], ['c', 'b', 'a'], id)).toEqual(['c', 'n', 'b', 'a']);
  });
  it('ignores saved ids that no longer exist and duplicate ids', () => {
    expect(applyOrder(['a', 'b', 'c'], ['gone', 'b', 'b', 'a', 'c'], id)).toEqual(['b', 'a', 'c']);
  });
  it('works with objects', () => {
    const rows = [{ k: 'x' }, { k: 'y' }];
    expect(applyOrder(rows, ['y', 'x'], (r) => r.k).map((r) => r.k)).toEqual(['y', 'x']);
  });
});

describe('mergeOrder', () => {
  it('puts a partial list back into the slots it held', () => {
    // b and d swapped inside a filtered view; a, c untouched.
    expect(mergeOrder(['a', 'b', 'c', 'd'], ['d', 'b'])).toEqual(['a', 'd', 'c', 'b']);
  });
  it('starts from scratch when nothing is saved', () => {
    expect(mergeOrder([], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
  });
  it('appends ids it has not seen', () => {
    expect(mergeOrder(['a', 'b'], ['b', 'a', 'n'])).toEqual(['b', 'a', 'n']);
  });
  it('round-trips with applyOrder', () => {
    const items = ['a', 'b', 'c', 'd'];
    const saved = mergeOrder([], ['b', 'a', 'c', 'd']);
    const next = mergeOrder(saved, ['d', 'c']);
    expect(applyOrder(items, next, id)).toEqual(['b', 'a', 'd', 'c']);
  });
});

describe('pruneOrder / parseIds', () => {
  it('drops ids that are gone', () => {
    expect(pruneOrder(['a', 'x', 'b'], ['a', 'b', 'c'])).toEqual(['a', 'b']);
  });
  it('parses only string arrays', () => {
    expect(parseIds(['a', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(parseIds('nope')).toEqual([]);
    expect(parseIds(null)).toEqual([]);
  });
});

describe('sections', () => {
  const ALL = ['one', 'two', 'three', 'four'] as const;

  it('defaults to the natural order with nothing hidden', () => {
    expect(normalizeSections(null, ALL)).toEqual({ order: ['one', 'two', 'three', 'four'], hidden: [] });
    expect(normalizeSections('junk', ALL)).toEqual({ order: ['one', 'two', 'three', 'four'], hidden: [] });
  });
  it('drops unknown and duplicate keys', () => {
    const l = normalizeSections({ order: ['four', 'old', 'four', 'one', 'two', 'three'], hidden: ['old', 'two', 2] }, ALL);
    expect(l).toEqual({ order: ['four', 'one', 'two', 'three'], hidden: ['two'] });
  });
  it('inserts a new section right after its default predecessor', () => {
    // "three" was added in an update; it should follow "two" wherever the person moved it.
    const l = normalizeSections({ order: ['two', 'four', 'one'] }, ALL);
    expect(l.order).toEqual(['two', 'three', 'four', 'one']);
  });
  it('puts a new first section at the top', () => {
    expect(normalizeSections({ order: ['three', 'two', 'four'] }, ALL).order).toEqual(['one', 'three', 'two', 'four']);
  });
  it('gives CSS order slots and null for hidden', () => {
    const l = { order: ['three', 'one', 'two', 'four'] as (typeof ALL)[number][], hidden: ['two'] as (typeof ALL)[number][] };
    expect(sectionSlot(l, 'three')).toBe(0);
    expect(sectionSlot(l, 'one')).toBe(1);
    expect(sectionSlot(l, 'two')).toBeNull();
    expect(sectionSlot({ order: ['one'], hidden: [] }, 'four')).toBe(1);
  });
  it('toggles hidden without touching the order', () => {
    const l = normalizeSections(null, ALL);
    const h = toggleHidden(l, 'two');
    expect(h.hidden).toEqual(['two']);
    expect(h.order).toEqual(l.order);
    expect(toggleHidden(h, 'two').hidden).toEqual([]);
  });
});

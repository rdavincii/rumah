import { describe, expect, it } from 'vitest';
import { normalizeLayout, TODAY_SECTIONS, TRACKERS } from '@/lib/todayLayout';

const ALL = TODAY_SECTIONS.map((s) => s.key);
const ALL_TRACKERS = TRACKERS.map((s) => s.key);

describe('today layout', () => {
  it('defaults to everything, in order', () => {
    expect(normalizeLayout(null)).toEqual({ order: ALL, hidden: [], trackers: ALL_TRACKERS, off: [] });
  });
  it('keeps a saved layout, drops junk, adds what is new', () => {
    const l = normalizeLayout({ order: ['shelf', 'bogus', 'day', 'shelf'], hidden: ['todo', 'nope'], trackers: ['water', 'x'], off: ['journal', 3] });
    expect(l.order).toEqual(['shelf', 'day', 'todo', 'groceries']);
    expect(l.hidden).toEqual(['todo']);
    expect(l.trackers.slice(0, 2)).toEqual(['water', 'food']);
    expect(l.trackers).toHaveLength(ALL_TRACKERS.length);
    expect(l.off).toEqual(['journal']);
  });
  it('carries over the order of the older page', () => {
    const l = normalizeLayout({ order: ['stats', 'low', 'expiring', 'quickadd', 'water', 'food', 'me', 'chores'], hidden: [] });
    expect(l.order).toEqual(['shelf', 'day', 'todo', 'groceries']);
    expect(l.trackers.slice(0, 3)).toEqual(['water', 'food', 'habits']);
    expect(l.hidden).toEqual([]);
    expect(l.off).toEqual([]);
  });
  it('keeps hidden things hidden', () => {
    const l = normalizeLayout({ order: ['me', 'food', 'skincare', 'workout', 'water', 'low', 'expiring', 'chores'], hidden: ['skincare', 'workout', 'low', 'chores'] });
    expect(l.off).toEqual(['skincare', 'journal', 'workout']);
    // One of the two stock cards was still on show, so the shelf stays.
    expect(l.hidden).toEqual(['todo']);
    expect(normalizeLayout({ order: [], hidden: ['low', 'expiring'] }).hidden).toEqual(['shelf']);
    expect(normalizeLayout({ order: [], hidden: ['me', 'food', 'skincare', 'workout', 'water'] }).hidden).toEqual(['day']);
  });
  it('is stable: a carried-over layout reads back the same', () => {
    const l = normalizeLayout({ order: ['water', 'chores'], hidden: ['me'] });
    expect(normalizeLayout(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });
});

import { describe, expect, it } from 'vitest';
import { moveKey, normalizeLayout, TODAY_SECTIONS } from '@/lib/todayLayout';

describe('today layout', () => {
  it('defaults to every section in order', () => {
    const l = normalizeLayout(null);
    expect(l.order).toEqual(TODAY_SECTIONS.map((s) => s.key));
    expect(l.hidden).toEqual([]);
  });
  it('keeps saved order, drops junk, appends new sections', () => {
    const l = normalizeLayout({ order: ['water', 'bogus', 'stats', 'water'], hidden: ['skincare', 'nope'] });
    expect(l.order.slice(0, 2)).toEqual(['water', 'stats']);
    expect(l.order).toHaveLength(TODAY_SECTIONS.length);
    expect(l.hidden).toEqual(['skincare']);
  });
  it('puts the Me summary where check-in, level and habits used to be', () => {
    const l = normalizeLayout({ order: ['stats', 'checkin', 'game', 'habits', 'water'], hidden: ['checkin', 'game', 'habits'] });
    expect(l.order.slice(0, 3)).toEqual(['stats', 'me', 'water']);
    expect(l.hidden).toEqual(['me']);
    const kept = normalizeLayout({ order: ['habits', 'stats'], hidden: ['game'] });
    expect(kept.order.slice(0, 2)).toEqual(['me', 'stats']);
    expect(kept.hidden).toEqual([]);
  });
  it('moves keys within bounds', () => {
    const o = normalizeLayout(null).order;
    expect(moveKey(o, 'quickadd', -1).slice(0, 2)).toEqual(['quickadd', 'stats']);
    expect(moveKey(o, 'stats', -1)).toBe(o);
    expect(moveKey(o, 'groceries', 1)).toBe(o);
  });
});

import { describe, expect, it } from 'vitest';
import { dragOffset, restOffset, settle } from '@/lib/swipe';

const AW = 152; // two 76px actions
const W = 343;

describe('dragOffset', () => {
  it('follows the finger while revealing the actions', () => {
    expect(dragOffset(0, -40, AW, W, true)).toBe(-40);
    expect(dragOffset(-AW, 30, AW, W, true)).toBe(-AW + 30);
  });
  it('rubber-bands when dragged right past closed', () => {
    expect(dragOffset(0, 60, AW, W, true)).toBe(10);
  });
  it('keeps following past the actions only with full swipe', () => {
    expect(dragOffset(0, -200, AW, W, true)).toBe(-200);
    expect(dragOffset(0, -400, AW, W, true)).toBe(-W);
    expect(dragOffset(0, -200, AW, W, false)).toBe(-(AW + 12));
  });
});

describe('settle', () => {
  it('snaps by distance when slow', () => {
    expect(settle(-80, 0, AW, W, true)).toBe('open');
    expect(settle(-60, 0, AW, W, true)).toBe('closed');
  });
  it('a flick decides regardless of distance', () => {
    expect(settle(-20, -0.5, AW, W, true)).toBe('open');
    expect(settle(-140, 0.5, AW, W, true)).toBe('closed');
  });
  it('full swipe past 60% of the row deletes, unless disabled', () => {
    expect(settle(-220, 0, AW, W, true)).toBe('full');
    expect(settle(-220, 0, AW, W, false)).toBe('open');
  });
  it('rest offsets', () => {
    expect(restOffset('open', AW, W)).toBe(-AW);
    expect(restOffset('closed', AW, W)).toBe(0);
    expect(restOffset('full', AW, W)).toBe(-W);
  });
});

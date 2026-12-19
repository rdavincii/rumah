import { describe, expect, it } from 'vitest';
import { dragOffset, restOffset, settle, type SwipeSide } from '@/lib/swipe';

// App rule: swipe right reveals the leading side (Delete), swipe left the trailing side (Edit).
const LEAD: SwipeSide = { width: 76, full: true }; // Delete, long swipe deletes
const TRAIL: SwipeSide = { width: 152, full: false }; // e.g. Shopping list + Edit
const NONE: SwipeSide = { width: 0, full: false };
const W = 343;

describe('dragOffset', () => {
  it('swipe left follows the finger while revealing the trailing actions', () => {
    expect(dragOffset(0, -40, LEAD, TRAIL, W)).toBe(-40);
    expect(dragOffset(-152, 30, LEAD, TRAIL, W)).toBe(-122);
  });
  it('swipe right follows the finger while revealing the leading actions', () => {
    expect(dragOffset(0, 50, LEAD, TRAIL, W)).toBe(50);
    expect(dragOffset(76, -20, LEAD, TRAIL, W)).toBe(56);
  });
  it('rubber-bands towards a side with no actions', () => {
    expect(dragOffset(0, 60, NONE, TRAIL, W)).toBe(10);
    expect(dragOffset(0, -60, LEAD, NONE, W)).toBe(-10);
  });
  it('keeps following past the buttons only with full swipe', () => {
    expect(dragOffset(0, 200, LEAD, TRAIL, W)).toBe(200);
    expect(dragOffset(0, 400, LEAD, TRAIL, W)).toBe(W);
    expect(dragOffset(0, -200, LEAD, TRAIL, W)).toBe(-(152 + 12));
  });
});

describe('settle', () => {
  it('snaps by distance when slow', () => {
    expect(settle(-80, 0, LEAD, TRAIL, W)).toBe('trailing');
    expect(settle(-60, 0, LEAD, TRAIL, W)).toBe('closed');
    expect(settle(40, 0, LEAD, TRAIL, W)).toBe('leading');
    expect(settle(30, 0, LEAD, TRAIL, W)).toBe('closed');
  });
  it('a flick decides regardless of distance', () => {
    expect(settle(-20, -0.5, LEAD, TRAIL, W)).toBe('trailing');
    expect(settle(-140, 0.5, LEAD, TRAIL, W)).toBe('closed');
    expect(settle(20, 0.5, LEAD, TRAIL, W)).toBe('leading');
    expect(settle(70, -0.5, LEAD, TRAIL, W)).toBe('closed');
  });
  it('a long swipe right past 60% of the row deletes, unless disabled', () => {
    expect(settle(220, 0, LEAD, TRAIL, W)).toBe('fullLeading');
    expect(settle(220, 0, { width: 76, full: false }, TRAIL, W)).toBe('leading');
    expect(settle(-220, 0, LEAD, TRAIL, W)).toBe('trailing');
  });
  it('a side with no actions never opens', () => {
    expect(settle(50, 0.5, NONE, TRAIL, W)).toBe('closed');
  });
  it('rest offsets', () => {
    expect(restOffset('trailing', LEAD, TRAIL, W)).toBe(-152);
    expect(restOffset('leading', LEAD, TRAIL, W)).toBe(76);
    expect(restOffset('closed', LEAD, TRAIL, W)).toBe(0);
    expect(restOffset('fullLeading', LEAD, TRAIL, W)).toBe(W);
  });
});

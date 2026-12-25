import { describe, expect, it } from 'vitest';
import { habitStep } from '@/features/me/habits/HabitShelf';
import { columnAt, labelEvery, niceTicks } from '@/lib/chartScale';

describe('chart scales', () => {
  it('writes round numbers that cover the data', () => {
    expect(niceTicks(0, 1796)).toEqual([0, 1000, 2000]);
    expect(niceTicks(0, 27)).toEqual([0, 10, 20, 30]);
    expect(niceTicks(6.92, 8.1).at(-1)).toBeGreaterThanOrEqual(8.1);
    expect(niceTicks(0, 0)[0]).toBe(0);
  });

  it('always names the last column and never crowds the rest', () => {
    const show = labelEvery(30);
    const named = Array.from({ length: 30 }, (_, i) => i).filter(show);
    expect(named.at(-1)).toBe(29);
    expect(named.length).toBeLessThanOrEqual(7);
  });

  it('finds the column under a finger, also past the edges', () => {
    expect(columnAt(0, 300, 6)).toBe(0);
    expect(columnAt(299, 300, 6)).toBe(5);
    expect(columnAt(400, 300, 6)).toBe(5);
    expect(columnAt(-5, 300, 6)).toBe(0);
    expect(columnAt(10, 0, 0)).toBe(0);
  });
});

describe('one tap on a counted habit', () => {
  it('adds a round share of the target', () => {
    expect(habitStep(2)).toBe(0.25);
    expect(habitStep(8)).toBe(1);
    expect(habitStep(30)).toBe(5);
    expect(habitStep(2000)).toBe(250);
    expect(habitStep(0)).toBe(1);
  });
});

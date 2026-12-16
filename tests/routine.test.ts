import { describe, expect, it } from 'vitest';
import { durationPerUnit, routineDays, routineLabel, routineUsesPerDay } from '@/lib/predict';
import type { Item } from '@/lib/types';

const serum = (over: Partial<Item> = {}): Item => ({
  id: 's1',
  name: 'Retinol',
  category: 'skincare',
  unit: 'bottle',
  qty: 1,
  lowThreshold: 0,
  useStep: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('routine on specific days', () => {
  it('parses day names (and old digit lists)', () => {
    expect(routineDays({ routineDays: 'Mon,Wed,Fri' })).toEqual([1, 3, 5]);
    expect(routineDays({ routineDays: 'sun, sat' })).toEqual([0, 6]);
    expect(routineDays({ routineDays: '1,3' })).toEqual([1, 3]);
    expect(routineDays({ routineDays: '' })).toEqual([]);
    expect(routineDays({ routineDays: 'Sun,Mon,Tue,Wed,Thu,Fri,Sat' })).toEqual([]); // every day
  });

  it('counts uses per day from routine and days', () => {
    expect(routineUsesPerDay({ routine: 'pm' })).toBe(1);
    expect(routineUsesPerDay({ routine: 'both' })).toBe(2);
    expect(routineUsesPerDay({ routine: 'pm', routineDays: 'Mon,Wed,Fri' })).toBeCloseTo(3 / 7);
    expect(routineUsesPerDay({})).toBe(0);
  });

  it('a 3-nights-a-week product lasts longer', () => {
    const daily = durationPerUnit(serum({ routine: 'pm', usesPerUnit: 60 }), []);
    const mwf = durationPerUnit(serum({ routine: 'pm', usesPerUnit: 60, routineDays: 'Mon,Wed,Fri' }), []);
    expect(daily?.days).toBe(60);
    expect(mwf?.days).toBeCloseTo(140);
  });

  it('labels', () => {
    expect(routineLabel({ routine: 'pm', routineDays: 'Mon,Wed,Fri' })).toBe('PM · Mon, Wed, Fri');
    expect(routineLabel({ routine: 'both' }, true)).toBe('AM+PM');
    expect(routineLabel({})).toBe('');
  });
});

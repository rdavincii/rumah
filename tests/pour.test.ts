import { describe, expect, it } from 'vitest';
import { jarFill, pourFor, pourLevel, pourSteps } from '@/lib/pour';
import type { Forecast } from '@/lib/predict';
import type { Item } from '@/lib/types';

const item = (p: Partial<Item>): Item => ({ id: 'i', name: 'Eggs', category: 'fresh', unit: 'egg', qty: 10, lowThreshold: 2, useStep: 1, createdAt: '2026-01-01', ...p });
const f = (p: Partial<Forecast> = {}): Forecast =>
  ({ ratePerDay: null, rateSource: null, daysLeft: null, status: 'ok', expiry: null, mode: 'count', unit: null, uses: null, ...p }) as Forecast;

describe('pulling a level down', () => {
  it('takes whole steps until nothing is left', () => {
    expect(pourFor(item({ qty: 5, useStep: 2 }), f())).toMatchObject({ kind: 'amount', step: 2, max: 3 });
    expect(pourFor(item({ qty: 0 }), f())).toBeNull();
    expect(jarFill(item({ qty: 0 }), f())).toBe(0);
  });
  it('uses portions of the open pack', () => {
    // 1 loaf and 7 of 14 slices: the gauge is the open loaf.
    const p = pourFor(item({ unit: 'loaf', qty: 1.5, usesPerUnit: 14 }), f())!;
    expect(p).toMatchObject({ kind: 'amount', max: 7 });
    expect(p.step).toBeCloseTo(1 / 14);
    expect(pourFor(item({ unit: 'loaf', qty: 2, usesPerUnit: 14 }), f())!.max).toBe(14);
  });
  it('counts uses, or finishes the one in use', () => {
    expect(pourFor(item({ countUses: true }), f({ uses: { usesLeft: 40 } as Forecast['uses'] }))).toMatchObject({ kind: 'uses', max: 12 });
    expect(pourFor(item({ countUses: true }), f())).toMatchObject({ kind: 'uses', max: 6 });
    expect(pourFor(item({}), f({ mode: 'duration' }))).toMatchObject({ kind: 'finish', max: 1 });
  });
  it('snaps to steps, and going back up takes nothing', () => {
    expect(pourSteps(0, 60, 3)).toBe(0);
    expect(pourSteps(-40, 60, 3)).toBe(0);
    expect(pourSteps(20, 60, 3)).toBe(1);
    expect(pourSteps(500, 60, 3)).toBe(3);
    const p = pourFor(item({ qty: 3 }), f())!;
    expect(pourLevel(p, 0, 60)).toBe(p.fill);
    expect(pourLevel(p, -30, 60)).toBe(p.fill);
    expect(pourLevel(p, 60, 60)).toBe(0);
  });
});

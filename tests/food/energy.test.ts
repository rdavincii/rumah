import { describe, expect, it } from 'vitest';
import { energyOf } from '@/lib/food/energy';

describe('energy display', () => {
  it('shows kcal as is', () => {
    const e = energyOf('kcal');
    expect(e.fmt(520.4)).toBe('520 kcal');
    expect(e.toKcal(96)).toBe(96);
  });
  it('converts to kJ and back to whole kcal', () => {
    const e = energyOf('kj');
    expect(e.unit).toBe('kJ');
    expect(e.n(100)).toBe(418);
    expect(e.fmt(2000)).toBe('8,368 kJ');
    expect(e.toKcal(418)).toBe(100);
    expect(e.toKcal(e.n(78))).toBe(78);
  });
});

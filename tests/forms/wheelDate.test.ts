import { describe, expect, it } from 'vitest';
import { clampYmd, daysIn, MONTHS_SHORT, parseYmd, toIso, yearRange } from '@/lib/wheelDate';

describe('wheelDate', () => {
  it('counts days per month, including leap years', () => {
    expect(daysIn(2026, 1)).toBe(31);
    expect(daysIn(2026, 2)).toBe(28);
    expect(daysIn(2024, 2)).toBe(29);
    expect(daysIn(2000, 2)).toBe(29);
    expect(daysIn(1900, 2)).toBe(28);
    expect(daysIn(2026, 4)).toBe(30);
    expect(daysIn(2026, 12)).toBe(31);
  });

  it('parses and formats YYYY-MM-DD', () => {
    expect(parseYmd('2026-03-07')).toEqual({ y: 2026, m: 3, d: 7 });
    expect(parseYmd('2026-03-07T10:00:00Z')).toEqual({ y: 2026, m: 3, d: 7 });
    expect(parseYmd('')).toBeNull();
    expect(parseYmd(undefined)).toBeNull();
    expect(parseYmd('7/3/2026')).toBeNull();
    expect(toIso({ y: 2026, m: 3, d: 7 })).toBe('2026-03-07');
    expect(toIso({ y: 999, m: 12, d: 31 })).toBe('0999-12-31');
  });

  it('round-trips', () => {
    for (const iso of ['2024-02-29', '2026-01-01', '2026-12-31']) expect(toIso(parseYmd(iso)!)).toBe(iso);
  });

  it('clamps the day when the month or year gets shorter', () => {
    expect(clampYmd({ y: 2026, m: 2, d: 31 })).toEqual({ y: 2026, m: 2, d: 28 });
    expect(clampYmd({ y: 2024, m: 2, d: 31 })).toEqual({ y: 2024, m: 2, d: 29 });
    expect(clampYmd({ y: 2025, m: 2, d: 29 })).toEqual({ y: 2025, m: 2, d: 28 });
    expect(clampYmd({ y: 2026, m: 4, d: 31 })).toEqual({ y: 2026, m: 4, d: 30 });
    expect(clampYmd({ y: 2026, m: 4, d: 0 })).toEqual({ y: 2026, m: 4, d: 1 });
  });

  it('keeps the date within min / max', () => {
    expect(clampYmd({ y: 2026, m: 12, d: 25 }, undefined, '2026-12-18')).toEqual({ y: 2026, m: 12, d: 18 });
    expect(clampYmd({ y: 2027, m: 1, d: 1 }, undefined, '2026-12-18')).toEqual({ y: 2026, m: 12, d: 18 });
    expect(clampYmd({ y: 2026, m: 1, d: 1 }, '2026-06-15')).toEqual({ y: 2026, m: 6, d: 15 });
    expect(clampYmd({ y: 2026, m: 7, d: 1 }, '2026-06-15', '2026-12-18')).toEqual({ y: 2026, m: 7, d: 1 });
    // Inclusive bounds.
    expect(clampYmd({ y: 2026, m: 12, d: 18 }, '2026-12-18', '2026-12-18')).toEqual({ y: 2026, m: 12, d: 18 });
  });

  it('builds the year list', () => {
    const ys = yearRange(2026);
    expect(ys[0]).toBe(2016);
    expect(ys[ys.length - 1]).toBe(2036);
    expect(ys).toHaveLength(21);
    expect(yearRange(2026, undefined, '2024-05-01', '2026-12-18')).toEqual([2024, 2025, 2026]);
    // The current value is always included.
    expect(yearRange(2026, 1999)[0]).toBe(1999);
    expect(yearRange(2026, 2050).at(-1)).toBe(2050);
  });

  it('has 12 short month names', () => {
    expect(MONTHS_SHORT).toHaveLength(12);
    expect(MONTHS_SHORT[1]).toBe('Feb');
  });
});

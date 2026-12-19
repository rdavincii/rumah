import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  clampValue,
  composeValue,
  dayItemLabel,
  dayRange,
  daysInMonth,
  diffDaysIso,
  isLeap,
  parseValue,
  to12,
  to24,
  wheelFieldLabel,
} from '@/components/wheelDates';

const base = { y: 2026, m: 12, d: 19, h: 18, min: 58 };

describe('wheel date maths', () => {
  it('knows leap years', () => {
    expect(isLeap(2024)).toBe(true);
    expect(isLeap(2023)).toBe(false);
    expect(isLeap(1900)).toBe(false);
    expect(isLeap(2000)).toBe(true);
  });

  it('gives month lengths', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2023, 2)).toBe(28);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 9)).toBe(30);
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('converts between 24h and 12h', () => {
    expect(to12(0)).toEqual({ h: 12, pm: false });
    expect(to12(11)).toEqual({ h: 11, pm: false });
    expect(to12(12)).toEqual({ h: 12, pm: true });
    expect(to12(13)).toEqual({ h: 1, pm: true });
    expect(to12(23)).toEqual({ h: 11, pm: true });
    expect(to24(12, false)).toBe(0);
    expect(to24(12, true)).toBe(12);
    expect(to24(1, true)).toBe(13);
    for (let h = 0; h < 24; h++) {
      const { h: h12, pm } = to12(h);
      expect(to24(h12, pm)).toBe(h);
    }
  });

  it('adds days across months and leap days', () => {
    expect(addDaysIso('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysIso('2023-02-28', 1)).toBe('2023-03-01');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-01-01', -1)).toBe('2025-12-31');
    expect(diffDaysIso('2024-01-01', '2025-01-01')).toBe(366);
  });

  it('labels the date column like iOS', () => {
    expect(dayItemLabel('2026-12-19', '2026-12-19')).toBe('Today');
    expect(dayItemLabel('2026-12-20', '2026-12-19')).toBe('Sun 20 Dec');
    expect(dayItemLabel('2024-02-29', '2026-12-19')).toBe('Thu 29 Feb');
  });

  it('builds a day range within min / max that includes the value', () => {
    const r = dayRange('2026-12-19', '2026-12-18', '2026-12-21');
    expect(r).toEqual(['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21']);
    expect(dayRange('2026-12-19', undefined, undefined, 2)).toHaveLength(5);
    expect(dayRange('2026-12-10', '2026-12-18', undefined, 1)[0]).toBe('2026-12-10');
  });

  it('parses and composes values per mode', () => {
    expect(composeValue('datetime', parseValue('datetime', '2024-02-29T07:05', base))).toBe('2024-02-29T07:05');
    expect(composeValue('date', parseValue('date', '2023-04-30', base))).toBe('2023-04-30');
    expect(composeValue('time', parseValue('time', '00:00', base))).toBe('00:00');
    expect(composeValue('datetime', parseValue('datetime', '', base))).toBe('2026-12-19T18:58');
    expect(composeValue('date', { ...base, y: 2023, m: 2, d: 31 })).toBe('2023-02-28');
  });

  it('clamps to min and max', () => {
    expect(clampValue('2026-12-10', '2026-12-19')).toBe('2026-12-19');
    expect(clampValue('2026-12-25', undefined, '2026-12-19')).toBe('2026-12-19');
    expect(clampValue('09:30', '08:00', '17:00')).toBe('09:30');
  });

  it('labels the closed field', () => {
    const today = '2026-12-19';
    expect(wheelFieldLabel('datetime', '2026-12-19T18:58', today)).toBe('Today, 6:58 PM');
    expect(wheelFieldLabel('date', '2026-12-18', today)).toBe('Yesterday');
    expect(wheelFieldLabel('date', '2026-12-01', today)).toBe('Tue, 1 Dec 2026');
    expect(wheelFieldLabel('time', '00:05', today)).toBe('12:05 AM');
    expect(wheelFieldLabel('time', '', today)).toBe('');
  });
});

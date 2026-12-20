import { describe, expect, it } from 'vitest';
import {
  DAYS_AHEAD,
  DAYS_BACK,
  addDaysIso,
  anchorDate,
  buildDayOptions,
  clampValue,
  dayOfMonthOptions,
  dayOptionLabel,
  dayWindow,
  daysInMonth,
  diffDaysIso,
  isLeap,
  monthOptions,
  to12,
  wantsPartsWheel,
  wheelFieldLabel,
  withDatePart,
  yearOptions,
} from '@/components/wheelDates';

const today = '2026-12-20'; // a Sunday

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

  it('converts 24h to 12h', () => {
    expect(to12(0)).toEqual({ h: 12, pm: false });
    expect(to12(11)).toEqual({ h: 11, pm: false });
    expect(to12(12)).toEqual({ h: 12, pm: true });
    expect(to12(13)).toEqual({ h: 1, pm: true });
    expect(to12(23)).toEqual({ h: 11, pm: true });
  });

  it('adds days across months and leap days', () => {
    expect(addDaysIso('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysIso('2023-02-28', 1)).toBe('2023-03-01');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-01-01', -1)).toBe('2025-12-31');
    expect(diffDaysIso('2024-01-01', '2025-01-01')).toBe(366);
  });

  it('clamps to min and max', () => {
    expect(clampValue('2026-12-10', '2026-12-19')).toBe('2026-12-19');
    expect(clampValue('2026-12-25', undefined, '2026-12-19')).toBe('2026-12-19');
    expect(clampValue('09:30', '08:00', '17:00')).toBe('09:30');
  });

  it('labels the closed field', () => {
    const t = '2026-12-19';
    expect(wheelFieldLabel('datetime', '2026-12-19T18:58', t)).toBe('Today, 6:58 PM');
    expect(wheelFieldLabel('date', '2026-12-18', t)).toBe('Yesterday');
    expect(wheelFieldLabel('date', '2026-12-01', t)).toBe('Tue, 1 Dec 2026');
    expect(wheelFieldLabel('time', '00:05', t)).toBe('12:05 AM');
    expect(wheelFieldLabel('time', '', t)).toBe('');
  });
});

describe('native day wheel options', () => {
  it('labels days like the iPhone date column', () => {
    expect(dayOptionLabel('2026-12-20', today)).toBe('Today');
    expect(dayOptionLabel('2026-12-19', today)).toBe('Yesterday');
    expect(dayOptionLabel('2026-12-21', today)).toBe('Tomorrow');
    expect(dayOptionLabel('2026-12-18', today)).toBe('Fri 18 Dec');
    expect(dayOptionLabel('2026-01-01', today)).toBe('Thu 1 Jan');
  });

  it('adds the year outside the current year', () => {
    expect(dayOptionLabel('2024-02-29', today)).toBe('Thu 29 Feb 2024');
    expect(dayOptionLabel('2027-01-01', today)).toBe('Fri 1 Jan 2027');
  });

  it('spans 2 years either side of today by default, oldest first', () => {
    const opts = buildDayOptions(today, today);
    expect(opts).toHaveLength(DAYS_BACK + DAYS_AHEAD + 1);
    expect(opts[0]!.value).toBe(addDaysIso(today, -DAYS_BACK));
    expect(opts.at(-1)!.value).toBe(addDaysIso(today, DAYS_AHEAD));
    expect(opts.find((o) => o.value === today)!.label).toBe('Today');
    const values = opts.map((o) => o.value);
    expect([...values].sort()).toEqual(values);
    expect(new Set(values).size).toBe(values.length);
  });

  it('includes 29 Feb only in leap years', () => {
    const leap = buildDayOptions('2024-02-28', today, '2024-02-27', '2024-03-01').map((o) => o.value);
    expect(leap).toEqual(['2024-02-27', '2024-02-28', '2024-02-29', '2024-03-01']);
    const plain = buildDayOptions('2023-02-28', today, '2023-02-27', '2023-03-01').map((o) => o.value);
    expect(plain).toEqual(['2023-02-27', '2023-02-28', '2023-03-01']);
  });

  it('starts at min and stops at max', () => {
    const opts = buildDayOptions('2026-12-19', today, '2026-12-18', '2026-12-21');
    expect(opts.map((o) => o.label)).toEqual(['Fri 18 Dec', 'Yesterday', 'Today', 'Tomorrow']);
    const pastOnly = buildDayOptions('2026-12-01', today, undefined, today);
    expect(pastOnly.at(-1)!.value).toBe(today);
    expect(pastOnly[0]!.value).toBe(addDaysIso('2026-12-01', -DAYS_BACK));
    // Accepts datetime min / max (only the date part counts).
    expect(dayWindow('2026-12-20', today, '2026-12-19T08:00', '2026-12-20T23:59')).toEqual({ start: '2026-12-19', end: '2026-12-20' });
  });

  it('always includes the value, even outside min / max or far from today', () => {
    expect(buildDayOptions('2026-12-10', today, '2026-12-18', today)[0]!.value).toBe('2026-12-10');
    const old = buildDayOptions('2019-05-05', today);
    expect(old[0]!.value).toBe(addDaysIso('2019-05-05', -DAYS_BACK));
    expect(old.at(-1)!.value).toBe(addDaysIso(today, DAYS_AHEAD));
  });

  it('puts a blank option just before today when empty', () => {
    const opts = buildDayOptions('', today, undefined, undefined, 'Not set');
    const i = opts.findIndex((o) => o.value === '');
    expect(opts[i]!.label).toBe('Not set');
    expect(opts[i + 1]!.value).toBe(today);
    expect(opts.filter((o) => o.value === '')).toHaveLength(1);
    expect(buildDayOptions('2026-12-01', today).some((o) => o.value === '')).toBe(false);
    // Empty with min in the future: the blank sits before min.
    const future = buildDayOptions('', today, '2027-03-01', '2027-03-03');
    expect(future.map((o) => o.value)).toEqual(['', '2027-03-01', '2027-03-02', '2027-03-03']);
    expect(anchorDate('', today, '2027-03-01')).toBe('2027-03-01');
  });
});

describe('Day / Month / Year wheels', () => {
  it('switches to parts for far ranges or on request', () => {
    expect(wantsPartsWheel('auto', today, today)).toBe(false);
    expect(wantsPartsWheel('auto', '1990-06-15', today, '1900-01-01', today)).toBe(true);
    expect(wantsPartsWheel('auto', today, today, today, addDaysIso(today, 3 * 365))).toBe(false);
    expect(wantsPartsWheel('parts', today, today)).toBe(true);
    expect(wantsPartsWheel('days', '1990-06-15', today, '1900-01-01')).toBe(false);
  });

  it('lists years, months and days inside min / max', () => {
    expect(yearOptions('', today, '1990-01-01', '1992-12-31')).toEqual([1990, 1991, 1992]);
    const years = yearOptions('', today);
    expect(years[0]).toBe(1926);
    expect(years.at(-1)).toBe(2036);
    expect(monthOptions(2026, '2026-03-15', '2026-05-01')).toEqual([3, 4, 5]);
    expect(monthOptions(2025)).toHaveLength(12);
    expect(dayOfMonthOptions(2024, 2)).toHaveLength(29);
    expect(dayOfMonthOptions(2023, 2)).toHaveLength(28);
    expect(dayOfMonthOptions(2026, 12, '2026-12-18', '2026-12-20')).toEqual([18, 19, 20]);
  });

  it('changes one part, cutting the day to the month and keeping min / max', () => {
    expect(withDatePart('2024-01-31', 'm', 2)).toBe('2024-02-29');
    expect(withDatePart('2023-01-31', 'm', 2)).toBe('2023-02-28');
    expect(withDatePart('2024-02-29', 'y', 2025)).toBe('2025-02-28');
    expect(withDatePart('1990-06-15', 'd', 3)).toBe('1990-06-03');
    expect(withDatePart('2026-06-15', 'y', 2030, undefined, today)).toBe(today);
    expect(withDatePart('2026-06-15', 'y', 1890, '1900-01-01')).toBe('1900-01-01');
  });
});

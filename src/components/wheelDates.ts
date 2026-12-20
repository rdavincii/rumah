/**
 * Pure date maths for the native date / time fields (DateTimeField). Dates are picked with a real
 * `<select>`, so iPhone opens its own wheel; these helpers build the options for it. No React, no
 * DOM, so it is easy to test. All calendar maths is done in UTC on YYYY-MM-DD strings to avoid
 * time-zone shifts.
 */

export type WheelMode = 'date' | 'time' | 'datetime';

/** How the date is picked: one wheel of days ("Today", "Sat 20 Dec") or Day / Month / Year wheels. */
export type DateWheelStyle = 'auto' | 'days' | 'parts';

export type DateOption = { value: string; label: string };

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Days shown before / after the anchor on the day wheel when no min / max is given. */
export const DAYS_BACK = 730;
export const DAYS_AHEAD = 730;
/** A day wheel longer than this (about 6 years) switches to Day / Month / Year wheels. */
export const MAX_DAY_OPTIONS = 2200;

const pad = (n: number) => String(n).padStart(2, '0');
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Days in month `m` (1-12) of year `y`. */
export function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeap(y) ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** 24h hour to 12h clock: 0 -> 12 AM, 12 -> 12 PM, 13 -> 1 PM. */
export function to12(h24: number): { h: number; pm: boolean } {
  const h = ((h24 + 11) % 12) + 1;
  return { h, pm: h24 >= 12 };
}

export function isoFromParts(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;
}

export function partsFromIso(iso: string): { y: number; m: number; d: number } {
  const [y = 2000, m = 1, d = 1] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

export function addDaysIso(iso: string, n: number): string {
  const { y, m, d } = partsFromIso(iso);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return isoFromParts(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `a` to `b` (b - a). */
export function diffDaysIso(a: string, b: string): number {
  const pa = partsFromIso(a);
  const pb = partsFromIso(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

/** Pull a value back inside min / max (same format as the value; strings compare in order). */
export function clampValue(v: string, min?: string, max?: string): string {
  if (min && v < min) return min;
  if (max && v > max) return max;
  return v;
}

const dateOf = (v?: string) => (v && ISO_RE.test(v.slice(0, 10)) ? v.slice(0, 10) : undefined);

/**
 * Label on the native day wheel, like the date column of iPhone's date + time wheel:
 * "Today", "Yesterday", "Tomorrow", "Sat 20 Dec", with the year added outside the current year
 * ("Fri 20 Dec 2024").
 */
export function dayOptionLabel(iso: string, today: string): string {
  if (iso === today) return 'Today';
  if (iso === addDaysIso(today, -1)) return 'Yesterday';
  if (iso === addDaysIso(today, 1)) return 'Tomorrow';
  const { y, m, d } = partsFromIso(iso);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const year = y === partsFromIso(today).y ? '' : ` ${y}`;
  return `${wd} ${d} ${MONTHS_SHORT[m - 1]}${year}`;
}

/** The day the wheel opens on when the field is empty: today, pulled inside min / max. */
export function anchorDate(value: string, today: string, min?: string, max?: string): string {
  return dateOf(value) ?? clampValue(today, dateOf(min), dateOf(max));
}

/**
 * First and last day of the day wheel: from min (or 2 years before the earlier of value / today)
 * to max (or 2 years after the later of value / today). Always includes the value.
 */
export function dayWindow(value: string, today: string, min?: string, max?: string): { start: string; end: string } {
  const v = dateOf(value);
  const lo = v && v < today ? v : today;
  const hi = v && v > today ? v : today;
  let start = dateOf(min) ?? addDaysIso(lo, -DAYS_BACK);
  let end = dateOf(max) ?? addDaysIso(hi, DAYS_AHEAD);
  if (end < start) end = start;
  if (v && v < start) start = v;
  if (v && v > end) end = v;
  return { start, end };
}

/** Whether the date needs Day / Month / Year wheels (birth dates, ranges over ~6 years). */
export function wantsPartsWheel(style: DateWheelStyle, value: string, today: string, min?: string, max?: string): boolean {
  if (style !== 'auto') return style === 'parts';
  const { start, end } = dayWindow(value, today, min, max);
  return diffDaysIso(start, end) + 1 > MAX_DAY_OPTIONS;
}

/**
 * Options for the native day wheel, oldest first. When the value is empty a blank option (shown as
 * `placeholder`) sits just before the anchor day, so the wheel opens near today.
 */
export function buildDayOptions(value: string, today: string, min?: string, max?: string, placeholder = 'Choose date'): DateOption[] {
  const { start, end } = dayWindow(value, today, min, max);
  const n = diffDaysIso(start, end);
  const blankBefore = dateOf(value) ? null : anchorDate(value, today, min, max);
  const out: DateOption[] = [];
  for (let i = 0; i <= n; i++) {
    const iso = addDaysIso(start, i);
    if (iso === blankBefore) out.push({ value: '', label: placeholder });
    out.push({ value: iso, label: dayOptionLabel(iso, today) });
  }
  if (blankBefore && !out.some((o) => o.value === '')) out.unshift({ value: '', label: placeholder });
  return out;
}

/** Years for the Year wheel: min year (or 100 years back) to max year (or 10 years ahead), plus the value's year. */
export function yearOptions(value: string, today: string, min?: string, max?: string): number[] {
  const ty = partsFromIso(today).y;
  const vy = dateOf(value) ? partsFromIso(value).y : undefined;
  const from = Math.min(dateOf(min) ? partsFromIso(min!).y : ty - 100, vy ?? Infinity);
  const to = Math.max(dateOf(max) ? partsFromIso(max!).y : ty + 10, vy ?? -Infinity);
  const out: number[] = [];
  for (let y = from; y <= to; y++) out.push(y);
  return out;
}

/** Months (1-12) of year `y` that fall inside min / max. */
export function monthOptions(y: number, min?: string, max?: string): number[] {
  const out: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const first = isoFromParts(y, m, 1);
    const last = isoFromParts(y, m, daysInMonth(y, m));
    if (dateOf(min) && last < dateOf(min)!) continue;
    if (dateOf(max) && first > dateOf(max)!) continue;
    out.push(m);
  }
  return out;
}

/** Days of month `m` in year `y` that fall inside min / max (leap years respected). */
export function dayOfMonthOptions(y: number, m: number, min?: string, max?: string): number[] {
  const out: number[] = [];
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const iso = isoFromParts(y, m, d);
    if (dateOf(min) && iso < dateOf(min)!) continue;
    if (dateOf(max) && iso > dateOf(max)!) continue;
    out.push(d);
  }
  return out;
}

/**
 * New date after one of the Day / Month / Year wheels changes. Missing parts come from `base`; the
 * day is cut to the month's length (31 Jan -> Feb gives 28 / 29 Feb) and the result kept in min / max.
 */
export function withDatePart(base: string, part: 'y' | 'm' | 'd', n: number, min?: string, max?: string): string {
  const p = partsFromIso(base);
  p[part] = n;
  const d = Math.min(p.d, daysInMonth(p.y, p.m));
  return clampValue(isoFromParts(p.y, p.m, d), dateOf(min), dateOf(max));
}

/** "Today", "6:58 PM" or "Today, 6:58 PM" for the closed field. */
export function wheelFieldLabel(mode: WheelMode, value: string, today: string): string {
  if (!value) return '';
  const dayText = (iso: string) => {
    if (iso === today) return 'Today';
    if (iso === addDaysIso(today, -1)) return 'Yesterday';
    if (iso === addDaysIso(today, 1)) return 'Tomorrow';
    const { y, m, d } = partsFromIso(iso);
    if (!y || !m || !d) return iso;
    const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${wd}, ${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  };
  const timeText = (t: string) => {
    const [h = NaN, mi = NaN] = t.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(mi)) return t;
    const { h: h12, pm } = to12(h);
    return `${h12}:${pad(mi)} ${pm ? 'PM' : 'AM'}`;
  };
  if (mode === 'date') return dayText(value.slice(0, 10));
  if (mode === 'time') return timeText(value.slice(0, 5));
  const [d = '', t = ''] = value.split('T');
  return t ? `${dayText(d)}, ${timeText(t.slice(0, 5))}` : dayText(d);
}

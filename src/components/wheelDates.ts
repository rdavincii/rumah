/**
 * Pure date maths for the iOS-style wheel picker (DateTimeWheelSheet). No React, no DOM, so it is
 * easy to test. All calendar maths is done in UTC on YYYY-MM-DD strings to avoid time-zone shifts.
 */

export type WheelMode = 'date' | 'time' | 'datetime';

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');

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

/** 12h clock back to 24h: 12 AM -> 0, 12 PM -> 12, 1 PM -> 13. */
export function to24(h12: number, pm: boolean): number {
  return (h12 % 12) + (pm ? 12 : 0);
}

/** Whether the phone shows a 12-hour clock (AM / PM column). Defaults to 12h. */
export function uses12h(): boolean {
  try {
    const opts = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions();
    return opts.hour12 ?? true;
  } catch {
    return true;
  }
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

/** Label on the date column of the date + time wheel: "Today" or "Sat 19 Dec". */
export function dayItemLabel(iso: string, today: string): string {
  if (iso === today) return 'Today';
  const { y, m, d } = partsFromIso(iso);
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS_SHORT[m - 1]}`;
}

/**
 * Days for the date column of the date + time wheel: from min (or value - span) to max (or value + span).
 * Always includes the selected day.
 */
export function dayRange(selected: string, min?: string, max?: string, span = 730): string[] {
  let start = min ? min.slice(0, 10) : addDaysIso(selected, -span);
  let end = max ? max.slice(0, 10) : addDaysIso(selected, span);
  if (selected < start) start = selected;
  if (selected > end) end = selected;
  const n = diffDaysIso(start, end);
  const out: string[] = [];
  for (let i = 0; i <= n; i++) out.push(addDaysIso(start, i));
  return out;
}

export type WheelParts = { y: number; m: number; d: number; h: number; min: number };

/** Split a picker value into parts. Missing pieces come from `fallback` (usually now). */
export function parseValue(mode: WheelMode, value: string, fallback: WheelParts): WheelParts {
  const out = { ...fallback };
  const date = mode === 'time' ? '' : value.slice(0, 10);
  const time = mode === 'date' ? '' : mode === 'time' ? value.slice(0, 5) : value.slice(11, 16);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) Object.assign(out, partsFromIso(date));
  if (/^\d{2}:\d{2}$/.test(time)) {
    const [h = 0, mi = 0] = time.split(':').map(Number);
    out.h = h;
    out.min = mi;
  }
  out.d = Math.min(out.d, daysInMonth(out.y, out.m));
  return out;
}

/** Build a picker value from parts: YYYY-MM-DD, HH:mm or YYYY-MM-DDTHH:mm. */
export function composeValue(mode: WheelMode, p: WheelParts): string {
  const d = Math.min(p.d, daysInMonth(p.y, p.m));
  const date = isoFromParts(p.y, p.m, d);
  const time = `${pad(p.h)}:${pad(p.min)}`;
  return mode === 'date' ? date : mode === 'time' ? time : `${date}T${time}`;
}

/** Pull a value back inside min / max (same format as the value; strings compare in order). */
export function clampValue(v: string, min?: string, max?: string): string {
  if (min && v < min) return min;
  if (max && v > max) return max;
  return v;
}

export function nowParts(now = new Date()): WheelParts {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate(), h: now.getHours(), min: now.getMinutes() };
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

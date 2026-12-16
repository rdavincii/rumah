export const DAY_MS = 86_400_000;

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d: Date | string | number = new Date()): string {
  const x = new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse YYYY-MM-DD as local midnight; full ISO strings parse normally. */
export function parseDate(s: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    return new Date(y, m - 1, d);
  }
  return new Date(s);
}

export function startOfDay(d: Date | string | number = new Date()): Date {
  const x = typeof d === 'string' ? parseDate(d) : new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date | string, n: number): Date {
  const x = typeof d === 'string' ? parseDate(d) : new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Whole calendar days from `a` to `b` (b - a). */
export function calendarDaysBetween(a: Date | string, b: Date | string): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);
}

export function monthKey(d: Date | string): string {
  const x = typeof d === 'string' ? parseDate(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(key: string, long = false): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  const name = new Date(y, m - 1, 1).toLocaleString('en-MY', { month: long ? 'long' : 'short' });
  return name || MONTHS[m - 1] || key;
}

export function formatDate(d: string | Date, withYear = false): string {
  const x = typeof d === 'string' ? parseDate(d) : d;
  return x.toLocaleDateString('en-MY', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

/** "today", "tomorrow", "in 5 days", "3 days ago". */
export function relativeDays(target: Date | string, now: Date = new Date()): string {
  const n = calendarDaysBetween(now, target);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

// Pure helpers for the iPhone-style day / month / year wheel picker.

export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface YMD {
  y: number;
  /** 1-12 */
  m: number;
  d: number;
}

export function daysIn(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function parseYmd(iso: string | undefined): YMD | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function toIso({ y, m, d }: YMD): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Fixes the day for short months (31 Feb -> 28/29 Feb) and keeps the date within min/max. */
export function clampYmd(v: YMD, min?: string, max?: string): YMD {
  const fixed: YMD = { ...v, d: Math.min(Math.max(1, v.d), daysIn(v.y, v.m)) };
  const iso = toIso(fixed);
  if (min && iso < min) return parseYmd(min) ?? fixed;
  if (max && iso > max) return parseYmd(max) ?? fixed;
  return fixed;
}

/** Years shown on the wheel: min..max when given, else 10 years either side of today (always including `value`). */
export function yearRange(todayYear: number, value?: number, min?: string, max?: string): number[] {
  let from = min ? +min.slice(0, 4) : todayYear - 10;
  let to = max ? +max.slice(0, 4) : todayYear + 10;
  if (value) {
    from = Math.min(from, value);
    to = Math.max(to, value);
  }
  const out: number[] = [];
  for (let y = from; y <= to; y++) out.push(y);
  return out;
}

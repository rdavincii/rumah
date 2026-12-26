// Money extras: recurring bills, income, payment methods and transaction filters.
// Pure logic only (no React) so it can be unit tested.

import type { SpendScope } from './food/types';

export type BillFrequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Bill {
  id: string;
  name: string;
  amountSen: number;
  category: string;
  merchant?: string;
  paymentMethod?: string;
  frequency: BillFrequency;
  /** Next due date, YYYY-MM-DD. */
  nextDue: string;
  /** Day of month it is normally due (1-31), so Feb doesn't drift a 31st bill to the 28th forever. */
  dueDay?: number;
  lastPaid?: string;
  /** false = paused. Missing = active. */
  active?: boolean;
  scope: SpendScope;
  memberId?: string;
  notes?: string;
  createdAt?: string;
}

export interface Income {
  id: string;
  /** Epoch ms. */
  ts: number;
  /** The kind of income, e.g. "Salary". */
  source: string;
  /** Who paid it: a person or a company. */
  from?: string;
  amountSen: number;
  paymentMethod?: string;
  /** Which account it was paid into, e.g. "Maybank". */
  account?: string;
  location?: string;
  scope: SpendScope;
  memberId?: string;
  notes?: string;
  /** Set when it came from a scanned bank statement (lib/statement.ts). */
  statementId?: string;
  /** The bank's own words for it. */
  printed?: string;
}

export const BILL_FREQUENCIES: { value: BillFrequency; label: string }[] = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Yearly' },
];

export const PAYMENT_METHODS = [
  'Cash',
  'Debit card',
  'Credit card',
  'TNG eWallet',
  'GrabPay',
  'Boost',
  'ShopeePay',
  'DuitNow QR',
  'Online banking',
] as const;

export const INCOME_SOURCES = ['Salary', 'Bonus', 'Side income', 'Allowance', 'Refund', 'Gift', 'Investment', 'Transfer', 'Other'] as const;

/** Merge preset payment methods with ones already used, most used first after presets. */
export function paymentMethodOptions(used: (string | undefined)[]): string[] {
  const out: string[] = [...PAYMENT_METHODS];
  const seen = new Set(out.map((s) => s.toLowerCase()));
  for (const u of used) {
    const v = (u ?? '').trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out;
}

// ------------------------------------------------------------ dates (YYYY-MM-DD, calendar maths in UTC)

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y = 1970, m = 1, d = 1] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

function fmt(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Adds whole days to an ISO date. */
export function addDaysIso(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Adds months, clamping to the month's last day; `anchorDay` restores e.g. the 31st after February. */
export function addMonthsIso(iso: string, months: number, anchorDay?: number): string {
  const { y, m, d } = parseIso(iso);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const want = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : d;
  return fmt(ny, nm, Math.min(want, daysInMonth(ny, nm)));
}

/** The due date after `iso` for a bill of this frequency. */
export function advanceDue(iso: string, frequency: BillFrequency, anchorDay?: number): string {
  switch (frequency) {
    case 'weekly':
      return addDaysIso(iso, 7);
    case 'quarterly':
      return addMonthsIso(iso, 3, anchorDay);
    case 'yearly':
      return addMonthsIso(iso, 12, anchorDay);
    default:
      return addMonthsIso(iso, 1, anchorDay);
  }
}

/** Whole days from `today` to `iso` (negative = overdue). */
export function daysUntil(iso: string, today: string): number {
  const a = parseIso(today);
  const b = parseIso(iso);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86400000);
}

export type BillStatus = 'paused' | 'overdue' | 'today' | 'soon' | 'later';

export function billStatus(bill: Pick<Bill, 'nextDue' | 'active'>, today: string, soonDays = 3): BillStatus {
  if (bill.active === false) return 'paused';
  const n = daysUntil(bill.nextDue, today);
  if (n < 0) return 'overdue';
  if (n === 0) return 'today';
  if (n <= soonDays) return 'soon';
  return 'later';
}

export function billDueLabel(bill: Pick<Bill, 'nextDue' | 'active'>, today: string): string {
  if (bill.active === false) return 'Paused';
  const n = daysUntil(bill.nextDue, today);
  if (n < -1) return `Overdue ${-n} days`;
  if (n === -1) return 'Overdue 1 day';
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  return `Due in ${n} days`;
}

/** What a bill costs per month on average, in sen. */
export function monthlyEquivalentSen(bill: Pick<Bill, 'amountSen' | 'frequency'>): number {
  switch (bill.frequency) {
    case 'weekly':
      return Math.round((bill.amountSen * 52) / 12);
    case 'quarterly':
      return Math.round(bill.amountSen / 3);
    case 'yearly':
      return Math.round(bill.amountSen / 12);
    default:
      return bill.amountSen;
  }
}

/** Fields to write back on a bill after it is paid: next due date moves on one period. */
export function billAfterPayment(bill: Bill, paidOn: string): Pick<Bill, 'nextDue' | 'lastPaid'> {
  let next = advanceDue(bill.nextDue, bill.frequency, bill.dueDay);
  // If it was paid very late, skip periods that are already in the past (but never more than 60 periods).
  let guard = 0;
  while (next <= paidOn && daysUntil(next, paidOn) > 0 && guard++ < 60) {
    next = advanceDue(next, bill.frequency, bill.dueDay);
  }
  return { nextDue: next, lastPaid: paidOn };
}

// ------------------------------------------------------------ transactions

/** One row in the transactions list: an expense or a grocery purchase. */
export interface TxRow {
  id: string;
  kind: 'purchase' | 'expense';
  ts: number;
  /** YYYY-MM-DD */
  day: string;
  sen: number;
  item: string;
  category: string;
  store?: string;
  paymentMethod?: string;
  account?: string;
  location?: string;
  scope: SpendScope;
  memberId?: string;
}

export interface TxFilter {
  query?: string;
  stores?: string[];
  categories?: string[];
  paymentMethods?: string[];
  /** Inclusive, in sen. */
  minSen?: number;
  maxSen?: number;
}

export function filterTx<T extends TxRow>(rows: T[], f: TxFilter): T[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const lower = (xs?: string[]) => (xs && xs.length ? new Set(xs.map((x) => x.toLowerCase())) : null);
  const stores = lower(f.stores);
  const cats = lower(f.categories);
  const pays = lower(f.paymentMethods);
  return rows.filter((r) => {
    if (q) {
      const hay = `${r.item} ${r.store ?? ''} ${r.category} ${r.paymentMethod ?? ''} ${r.account ?? ''} ${r.location ?? ''}`.toLowerCase();
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    if (stores && !stores.has((r.store ?? '').toLowerCase())) return false;
    if (cats && !cats.has(r.category.toLowerCase())) return false;
    if (pays && !pays.has((r.paymentMethod ?? '').toLowerCase())) return false;
    if (f.minSen != null && r.sen < f.minSen) return false;
    if (f.maxSen != null && r.sen > f.maxSen) return false;
    return true;
  });
}

export function activeFilterCount(f: TxFilter): number {
  return (
    (f.stores?.length ? 1 : 0) +
    (f.categories?.length ? 1 : 0) +
    (f.paymentMethods?.length ? 1 : 0) +
    (f.minSen != null || f.maxSen != null ? 1 : 0)
  );
}

/** Rows grouped by day, newest day first, with each day's total. */
export function groupByDay<T extends TxRow>(rows: T[]): { day: string; totalSen: number; rows: T[] }[] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.day);
    if (list) list.push(r);
    else map.set(r.day, [r]);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([day, list]) => ({
      day,
      totalSen: list.reduce((s, r) => s + r.sen, 0),
      rows: list.sort((a, b) => b.ts - a.ts),
    }));
}

// ------------------------------------------------------------ summaries

export interface MonthNet {
  incomeSen: number;
  spentSen: number;
  netSen: number;
}

export function monthNet(incomeSen: number, spentSen: number): MonthNet {
  return { incomeSen, spentSen, netSen: incomeSen - spentSen };
}

/** Monday-start week containing `iso`: [start, end] inclusive, YYYY-MM-DD. */
export function weekRange(iso: string): [string, string] {
  const { y, m, d } = parseIso(iso);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun
  const back = (dow + 6) % 7;
  const start = addDaysIso(iso, -back);
  return [start, addDaysIso(start, 6)];
}

export interface WeekSummary {
  start: string;
  end: string;
  totalSen: number;
  lastWeekSen: number;
  /** 7 values, Monday first. */
  dailySen: number[];
  topCategory?: { name: string; sen: number };
  count: number;
}

/** This week (to `today`) vs the same days of last week. */
export function weekSummary(rows: Pick<TxRow, 'day' | 'sen' | 'category'>[], today: string): WeekSummary {
  const [start, end] = weekRange(today);
  const lastStart = addDaysIso(start, -7);
  const sameDayLastWeek = addDaysIso(today, -7);
  const daily = [0, 0, 0, 0, 0, 0, 0];
  const cats = new Map<string, number>();
  let total = 0;
  let last = 0;
  let count = 0;
  for (const r of rows) {
    if (r.day >= start && r.day <= end) {
      const i = daysUntil(r.day, start);
      if (i >= 0 && i < 7) daily[i] = (daily[i] ?? 0) + r.sen;
      total += r.sen;
      count++;
      cats.set(r.category, (cats.get(r.category) ?? 0) + r.sen);
    } else if (r.day >= lastStart && r.day <= sameDayLastWeek) {
      last += r.sen;
    }
  }
  let top: WeekSummary['topCategory'];
  for (const [name, sen] of cats) if (!top || sen > top.sen) top = { name, sen };
  return { start, end, totalSen: total, lastWeekSen: last, dailySen: daily, topCategory: top, count };
}

export type BudgetAlertLevel = 'none' | 'warn' | 'over';

/** 80% = warn, 100% = over. Returns the level only when this spend crossed it. */
export function budgetCrossing(beforeSen: number, afterSen: number, limitSen: number): BudgetAlertLevel {
  if (!(limitSen > 0)) return 'none';
  const warn = limitSen * 0.8;
  if (beforeSen <= limitSen && afterSen > limitSen) return 'over';
  if (beforeSen < warn && afterSen >= warn) return 'warn';
  return 'none';
}

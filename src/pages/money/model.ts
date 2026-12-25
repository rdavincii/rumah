// Pure helpers for the Money tab (no React), unit tested in tests/money.
import { categoryInfo } from '@/lib/categories';
import { formatRM, rmToSen } from '@/lib/food/money';
import { budgetProgress, type SpendLike } from '@/lib/food/stats';
import { dayKey, zonedToEpoch } from '@/lib/food/time';
import type { Budget, Expense, ExpenseLine, SpendScope } from '@/lib/food/types';
import { billAfterPayment, budgetCrossing, daysUntil, type Bill, type Income, type TxRow } from '@/lib/money';

/** Mon–Sun spending for the week starting `start` (ISO Monday). Index 0 = Monday. */
export function weekDaily(rows: Pick<TxRow, 'day' | 'sen'>[], start: string): number[] {
  const daily = [0, 0, 0, 0, 0, 0, 0];
  for (const r of rows) {
    const i = daysUntil(r.day, start);
    if (i >= 0 && i < 7) daily[i] = (daily[i] ?? 0) + r.sen;
  }
  return daily;
}
import { boughtEventId, moreEventId } from '@/lib/actions';
import type { Item, ItemEvent, Op, Purchase, Receipt } from '@/lib/types';

export type View = 'both' | 'household' | 'mine';

/** One spend (expense or grocery purchase) as the Money tab sees it. Amounts in integer sen. */
export interface Entry extends TxRow {
  /** Breakdown key: 'inv:<category>' for purchases, the expense category otherwise. */
  catKey: string;
  /** Display category: inventory category label for purchases, expense category otherwise. */
  catLabel: string;
  receiptId?: string;
}

export const fmtSen = (sen: number) => formatRM(sen);

export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

export function fromExpense(e: Expense, tz: string): Entry {
  const cat = e.category || 'Other';
  return {
    id: e.id,
    kind: 'expense',
    ts: Number(e.ts) || 0,
    day: dayKey(Number(e.ts) || 0, tz),
    sen: Math.round(Number(e.amountSen) || 0),
    item: e.item || cat,
    category: cat,
    catKey: cat,
    catLabel: cat,
    store: e.merchant || undefined,
    paymentMethod: e.paymentMethod || undefined,
    account: e.account || undefined,
    location: e.location || undefined,
    scope: e.scope === 'household' ? 'household' : 'personal',
    memberId: e.memberId,
  };
}

export function fromPurchase(p: Purchase, tz: string): Entry | null {
  const day = (p.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const info = categoryInfo(p.category);
  return {
    id: p.id,
    kind: 'purchase',
    ts: zonedToEpoch(day, 12, 0, tz),
    day,
    sen: rmToSen(Number(p.total) || 0),
    item: p.name,
    category: 'Groceries',
    catKey: 'inv:' + (p.category || 'other'),
    catLabel: info.label,
    store: p.store || undefined,
    paymentMethod: p.paymentMethod || undefined,
    account: p.account || undefined,
    scope: 'household',
    memberId: p.memberId,
    receiptId: p.receiptId || undefined,
  };
}

/** Does a row belong in this view? Household = shared; mine = my personal; both = either. */
export function inView(row: { scope: SpendScope; memberId?: string }, view: View, me: string): boolean {
  const household = row.scope === 'household';
  const mine = !household && row.memberId === me;
  return view === 'household' ? household : view === 'mine' ? mine : household || mine;
}

/** Income in the same shape as a transaction row (sen positive). */
export function incomeDay(i: Income, tz: string): string {
  return dayKey(Number(i.ts) || 0, tz);
}

export function sumSen(rows: { sen: number }[]): number {
  return rows.reduce((s, r) => s + r.sen, 0);
}

/** Totals by a key, largest first. */
export function totalsBy<T extends { sen: number }>(rows: T[], key: (r: T) => string): { key: string; sen: number; count: number }[] {
  const map = new Map<string, { sen: number; count: number }>();
  for (const r of rows) {
    const k = key(r);
    const cur = map.get(k) ?? { sen: 0, count: 0 };
    cur.sen += r.sen;
    cur.count++;
    map.set(k, cur);
  }
  return [...map.entries()].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => b.sen - a.sen);
}

// ------------------------------------------------------------ receipts

/** Receipts saved as one spend with its lines: their grocery purchases are already in that spend. */
export function receiptsWithSpend(expenses: Pick<Expense, 'receiptId' | 'lines'>[]): Set<string> {
  const out = new Set<string>();
  for (const e of expenses) if (e.receiptId && Array.isArray(e.lines) && e.lines.length) out.add(e.receiptId);
  return out;
}

/** Every spend once: expenses, plus grocery purchases that aren't part of a receipt spend. */
export function spendEntries(purchases: Purchase[], expenses: Expense[], tz: string): Entry[] {
  const covered = receiptsWithSpend(expenses);
  const out: Entry[] = [];
  for (const p of purchases) {
    if (p.receiptId && covered.has(p.receiptId)) continue;
    const e = fromPurchase(p, tz);
    if (e) out.push(e);
  }
  for (const x of expenses) out.push(fromExpense(x, tz));
  return out;
}

/**
 * Take purchases back out of stock: the amount (never below zero, some may be used already) and
 * their "bought" history entries. Older entries have no link to the purchase, so they go only when
 * exactly one fits.
 */
export function unbuyOps(purchases: Purchase[], items: Pick<Item, 'id' | 'qty'>[], events: ItemEvent[]): Op[] {
  const ops: Op[] = [];
  const back = new Map<string, number>();
  const gone = new Set<string>();
  for (const p of purchases) {
    if (!p.itemId || !(p.qty > 0) || !items.some((i) => i.id === p.itemId)) continue;
    back.set(p.itemId, (back.get(p.itemId) ?? 0) + p.qty);
    const linked = events.filter((e) => e.id === boughtEventId(p.id) || e.id === moreEventId(p.id));
    const fits = linked.length
      ? linked
      : events.filter((e) => e.type === 'bought' && e.itemId === p.itemId && e.qty === p.qty && !gone.has(e.id) && !/-[bm]$/.test(e.id) && e.at.slice(0, 10) >= p.date.slice(0, 10));
    if (!linked.length && fits.length !== 1) continue;
    for (const e of fits) {
      gone.add(e.id);
      ops.push({ t: 'delete', table: 'events', id: e.id });
    }
  }
  for (const [id, qty] of back) {
    const take = Math.min(qty, Math.max(0, items.find((i) => i.id === id)!.qty));
    if (take > 0) ops.push({ t: 'inc', table: 'items', id, field: 'qty', delta: -Math.round(take * 10000) / 10000 });
  }
  return ops;
}

/** Did these ops change stock? For the toast. */
export const movesStock = (ops: Op[]) => ops.some((o) => o.t === 'inc' && o.table === 'items');

/**
 * Deleting a receipt spend with lines: its grocery purchases and receipt row go too (they're the
 * same money, and would otherwise pop back into Money), and the stock they added is taken back.
 * Meals aren't touched here.
 */
export function receiptSpendDeleteOps(
  expense: Pick<Expense, 'id' | 'receiptId' | 'lines'> | undefined,
  tables: { purchases: Purchase[]; receipts: Pick<Receipt, 'id'>[]; expenses: Pick<Expense, 'id' | 'receiptId'>[]; items: Pick<Item, 'id' | 'qty'>[]; events: ItemEvent[] },
): Op[] {
  const rid = expense?.receiptId;
  if (!rid || !Array.isArray(expense.lines) || !expense.lines.length) return [];
  // Another spend still on this receipt (older split saves): leave the receipt alone.
  if (tables.expenses.some((e) => e.id !== expense.id && e.receiptId === rid)) return [];
  const bought = tables.purchases.filter((p) => p.receiptId === rid);
  const ops: Op[] = bought.map((p) => ({ t: 'delete', table: 'purchases', id: p.id }));
  ops.push(...unbuyOps(bought, tables.items, tables.events));
  if (tables.receipts.some((r) => r.id === rid)) ops.push({ t: 'delete', table: 'receipts', id: rid });
  return ops;
}

/** An Other line that makes a receipt spend's lines add up to its (edited) total. */
export function adjustmentLine(diffSen: number): ExpenseLine {
  return { name: diffSen > 0 ? 'Adjustment' : 'Discount', qty: 1, totalSen: Math.round(diffSen), kind: 'other' };
}

/** Sum of a spend's lines in sen. */
export function linesTotalSen(lines: Pick<ExpenseLine, 'totalSen'>[] | undefined): number {
  return (lines ?? []).reduce((s, l) => s + (Number(l.totalSen) || 0), 0);
}

/** Ops that keep a receipt's total and item count in line with its purchases after one is edited or deleted. */
export function receiptSyncOps(
  purchases: Pick<Purchase, 'id' | 'receiptId' | 'total'>[],
  receipts: Pick<Receipt, 'id'>[],
  receiptId: string | undefined,
  change: { upsert?: Pick<Purchase, 'id' | 'total'>; deleteId?: string },
): Op[] {
  if (!receiptId || !receipts.some((r) => r.id === receiptId)) return [];
  let rest = purchases.filter((p) => p.receiptId === receiptId);
  if (change.deleteId) rest = rest.filter((p) => p.id !== change.deleteId);
  if (change.upsert) {
    const u = change.upsert;
    rest = rest.some((p) => p.id === u.id) ? rest.map((p) => (p.id === u.id ? { ...p, total: u.total } : p)) : [...rest, { ...u, receiptId }];
  }
  if (!rest.length) return [{ t: 'delete', table: 'receipts', id: receiptId }];
  const total = Math.round(rest.reduce((s, p) => s + (Number(p.total) || 0), 0) * 100) / 100;
  return [{ t: 'upsert', table: 'receipts', row: { id: receiptId, total, itemCount: rest.length } }];
}

// ------------------------------------------------------------ budgets

export interface ScopedSpend extends SpendLike {
  id: string;
  scope: SpendScope;
  memberId?: string;
}

export function entryToSpend(e: Pick<Entry, 'id' | 'ts' | 'sen' | 'category' | 'scope' | 'memberId'>): ScopedSpend {
  return { id: e.id, ts: e.ts, amountSen: e.sen, category: e.category, scope: e.scope, memberId: e.memberId };
}

/** Spends that count toward a budget: household budgets = household spends; personal = that member's own. */
export function spendsForBudget(b: Pick<Budget, 'memberId'>, spends: ScopedSpend[]): ScopedSpend[] {
  return b.memberId ? spends.filter((s) => s.scope !== 'household' && s.memberId === b.memberId) : spends.filter((s) => s.scope === 'household');
}

export function budgetLabel(b: Pick<Budget, 'category' | 'memberId'>): string {
  return b.category || (b.memberId ? 'personal' : 'household');
}

/**
 * Toast text when a change pushes one of my budgets past 80% or 100%, else null.
 * `change.removeId` drops the old version of the row, `change.add` adds the new one.
 */
export function budgetAlertText(
  budgets: Budget[],
  spends: ScopedSpend[],
  change: { removeId?: string; add?: ScopedSpend },
  me: string,
  today: string,
  tz: string,
): string | null {
  const after = spends.filter((s) => s.id !== change.removeId);
  if (change.add) after.push(change.add);
  let warn: string | null = null;
  for (const b of budgets) {
    if (b.memberId && b.memberId !== me) continue;
    const pb = budgetProgress(b, spendsForBudget(b, spends), today, tz);
    const pa = budgetProgress(b, spendsForBudget(b, after), today, tz);
    const level = budgetCrossing(pb.spentSen, pa.spentSen, b.limitSen);
    if (level === 'over') return `Over your ${budgetLabel(b)} budget by ${fmtSen(pa.spentSen - b.limitSen)}`;
    if (level === 'warn' && !warn) warn = `${capital(budgetLabel(b))} budget ${Math.floor(pa.ratio * 100)}% used`;
  }
  return warn;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------ bills

/** Ops for "Mark paid": log the bill as an expense now and move its due date on one period. */
export function markBillPaidOps(bill: Bill, now: number, todayIso: string, memberId: string, expenseId: string): Op[] {
  const expense = {
    id: expenseId,
    ts: now,
    item: bill.name,
    merchant: bill.merchant ?? '',
    category: bill.category || 'Bills & Utilities',
    amountSen: Math.round(Number(bill.amountSen) || 0),
    currency: 'MYR',
    paymentMethod: bill.paymentMethod ?? '',
    scope: bill.scope === 'household' ? 'household' : 'personal',
    memberId,
    source: 'manual',
    notes: 'Bill',
  };
  return [
    { t: 'upsert', table: 'expenses', row: expense },
    { t: 'upsert', table: 'bills', row: { id: bill.id, ...billAfterPayment(bill, todayIso) } },
  ];
}

/** Bills for a view, upcoming first (paused last). */
export function sortBills<T extends Pick<Bill, 'nextDue' | 'active' | 'name'>>(bills: T[]): T[] {
  return [...bills].sort((a, b) => {
    const pa = a.active === false ? 1 : 0;
    const pb = b.active === false ? 1 : 0;
    if (pa !== pb) return pa - pb;
    return a.nextDue < b.nextDue ? -1 : a.nextDue > b.nextDue ? 1 : a.name.localeCompare(b.name);
  });
}

// ------------------------------------------------------------ CSV

export interface CsvRow {
  type: 'expense' | 'purchase' | 'income';
  ts: number;
  item: string;
  category: string;
  merchant?: string;
  paymentMethod?: string;
  scope?: string;
  account?: string;
  location?: string;
  sen: number;
}

export function moneyCSV(rows: CsvRow[]): string {
  const esc = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const out = ['type,iso_time,item,category,merchant,payment_method,scope,amount_rm,account,location'];
  for (const r of [...rows].sort((a, b) => a.ts - b.ts)) {
    const amount = ((r.type === 'income' ? r.sen : -r.sen) / 100).toFixed(2);
    out.push([r.type, new Date(r.ts).toISOString(), r.item, r.category, r.merchant ?? '', r.paymentMethod ?? '', r.scope ?? '', amount, r.account ?? '', r.location ?? ''].map(esc).join(','));
  }
  return out.join('\n');
}

// ------------------------------------------------------------ labels

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Thu, 18 Dec" from YYYY-MM-DD. */
export function dayHeading(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MONTHS[m - 1]}`;
}

/** Parse "12.50" style RM text to sen; undefined for blank/invalid. */
export function rmTextToSen(s: string): number | undefined {
  const t = s.trim().replace(/^rm\s*/i, '').replace(/,/g, '');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : undefined;
}

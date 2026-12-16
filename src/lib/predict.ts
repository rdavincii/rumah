// Usage-rate and restock prediction. Pure functions, no I/O - see tests/predict.test.ts.
import type { Item, ItemEvent } from './types';
import { DAY_MS, addDays, calendarDaysBetween, parseDate } from './dates';

export type StockStatus = 'out' | 'low' | 'soon' | 'ok';
export type ExpiryStatus = 'expired' | 'expiring' | null;

export interface Forecast {
  /** Units consumed per day, or null if unknown. */
  ratePerDay: number | null;
  rateSource: 'history' | 'estimate' | 'blend' | null;
  daysLeft: number | null;
  runOutDate: Date | null;
  /** Date by which to buy more (run-out minus buffer). */
  buyBy: Date | null;
  status: StockStatus;
  expiry: ExpiryStatus;
  daysToExpiry: number | null;
  /** Should appear on the shopping list automatically. */
  needsRestock: boolean;
  /** How many days one unit lasts on average. */
  daysPerUnit: number | null;
  avgDaysBetweenPurchases: number | null;
  lastBought: string | null;
  lastUsed: string | null;
}

export const HISTORY_WINDOW_DAYS = 180;
export const MIN_HISTORY_DAYS = 3;
/** History shorter than this is blended with the manual estimate. */
export const FULL_CONFIDENCE_DAYS = 21;
export const SOON_EXTRA_DAYS = 7;
export const EXPIRING_DAYS = 3;

const CONSUMING: ReadonlySet<string> = new Set(['used', 'finished']);

/** Consumption rate from the event log (units per day) and how many days it spans. */
export function historyRate(
  events: ItemEvent[],
  now: Date = new Date(),
): { rate: number; spanDays: number } | null {
  const cutoff = now.getTime() - HISTORY_WINDOW_DAYS * DAY_MS;
  const sorted = events
    .filter((e) => {
      const t = new Date(e.at).getTime();
      return t >= cutoff && t <= now.getTime();
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  const first = sorted[0];
  if (!first) return null;

  // Usage before the first recorded event is unknown, so a consumption event
  // at the very start only marks the beginning of the window.
  let consumed = 0;
  for (let i = 1; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (CONSUMING.has(e.type)) consumed += Math.max(0, e.qty);
    // A downward stock correction means usage that wasn't logged.
    else if (e.type === 'adjusted' && e.qty < 0) consumed += -e.qty;
  }
  const spanDays = (now.getTime() - new Date(first.at).getTime()) / DAY_MS;
  if (consumed <= 0 || spanDays < MIN_HISTORY_DAYS) return null;
  return { rate: consumed / spanDays, spanDays };
}

export function forecast(
  item: Item,
  events: ItemEvent[],
  opts: { now?: Date; defaultBufferDays?: number } = {},
): Forecast {
  const now = opts.now ?? new Date();
  const buffer = item.bufferDays ?? opts.defaultBufferDays ?? 2;
  const own = events.filter((e) => e.itemId === item.id);

  const hist = historyRate(own, now);
  const estimate = item.lifetimeDays && item.lifetimeDays > 0 ? 1 / item.lifetimeDays : null;

  let ratePerDay: number | null = null;
  let rateSource: Forecast['rateSource'] = null;
  if (hist && estimate && hist.spanDays < FULL_CONFIDENCE_DAYS) {
    const w = hist.spanDays / FULL_CONFIDENCE_DAYS;
    ratePerDay = hist.rate * w + estimate * (1 - w);
    rateSource = 'blend';
  } else if (hist) {
    ratePerDay = hist.rate;
    rateSource = 'history';
  } else if (estimate) {
    ratePerDay = estimate;
    rateSource = 'estimate';
  }

  const qty = Math.max(0, item.qty);
  const daysLeft = ratePerDay ? qty / ratePerDay : null;
  const runOutDate = daysLeft != null ? new Date(now.getTime() + daysLeft * DAY_MS) : null;
  const buyBy = runOutDate ? addDays(runOutDate, -buffer) : null;

  let status: StockStatus = 'ok';
  if (qty <= 0) status = 'out';
  else if (qty <= item.lowThreshold || (daysLeft != null && daysLeft <= buffer)) status = 'low';
  else if (daysLeft != null && daysLeft <= buffer + SOON_EXTRA_DAYS) status = 'soon';

  let expiry: ExpiryStatus = null;
  let daysToExpiry: number | null = null;
  if (item.expiryDate && qty > 0) {
    daysToExpiry = calendarDaysBetween(now, item.expiryDate);
    if (daysToExpiry < 0) expiry = 'expired';
    else if (daysToExpiry <= EXPIRING_DAYS) expiry = 'expiring';
  }

  const snoozed = !!item.snoozeUntil && parseDate(item.snoozeUntil).getTime() > now.getTime();
  const needsRestock = !item.archived && !snoozed && (status === 'out' || status === 'low');

  const bought = own.filter((e) => e.type === 'bought').sort((a, b) => a.at.localeCompare(b.at));
  let avgDaysBetweenPurchases: number | null = null;
  if (bought.length >= 2) {
    const span = new Date(bought[bought.length - 1]!.at).getTime() - new Date(bought[0]!.at).getTime();
    avgDaysBetweenPurchases = span / DAY_MS / (bought.length - 1);
  }
  const used = own.filter((e) => CONSUMING.has(e.type)).sort((a, b) => a.at.localeCompare(b.at));

  return {
    ratePerDay,
    rateSource,
    daysLeft,
    runOutDate,
    buyBy,
    status,
    expiry,
    daysToExpiry,
    needsRestock,
    daysPerUnit: ratePerDay ? 1 / ratePerDay : null,
    avgDaysBetweenPurchases,
    lastBought: bought.at(-1)?.at ?? null,
    lastUsed: used.at(-1)?.at ?? null,
  };
}

/**
 * How many to buy: enough to last until you'd normally buy it again
 * (your usual interval for this item, 14 days if unknown, 7-30 days; fresh
 * food at most a week), minus what's still in stock.
 */
export function suggestedBuyQty(item: Item, f: Forecast): number {
  const usual = Math.min(30, Math.max(7, f.avgDaysBetweenPurchases ?? 14));
  const horizon = item.category === 'fresh' ? Math.min(7, usual) : usual;
  const stock = Math.max(0, item.qty);
  const target = f.ratePerDay ? f.ratePerDay * horizon - stock : 1;
  const needed = Math.max(target, item.lowThreshold + 1 - stock, 1);
  return Math.max(1, Math.ceil(needed - 1e-9));
}

/** Human summary such as "~4 days left". */
export function daysLeftLabel(f: Forecast): string {
  if (f.status === 'out') return 'Out of stock';
  if (f.daysLeft == null) return 'No usage data yet';
  const d = f.daysLeft;
  if (d < 1) return 'Less than a day left';
  if (d < 60) return `~${Math.round(d)} day${Math.round(d) === 1 ? '' : 's'} left`;
  if (d < 365) return `~${Math.round(d / 30)} months left`;
  return 'Over a year left';
}

/** 0..1 for the stock bar: days left relative to a 30-day horizon (or qty vs threshold). */
export function stockLevel(item: Item, f: Forecast): number {
  if (item.qty <= 0) return 0;
  if (f.daysLeft != null) return Math.max(0.03, Math.min(1, f.daysLeft / 30));
  const ref = Math.max(item.lowThreshold * 3, 1);
  return Math.max(0.03, Math.min(1, item.qty / ref));
}

// Usage-rate and restock prediction. Pure functions, no I/O - see tests/predict.test.ts.
import type { Item, ItemEvent, Routine } from './types';
import { DAY_MS, addDays, calendarDaysBetween, parseDate } from './dates';
import { predictUses, type UsePrediction } from './uses';
import { skipActive } from './shoppingTrip';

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
  mode: 'count' | 'duration';
  /** Duration mode: the unit currently in use. */
  unit: {
    openedDays: number | null;
    daysPerUnit: number | null;
    /** 0..1 how far through the current unit, by time. */
    progress: number | null;
    /** How long past units lasted (days, oldest first). */
    lifespans: number[];
  } | null;
  /** End of the period-after-opening for the unit in use. */
  openExpiry: Date | null;
  /** Skipped for the current shopping trip ("Skip next shopping"). */
  skipped: boolean;
  /** "Count uses" items: uses on this pack, finished packs and the uses-left prediction. */
  uses: UsePrediction | null;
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
      if (e.type === 'counted') return false;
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
  opts: {
    now?: Date;
    defaultBufferDays?: number;
    /** Every 'bought' time across all items, sorted (see purchaseTimes). Ends "Skip next shopping". */
    purchases?: readonly string[];
  } = {},
): Forecast {
  const now = opts.now ?? new Date();
  const duration = isDurationItem(item);
  const own = events.filter((e) => e.itemId === item.id);
  // Skincare runs out over weeks, so warn earlier by default.
  const buffer = item.bufferDays ?? (duration ? Math.max(opts.defaultBufferDays ?? 2, DURATION_BUFFER_DAYS) : opts.defaultBufferDays ?? 2);

  const qty = Math.max(0, item.qty);
  let ratePerDay: number | null = null;
  let rateSource: Forecast['rateSource'] = null;
  let daysLeft: number | null = null;
  let unit: Forecast['unit'] = null;

  if (duration) {
    const lifespans = unitLifespans(own);
    const per = durationPerUnit(item, lifespans);
    const openedDays = item.openedAt ? Math.max(0, (now.getTime() - new Date(item.openedAt).getTime()) / DAY_MS) : null;
    if (per) {
      ratePerDay = 1 / per.days;
      rateSource = per.source;
      if (qty > 0) {
        const current = openedDays != null ? Math.max(0, per.days - openedDays) : per.days;
        const spares = Math.max(0, qty - 1);
        daysLeft = current + spares * per.days;
      } else daysLeft = 0;
    }
    unit = {
      openedDays,
      daysPerUnit: per?.days ?? null,
      progress: openedDays != null && per ? Math.min(1, openedDays / per.days) : null,
      lifespans,
    };
  } else {
    const hist = historyRate(own, now);
    const estimate = item.lifetimeDays && item.lifetimeDays > 0 ? 1 / item.lifetimeDays : null;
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
    daysLeft = ratePerDay ? qty / ratePerDay : null;
  }

  // "Count uses": uses left on the packs at the recent rate beats the time / tap estimate.
  const uses = item.countUses ? predictUses(item, own, now) : null;
  if (uses && uses.daysLeft != null && uses.perPack && uses.ratePerDay) {
    daysLeft = uses.daysLeft;
    ratePerDay = uses.ratePerDay / uses.perPack;
    rateSource ??= 'estimate';
    if (unit && qty > 0) unit = { ...unit, progress: Math.min(1, uses.current / uses.perPack) };
  }

  const runOutDate = daysLeft != null ? new Date(now.getTime() + daysLeft * DAY_MS) : null;
  const buyBy = runOutDate ? addDays(runOutDate, -buffer) : null;

  let status: StockStatus = 'ok';
  if (qty <= 0) status = 'out';
  else if (qty <= item.lowThreshold || (daysLeft != null && daysLeft <= buffer)) status = 'low';
  else if (daysLeft != null && daysLeft <= buffer + SOON_EXTRA_DAYS) status = 'soon';

  // Printed expiry date, and "use within N months of opening".
  let expiry: ExpiryStatus = null;
  let daysToExpiry: number | null = null;
  const openExpiry = item.openedAt && item.paoMonths && item.paoMonths > 0 ? addMonths(new Date(item.openedAt), item.paoMonths) : null;
  if (qty > 0) {
    const checks: [Date | string, number][] = [];
    if (item.expiryDate) checks.push([item.expiryDate, EXPIRING_DAYS]);
    if (openExpiry) checks.push([openExpiry, PAO_WARN_DAYS]);
    for (const [date, warn] of checks) {
      const d = calendarDaysBetween(now, date);
      if (daysToExpiry == null || d < daysToExpiry) daysToExpiry = d;
      if (d < 0) expiry = 'expired';
      else if (d <= warn && expiry !== 'expired') expiry = 'expiring';
    }
  }

  const snoozed = !!item.snoozeUntil && parseDate(item.snoozeUntil).getTime() > now.getTime();
  // Skip once: without every purchase time only this item's own purchases can end the trip.
  const skipped = skipActive(item, opts.purchases ?? own.filter((e) => e.type === 'bought').map((e) => e.at).sort(), now);
  const needsRestock = !item.archived && !snoozed && !skipped && (status === 'out' || status === 'low');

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
    mode: duration ? 'duration' : 'count',
    unit,
    openExpiry,
    skipped,
    uses,
  };
}

// ---------------------------------------------------------------- Duration ("days in use") tracking

export const DURATION_BUFFER_DAYS = 7;
/** Warn this many days before the period-after-opening ends. */
export const PAO_WARN_DAYS = 14;
export const ROUTINE_PER_DAY: Record<Routine, number> = { am: 1, pm: 1, both: 2 };
export const ROUTINE_LABEL: Record<Routine, string> = { am: 'AM', pm: 'PM', both: 'AM + PM' };
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Days of the week the routine is used on (0 = Sunday). Empty = every day. */
export function routineDays(item: { routineDays?: string }): number[] {
  const days = String(item.routineDays ?? '')
    .split(',')
    .map((d) => {
      const t = d.trim().slice(0, 3).toLowerCase();
      const byName = WEEKDAYS.findIndex((w) => w.toLowerCase() === t);
      return byName >= 0 ? byName : t === '' ? NaN : Number(t);
    })
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const uniq = [...new Set(days)].sort((x, y) => x - y);
  return uniq.length === 7 ? [] : uniq;
}

/** Average uses per day: AM + PM = 2, and only on the chosen days (Mon/Wed/Fri PM = 3/7 a day). */
export function routineUsesPerDay(item: { routine?: Routine; routineDays?: string }): number {
  if (!item.routine) return 0;
  const days = routineDays(item);
  return ROUTINE_PER_DAY[item.routine] * (days.length ? days.length / 7 : 1);
}

/** "PM", "AM + PM", "PM · Mon, Wed, Fri". */
export function routineLabel(item: { routine?: Routine; routineDays?: string }, short = false): string {
  if (!item.routine) return '';
  const base = short && item.routine === 'both' ? 'AM+PM' : ROUTINE_LABEL[item.routine];
  const days = routineDays(item);
  return days.length ? `${base} · ${days.map((d) => WEEKDAYS[d]).join(', ')}` : base;
}

export function isDurationItem(item: Item): boolean {
  return item.usageMode ? item.usageMode === 'duration' : item.category === 'skincare';
}

/** Days each finished unit lasted, from its 'opened' event to the next 'finished' (oldest first). */
export function unitLifespans(events: ItemEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const out: number[] = [];
  let opened: string | null = null;
  for (const e of sorted) {
    if (e.type === 'opened') opened = e.at;
    else if (e.type === 'finished' && opened) {
      const d = (new Date(e.at).getTime() - new Date(opened).getTime()) / DAY_MS;
      if (d >= 1) out.push(d);
      opened = null;
    } else if (e.type === 'expired') opened = null;
  }
  return out;
}

/** How many days one unit lasts: learned from past units, else the manual / routine estimate. */
export function durationPerUnit(
  item: Item,
  lifespans: number[],
): { days: number; source: 'history' | 'estimate' | 'blend' } | null {
  const estimate =
    item.lifetimeDays && item.lifetimeDays > 0
      ? item.lifetimeDays
      : item.usesPerUnit && item.usesPerUnit > 0 && item.routine
        ? item.usesPerUnit / routineUsesPerDay(item)
        : null;
  const recent = lifespans.slice(-5);
  if (recent.length) {
    const avg = recent.reduce((s, d) => s + d, 0) / recent.length;
    // One finished bottle is a good start, but blend it with the estimate until there are two.
    if (recent.length === 1 && estimate) return { days: (avg + estimate) / 2, source: 'blend' };
    return { days: avg, source: 'history' };
  }
  return estimate ? { days: estimate, source: 'estimate' } : null;
}

function addMonths(d: Date, months: number): Date {
  const x = new Date(d);
  const whole = Math.floor(months);
  x.setMonth(x.getMonth() + whole);
  if (months > whole) x.setDate(x.getDate() + Math.round((months - whole) * 30));
  return x;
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
  if (f.mode === 'duration' && f.unit?.progress != null && item.qty <= 1) return Math.max(0.03, 1 - f.unit.progress);
  if (f.daysLeft != null) return Math.max(0.03, Math.min(1, f.daysLeft / 30));
  const ref = Math.max(item.lowThreshold * 3, 1);
  return Math.max(0.03, Math.min(1, item.qty / ref));
}

/**
 * 0..100 integer percentage of the current open pack (from usesPerPack, duration progress,
 * fractional portions, or stockLevel). 100% when full, 0% when out of stock.
 */
export function openPackPercent(item: Item, f: Forecast): number {
  if (item.qty <= 0) return 0;
  const startPct = item.packPercent != null && item.packPercent > 0 && item.packPercent <= 100 ? item.packPercent : 100;
  if (f.uses?.perPack && f.uses.perPack > 0) {
    const rem = Math.max(0, Math.min(1, startPct / 100 - f.uses.current / f.uses.perPack));
    return Math.max(1, Math.round(rem * 100));
  }
  if (item.packPercent != null && item.packPercent > 0 && item.packPercent <= 100) {
    return Math.max(1, Math.min(100, Math.round(item.packPercent)));
  }
  if (f.mode === 'duration' && f.unit?.progress != null) {
    const rem = Math.max(0, Math.min(1, 1 - f.unit.progress));
    return Math.max(1, Math.round(rem * 100));
  }
  const frac = item.qty - Math.floor(item.qty);
  if (frac > 1e-4 && frac < 0.9999) {
    return Math.max(1, Math.min(99, Math.round(frac * 100)));
  }
  return Math.max(1, Math.min(100, Math.round(stockLevel(item, f) * 100)));
}

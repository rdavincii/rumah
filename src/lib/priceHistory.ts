// Price history for an inventory item, from its purchases: last price, the cheapest shop lately,
// and whether the price went up or down since the time before.
import { formatPrice } from './price';
import type { Purchase } from './types';

export interface PricePoint {
  /** YYYY-MM-DD */
  date: string;
  store?: string;
  /** RM per item unit. */
  unitPrice: number;
  qty: number;
  /** RM. */
  total: number;
  purchaseId: string;
  receiptId?: string;
}

export interface PriceChange {
  /** RM, positive when it went up. */
  amount: number;
  /** Percent of the earlier price (1 decimal). */
  pct: number;
  dir: 'up' | 'down';
  /** The earlier price compared against. */
  from: number;
}

export interface CheapestStore {
  store: string;
  /** Lowest RM per unit seen at that store in the window. */
  unitPrice: number;
  date: string;
}

export interface PriceHistory {
  /** Newest first. Only purchases with a price. */
  points: PricePoint[];
  last?: PricePoint;
  previous?: PricePoint;
  /** Last price against the one before (null when the same or not enough history). */
  change: PriceChange | null;
  /** Cheapest shop over the window, only when at least two shops were seen. */
  cheapest: CheapestStore | null;
  /** Distinct shops in the window. */
  storesSeen: number;
}

/** Same day keeps purchase order: later in the list = later. */
function pointsOf(purchases: Purchase[], itemId: string): PricePoint[] {
  return purchases
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.itemId === itemId && Number(p.unitPrice) > 0 && typeof p.date === 'string' && p.date)
    .sort((a, b) => b.p.date.slice(0, 10).localeCompare(a.p.date.slice(0, 10)) || b.i - a.i)
    .map(({ p }) => ({
      date: p.date.slice(0, 10),
      store: p.store?.trim() || undefined,
      unitPrice: Number(p.unitPrice),
      qty: Number(p.qty) || 0,
      total: Number(p.total) || 0,
      purchaseId: p.id,
      receiptId: p.receiptId || undefined,
    }));
}

const sen = (rm: number) => Math.round(rm * 100);

/** Change from `from` to `to` (RM). Null when they're the same to the sen or `from` is 0. */
export function priceChange(from: number, to: number): PriceChange | null {
  if (!(from > 0) || !(to > 0)) return null;
  const d = sen(to) - sen(from);
  if (d === 0) return null;
  return { amount: d / 100, pct: Math.round((d / sen(from)) * 1000) / 10, dir: d > 0 ? 'up' : 'down', from };
}

function isoMonthsAgo(now: Date, months: number): string {
  const d = new Date(now.getFullYear(), now.getMonth() - months, now.getDate());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Price history for one item. `months` is the window for the cheapest shop (default 6). */
export function priceHistory(purchases: Purchase[], itemId: string, opts: { now?: Date | number; months?: number } = {}): PriceHistory {
  const points = pointsOf(purchases, itemId);
  const [last, previous] = points;
  const change = last && previous ? priceChange(previous.unitPrice, last.unitPrice) : null;
  const since = isoMonthsAgo(new Date(opts.now ?? Date.now()), opts.months ?? 6);
  const byStore = new Map<string, CheapestStore>();
  for (const p of points) {
    if (p.date < since || !p.store) continue;
    const key = p.store.toLowerCase().replace(/[^a-z0-9]/g, '');
    const cur = byStore.get(key);
    // Ties: the more recent price wins (points are newest first).
    if (!cur || p.unitPrice < cur.unitPrice) byStore.set(key, { store: p.store, unitPrice: p.unitPrice, date: p.date });
  }
  let cheapest: CheapestStore | null = null;
  for (const c of byStore.values()) if (!cheapest || c.unitPrice < cheapest.unitPrice) cheapest = c;
  return { points, last, previous, change, cheapest: byStore.size >= 2 ? cheapest : null, storesSeen: byStore.size };
}

/** "Up RM 0.50 (7.1%)" / "Down RM 0.30 (4%)". */
export function priceChangeLabel(c: PriceChange, opts: { pct?: boolean } = {}): string {
  const base = `${c.dir === 'up' ? 'Up' : 'Down'} ${formatPrice(Math.abs(c.amount))}`;
  return opts.pct === false ? base : `${base} (${Math.abs(c.pct)}%)`;
}

/** "Cheapest at Lotus's, RM 7.49". */
export function cheapestLabel(c: CheapestStore): string {
  return `Cheapest at ${c.store}, ${formatPrice(c.unitPrice)}`;
}

/**
 * For a receipt review line: how this price compares with the last time the item was bought.
 * "Up RM 0.50 since last time", "Down RM 0.30 since last time", or '' (no history, same price,
 * or no price). Purchases from `excludeReceiptId` (the receipt being edited) are ignored.
 */
export function priceChangeNote(
  purchases: Purchase[],
  itemId: string | undefined,
  unitPrice: number,
  opts: { excludeReceiptId?: string } = {},
): string {
  if (!itemId || !(unitPrice > 0)) return '';
  const prev = pointsOf(purchases, itemId).find((p) => !opts.excludeReceiptId || p.receiptId !== opts.excludeReceiptId);
  const c = prev ? priceChange(prev.unitPrice, unitPrice) : null;
  return c ? `${priceChangeLabel(c, { pct: false })} since last time` : '';
}

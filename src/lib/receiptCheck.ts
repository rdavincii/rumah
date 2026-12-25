// Which lines of a scanned receipt are worth a look, and why. Everything else can stay folded away.
import { priceHistory } from './priceHistory';
import type { DraftLine } from './receiptSave';
import type { Purchase } from './types';

export type CheckReason =
  /** Probably an item the household has: ask before restocking it. */
  | { why: 'match' }
  /** The reader could not read part of the line. */
  | { why: 'unread' }
  | { why: 'noPrice' }
  /** Quantity times price is not the line total. */
  | { why: 'sum' }
  /** Costs far more or less than the last time (sen for one). */
  | { why: 'price'; was: number };

/** The first thing to check about a line, or null when it looks right. */
export function checkLine(l: DraftLine, purchases: Purchase[]): CheckReason | null {
  if (l.checked) return null;
  if (l.kind === 'grocery' && l.itemId && l.confirm) return { why: 'match' };
  // A line that went to this item before is known, however faint the print.
  if (l.unsure && l.how !== 'learned') return { why: 'unread' };
  if (l.amountSen === 0) return { why: 'noPrice' };
  if (l.odd) return { why: 'sum' };
  if (l.kind === 'grocery' && l.itemId && l.amountSen > 0) {
    const was = Math.round((priceHistory(purchases, l.itemId).last?.unitPrice ?? 0) * 100);
    const now = l.amountSen / (l.qty > 0 ? l.qty : 1);
    if (was > 0 && (now > was * 1.7 || now < was * 0.55)) return { why: 'price', was };
  }
  return null;
}

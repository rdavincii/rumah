// Pure helpers for the Shelf / Grid / List / Details item views (tested in tests/views).
import { formatDate } from '@/lib/dates';
import { rm, stockLabel } from '@/lib/format';
import { daysLeftLabel, routineLabel, type Forecast } from '@/lib/predict';
import type { Item, Purchase } from '@/lib/types';

export type ViewMode = 'shelf' | 'grid' | 'list' | 'details';
export const VIEW_MODES: readonly ViewMode[] = ['shelf', 'grid', 'list', 'details'];
/** A new key with the new look, so everyone starts on the gauges; the choice is remembered from there. */
export const VIEW_KEYS = { inventory: 'rumah.view.stock' } as const;
export const DEFAULT_VIEW: ViewMode = 'shelf';

export function parseViewMode(v: unknown): ViewMode {
  return typeof v === 'string' && (VIEW_MODES as readonly string[]).includes(v) ? (v as ViewMode) : DEFAULT_VIEW;
}

/** Latest purchase per item id (by date, ties keep the later row). */
export function lastPurchaseByItem(purchases: readonly Purchase[]): Map<string, Purchase> {
  const map = new Map<string, Purchase>();
  for (const p of purchases) {
    if (!p.itemId) continue;
    const cur = map.get(p.itemId);
    if (!cur || p.date >= cur.date) map.set(p.itemId, p);
  }
  return map;
}

export interface Fact {
  label: string;
  value: string;
  tone?: 'warn' | 'danger';
}

const day = (d: string | Date) => formatDate(typeof d === 'string' ? d.slice(0, 10) : d);

/** The extra facts shown in the Details view, in display order. Missing facts are skipped. */
export function itemFacts(
  item: Item,
  f: Forecast,
  ctx: { location?: string; owner?: string; last?: Purchase } = {},
): Fact[] {
  const out: Fact[] = [];
  out.push({ label: 'Stock', value: stockLabel(item), tone: f.status === 'out' ? 'danger' : f.status === 'low' ? 'warn' : undefined });
  if (f.status !== 'out' && f.runOutDate) {
    out.push({ label: 'Runs out', value: `${day(f.runOutDate)} (${daysLeftLabel(f).replace(/ left$/, '')})` });
  }
  if (f.mode === 'duration' && item.routine) out.push({ label: 'Routine', value: routineLabel(item) });
  if (ctx.location) out.push({ label: 'Location', value: ctx.location });
  if (ctx.owner) out.push({ label: 'Owner', value: ctx.owner });
  if (item.expiryDate) {
    out.push({
      label: 'Expiry',
      value: day(item.expiryDate),
      tone: f.expiry === 'expired' ? 'danger' : f.expiry === 'expiring' ? 'warn' : undefined,
    });
  }
  if (item.openedAt) out.push({ label: 'Opened', value: day(item.openedAt) });
  if (f.openExpiry) out.push({ label: 'Use by', value: day(f.openExpiry) });
  const last = ctx.last;
  if (last) {
    const price = last.unitPrice ? `, ${rm(last.unitPrice)}` : '';
    out.push({ label: 'Last bought', value: `${day(last.date)}${price}` });
  } else if (f.lastBought) {
    out.push({ label: 'Last bought', value: day(f.lastBought) });
  }
  if (!last?.unitPrice && item.defaultPrice) out.push({ label: 'Price', value: rm(item.defaultPrice) });
  const store = item.defaultStore || last?.store;
  if (store) out.push({ label: 'Store', value: store });
  return out;
}

// "Skip next shopping": keep an item off the auto-added shopping list for the current trip only.
//
// The skip is a timestamp on the item (`skipTripAt`). It lasts until the trip ends:
//  - the list is ticked off or cleared (the Shopping page clears every skip then, see endTripOps), or
//  - the next purchase is logged: the trip is the day of the first purchase after the skip, so the
//    skip holds while you shop and is gone from the next day, or
//  - this item itself is bought (buyItem clears the skip).
// Pure functions - see tests/shoppingTrip.test.ts.
import { isoDate } from './dates';
import type { Item, ItemEvent, Op, ShoppingEntry } from './types';

/** Times of every 'bought' event, oldest first: the input `skipActive` needs. */
export function purchaseTimes(events: readonly ItemEvent[]): string[] {
  return events.filter((e) => e.type === 'bought').map((e) => e.at).sort();
}

/** Is the item skipped for the current shopping trip? `bought` = purchaseTimes(all events), sorted. */
export function skipActive(item: Pick<Item, 'skipTripAt'>, bought: readonly string[], now: Date = new Date()): boolean {
  const at = item.skipTripAt;
  if (!at) return false;
  const since = new Date(at).getTime();
  if (!Number.isFinite(since)) return false;
  const first = bought.find((t) => new Date(t).getTime() > since);
  if (!first) return true;
  // The trip is the day of that first purchase; it is over once that day has passed.
  return isoDate(now) <= isoDate(first);
}

/** Skip the item for this trip. Takes a manual list entry for it off too. */
export function skipTripOps(item: Pick<Item, 'id'>, shopping: readonly ShoppingEntry[], now: Date = new Date()): Op[] {
  const ops: Op[] = [{ t: 'upsert', table: 'items', row: { id: item.id, skipTripAt: now.toISOString() } }];
  for (const s of shopping) if (s.itemId === item.id) ops.push({ t: 'delete', table: 'shopping', id: s.id });
  return ops;
}

/** Bring a skipped item back on the list now. */
export function unskipOps(item: Pick<Item, 'id'>): Op[] {
  return [{ t: 'upsert', table: 'items', row: { id: item.id, skipTripAt: '' } }];
}

/** The trip is over (list ticked off or cleared): every skipped item comes back. */
export function endTripOps(items: readonly Item[]): Op[] {
  return items.filter((i) => i.skipTripAt).map((i) => ({ t: 'upsert' as const, table: 'items' as const, row: { id: i.id, skipTripAt: '' } }));
}

/**
 * Should the Shopping page end the trip now? Yes once nothing is left to buy and something was
 * bought since an item was skipped (so skipping the last row alone doesn't end it straight away).
 */
export function tripFinished(remaining: number, skipped: readonly Pick<Item, 'skipTripAt'>[], bought: readonly string[]): boolean {
  if (remaining > 0 || !skipped.length) return false;
  return skipped.some((i) => {
    const since = new Date(i.skipTripAt ?? '').getTime();
    return Number.isFinite(since) && bought.some((t) => new Date(t).getTime() > since);
  });
}

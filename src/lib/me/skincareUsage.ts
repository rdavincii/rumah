/**
 * Skincare tick -> product usage.
 *
 * When a member ticks their morning or night skincare routine, each of their inventory products
 * scheduled for that slot today gets one "used" event (one pump / one portion), through the same
 * path as the item page's "Used" button (consumeItem), so stock, forecasts and "buy next" update.
 *
 *  - Ids are deterministic (member + item + date + slot), so ticking twice never counts twice.
 *  - Un-ticking deletes those events and gives the stock back.
 *  - Products tracked by DURATION (the default for skincare: a bottle is "in use" from the day it
 *    is opened until it is finished) are not decremented, because their forecast comes from the
 *    open date, not from taps, and a fractional stock would break "Finished". For them the tick
 *    logs a zero-quantity "used" event (so you can see the days you used it) and, if no unit is
 *    open yet but there is stock, opens one, which starts the "when to buy next" countdown.
 */
import type { Item, ItemEvent, Op } from '@/lib/types';
import { consumeItem } from '@/lib/actions';
import { isDurationItem } from '@/lib/predict';
import { stableId } from './uuid';
import { weekdayOf, type LocalDate } from './dates';

export type Slot = 'am' | 'pm' | 'bath';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Does this item belong in the routine for `period` on `weekday` (0 = Sunday)? Empty days = every day. */
export function inRoutine(item: Pick<Item, 'routine' | 'routineDays'>, period: Slot, weekday: number): boolean {
  if (period === 'bath') return false;
  const r = item.routine;
  if (!r || (r !== 'both' && r !== period)) return false;
  const days = String(item.routineDays ?? '').split(/[,\s]+/).map(d => d.trim().slice(0, 3).toLowerCase()).filter(Boolean);
  return days.length === 0 || days.includes(DAY_NAMES[weekday] ?? '') || days.includes(String(weekday));
}

/** The member's skincare products (their own plus shared ones), not archived. */
export function memberSkincare(items: readonly Item[], memberId: string): Item[] {
  return items.filter(i => i.category === 'skincare' && !i.archived && (!i.ownerId || i.ownerId === memberId));
}

/** Products the member uses in this slot on this date. */
export function routineItems(items: readonly Item[], memberId: string, period: Slot, date: LocalDate): Item[] {
  const wd = weekdayOf(date);
  return memberSkincare(items, memberId).filter(i => inRoutine(i, period, wd));
}

export const skincareUsageId = (memberId: string, itemId: string, date: LocalDate, period: Slot) =>
  stableId(memberId, 'skincare-use', itemId, date, period);
export const skincareOpenId = (memberId: string, itemId: string, date: LocalDate, period: Slot) =>
  stableId(memberId, 'skincare-open', itemId, date, period);

/** The switch lives in profiles.onboarding.skincare.count_usage; missing = on. */
export const countUsageOn = (raw: { count_usage?: boolean } | null | undefined): boolean => raw?.count_usage !== false;

/** When the usage happened: now if it is for today, else a typical time on that day (08:00 / 21:00 local). */
function usageTime(date: LocalDate, period: Slot, today: LocalDate, now: Date): Date {
  if (date === today) return now;
  return new Date(`${date}T${period === 'am' ? '08:00:00' : '21:00:00'}`);
}

export interface UsageInput {
  items: readonly Item[];
  events: readonly ItemEvent[];
  memberId: string;
  period: Slot;
  date: LocalDate;
  /** true = routine ticked, false = un-ticked */
  done: boolean;
  today: LocalDate;
  now?: Date;
  /** Items linked directly from the user's custom skincare routine steps for this day. */
  linkedItemIds?: readonly string[];
  /** Products resting while irritated skin settles (retinol, acids): scheduled, but not used. */
  restingItemIds?: readonly string[];
}

/** Ops that make the products' usage match the routine tick. Pure. */
export function skincareUsageOps(input: UsageInput): Op[] {
  const { items, events, memberId, period, date, done, today } = input;
  const now = input.now ?? new Date();
  const byId = new Map(events.map(e => [e.id, e]));
  const ops: Op[] = [];
  const linkedSet = new Set(input.linkedItemIds ?? []);

  if (!done) {
    // Undo whatever this slot logged, for every product (even one taken off the routine since).
    for (const item of items) {
      if (item.archived) continue;
      const used = byId.get(skincareUsageId(memberId, item.id, date, period));
      if (used) {
        ops.push({ t: 'delete', table: 'events', id: used.id });
        if (used.qty > 0) ops.push({ t: 'inc', table: 'items', id: item.id, field: 'qty', delta: used.qty });
      }
      const opened = byId.get(skincareOpenId(memberId, item.id, date, period));
      if (opened) {
        ops.push({ t: 'delete', table: 'events', id: opened.id });
        if (item.openedAt === opened.at) ops.push({ t: 'upsert', table: 'items', row: { id: item.id, openedAt: '' } });
      }
    }
    return ops;
  }

  const resting = new Set(input.restingItemIds ?? []);
  const scheduled = routineItems(items, memberId, period, date).filter(i => !resting.has(i.id));
  const seen = new Set(scheduled.map(i => i.id));
  const activeItems = [...scheduled];
  for (const item of items) {
    if (!seen.has(item.id) && linkedSet.has(item.id) && !item.archived && (!item.ownerId || item.ownerId === memberId)) {
      seen.add(item.id);
      activeItems.push(item);
    }
  }

  const when = usageTime(date, period, today, now);
  for (const item of activeItems) {
    const id = skincareUsageId(memberId, item.id, date, period);
    if (byId.has(id)) continue; // already counted
    // Stock only goes down by a portion (a pump, a sheet) when the item is split into portions.
    // One use never takes a whole bottle: those are tracked by days in use, or by counted uses
    // ("Count uses" items get their +1 from skincareCountOps), so here they only get a marker.
    const hasPortions = !!item.usesPerUnit && item.usesPerUnit > 1;
    const linkedPortions = linkedSet.has(item.id) && hasPortions ? Math.round((1 / item.usesPerUnit!) * 1000) / 1000 : 0;
    const deductAmount = linkedPortions;
    if (!deductAmount && (isDurationItem(item) || !hasPortions || item.countUses)) {
      ops.push({ t: 'upsert', table: 'events', row: { id, itemId: item.id, type: 'used', qty: 0, memberId, at: when.toISOString() } });
      if (isDurationItem(item) && !item.openedAt && item.qty > 0) {
        const at = when.toISOString();
        ops.push({ t: 'upsert', table: 'events', row: { id: skincareOpenId(memberId, item.id, date, period), itemId: item.id, type: 'opened', qty: 0, memberId, at } });
        ops.push({ t: 'upsert', table: 'items', row: { id: item.id, openedAt: at } });
      }
      continue;
    }
    const consumed = consumeItem(item, { memberId, now: when }, deductAmount || undefined);
    for (const op of consumed) {
      if (op.t === 'upsert' && op.table === 'events') ops.push({ ...op, row: { ...op.row, id } });
      else ops.push(op);
    }
  }
  return ops;
}

export const skincareCountId = (memberId: string, itemId: string, date: LocalDate, period: Slot) =>
  stableId(memberId, 'skincare-count', itemId, date, period);

/**
 * "Count uses" products: ticking the routine adds one use to each product linked to a step that runs
 * that day (and to the member's products scheduled for the slot); un-ticking takes it back. Separate
 * from skincareUsageOps (which can be switched off), because counting is switched on per item.
 */
export function skincareCountOps(input: UsageInput & { linkedItemIds: readonly string[] }): Op[] {
  const { items, events, memberId, period, date, done, today } = input;
  const byId = new Set(events.map(e => e.id));
  const ops: Op[] = [];
  if (!done) {
    for (const item of items) {
      const id = skincareCountId(memberId, item.id, date, period);
      if (byId.has(id)) ops.push({ t: 'delete', table: 'events', id });
    }
    return ops;
  }
  const linked = new Set(input.linkedItemIds);
  const resting = new Set(input.restingItemIds ?? []);
  for (const i of routineItems(items, memberId, period, date)) if (!resting.has(i.id)) linked.add(i.id);
  const when = usageTime(date, period, today, input.now ?? new Date()).toISOString();
  for (const item of items) {
    if (!linked.has(item.id) || !item.countUses || item.archived) continue;
    const id = skincareCountId(memberId, item.id, date, period);
    if (byId.has(id)) continue;
    ops.push({ t: 'upsert', table: 'events', row: { id, itemId: item.id, type: 'counted', qty: 1, memberId, at: when } });
  }
  return ops;
}

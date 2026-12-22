// "Count uses": items where each use is tapped (+1) or ticked from the skincare routine.
// Uses are stored as 'counted' events (qty = number of uses), so the pack count, the history of
// finished packs and the use rate all come from the event log. Pure functions - see tests/uses.test.ts.
import type { Item, ItemEvent, Op } from './types';
import { DAY_MS } from './dates';
import { newId } from './ops';
import { routineUsesPerDay } from './predict';

/** Uses per day are learned from this many recent days of taps. */
export const USE_RATE_WINDOW_DAYS = 28;
/** Average uses per pack from at most this many recent finished packs. */
export const PACKS_AVERAGED = 5;

type ItemLike = Pick<Item, 'qty' | 'usesPerUnit'> & Partial<Pick<Item, 'usesPerPack' | 'packPercent' | 'routine' | 'routineDays'>>;

const portionItem = (item: Pick<Item, 'usesPerUnit'>) => !!item.usesPerUnit && item.usesPerUnit > 1;

/**
 * Does this event end the pack in use? A finished / thrown-away pack does, and so does any drop in
 * stock for whole-unit items (a tap of "Used" or a lower stock count). For items split into portions
 * a "Used" only takes a portion, so only Finished / Thrown away end the pack.
 */
function endsPack(e: ItemEvent, item: Pick<Item, 'usesPerUnit'>): 'finished' | 'discarded' | null {
  if (e.type === 'finished') return 'finished';
  if (e.type === 'expired') return 'discarded';
  if (portionItem(item)) return null;
  if (e.type === 'used' && e.qty > 0) return 'finished';
  if (e.type === 'adjusted' && e.qty < 0) return 'finished';
  return null;
}

/** Uses on the pack in use, and the total uses of each finished pack (oldest first, empty packs left out). */
export function packUses(item: Pick<Item, 'id' | 'usesPerUnit'>, events: readonly ItemEvent[]): { current: number; packs: number[] } {
  const own = events.filter((e) => e.itemId === item.id).sort((a, b) => a.at.localeCompare(b.at));
  let current = 0;
  const packs: number[] = [];
  for (const e of own) {
    if (e.type === 'counted') {
      current += Math.max(0, e.qty || 0);
      continue;
    }
    const end = endsPack(e, item);
    if (!end) continue;
    if (end === 'finished' && current > 0) packs.push(current);
    current = 0;
  }
  return { current, packs };
}

/** Uses per day from recent taps; null with fewer than two uses in the window. */
export function useRate(itemId: string, events: readonly ItemEvent[], now: Date = new Date()): number | null {
  const from = now.getTime() - USE_RATE_WINDOW_DAYS * DAY_MS;
  let first = Infinity;
  let total = 0;
  for (const e of events) {
    if (e.itemId !== itemId || e.type !== 'counted') continue;
    const t = new Date(e.at).getTime();
    if (t < from || t > now.getTime()) continue;
    total += Math.max(0, e.qty || 0);
    if (t < first) first = t;
  }
  if (total < 2) return null;
  // At least a day, so a few taps on the first morning don't read as dozens a day.
  const span = Math.max(1, (now.getTime() - first) / DAY_MS);
  return total / span;
}

export interface UsePrediction {
  /** Uses on the pack in use. */
  current: number;
  /** Total uses of each finished pack, oldest first. */
  packs: number[];
  perPack: number | null;
  perPackSource: 'history' | 'estimate' | null;
  ratePerDay: number | null;
  rateSource: 'history' | 'routine' | null;
  usesLeft: number | null;
  daysLeft: number | null;
  runOutDate: Date | null;
}

/** About how many uses are left and when it runs out, from finished packs and the recent use rate. */
export function predictUses(item: ItemLike & Pick<Item, 'id'>, events: readonly ItemEvent[], now: Date = new Date()): UsePrediction {
  const { current, packs } = packUses(item, events);
  const recent = packs.slice(-PACKS_AVERAGED);
  let perPack: number | null = null;
  let perPackSource: UsePrediction['perPackSource'] = null;
  if (recent.length) {
    // If there is only 1 finished pack and the user marked that starting bottle as e.g. 80% full,
    // scale its counted uses by (100 / 80) to estimate a full 100% pack!
    const rawAvg = recent.reduce((s, n) => s + n, 0) / recent.length;
    const partialScale =
      packs.length === 1 && item.packPercent != null && item.packPercent > 0 && item.packPercent < 100
        ? 100 / item.packPercent
        : 1;
    perPack = Math.round(rawAvg * partialScale);
    perPackSource = 'history';
  } else if (item.usesPerPack && item.usesPerPack > 0) {
    perPack = item.usesPerPack;
    perPackSource = 'estimate';
  } else if (item.usesPerUnit && item.usesPerUnit > 0) {
    perPack = item.usesPerUnit;
    perPackSource = 'estimate';
  }

  let ratePerDay = useRate(item.id, events, now);
  let rateSource: UsePrediction['rateSource'] = ratePerDay ? 'history' : null;
  if (!ratePerDay) {
    const routine = routineUsesPerDay(item);
    if (routine > 0) {
      ratePerDay = routine;
      rateSource = 'routine';
    }
  }

  let usesLeft: number | null = null;
  const openRatio =
    item.packPercent != null && item.packPercent > 0 && item.packPercent <= 100
      ? item.packPercent / 100
      : 1;
  // If the user estimated the current bottle is e.g. 80% full and they have counted `current` uses
  // since starting at 80% (or finished the remaining 80% in `packs[0]`), scale to a full 100% pack when no perPack is set yet.
  if (!perPack && openRatio < 1 && current > 0) {
    // Still in use, no perPack set: we at least know how many uses happened so far on this partial bottle.
  }
  if (perPack) {
    const qty = Math.max(0, item.qty);
    const openCap = perPack * openRatio;
    usesLeft = qty <= 0 ? 0 : Math.max(0, openCap - current) + Math.max(0, qty - 1) * perPack;
  }
  const daysLeft = usesLeft != null && ratePerDay ? usesLeft / ratePerDay : null;
  const runOutDate = daysLeft != null ? new Date(now.getTime() + daysLeft * DAY_MS) : null;
  return { current, packs, perPack, perPackSource, ratePerDay, rateSource, usesLeft, daysLeft, runOutDate };
}

/** "About 42 uses left, runs out around 3 Jan". Empty when there is nothing to say yet. */
export function usesLeftLabel(p: UsePrediction, fmtDate: (d: Date) => string): string {
  if (p.usesLeft == null) return '';
  const n = Math.round(p.usesLeft);
  const uses = `About ${n} use${n === 1 ? '' : 's'} left`;
  return p.runOutDate && n > 0 ? `${uses}, runs out around ${fmtDate(p.runOutDate)}` : uses;
}

/** +1 use (or `n`). */
export function countUseOps(item: Pick<Item, 'id'>, ctx: { memberId?: string; now?: Date }, n = 1, id = newId()): Op[] {
  return [{ t: 'upsert', table: 'events', row: { id, itemId: item.id, type: 'counted', qty: n, memberId: ctx.memberId, at: (ctx.now ?? new Date()).toISOString() } }];
}

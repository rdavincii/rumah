// Domain actions: each returns the list of ops that records one user action.
// Pure - the caller commits them via the store. See tests/actions.test.ts.
import { completeChore } from './chores';
import { isoDate } from './dates';
import { newId, round } from './ops';
import type { Chore, Item, Member, Op, ShoppingEntry, Tables } from './types';

export interface Ctx {
  memberId?: string;
  now?: Date;
}

const at = (ctx: Ctx) => (ctx.now ?? new Date()).toISOString();

/**
 * How much one tap of "Used" takes, in units. For items split into portions
 * (14 slices in a loaf) `useStep` counts portions, so one tap = 1/14 loaf.
 */
export function tapAmount(item: Item): number {
  const step = item.useStep > 0 ? item.useStep : 1;
  const per = item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 0;
  return per ? step / per : step;
}

/** "Used" - consume one step (or `amount`, in units). Never takes stock below zero. */
export function consumeItem(item: Item, ctx: Ctx, amount?: number): Op[] {
  const per = item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 0;
  let used: number;
  if (per) {
    // Work in whole portions so 14 taps of 1/14 leave exactly 0, not 0.0004.
    const have = Math.round(Math.max(0, item.qty) * per);
    const take = Math.min(have, Math.max(1, Math.round((amount ?? tapAmount(item)) * per)));
    used = take >= have ? Math.max(0, item.qty) : round(item.qty - (have - take) / per);
  } else {
    used = round(Math.min(amount ?? tapAmount(item), Math.max(0, item.qty)));
  }
  if (used <= 0) return [];
  return [
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'used', qty: used, memberId: ctx.memberId, at: at(ctx) } },
    { t: 'inc', table: 'items', id: item.id, field: 'qty', delta: -used },
  ];
}

/** "Finished" - whatever was left has run out. */
export function finishItem(item: Item, ctx: Ctx): Op[] {
  return [
    {
      t: 'upsert',
      table: 'events',
      row: { id: newId(), itemId: item.id, type: 'finished', qty: round(Math.max(0, item.qty)), memberId: ctx.memberId, at: at(ctx) },
    },
    { t: 'upsert', table: 'items', row: { id: item.id, qty: 0, expiryDate: '', openedAt: '' } },
  ];
}

export interface BuyInput {
  qty: number;
  unitPrice: number;
  store?: string;
  date?: string;
  expiryDate?: string;
  receiptId?: string;
}

/** The "bought" history entry of a purchase: same id with a suffix, so deleting one can find the other. */
export const boughtEventId = (purchaseId: string) => `${purchaseId}-b`;
/** Units a receipt added on top of a purchase that was tapped "Bought" first. */
export const moreEventId = (purchaseId: string) => `${purchaseId}-m`;

/** "Bought" - add stock, log the purchase, clear it off the shopping list. */
export function buyItem(item: Item, input: BuyInput, ctx: Ctx, shopping: ShoppingEntry[] = []): Op[] {
  const qty = round(Math.max(0, input.qty));
  const date = input.date ?? isoDate(ctx.now ?? new Date());
  const purchaseId = newId();
  const ops: Op[] = [
    {
      t: 'upsert',
      table: 'purchases',
      row: {
        id: purchaseId,
        itemId: item.id,
        name: item.name,
        category: item.category,
        qty,
        unitPrice: round(input.unitPrice, 2),
        total: round(qty * input.unitPrice, 2),
        store: input.store || '',
        date,
        receiptId: input.receiptId || '',
        memberId: ctx.memberId,
      },
    },
    { t: 'upsert', table: 'events', row: { id: boughtEventId(purchaseId), itemId: item.id, type: 'bought', qty, memberId: ctx.memberId, at: at(ctx) } },
    { t: 'inc', table: 'items', id: item.id, field: 'qty', delta: qty },
  ];
  const patch: { id: string } & Record<string, unknown> = { id: item.id, snoozeUntil: '', skipTripAt: '' };
  if (input.unitPrice > 0) patch.defaultPrice = round(input.unitPrice, 2);
  if (input.store) patch.defaultStore = input.store;
  if (input.expiryDate) patch.expiryDate = input.expiryDate;
  // Restocking from empty: the old pack's date does not apply to the new one.
  else if (item.qty <= 0 && item.expiryDate) patch.expiryDate = '';
  ops.push({ t: 'upsert', table: 'items', row: patch });
  for (const s of shopping) {
    if (s.itemId === item.id) ops.push({ t: 'delete', table: 'shopping', id: s.id });
  }
  return ops;
}

/** Set stock to a counted amount. A downward change counts as usage. */
export function adjustItem(item: Item, newQty: number, ctx: Ctx): Op[] {
  const delta = round(Math.max(0, newQty) - item.qty);
  if (delta === 0) return [];
  return [
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'adjusted', qty: delta, memberId: ctx.memberId, at: at(ctx) } },
    { t: 'inc', table: 'items', id: item.id, field: 'qty', delta },
  ];
}

/** Thrown away because it expired / went bad. Counted as waste, not usage. */
export function expireItem(item: Item, ctx: Ctx): Op[] {
  return [
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'expired', qty: round(Math.max(0, item.qty)), memberId: ctx.memberId, at: at(ctx) } },
    { t: 'upsert', table: 'items', row: { id: item.id, qty: 0, expiryDate: '', openedAt: '' } },
  ];
}

export function snoozeItem(item: Item, days: number, now: Date = new Date()): Op[] {
  const until = new Date(now);
  until.setDate(until.getDate() + days);
  return [{ t: 'upsert', table: 'items', row: { id: item.id, snoozeUntil: isoDate(until) } }];
}

export function completeChoreOps(chore: Chore, members: Member[], ctx: Ctx): Op[] {
  const now = ctx.now ?? new Date();
  return [
    { t: 'upsert', table: 'choreLog', row: { id: newId(), choreId: chore.id, memberId: ctx.memberId, at: now.toISOString() } },
    { t: 'upsert', table: 'chores', row: { id: chore.id, ...completeChore(chore, members, now) } },
  ];
}

export function addToShopping(entry: Omit<ShoppingEntry, 'id' | 'createdAt'>, ctx: Ctx): Op[] {
  return [{ t: 'upsert', table: 'shopping', row: { id: newId(), createdAt: at(ctx), addedBy: ctx.memberId, ...entry } }];
}

/** Start using a new unit (skincare): the "days in use" clock starts now. */
export function openItem(item: Item, ctx: Ctx, when?: string): Op[] {
  if (item.qty <= 0) return [];
  const t = when ?? at(ctx);
  return [
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'opened', qty: 0, memberId: ctx.memberId, at: t } },
    { t: 'upsert', table: 'items', row: { id: item.id, openedAt: t } },
  ];
}

/**
 * Finished the unit in use (skincare). Records how long it lasted; if there
 * are spares, the next one is opened straight away.
 */
export function finishUnit(item: Item, ctx: Ctx): Op[] {
  const used = round(Math.min(1, Math.max(0, item.qty)));
  if (used <= 0) return [];
  const now = ctx.now ?? new Date();
  const ops: Op[] = [
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'finished', qty: used, memberId: ctx.memberId, at: now.toISOString() } },
    { t: 'inc', table: 'items', id: item.id, field: 'qty', delta: -used },
  ];
  if (item.qty - used >= 1) {
    // 1 ms later so 'opened' always sorts after this 'finished'.
    ops.push(...openItem({ ...item, qty: item.qty - used }, ctx, new Date(now.getTime() + 1).toISOString()));
  } else {
    ops.push({ t: 'upsert', table: 'items', row: { id: item.id, openedAt: '' } });
  }
  return ops;
}

/** Delete an item with its usage history and shopping-list entries. Purchases stay for spending. */
export function deleteItemOps(item: Item, tables: Pick<Tables, 'events' | 'shopping'>): Op[] {
  const ops: Op[] = [{ t: 'delete', table: 'items', id: item.id }];
  for (const e of tables.events) if (e.itemId === item.id) ops.push({ t: 'delete', table: 'events', id: e.id });
  for (const s of tables.shopping) if (s.itemId === item.id) ops.push({ t: 'delete', table: 'shopping', id: s.id });
  return ops;
}

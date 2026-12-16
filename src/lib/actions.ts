// Domain actions: each returns the list of ops that records one user action.
// Pure - the caller commits them via the store. See tests/actions.test.ts.
import { completeChore } from './chores';
import { isoDate } from './dates';
import { newId, round } from './ops';
import type { Chore, Item, Member, Op, ShoppingEntry } from './types';

export interface Ctx {
  memberId?: string;
  now?: Date;
}

const at = (ctx: Ctx) => (ctx.now ?? new Date()).toISOString();

/** "Used" - consume one step (or `amount`). Never takes stock below zero. */
export function consumeItem(item: Item, ctx: Ctx, amount?: number): Op[] {
  const step = amount ?? (item.useStep > 0 ? item.useStep : 1);
  const used = round(Math.min(step, Math.max(0, item.qty)));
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
    { t: 'upsert', table: 'items', row: { id: item.id, qty: 0, expiryDate: '' } },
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

/** "Bought" - add stock, log the purchase, clear it off the shopping list. */
export function buyItem(item: Item, input: BuyInput, ctx: Ctx, shopping: ShoppingEntry[] = []): Op[] {
  const qty = round(Math.max(0, input.qty));
  const date = input.date ?? isoDate(ctx.now ?? new Date());
  const ops: Op[] = [
    {
      t: 'upsert',
      table: 'purchases',
      row: {
        id: newId(),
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
    { t: 'upsert', table: 'events', row: { id: newId(), itemId: item.id, type: 'bought', qty, memberId: ctx.memberId, at: at(ctx) } },
    { t: 'inc', table: 'items', id: item.id, field: 'qty', delta: qty },
  ];
  const patch: { id: string } & Record<string, unknown> = { id: item.id, snoozeUntil: '' };
  if (input.unitPrice > 0) patch.defaultPrice = round(input.unitPrice, 2);
  if (input.store) patch.defaultStore = input.store;
  if (input.expiryDate) patch.expiryDate = input.expiryDate;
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
    { t: 'upsert', table: 'items', row: { id: item.id, qty: 0, expiryDate: '' } },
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

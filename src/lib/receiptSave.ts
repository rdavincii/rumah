// Saving a reviewed receipt: ONE spend for the whole receipt (with its lines), restocked groceries,
// logged meals and the tidy-up around them (shopping list ticks, learned receipt names).
// Pure: the review screen (src/components/receipt/ReceiptReview.tsx) passes the ops to commitWithUndo,
// so one Undo takes the whole save back. Tests: tests/receiptSave.test.ts.
import { buyItem, moreEventId } from './actions';
import { newId as defaultNewId } from './ops';
import {
  classifyReceiptLine,
  guessCategory,
  guessUnit,
  isFeeLine,
  learnReceiptNameOps,
  matchReceiptLine,
  packGSuggestion,
  shoppingTickOps,
  spreadDiscounts,
  type ParsedReceipt,
  type ReceiptLine,
} from './receipt';
import type { Spot } from './dotPhoto';
import { normaliseReceiptName, type MatchHow } from './receiptLines';
import type { ReceiptMemory } from './receiptMemory';
import type { Category, Item, Op, Purchase, ShoppingEntry } from './types';
import { estimateLineMeal, isEatenFood, mealTypeAtHour, namesNote, type ReceiptMealLine } from './food/fromReceipt';
import type { FoodRef } from './food/model';
import { hourOf, zonedToEpoch } from './food/time';
import type { Confidence, Expense, ExpenseLine, Meal, SpendScope } from './food/types';

/** Which group a receipt line is reviewed and saved in. */
export type ReceiptGroup = ExpenseLine['kind'];

const STOCK_CATS = new Set<string>(['pantry', 'fresh', 'frozen', 'beverages', 'bath', 'skincare', 'toiletries', 'cleaning', 'laundry', 'household']);

/**
 * The group a line starts in: tax, bags and charges are Other; a line matching an inventory item is a
 * Grocery; food you'd eat yourself (nasi dagang, teh tarik) is a Meal; services (parking, top up) are
 * Other; everything else is a Grocery.
 */
export function receiptGroup(name: string, category?: string, matched = false): ReceiptGroup {
  if (isFeeLine(name)) return 'other';
  if (matched) return 'grocery';
  const c = classifyReceiptLine(name, category);
  if (c.kind === 'notStock') return c.food ? 'meal' : 'other';
  return isEatenFood(name, category) ? 'meal' : 'grocery';
}

/** Groceries when grocery lines are most of the money, otherwise Food & Drinks. */
export function defaultReceiptCategory(lines: Pick<ReviewLine, 'kind' | 'totalSen'>[]): 'Groceries' | 'Food & Drinks' {
  let g = 0;
  let m = 0;
  for (const l of lines) {
    if (l.kind === 'grocery') g += Math.max(0, l.totalSen);
    else if (l.kind === 'meal') m += Math.max(0, l.totalSen);
  }
  return g > 0 && g >= m ? 'Groceries' : 'Food & Drinks';
}

/** Calorie estimate for a takeaway line (lives in fromReceipt; kept here for older imports). */
export { estimateLineMeal };

// ---- Review screen lines ----

/** One line on the review screen: the meal card fields plus the grocery match and group. */
export interface DraftLine extends ReceiptMealLine {
  rawName?: string;
  barcode?: string;
  category?: string;
  kind: ReceiptGroup;
  /** Matched / picked inventory item. */
  itemId?: string;
  how?: MatchHow;
  /** A match with room for doubt: ask "Is X your Y?" before trusting it. */
  confirm?: boolean;
  /** Part of the line was hard to read. */
  unsure?: boolean;
  /** The printed price of one (sen), when quantity times that is not the line total. */
  odd?: number;
  /** The person looked at it and said it is right. */
  checked?: boolean;
  /** Where the line is in the photo. */
  spot?: Spot;
  /** Remember the printed name on the item when saving. */
  learn?: boolean;
  /** Not in inventory: add it as a new item ("Add to inventory" tick). */
  addNew: boolean;
  packG?: number;
  linkMealId?: string;
}

/** The printed quantity and price do not make the printed line total (weighed goods round to a sen or two). */
function isOdd(l: ReceiptLine): boolean {
  if (l.fee || l.discount || !(l.qty > 0) || !(l.unitPrice > 0) || !(l.total > 0)) return false;
  return Math.abs(l.qty * l.unitPrice - l.total) > Math.max(0.025, l.total * 0.01);
}

/** Rounding this small is never worth a question. */
const ROUNDING_SEN = 2;

/**
 * Review lines for a parsed receipt: discounts spread into the items' net prices (an unplaced discount
 * stays an Other line), each line matched (learned name, barcode, the reader's pick, then the closest name) and put in a group,
 * meals with an instant calorie estimate from the food list. `memory` is what was done with the same lines before.
 */
export function buildDraftLines(parsed: ParsedReceipt, items: Item[], foods: FoodRef[], newIdFn: () => string = defaultNewId, memory?: Pick<ReceiptMemory, 'line'>): DraftLine[] {
  const { lines, leftoverRM } = spreadDiscounts((parsed.items ?? []).map((l) => (isOdd(l) ? { ...l, odd: Math.round(l.unitPrice * 100) } : l)));
  const out: DraftLine[] = [];
  for (const l of lines) {
    const name = (l.name ?? '').trim();
    if (!name) continue;
    const qty = Number(l.qty) > 0 ? Number(l.qty) : 1;
    const total = Number.isFinite(Number(l.total)) && Number(l.total) !== 0 ? Number(l.total) : qty * (Number(l.unitPrice) || 0);
    const fee = l.fee || isFeeLine(name);
    const before = fee ? undefined : memory?.line(l.rawName, name);
    const found = fee ? null : matchReceiptLine({ name, rawName: l.rawName, barcode: l.barcode, itemId: l.itemId, beforeId: before?.itemId }, items);
    // It was put in another group last time, so a name that only looks like an item does not pull it back into stock.
    const m = found && before && before.kind !== 'grocery' && found.how !== 'learned' && found.how !== 'barcode' ? null : found;
    const kind = fee ? 'other' : m && (m.how === 'learned' || m.how === 'barcode') ? 'grocery' : (before?.kind ?? receiptGroup(name, l.category, !!m));
    const est = kind !== 'meal' ? null : before?.meal?.kcal != null ? mealAgain(before.meal, qty) : estimateLineMeal(name, qty, foods);
    const packG = kind === 'grocery' ? packGSuggestion(m?.item ?? { name }, l.rawName || name) : undefined;
    out.push({
      key: newIdFn(),
      name,
      rawName: l.rawName?.trim() || name,
      barcode: l.barcode,
      category: l.category,
      qty,
      amountSen: Math.round(total * 100),
      kind,
      itemId: kind === 'grocery' ? m?.item.id : undefined,
      how: m?.how,
      confirm: kind === 'grocery' && !!m?.confirm,
      learn: false,
      addNew: kind === 'grocery' && !m && !before?.notStocked,
      packG,
      ...(l.unsure ? { unsure: true } : {}),
      ...((l as ReceiptLine & { odd?: number }).odd ? { odd: (l as ReceiptLine & { odd?: number }).odd } : {}),
      ...(l.spot ? { spot: l.spot } : {}),
      on: kind === 'meal' && !before?.notLogged,
      servingLabel: est?.servingLabel ?? '1 serving',
      kcal: est?.kcal ?? null,
      proteinG: est?.proteinG ?? null,
      carbsG: est?.carbsG ?? null,
      fatG: est?.fatG ?? null,
      nutritionSource: est?.nutritionSource ?? 'unknown',
      confidence: est?.confidence ?? 'none',
      note: est?.note,
    });
  }
  const left = Math.round(leftoverRM * 100);
  if (left !== 0) out.push(otherLine(newIdFn(), 'Discount', left));
  const off = parsed.total && parsed.total > 0 ? Math.round(parsed.total * 100) - linesSen(out) : 0;
  if (off !== 0 && Math.abs(off) <= ROUNDING_SEN && out.length) out.push(otherLine(newIdFn(), 'Rounding', off));
  return out;
}

export const SAME_AS_LAST = 'The same numbers as last time.';

/** The numbers a line was logged with last time, for this quantity. */
function mealAgain(meal: Meal, qty: number): ReturnType<typeof estimateLineMeal> {
  const k = qty / (meal.quantity > 0 ? meal.quantity : 1);
  const n1 = (v: number | undefined) => (v == null ? undefined : Math.round(v * k * 10) / 10);
  return {
    foodName: meal.foodName,
    servingLabel: meal.servingLabel || '1 serving',
    quantity: qty,
    kcal: meal.kcal == null ? undefined : Math.round(meal.kcal * k),
    proteinG: n1(meal.proteinG),
    carbsG: n1(meal.carbsG),
    fatG: n1(meal.fatG),
    nutritionSource: meal.nutritionSource,
    confidence: meal.confidence,
    note: SAME_AS_LAST,
  };
}

/** A plain Other line (tax, rounding, adjustment, unplaced discount). */
export function otherLine(key: string, name: string, amountSen: number): DraftLine {
  return {
    key, name, qty: 1, amountSen, kind: 'other', addNew: false, on: false, servingLabel: '1 serving',
    kcal: null, proteinG: null, carbsG: null, fatG: null, nutritionSource: 'unknown', confidence: 'none',
  };
}

/** Planner lines from the review screen's lines. */
export function toReviewLines(drafts: DraftLine[]): ReviewLine[] {
  return drafts.map((d) => ({
    key: d.key,
    name: d.name,
    rawName: d.rawName,
    qty: d.qty,
    totalSen: d.amountSen,
    kind: d.kind,
    itemId: d.kind === 'grocery' ? d.itemId : undefined,
    addNew: d.kind === 'grocery' && !d.itemId && d.addNew,
    learn: d.kind === 'grocery' && !!d.itemId && !!d.learn,
    category: d.category,
    packG: d.packG,
    log: d.kind === 'meal' && d.on,
    linkMealId: d.kind === 'meal' ? d.linkMealId : undefined,
    nutrition:
      d.kind === 'meal'
        ? { servingLabel: d.servingLabel, kcal: d.kcal, proteinG: d.proteinG, carbsG: d.carbsG, fatG: d.fatG, nutritionSource: d.nutritionSource, confidence: d.confidence, note: d.note }
        : undefined,
  }));
}

/** Sum of the lines in sen (= the spend amount). */
export const linesSen = (lines: { amountSen: number }[]) => lines.reduce((s, l) => s + l.amountSen, 0);

// ---- The plan ----

export interface LineNutrition {
  servingLabel: string;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  nutritionSource: Meal['nutritionSource'];
  confidence: Confidence;
  note?: string;
}

/** One reviewed line. Prices are net (discounts already spread onto the lines). */
export interface ReviewLine {
  key: string;
  name: string;
  /** As printed, for learning which item it is next time. */
  rawName?: string;
  qty: number;
  /** Line total in sen. Negative only for a leftover discount kept as an Other line. */
  totalSen: number;
  kind: ReceiptGroup;
  // Groceries
  /** Inventory item to restock. */
  itemId?: string;
  /** No item: create one (listed under Needs details). Off = a grocery line on the spend only. */
  addNew?: boolean;
  /** Remember rawName on the item (the person confirmed the match, or it is a new item). */
  learn?: boolean;
  /** Category from the receipt reader (used for a new item when it is a stock category). */
  category?: string;
  /** Grams per pack from the printed pack size, for a new item or an item with no packG yet. */
  packG?: number;
  // Meals
  /** Log this line as a meal. */
  log?: boolean;
  /** Link this line to a meal that's already logged (no new meal). */
  linkMealId?: string;
  nutrition?: LineNutrition;
}

export interface ReceiptSaveInput {
  lines: ReviewLine[];
  store: string;
  /** The shop as the receipt prints it. */
  storeRead?: string;
  /** Its photo is already in Drive (sent with the Shortcut, or kept to check later). */
  fileId?: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM when known (printed on the receipt or picked). */
  time?: string;
  tz: string;
  now?: number;
  memberId: string;
  scope: SpendScope;
  /** Money category for the spend (defaultReceiptCategory when the person didn't pick one). */
  category: string;
  paymentMethod?: string;
  account?: string;
  /** Spend text. Default: the first line names ("Oatkrunch, Prego +2 more"). */
  note?: string;
  items: Item[];
  shopping: ShoppingEntry[];
  /** Purchases so far: one tapped "Bought" on the receipt's day is matched instead of counted again. */
  purchases?: Purchase[];
  newId?: () => string;
}

export interface ReceiptSavePlan {
  ops: Op[];
  receiptId: string;
  expenseId: string;
  /** Sum of the lines = the spend amount. */
  amountSen: number;
  /** Meal id per line key (new and linked meals). */
  mealIds: Record<string, string>;
  /** Item id per grocery line key (restocked or newly created). */
  itemIds: Record<string, string>;
  restocked: number;
  /** Lines matched to a purchase already tapped "Bought" (their stock is not added again). */
  already: number;
  added: number;
  meals: number;
  lines: ExpenseLine[];
}

/** When the receipt is from today use the current time, else midday that day. */
export function receiptTs(date: string, time: string | undefined, tz: string, now: number): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (m) return zonedToEpoch(date, Number(m[1]), Number(m[2]), tz);
  const noon = zonedToEpoch(date, 12, 0, tz);
  return Math.abs(now - noon) < 12 * 3600_000 ? now : noon;
}

function strip(row: object): { id: string } & Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return out as { id: string } & Record<string, unknown>;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Purchases of this item tapped "Bought" on the receipt's day and not on a receipt yet, up to the
 * line's quantity. They are the same shopping, so the receipt takes them over.
 */
function boughtByHand(itemId: string, qty: number, date: string, purchases: Purchase[], taken: Set<string>): Purchase[] {
  const out: Purchase[] = [];
  let have = 0;
  for (const p of purchases) {
    if (have >= qty) break;
    if (p.itemId !== itemId || p.receiptId || taken.has(p.id) || !(p.qty > 0) || (p.date || '').slice(0, 10) !== date) continue;
    taken.add(p.id);
    out.push(p);
    have += p.qty;
  }
  return out;
}

/**
 * Put purchases already in stock onto the receipt: they get its price, store and id. Only units the
 * receipt has on top are added to stock. A smaller receipt quantity (weighed goods) never takes any away.
 */
function claimOps(
  item: Item,
  found: Purchase[],
  line: { qty: number; totalSen: number },
  o: { store: string; receiptId: string; paymentMethod?: string; memberId: string; at: string },
): Op[] {
  const have = found.reduce((s, p) => s + p.qty, 0);
  const extra = r4(Math.max(0, line.qty - have));
  const units = have + extra;
  const totalSen = Math.max(0, Math.round(line.totalSen));
  let leftSen = totalSen;
  const ops: Op[] = found.map((p, i) => {
    const last = i === found.length - 1;
    const qty = last ? r4(p.qty + extra) : p.qty;
    const sen = last ? leftSen : Math.round((totalSen * qty) / units);
    leftSen -= sen;
    return {
      t: 'upsert',
      table: 'purchases',
      row: strip({ id: p.id, qty, unitPrice: r2(sen / 100 / qty), total: r2(sen / 100), store: o.store, receiptId: o.receiptId, paymentMethod: o.paymentMethod }),
    };
  });
  if (extra > 0) {
    ops.push(
      { t: 'upsert', table: 'events', row: { id: moreEventId(found[found.length - 1]!.id), itemId: item.id, type: 'bought', qty: extra, memberId: o.memberId, at: o.at } },
      { t: 'inc', table: 'items', id: item.id, field: 'qty', delta: extra },
    );
  }
  const price = r2(totalSen / 100 / units);
  if (price > 0 || o.store) ops.push({ t: 'upsert', table: 'items', row: strip({ id: item.id, defaultPrice: price > 0 ? price : undefined, defaultStore: o.store }) });
  return ops;
}

/**
 * Ops for a reviewed receipt:
 *  - one expense (source 'receipt') whose `lines` add up to its amountSen;
 *  - groceries: restock via buyItem (purchase row + bought event + last price / store), unless the
 *    item was already tapped "Bought" that day: then that purchase joins the receipt; new items
 *    with needsDetails, packG filled when empty, receipt names learned, shopping entries ticked;
 *  - meals: one meal per logged line with its own priceSen, linked to the receipt expense;
 *  - other lines (tax, bag, rounding, services) stay lines on the spend.
 * Purchases carry the receiptId; Money counts the expense and skips purchases on the same receipt.
 */
export function planReceiptSave(input: ReceiptSaveInput): ReceiptSavePlan {
  const id = input.newId ?? defaultNewId;
  const now = input.now ?? Date.now();
  const store = input.store.trim();
  const storeRead = input.storeRead?.trim();
  const { memberId, date, tz } = input;
  const paymentMethod = input.paymentMethod?.trim() || undefined;
  const receiptId = id();
  const expenseId = id();
  const ts = receiptTs(date, input.time, tz, now);
  const mealType = mealTypeAtHour(hourOf(ts, tz));
  const lines = input.lines.filter((l) => l.name.trim() && Number.isFinite(l.totalSen));

  const ops: Op[] = [];
  const outLines: ExpenseLine[] = [];
  const mealIds: Record<string, string> = {};
  const itemIds: Record<string, string> = {};
  const ticked: string[] = [];
  let restocked = 0;
  let already = 0;
  const taken = new Set<string>();
  let added = 0;
  let meals = 0;
  const knownItems = [...input.items];
  /** Items created by this save, by receipt name: the same product printed on two lines is one item. */
  const createdByName = new Map<string, Item>();

  for (const l of lines) {
    const name = l.name.trim();
    const qty = l.qty > 0 ? l.qty : 1;
    const raw = l.rawName?.trim();
    const out: ExpenseLine = { name, qty, totalSen: Math.round(l.totalSen), kind: l.kind, ...(raw && raw !== name ? { raw } : {}) };

    if (l.kind === 'grocery') {
      let item = l.itemId ? knownItems.find((i) => i.id === l.itemId) : undefined;
      const nameKey = normaliseReceiptName(l.rawName || name);
      if (!item && l.addNew && nameKey) item = createdByName.get(nameKey);
      if (!item && l.addNew) {
        const readerCat = (l.category ?? '').trim().toLowerCase();
        item = {
          id: id(),
          name,
          category: STOCK_CATS.has(readerCat) ? (readerCat as Category) : guessCategory(name),
          unit: guessUnit(name),
          qty: 0,
          lowThreshold: 0,
          useStep: 1,
          defaultStore: store || undefined,
          packG: l.packG && l.packG > 0 ? l.packG : undefined,
          // Added from a receipt: show under "Needs details" until the form is saved once.
          needsDetails: true,
          createdAt: new Date(now).toISOString(),
        };
        ops.push({ t: 'upsert', table: 'items', row: strip(item) });
        knownItems.push(item);
        if (nameKey) createdByName.set(nameKey, item);
        added++;
      } else if (item && l.packG && l.packG > 0 && !(item.packG && item.packG > 0)) {
        ops.push({ t: 'upsert', table: 'items', row: { id: item.id, packG: l.packG } });
      }
      if (item) {
        const found = boughtByHand(item.id, qty, date, input.purchases ?? [], taken);
        if (found.length) {
          ops.push(...claimOps(item, found, { qty, totalSen: l.totalSen }, { store, receiptId, paymentMethod, memberId, at: new Date(now).toISOString() }));
          already++;
        } else {
          const unitPrice = Math.max(0, l.totalSen) / 100 / qty;
          const bought = buyItem(item, { qty, unitPrice, store, date, receiptId }, { memberId, now: new Date(now) }, []);
          for (const o of bought) {
            // Keep the exact line total (buyItem rounds the unit price first).
            if (o.t === 'upsert' && o.table === 'purchases') ops.push({ ...o, row: strip({ ...o.row, total: r2(Math.max(0, l.totalSen) / 100), paymentMethod }) });
            else ops.push(o);
          }
          restocked++;
        }
        if (l.rawName?.trim() && (l.learn || l.addNew)) ops.push(...learnReceiptNameOps(item, l.rawName, knownItems));
        out.itemId = item.id;
        itemIds[l.key] = item.id;
        ticked.push(item.id);
      }
    } else if (l.kind === 'meal' && l.linkMealId) {
      ops.push({ t: 'upsert', table: 'meals', row: { id: l.linkMealId, expenseId, priceSen: Math.max(0, out.totalSen) } });
      out.mealId = l.linkMealId;
      mealIds[l.key] = l.linkMealId;
    } else if (l.kind === 'meal' && l.log && memberId) {
      const n = l.nutrition;
      const m: Meal = {
        id: id(),
        memberId,
        ts,
        mealType,
        foodName: name,
        servingLabel: n?.servingLabel || '1 serving',
        quantity: qty,
        unit: 'serving',
        portion: 'regular',
        kcal: n?.kcal ?? undefined,
        proteinG: n?.proteinG ?? undefined,
        carbsG: n?.carbsG ?? undefined,
        fatG: n?.fatG ?? undefined,
        nutritionSource: n?.nutritionSource ?? 'unknown',
        confidence: n?.confidence ?? 'none',
        note: n?.note,
        expenseId,
        priceSen: Math.max(0, out.totalSen),
        source: 'receipt',
      };
      ops.push({ t: 'upsert', table: 'meals', row: strip(m) });
      out.mealId = m.id;
      mealIds[l.key] = m.id;
      meals++;
    }
    outLines.push(out);
  }

  if (ticked.length) ops.push(...shoppingTickOps(input.shopping, ticked, memberId));

  const amountSen = outLines.reduce((s, l) => s + l.totalSen, 0);
  const e: Expense = {
    id: expenseId,
    memberId,
    scope: input.scope,
    ts,
    item: input.note?.trim() || namesNote(outLines.filter((l) => l.kind !== 'other').map((l) => l.name)) || store || 'Receipt',
    merchant: store || undefined,
    category: input.category || defaultReceiptCategory(outLines),
    amountSen: Math.max(0, amountSen),
    currency: 'MYR',
    source: 'receipt',
    receiptId,
    paymentMethod,
    account: input.account?.trim() || undefined,
    lines: outLines,
  };
  ops.unshift(
    { t: 'upsert', table: 'receipts', row: strip({ id: receiptId, store, date, total: r2(amountSen / 100), itemCount: outLines.length, memberId, storeRead: storeRead && storeRead !== store ? storeRead : undefined, fileId: input.fileId }) },
    { t: 'upsert', table: 'expenses', row: strip(e) },
  );
  return { ops, receiptId, expenseId, amountSen, mealIds, itemIds, restocked, already, added, meals, lines: outLines };
}

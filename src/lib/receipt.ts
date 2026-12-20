// Receipt parsing results and matching receipt lines to inventory items.
import { buyItem } from './actions';
import { newId, round } from './ops';
import type { Category, Item, Op, ShoppingEntry } from './types';
import { findFood, scaleNutrition } from './food/foods';
import type { FoodRef } from './food/model';
import { rmToSen } from './food/money';
import { hourOf, zonedToEpoch } from './food/time';
import type { Expense, ExpenseCategory, Meal, SpendScope } from './food/types';
import { EXPENSE_CATEGORIES } from './food/types';

export interface ReceiptLine {
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
  /** Optional category from the receipt reader (stock or money category). */
  category?: string;
}

export interface ParsedReceipt {
  store?: string;
  date?: string;
  total?: number;
  items: ReceiptLine[];
}

const STOP = new Set(['the', 'and', 'of', 'x', 'pcs', 'pc', 'btl', 'pkt', 'ea', 'g', 'kg', 'ml', 'l', 'gm', 'ltr']);

export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+(\.\d+)?[a-z]{0,3}$/.test(t));
}

/** Similarity 0..1 between a receipt line and an item name (+ brand). */
export function similarity(line: string, item: Pick<Item, 'name' | 'brand'>): number {
  const a = tokens(line);
  const b = tokens(`${item.name} ${item.brand ?? ''}`);
  if (a.length === 0 || b.length === 0) return 0;
  let hits = 0;
  for (const t of a) {
    if (b.some((u) => u === t || (t.length >= 4 && (u.startsWith(t) || t.startsWith(u))))) hits++;
  }
  // Fraction of receipt tokens found, and fraction of the item name covered.
  const covA = hits / a.length;
  const covB = Math.min(1, hits / b.length);
  return 0.5 * covA + 0.5 * covB;
}

export const MATCH_THRESHOLD = 0.4;

export function matchItem(line: string, items: Item[]): { item: Item; score: number } | null {
  let best: { item: Item; score: number } | null = null;
  for (const item of items) {
    if (item.archived) continue;
    const score = similarity(line, item);
    if (!best || score > best.score) best = { item, score };
  }
  return best && best.score >= MATCH_THRESHOLD ? best : null;
}

const CATEGORY_HINTS: [Category, RegExp][] = [
  ['skincare', /cleanser|toner|serum|moistur|sunscreen|\bspf|lotion|micellar|lip ?balm|\bfac(e|ial)\b|\bmask\b/i],
  ['bath', /shampoo|conditioner|shower|body wash|\bsoap|toothpaste|toothbrush|floss|mouthwash|deodorant|razor/i],
  ['laundry', /detergent|softener|laundry|downy|breeze|dynamo|\btop\b/i],
  ['cleaning', /\bdish|sponge|bleach|clorox|harpic|floor|cleaner|garbage|trash|tissue|kitchen towel|wipes/i],
  ['beverages', /milo|nescafe|coffee|\btea\b|\bteh\b|juice|drink|\bwater\b|\bsusu\b|\bmilk\b/i],
  ['fresh', /\beggs?\b|telur|bread|\broti\b|vegetable|sayur|fruit|banana|onion|bawang|tomato|chicken|ayam|\bfish|\bikan\b/i],
  ['frozen', /frozen|nugget|sausage|ice cream/i],
  ['pantry', /\brice\b|beras|\boil\b|minyak|sugar|\bgula\b|\bsalt\b|garam|flour|tepung|kicap|sauce|\bsos\b|noodle|\bmee\b|maggi|sardin|santan/i],
];

export function guessCategory(name: string): Category {
  for (const [cat, re] of CATEGORY_HINTS) if (re.test(name)) return cat;
  return 'other';
}

// ---- Stock vs "not stock" (takeaway, eat-out, services) ----

/** Ready-to-eat food and drinks (takeaway / eat-out), checked before grocery hints. */
const READY_FOOD =
  /\bnasi (lemak|goreng|ayam|kerabu|campur|kandar|putih|bujang)|\bmee (goreng|rebus|kari|bandung|hailam)|kuey ?teow|char kway|laksa|roti (canai|telur|bom|tisu|planta)|\btosai|\bthosai|\bsatay|\bburger|\bpizza|\bset\b|\bcombo\b|\bmeal\b|\bbungkus|\btapau|take ?away|dine ?in|\b(teh|kopi|milo|nescafe|neslo|horlicks|sirap|limau)\s*(o\s*)?(tarik|ais|panas|peng|beng|ice|iced|hot)\b|\b(latte|cappuccino|americano|mocha|frappe|frappuccino|espresso|macchiato|boba|bubble tea)\b|\bais kacang|\bcendol|\bfries\b|\bnuggets? meal|\bwrap\b|\bsandwich|\bdelivery fee|service charge/i;

const NON_GROCERY: [ExpenseCategory, RegExp][] = [
  ['Transport', /parking|petrol|\bron ?9[57]\b|diesel|\btoll|touch ?n ?go|\btng\b|\bgrab\b|\bfuel/i],
  ['Bills & Utilities', /top ?up|reload|prepaid|\bbill\b|postpaid/i],
  ['Healthcare', /panadol|clinic|klinik|pharmacy|ubat|medicine|vitamin|plaster|consultation/i],
  ['Entertainment', /cinema|movie|ticket|tiket|\bgame\b/i],
  ['Personal Care', /haircut|salon|barber/i],
];

export type LineKind = 'stock' | 'notStock';

/** Tax, rounding, bags, delivery and service charges: never something to keep in stock. */
const FEE_LINE =
  /\b(sst|gst|tax|cukai|rounding|round(ing)? adj|pembundaran|service (charge|tax)|caj|charges?|fee|plastic bag|beg plastik|bag charge|delivery|penghantaran|deposit|tip)\b/i;

export function isFeeLine(name: string): boolean {
  return FEE_LINE.test(name);
}

export interface LineClass {
  kind: LineKind;
  /** Money category used when the line becomes a spend. */
  expenseCategory: ExpenseCategory;
  /** Something you can eat or drink (offers "I ate this"). */
  food: boolean;
}

const STOCK_CATS = new Set<string>(['pantry', 'fresh', 'frozen', 'beverages', 'bath', 'skincare', 'toiletries', 'cleaning', 'laundry', 'household']);

/**
 * Groceries default to Stock. Ready food (nasi lemak, teh tarik ais, combo meals) and
 * services (parking, top up) default to "Not stock" and become a spend instead.
 * A category from the receipt reader wins when it is clear.
 */
export function classifyReceiptLine(name: string, category?: string): LineClass {
  const cat = (category ?? '').trim();
  const money = EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === cat.toLowerCase());
  if (money && money !== 'Groceries') return { kind: 'notStock', expenseCategory: money, food: money === 'Food & Drinks' };
  if (money === 'Groceries' || STOCK_CATS.has(cat.toLowerCase())) return { kind: 'stock', expenseCategory: 'Groceries', food: false };
  if (READY_FOOD.test(name)) return { kind: 'notStock', expenseCategory: 'Food & Drinks', food: true };
  for (const [c, re] of NON_GROCERY) if (re.test(name)) return { kind: 'notStock', expenseCategory: c, food: false };
  return { kind: 'stock', expenseCategory: 'Groceries', food: false };
}

// ---- Saving a reviewed receipt ----

export interface ReviewLine {
  name: string;
  qty: number;
  /** RM. */
  unitPrice: number;
  kind: LineKind;
  /** Stock lines: item id, '__new' to create an item, or '__skip' for a grocery spend without stock. */
  target: string;
  /** Not-stock lines. */
  scope?: SpendScope;
  expenseCategory?: string;
  ate?: boolean;
  /** Category from the receipt reader, used for new stock items when it is a stock category. */
  category?: string;
}

/** A unit for a new item from its receipt name: "Beras 5kg" -> pack, "Susu 1L" -> bottle. */
export function guessUnit(name: string): string {
  const n = name.toLowerCase();
  if (/\b(tin|can|sardin)\b/.test(n)) return 'can';
  if (/\b(eggs?|telur)\b/.test(n)) return 'pcs';
  if (/\d\s?(ml|l|ltr)\b/.test(n) || /\b(bottle|botol|shampoo|sauce|sos|kicap|oil|minyak|juice)\b/.test(n)) return 'bottle';
  if (/\d\s?(kg|g|gm)\b/.test(n) || /\b(pack|pek|bag|beras|rice|sugar|gula|flour|tepung)\b/.test(n) || /\bx\s?\d+\b|\b\d+\s?x\b/.test(n)) return 'pack';
  return 'pcs';
}

export interface ReceiptSaveInput {
  lines: ReviewLine[];
  store: string;
  /** YYYY-MM-DD */
  date: string;
  memberId?: string;
  items: Item[];
  shopping: ShoppingEntry[];
  /** Saved foods, for calorie estimates on "I ate this". */
  foods?: FoodRef[];
  tz: string;
  now?: number;
  /** How it was paid (Cash, card, e-wallet…), stored on every purchase and spend. */
  paymentMethod?: string;
}

export interface ReceiptSavePlan {
  ops: Op[];
  receiptId: string;
  /** New stock items created. */
  added: number;
  /** RM counted as household groceries (purchases). */
  purchaseTotal: number;
  /** Sen counted as spends (expenses). */
  expenseSen: number;
  meals: number;
  /** Whole receipt, RM. */
  total: number;
}

/** When the receipt is from today use the current time, else midday that day. */
function receiptTs(date: string, tz: string, now: number): number {
  const todayNoonish = zonedToEpoch(date, 12, 0, tz);
  return Math.abs(now - todayNoonish) < 12 * 3600_000 ? now : todayNoonish;
}

/** Calorie estimate for a takeaway line from the food table / saved foods (unknown when not found). */
export function estimateLineMeal(name: string, qty: number, foods: FoodRef[] = []): Pick<Meal, 'foodName' | 'servingLabel' | 'quantity' | 'kcal' | 'proteinG' | 'carbsG' | 'fatG' | 'nutritionSource' | 'confidence' | 'note'> {
  const hit = findFood(name, foods);
  const quantity = qty > 0 ? qty : 1;
  if (!hit) return { foodName: name, servingLabel: '1 serving', quantity, nutritionSource: 'unknown', confidence: 'none' };
  const n = scaleNutrition(hit.food, quantity, 'regular');
  return {
    foodName: name,
    servingLabel: hit.food.serving,
    quantity,
    ...n,
    nutritionSource: hit.food.source === 'web' ? 'web' : hit.food.source === 'ai' ? 'ai' : 'reference-estimate',
    confidence: 'medium',
    note: `Estimated as ${hit.food.name}.`,
  };
}

const mealTypeAt = (h: number): Meal['mealType'] => (h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner');

function strip(row: object): { id: string } & Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v;
  return out as { id: string } & Record<string, unknown>;
}

/**
 * Ops for a reviewed receipt. Each line is counted exactly once:
 * Stock lines -> purchases (Money counts them as household groceries);
 * Not-stock lines -> expenses only (never a purchase), optionally with a linked meal.
 */
export function planReceiptSave(input: ReceiptSaveInput): ReceiptSavePlan {
  const { lines, date, memberId, items, shopping, tz } = input;
  const store = input.store.trim();
  const paymentMethod = input.paymentMethod?.trim() || undefined;
  const now = input.now ?? Date.now();
  const receiptId = newId();
  const total = round(lines.reduce((s, l) => s + l.qty * l.unitPrice, 0), 2);
  const ops: Op[] = [
    { t: 'upsert', table: 'receipts', row: strip({ id: receiptId, store, date, total, itemCount: lines.length, memberId }) },
  ];
  const ctx = { memberId };
  let added = 0;
  let purchaseTotal = 0;
  let expenseSen = 0;
  let meals = 0;
  const ts = receiptTs(date, tz, now);
  for (const l of lines) {
    const lineTotal = round(l.qty * l.unitPrice, 2);
    if (l.kind === 'notStock') {
      const amountSen = rmToSen(lineTotal);
      const expenseId = newId();
      const e: Expense = {
        id: expenseId,
        memberId,
        scope: l.scope ?? 'personal',
        ts,
        item: l.name.trim() || 'Receipt item',
        merchant: store || undefined,
        category: l.expenseCategory || classifyReceiptLine(l.name).expenseCategory,
        amountSen,
        currency: 'MYR',
        source: 'receipt',
        receiptId,
        paymentMethod,
      };
      ops.push({ t: 'upsert', table: 'expenses', row: strip(e) });
      expenseSen += amountSen;
      if (l.ate && memberId) {
        const est = estimateLineMeal(l.name.trim(), l.qty, input.foods);
        const m: Meal = {
          id: newId(),
          memberId,
          ts,
          mealType: mealTypeAt(hourOf(ts, tz)),
          unit: 'serving',
          portion: 'regular',
          ...est,
          expenseId,
          source: 'receipt',
        };
        ops.push({ t: 'upsert', table: 'meals', row: strip(m) });
        meals++;
      }
      continue;
    }
    purchaseTotal = round(purchaseTotal + lineTotal, 2);
    const buy = { qty: l.qty, unitPrice: l.unitPrice, store, date, receiptId };
    if (l.target === '__skip') {
      ops.push({
        t: 'upsert',
        table: 'purchases',
        row: strip({ id: newId(), name: l.name, category: guessCategory(l.name), qty: l.qty, unitPrice: l.unitPrice, total: lineTotal, store, date, receiptId, memberId, paymentMethod }),
      });
      continue;
    }
    let item: Item | undefined = items.find((i) => i.id === l.target);
    if (!item) {
      const readerCat = (l.category ?? '').trim().toLowerCase();
      item = {
        id: newId(),
        name: l.name,
        category: STOCK_CATS.has(readerCat) ? (readerCat as Category) : guessCategory(l.name),
        unit: guessUnit(l.name),
        qty: 0,
        lowThreshold: 0,
        useStep: 1,
        defaultStore: store || undefined,
        // Added from a receipt: show under "Needs details" until the form is saved once.
        needsDetails: true,
        createdAt: new Date(now).toISOString(),
      };
      ops.push({ t: 'upsert', table: 'items', row: strip(item) });
      added++;
    }
    const bought = buyItem(item, buy, ctx, shopping);
    ops.push(
      ...(paymentMethod
        ? bought.map((o) => (o.t === 'upsert' && o.table === 'purchases' ? { ...o, row: { ...o.row, paymentMethod } } : o))
        : bought),
    );
  }
  return { ops, receiptId, added, purchaseTotal, expenseSen, meals, total };
}

// Receipt -> meals. After a receipt scan in Money, the lines you'd eat or drink yourself
// ("Nasi Dagang Ayam", "Teh tarik") can be logged as meals in the same save as the spend.
// Pure: the money sheet passes the ops to commitWithUndo (one Undo removes spend and meals).
// Tests: tests/food/fromReceipt.test.ts.
import type { Op } from '@/lib/types';
import type { ParsedReceipt } from '@/lib/receipt';
import { findFood, scaleNutrition } from './foods';
import type { Draft, FoodRef } from './model';
import { draftsToOps } from './ops';
import { hourOf } from './time';
import type { Confidence, Expense, Meal, MealType } from './types';

// ---- Which lines are food you'd eat ----

/** Not food at all: charges, tax and rounding on the receipt. */
const NOT_FOOD = /service charge|\bsvc\b|delivery|\bfee\b|\btax\b|\bsst\b|\bgst\b|rounding|round ?adj|discount|voucher|deposit|\btips?\b|\bchange\b|\bcash\b|\btotal\b|\bsubtotal\b|\bbag\b|plastic|takeaway (box|container)|packaging/i;

/** Pack sizes and multipacks mean groceries (Beras 5kg, Milo 1kg, Air 1.5L, Telur x30). */
const PACK_SIZE = /\d\s?(kg|g|gm|gram|ml|l|ltr|litre|liter|oz)\b|\bx\s?\d{2,}\b|\b\d{2,}\s?(pcs|pc|biji|s)\b|\b\d+\s?(pkt|pack|pck|btl|bottles?|cans?|tins?|sachets?|uncang)\b/i;

/** Raw ingredients, pantry staples and household goods. */
const GROCERY = /\b(beras|minyak|gula|tepung|garam|kicap|santan|serbuk|powder|instant|segera|maggi|3 ?in ?1|uncang|sachet|carton|kotak|frozen|beku|mentah|raw|segar|fresh|whole|per kg|sekilo|gardenia|massimo|detergent|shampoo|soap|sabun|tissue|tisu|diaper|lampin|refill|isi semula|pantry|bundle|value pack|family pack)\b/i;

/** Ready food and drinks: dishes, cooking styles and cafe drinks. */
const DISH =
  /\b(nasi|mee|mi|bihun|meehoon|kuey ?teow|kway ?teow|koay ?teow|roti|capati|chapati|thosai|tosai|dosa|naan|murtabak|lontong|ketupat|bubur|porridge|congee|laksa|rendang|satay|sate|burger|pizza|pasta|spaghetti|carbonara|lasagna|sandwich|wrap|kebab|shawarma|fries|nuggets?|wings?|dim ?sum|dumplings?|wantan|wonton|pau|bao|sushi|ramen|udon|bento|set|combo|meal|ala carte|tomyam|tom ?yam|sup|soup|curry|kari|goreng|bakar|rebus|kukus|panggang|penyet|geprek|masak|sambal|chop|grill|grilled|fried|crispy|steak|telur mata|omelette|telur dadar|kopi|coffee|teh|tea|milo|nescafe|neslo|horlicks|latte|cappuccino|americano|mocha|espresso|macchiato|frappe|matcha|chocolate|coklat|boba|bubble|sirap|bandung|limau|lemonade|jus|juice|smoothie|ais|iced|ice|panas|hot|tarik|cendol|abc|ais kacang|kuih|kek|cake|waffle|pancake|croissant|donut|doughnut|muffin|brownie|dessert|pudding|aiskrim|ice cream|sundae|cone)\b/i;

/**
 * True for a receipt line you'd eat or drink yourself (takeaway, eat-out, cafe), false for groceries
 * (Beras 5kg, Ayam segar), charges (service charge, SST) and everything else.
 * `category` is the receipt reader's guess, when it sent one.
 */
export function isEatenFood(name: string, category?: string): boolean {
  const n = (name ?? '').trim();
  if (n.length < 2 || NOT_FOOD.test(n)) return false;
  if (PACK_SIZE.test(n) || GROCERY.test(n)) return false;
  const cat = (category ?? '').trim().toLowerCase();
  // The reader said groceries / a stock aisle: trust it.
  if (['groceries', 'pantry', 'fresh', 'frozen', 'bath', 'skincare', 'toiletries', 'cleaning', 'laundry', 'household'].includes(cat)) return false;
  if (DISH.test(n)) return true;
  return cat === 'food & drinks' || cat === 'food' || cat === 'drinks';
}

// ---- Review lines ----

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

export interface Macros {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

export interface ReceiptMealLine extends Macros {
  key: string;
  name: string;
  qty: number;
  /** Line total in sen. */
  amountSen: number;
  /** "Log as meal" switch. */
  on: boolean;
  servingLabel: string;
  nutritionSource: Meal['nutritionSource'];
  confidence: Confidence;
  note?: string;
}

const toSen = (rm: number) => Math.round((Number(rm) || 0) * 100);

/** The food lines of a parsed receipt, switched on, with an instant estimate from the food list when it has one. */
export function receiptMealLines(r: ParsedReceipt, newIdFn: () => string, foods: FoodRef[] = []): ReceiptMealLine[] {
  const out: ReceiptMealLine[] = [];
  for (const l of r.items ?? []) {
    if (!l || !l.name || !isEatenFood(l.name, l.category)) continue;
    const qty = Number(l.qty) > 0 ? Number(l.qty) : 1;
    const total = Number(l.total) > 0 ? Number(l.total) : qty * (Number(l.unitPrice) || 0);
    const est = estimateLineMeal(l.name.trim(), qty, foods);
    out.push({
      key: newIdFn(),
      name: l.name.trim(),
      qty,
      amountSen: toSen(total),
      on: true,
      servingLabel: est.servingLabel,
      kcal: est.kcal ?? null,
      proteinG: est.proteinG ?? null,
      carbsG: est.carbsG ?? null,
      fatG: est.fatG ?? null,
      nutritionSource: est.nutritionSource,
      confidence: est.confidence,
      note: est.note,
    });
  }
  return out;
}

/** Same split as Food's quick log: before 11 breakfast, before 4 pm lunch, before 8 pm snack, then dinner. */
export function mealTypeAtHour(h: number): MealType {
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
}

/** Split `total` sen over `weights` in proportion (largest remainder, so the parts add up exactly). */
export function splitSen(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const w = weights.map((x) => (x > 0 ? x : 0));
  const sum = w.reduce((s, x) => s + x, 0);
  const share = sum > 0 ? w.map((x) => (total * x) / sum) : w.map(() => total / w.length);
  const parts = share.map(Math.floor);
  let left = total - parts.reduce((s, x) => s + x, 0);
  const order = share.map((s, i) => [s - Math.floor(s), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) {
    const idx = order[k]![1];
    parts[idx] = (parts[idx] ?? 0) + 1;
  }
  return parts;
}

// ---- Saving ----

export interface ReceiptMealsInput {
  /** The spend the money sheet saves today (whole receipt). */
  spend: Expense;
  lines: ReceiptMealLine[];
  /** How many lines the receipt had in all (food or not). */
  receiptLineCount: number;
  memberId: string;
  tz: string;
  /** Item text for the spend when the meals take their own lines out of it (e.g. "Beras 5kg"). */
  restItem?: string;
  newId: () => string;
}

export interface ReceiptMealsPlan {
  ops: Op[];
  mealIds: string[];
  /** Sen left on the receipt spend (0 = it was fully split into the meals' spends). */
  spendSen: number;
}

/**
 * Ops for the receipt spend plus one meal per switched-on line, in the same shape Food's quick log
 * saves (draftsToOps): each meal is linked to a spend holding its price, so Food shows it as paid.
 *  - One meal and nothing else on the receipt: the meal links to the receipt spend itself.
 *  - Some lines aren't logged: each meal gets a Food & Drinks spend for its line, the receipt spend
 *    keeps the rest (other lines, tax, service charge).
 *  - Every line is logged (or the meals cost more than the total): the total is shared over the
 *    meals' spends in proportion, so the money still adds up to the receipt.
 */
export function planReceiptMeals(input: ReceiptMealsInput): ReceiptMealsPlan {
  const { spend, memberId, tz } = input;
  const on = input.lines.filter((l) => l.on && l.name.trim());
  const spendOp = (row: Expense): Op => ({ t: 'upsert', table: 'expenses', row: { ...row } });
  if (!on.length) return { ops: [spendOp(spend)], mealIds: [], spendSen: spend.amountSen };

  const ts = spend.ts;
  const mealType = mealTypeAtHour(hourOf(ts, tz));
  const mealIds = on.map(() => input.newId());
  const draft = (l: ReceiptMealLine, i: number, amountSen: number | null): Draft => ({
    draftId: l.key,
    text: l.name,
    item: l.name.trim(),
    expense: amountSen && amountSen > 0 ? { amountSen, category: 'Food & Drinks', merchant: spend.merchant || undefined } : null,
    meal: {
      eaten: true,
      foodName: l.name.trim(),
      servingLabel: l.servingLabel || '1 serving',
      quantity: l.qty > 0 ? l.qty : 1,
      unit: 'serving',
      portion: 'regular',
      kcal: l.kcal,
      proteinG: l.proteinG,
      carbsG: l.carbsG,
      fatG: l.fatG,
      nutritionSource: l.nutritionSource,
      confidence: l.confidence,
      mealType,
      note: l.note,
    },
    ts,
    tsInferred: false,
    warnings: [],
    mealId: mealIds[i],
  });
  /** The meals' own spends carry everything the receipt spend has (payment, account, place, who). */
  const withSpendFields = (ops: Op[]): Op[] =>
    ops.map((o) =>
      o.t === 'upsert' && o.table === 'expenses'
        ? { ...o, row: strip({ ...o.row, memberId: spend.memberId, scope: spend.scope, paymentMethod: spend.paymentMethod, account: spend.account, location: spend.location }) }
        : o,
    );
  const meta = { memberId, scope: spend.scope, source: 'receipt' as const };

  const allLogged = on.length >= input.receiptLineCount;
  const mealSum = on.reduce((s, l) => s + Math.max(0, l.amountSen), 0);
  const rest = spend.amountSen - mealSum;

  // One meal is the whole receipt: link it to the receipt spend.
  if (on.length === 1 && (allLogged || rest <= 0)) {
    const ops = draftsToOps([draft(on[0]!, 0, null)], meta).map((o) =>
      o.t === 'upsert' && o.table === 'meals' ? { ...o, row: { ...o.row, expenseId: spend.id } } : o,
    );
    return { ops: [spendOp(spend), ...ops], mealIds, spendSen: spend.amountSen };
  }

  // Other lines stay on the receipt spend.
  if (!allLogged && rest > 0) {
    const ops = withSpendFields(draftsToOps(on.map((l, i) => draft(l, i, l.amountSen)), meta));
    const item = input.restItem?.trim() || spend.item;
    return { ops: [spendOp({ ...spend, amountSen: rest, item }), ...ops], mealIds, spendSen: rest };
  }

  // Everything was eaten: share the total over the meals.
  const parts = splitSen(spend.amountSen, on.map((l) => l.amountSen));
  const ops = withSpendFields(draftsToOps(on.map((l, i) => draft(l, i, parts[i]!)), meta));
  return { ops, mealIds, spendSen: 0 };
}

function strip<T extends object>(row: T): { id: string } & Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return out as { id: string } & Record<string, unknown>;
}

/** Short item text for a list of names: "Beras 5kg, Gula +1 more". */
export function namesNote(names: string[]): string {
  const n = names.map((x) => x.trim()).filter(Boolean);
  return n.length <= 2 ? n.join(', ') : `${n.slice(0, 2).join(', ')} +${n.length - 2} more`;
}

// ---- A photo of the dish ----

/** Minimal shape of a meal photo scan (same as ai.ts PhotoScan, kept structural so this stays pure). */
export interface DishScan {
  kind: 'meal' | 'receipt' | 'none';
  items: { kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }[];
}

/** Whole-photo totals from a meal photo scan, or null when it isn't a meal / has no calories. */
export function macrosFromScan(scan: DishScan): Macros | null {
  if (scan.kind !== 'meal' || !scan.items.length) return null;
  const sum = (k: keyof Macros) => {
    const v = scan.items.map((i) => i[k]).filter((x): x is number => x != null && Number.isFinite(x));
    return v.length ? v.reduce((s, x) => s + x, 0) : null;
  };
  const kcal = sum('kcal');
  if (kcal == null || kcal <= 0) return null;
  const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  return { kcal: Math.round(kcal), proteinG: r1(sum('proteinG')), carbsG: r1(sum('carbsG')), fatG: r1(sum('fatG')) };
}

/** The photo's numbers, except the ones the person typed themselves (those stay). */
export function mergeTyped(current: Macros, fromPhoto: Macros, typed: readonly (keyof Macros)[] = []): Macros {
  const out = { ...fromPhoto };
  for (const k of typed) out[k] = current[k];
  return out;
}

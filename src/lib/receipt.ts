// Receipt parsing results and matching receipt lines to inventory items.
// Saving a reviewed receipt lives in ./receiptSave (planReceiptSave).
import type { Category, Item } from './types';
import type { Spot } from './dotPhoto';
import type { ExpenseCategory } from './food/types';
import { EXPENSE_CATEGORIES } from './food/types';
// Matching (learned names, barcode, fuzzy), pack sizes, discounts, duplicates, shopping ticks, AI reply reader.
export * from './receiptLines';

export interface ReceiptLine {
  name: string;
  qty: number;
  unitPrice: number;
  /** RM. Negative for a discount line. */
  total: number;
  /** Optional category from the receipt reader (stock or money category). */
  category?: string;
  /** The line exactly as printed ("MUNCHYS OATKRUNCH 208G"), used to learn which item it is. */
  rawName?: string;
  /** Barcode / EAN / article code when the receipt prints one. */
  barcode?: string;
  /** A discount, promo or "less" line (its total is negative). */
  discount?: boolean;
  /** Service charge, tax or rounding added on top of the prices. */
  fee?: boolean;
  /** Part of the line was hard to read. */
  unsure?: boolean;
  /** The household's item the reader says it is. */
  itemId?: string;
  /** Where the line is in the photo. */
  spot?: Spot;
  /** As the reader sent them: the item's number in the list it was given, and the height of the line. */
  known?: number;
  y?: number;
}

export interface ParsedReceipt {
  store?: string;
  date?: string;
  /** HH:MM when printed (Money uses it, and it hints the meal type). */
  time?: string;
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

/** `clear`: how far the runner-up is behind (0 when two items fit equally well). */
export function matchItem(line: string, items: Item[]): { item: Item; score: number; clear: number } | null {
  let best: { item: Item; score: number } | null = null;
  let next = 0;
  for (const item of items) {
    if (item.archived) continue;
    const score = similarity(line, item);
    if (!best || score > best.score) {
      next = best?.score ?? 0;
      best = { item, score };
    } else if (score > next) next = score;
  }
  return best && best.score >= MATCH_THRESHOLD ? { ...best, clear: best.score - next } : null;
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

/** A unit for a new item from its receipt name: "Beras 5kg" -> pack, "Susu 1L" -> bottle. */
export function guessUnit(name: string): string {
  const n = name.toLowerCase();
  if (/\b(tin|can|sardin)\b/.test(n)) return 'can';
  if (/\b(eggs?|telur)\b/.test(n)) return 'pcs';
  if (/\d\s?(ml|l|ltr)\b/.test(n) || /\b(bottle|botol|shampoo|sauce|sos|kicap|oil|minyak|juice)\b/.test(n)) return 'bottle';
  if (/\d\s?(kg|g|gm)\b/.test(n) || /\b(pack|pek|bag|beras|rice|sugar|gula|flour|tepung)\b/.test(n) || /\bx\s?\d+\b|\b\d+\s?x\b/.test(n)) return 'pack';
  return 'pcs';
}

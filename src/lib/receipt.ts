// Receipt parsing results and matching receipt lines to inventory items.
import type { Category, Item } from './types';

export interface ReceiptLine {
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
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

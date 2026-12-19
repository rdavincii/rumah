import { formatPrice } from './price';

export { formatAmount, formatAxisPrice, formatPrice, formatPriceInput, formatSen } from './price';

/** RM float -> "RM 3.60". Thin alias of formatPrice (src/lib/price.ts). */
export function rm(n: number | undefined | null, opts: { compact?: boolean } = {}): string {
  const v = Number(n) || 0;
  // Deliberately abbreviated, for tight chart axes only.
  if (opts.compact && Math.abs(v) >= 1000) return `RM ${(v / 1000).toFixed(1)}k`;
  return formatPrice(v);
}

export function fmtQty(n: number): string {
  if (Number.isInteger(n)) return String(n);
  // One decimal is plenty for 1+ units; keep two for small amounts like 0.25.
  return Math.abs(n) >= 1 ? String(Math.round(n * 10) / 10) : String(Math.round(n * 100) / 100);
}

export function qtyUnit(n: number, unit: string): string {
  const u = unit || 'unit';
  return `${fmtQty(n)} ${u}`;
}

type PortionItem = { qty: number; unit: string; usesPerUnit?: number; portionName?: string };

/** Portions per unit, or 0 if the item isn't split into portions. */
export function portionsOf(item: { usesPerUnit?: number }): number {
  return item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 0;
}

export function plural(word: string, n: number): string {
  if (n === 1 || !word) return word;
  if (/(s|sh|ch|x)$/i.test(word)) return `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

/** "slices" -> "slice", "pumps" -> "pump", "sachets" -> "sachet". Leaves singular words alone. */
export function singular(word: string): string {
  const w = word.trim();
  if (/[^aeiou]ies$/i.test(w)) return `${w.slice(0, -3)}y`;
  if (/(ches|shes|xes|sses)$/i.test(w)) return w.slice(0, -2);
  if (/[^s]s$/i.test(w)) return w.slice(0, -1);
  return w;
}

export function portionWord(item: { portionName?: string }, n: number): string {
  return plural(singular(item.portionName ?? '') || 'portion', n);
}

/** A quantity in units, shown as whole units + portions when the item has portions: "1 loaf + 9 slices". */
export function amountLabel(item: Omit<PortionItem, 'qty'>, qty: number): string {
  const per = portionsOf(item);
  const unit = item.unit || 'unit';
  if (!per) return `${fmtQty(qty)} ${unit}`;
  const total = Math.max(0, Math.round(qty * per));
  const full = Math.floor(total / per);
  const rest = total - full * per;
  if (total === 0) return `0 ${portionWord(item, 0)}`;
  if (!rest) return `${full} ${unit}`;
  if (!full) return `${rest} ${portionWord(item, rest)}`;
  return `${full} ${unit} + ${rest} ${portionWord(item, rest)}`;
}

export function stockLabel(item: PortionItem): string {
  return amountLabel(item, item.qty);
}

/** A used/consumed amount in units, as portions when the item has them: "1 slice". */
export function usedLabel(item: Omit<PortionItem, 'qty'>, qty: number): string {
  const per = portionsOf(item);
  if (!per) return `${fmtQty(qty)} ${item.unit || 'unit'}`;
  const p = Math.round(qty * per);
  // Whole units read better as units ("1 loaf" rather than "14 slices") only when large.
  if (p >= per && p % per === 0) return `${p / per} ${item.unit}`;
  return `${p} ${portionWord(item, p)}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

// Pure helpers for the money entry sheet: turning a scanned receipt into expense fields,
// building a bill row, and sizing the big amount so it never pushes the buttons around.
import { classifyReceiptLine, type ParsedReceipt } from '@/lib/receipt';
import type { Bill, BillFrequency } from '@/lib/money';
import type { SpendScope } from '@/lib/food/types';

export interface ReceiptFill {
  /** Total in RM (0 when the receipt had no readable total). */
  amount: number;
  merchant: string;
  /** YYYY-MM-DD, only when printed and not in the future. */
  date?: string;
  /** HH:mm, only when the reader sent one. */
  time?: string;
  /** One of `categories` (best guess from the lines), if any line could be placed. */
  category?: string;
  /** Short item list, e.g. "Nasi lemak, Teh tarik +2 more". */
  note: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What a parsed receipt fills into one expense: the total, shop, date, likely category and the items as a note. */
export function receiptToFill(r: ParsedReceipt, categories: readonly string[], today: string): ReceiptFill {
  const items = (r.items ?? []).filter((l) => l && l.name);
  const linesTotal = items.reduce((s, l) => s + (Number(l.total) || (Number(l.qty) || 1) * (Number(l.unitPrice) || 0)), 0);
  const total = Number(r.total) > 0 ? Number(r.total) : linesTotal;

  // Category: the one with the most money on the receipt.
  const byCat = new Map<string, number>();
  for (const l of items) {
    const c = classifyReceiptLine(l.name, l.category).expenseCategory;
    byCat.set(c, (byCat.get(c) ?? 0) + (Number(l.total) || 0) + 0.0001);
  }
  const best = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const category = best ? categories.find((c) => c.toLowerCase() === best.toLowerCase()) : undefined;

  const date = r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.date <= today ? r.date : undefined;
  const rawTime = (r as ParsedReceipt & { time?: unknown }).time;
  const time = typeof rawTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime.trim()) ? rawTime.trim() : undefined;

  const names = items.map((l) => l.name.trim()).filter(Boolean);
  const note = names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2} more`;

  return { amount: total > 0 ? round2(total) : 0, merchant: (r.store ?? '').trim(), date, time, category, note };
}

export interface BillFields {
  id?: string;
  name: string;
  amountSen: number;
  category: string;
  merchant: string;
  paymentMethod: string;
  frequency: BillFrequency;
  nextDue: string;
  active: boolean;
  scope: SpendScope;
  memberId: string;
  notes: string;
}

/** The bills row the Money sheet saves (same fields the old bill form wrote). */
export function buildBillRow(f: BillFields, newIdFn: () => string, nowIso = new Date().toISOString()): Bill {
  const isNew = !f.id;
  return {
    id: f.id ?? newIdFn(),
    name: f.name.trim(),
    amountSen: f.amountSen,
    category: f.category.trim() || 'Bills & Utilities',
    merchant: f.merchant.trim(),
    paymentMethod: f.paymentMethod.trim(),
    frequency: f.frequency,
    nextDue: f.nextDue,
    dueDay: Number(f.nextDue.slice(8, 10)) || 1,
    active: f.active,
    scope: f.scope,
    memberId: f.memberId,
    notes: f.notes.trim(),
    ...(isNew ? { createdAt: nowIso } : {}),
  };
}

/** Font size (px) for the big amount so "RM 1,234.56" still fits between the side buttons. */
export function amountFontPx(text: string): number {
  const len = Math.max(4, text.length);
  return Math.max(20, Math.min(44, Math.floor(140 / ((len + 0.5) * 0.6))));
}

/** Eased count-up value for frame `t` (0..1). */
export function countUp(target: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return round2(target * (1 - Math.pow(1 - k, 3)));
}

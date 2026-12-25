// Turn reviewed drafts and edits into Rumah data ops (replaces Daywell's reducers).
// Pure: callers pass the result to commit() / commitWithUndo().
import { newId } from '@/lib/ops';
import type { Op } from '@/lib/types';
import type { Draft, FoodRef } from './model';
import type { Expense, FoodRow, InputSource, Meal, SpendScope } from './types';

export interface DraftMeta {
  memberId: string;
  /** Where spends from these drafts go. Default 'personal'. */
  scope?: SpendScope;
  source: InputSource;
  transcript?: string;
}

/** Strip undefined so rows stay small; `clear` keys become '' (clears the cell on upsert). */
function clean<T extends Record<string, unknown>>(row: T, clear: string[] = []): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined || v === null) {
      if (clear.includes(k)) out[k] = '';
      continue;
    }
    out[k] = v;
  }
  return out as T;
}

/** Ops that save reviewed drafts: an expense when it has a price, a meal when it was eaten. */
export function draftsToOps(drafts: Draft[], meta: DraftMeta): Op[] {
  const ops: Op[] = [];
  for (const d of drafts) {
    let expenseId: string | undefined;
    if (d.expense && Number.isSafeInteger(d.expense.amountSen) && d.expense.amountSen > 0) {
      expenseId = newId();
      const e: Expense = {
        id: expenseId,
        memberId: meta.memberId,
        scope: meta.scope ?? 'personal',
        ts: d.ts,
        item: d.item.trim() || 'Expense',
        merchant: d.expense.merchant?.trim() || undefined,
        category: d.expense.category,
        amountSen: d.expense.amountSen,
        currency: 'MYR',
        source: meta.source,
        transcript: meta.transcript,
      };
      ops.push({ t: 'upsert', table: 'expenses', row: clean({ ...e }) });
    }
    if (d.meal && d.meal.eaten) {
      const m: Meal = {
        id: d.mealId ?? newId(),
        memberId: meta.memberId,
        ts: d.ts,
        mealType: d.meal.mealType,
        foodName: d.meal.foodName.trim() || d.item,
        servingLabel: d.meal.servingLabel,
        quantity: d.meal.quantity,
        unit: d.meal.unit,
        portion: d.meal.portion,
        kcal: d.meal.kcal ?? undefined,
        proteinG: d.meal.proteinG ?? undefined,
        carbsG: d.meal.carbsG ?? undefined,
        fatG: d.meal.fatG ?? undefined,
        nutritionSource: d.meal.nutritionSource,
        confidence: d.meal.confidence,
        note: d.meal.note,
        components: d.meal.components?.length ? d.meal.components : undefined,
        expenseId,
        source: meta.source,
        transcript: meta.transcript,
      };
      ops.push({ t: 'upsert', table: 'meals', row: clean({ ...m }) });
    }
  }
  return ops;
}

/** Patch a meal. null nutrition values clear the cell (unknown). */
export function updateMealOps(id: string, patch: Partial<Record<keyof Meal, unknown>>): Op[] {
  return [{ t: 'upsert', table: 'meals', row: clean({ ...patch, id }, ['kcal', 'proteinG', 'carbsG', 'fatG', 'note', 'unit', 'expenseId', 'photoUrl', 'priceSen']) }];
}

type PricedMeal = Pick<Meal, 'id' | 'expenseId' | 'priceSen'>;

/** A meal logged off a receipt (so it has a price but usually no photo of its own). */
export function cameFromReceipt(m: Pick<Meal, 'source' | 'expenseId'>): boolean {
  return m.source === 'receipt' || !!m.expenseId;
}
type LinkedSpend = Pick<Expense, 'id' | 'amountSen' | 'lines' | 'receiptId'> & { paymentMethod?: string };

const validSen = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/**
 * What a meal cost, in sen: its own price when it came off a receipt (meal.priceSen), else the
 * whole linked spend. null when it has no price. priceSen only counts while the meal is still
 * linked to a spend (unlinking it, e.g. deleting the receipt, leaves a stale priceSen behind).
 */
export function mealPrice(meal: Pick<Meal, 'expenseId' | 'priceSen'>, expense: Pick<Expense, 'id' | 'amountSen'> | undefined): number | null {
  if (!meal.expenseId) return null;
  if (validSen(meal.priceSen)) return meal.priceSen;
  if (expense && meal.expenseId === expense.id && validSen(expense.amountSen)) return expense.amountSen;
  return null;
}

/** Price of each priced meal by id, looked up from a list of spends (for lists and day totals). */
export function mealPrices(meals: Pick<Meal, 'id' | 'expenseId' | 'priceSen'>[], expenses: Pick<Expense, 'id' | 'amountSen'>[]): Map<string, number> {
  const byId = new Map(expenses.map((e) => [e.id, e]));
  const out = new Map<string, number>();
  for (const m of meals) {
    const p = mealPrice(m, m.expenseId ? byId.get(m.expenseId) : undefined);
    if (p != null) out.set(m.id, p);
  }
  return out;
}

/** Index of the receipt line logged as this meal, or -1. */
function lineIndex(meal: PricedMeal, expense: LinkedSpend | undefined): number {
  return expense?.lines?.length ? expense.lines.findIndex((l) => l.mealId === meal.id) : -1;
}

/**
 * True when the meal is part of a bigger spend (a receipt): it has its own price (priceSen) or a
 * line of the spend's lines. Its edits must keep the line and the spend total in step
 * (mealLinePriceOps, deleteReceiptLineMealOps) instead of overwriting the whole spend (mealPriceOps).
 */
export function isReceiptLineMeal(meal: PricedMeal, expense: LinkedSpend | undefined): expense is LinkedSpend {
  if (!expense || meal.expenseId !== expense.id) return false;
  return validSen(meal.priceSen) || lineIndex(meal, expense) >= 0;
}

/**
 * Change or clear the price of a meal that is one line of a receipt spend.
 * The difference goes onto the meal's line and the spend's total, so the lines still add up.
 * Clearing the price takes the meal off the receipt (its line goes, the total drops); when nothing
 * would be left of the spend it is deleted. Payment method changes go onto the spend.
 */
export function mealLinePriceOps(
  meal: PricedMeal,
  amountSen: number | null,
  expense: LinkedSpend,
  opts: { paymentMethod?: string } = {},
): Op[] {
  const lines = expense.lines ?? [];
  const idx = lineIndex(meal, expense);
  const current = mealPrice(meal, expense) ?? 0;
  const has = amountSen != null && Number.isSafeInteger(amountSen) && amountSen > 0;
  const payChanged = opts.paymentMethod !== undefined && (opts.paymentMethod || '') !== (expense.paymentMethod || '');
  const pay: Record<string, string> = payChanged ? { paymentMethod: opts.paymentMethod || '' } : {};
  if (!has) return removeMealLine(meal, expense, { unlink: true, pay });
  const diff = amountSen - current;
  if (diff === 0 && !payChanged) return [];
  if (diff === 0) return [{ t: 'upsert', table: 'expenses', row: { id: expense.id, ...pay } }];
  const next = idx >= 0 ? lines.map((l, i) => (i === idx ? { ...l, totalSen: Math.max(0, l.totalSen + diff) } : l)) : lines;
  const ops: Op[] = [{
    t: 'upsert',
    table: 'expenses',
    row: { id: expense.id, amountSen: Math.max(0, expense.amountSen + diff), ...(lines.length ? { lines: next } : {}), ...pay },
  }];
  // A meal without its own price stands for the whole spend, so the new total is its price already.
  if (validSen(meal.priceSen)) ops.push({ t: 'upsert', table: 'meals', row: { id: meal.id, priceSen: amountSen } });
  return ops;
}

/** Take a meal's line off its receipt spend (and the line's amount off the total). */
function removeMealLine(meal: PricedMeal, expense: LinkedSpend, o: { unlink: boolean; pay?: Record<string, string> }): Op[] {
  const lines = expense.lines ?? [];
  const idx = lineIndex(meal, expense);
  const cut = idx >= 0 ? lines[idx]!.totalSen : (mealPrice(meal, expense) ?? 0);
  const rest = idx >= 0 ? lines.filter((_, i) => i !== idx) : lines;
  const amount = expense.amountSen - cut;
  // Nothing left, or only tax / rounding lines left: the spend has no purpose any more.
  const empty = amount <= 0 || (lines.length > 0 && !rest.some((l) => l.kind !== 'other' && l.totalSen > 0));
  const ops: Op[] = [
    empty
      ? { t: 'delete', table: 'expenses', id: expense.id }
      : { t: 'upsert', table: 'expenses', row: { id: expense.id, amountSen: amount, ...(lines.length ? { lines: rest } : {}), ...(o.pay ?? {}) } },
  ];
  // The receipt row follows its spend, so it never points at a spend that is gone or an old total.
  if (expense.receiptId && lines.length) {
    ops.push(
      empty
        ? { t: 'delete', table: 'receipts', id: expense.receiptId }
        : { t: 'upsert', table: 'receipts', row: { id: expense.receiptId, total: Math.round(amount) / 100, itemCount: rest.length } },
    );
  }
  if (o.unlink) ops.push({ t: 'upsert', table: 'meals', row: { id: meal.id, expenseId: '', priceSen: '' } });
  return ops;
}

/**
 * Delete a meal that is one line of a receipt spend: its line comes off the receipt and the
 * spend's total drops by the line's amount (the spend goes when nothing is left of it).
 */
export function deleteReceiptLineMealOps(meal: PricedMeal, expense: LinkedSpend): Op[] {
  return [{ t: 'delete', table: 'meals', id: meal.id }, ...removeMealLine(meal, expense, { unlink: false })];
}

/**
 * Set, change or clear the price of a logged meal. Creates a linked spend when there is none,
 * updates it when there is, and deletes it (unlinking the meal) when the price is cleared.
 */
export function mealPriceOps(
  meal: Pick<Meal, 'id' | 'ts' | 'foodName' | 'memberId' | 'expenseId'>,
  amountSen: number | null,
  existing: Pick<Expense, 'id' | 'amountSen'> & { paymentMethod?: string } | undefined,
  opts: { scope?: SpendScope; merchant?: string; paymentMethod?: string } = {},
): Op[] {
  const has = amountSen != null && Number.isSafeInteger(amountSen) && amountSen > 0;
  if (existing) {
    if (!has) return [{ t: 'delete', table: 'expenses', id: existing.id }, { t: 'upsert', table: 'meals', row: { id: meal.id, expenseId: '' } }];
    const payChanged = opts.paymentMethod !== undefined && (opts.paymentMethod || '') !== (existing.paymentMethod || '');
    if (existing.amountSen === amountSen && opts.merchant === undefined && !payChanged) return [];
    return [{
      t: 'upsert',
      table: 'expenses',
      row: clean({
        id: existing.id,
        amountSen,
        merchant: opts.merchant?.trim() || undefined,
        ...(payChanged ? { paymentMethod: opts.paymentMethod || '' } : {}),
      }),
    }];
  }
  if (!has) return [];
  const e: Expense = {
    id: newId(),
    memberId: meal.memberId,
    scope: opts.scope ?? 'personal',
    ts: meal.ts,
    item: meal.foodName || 'Meal',
    merchant: opts.merchant?.trim() || undefined,
    paymentMethod: opts.paymentMethod || undefined,
    category: 'Food & Drinks',
    amountSen: amountSen!,
    currency: 'MYR',
    source: 'manual',
  };
  return [
    { t: 'upsert', table: 'expenses', row: clean({ ...e }) },
    { t: 'upsert', table: 'meals', row: { id: meal.id, expenseId: e.id } },
  ];
}

/** Delete a meal, and its linked spend too when asked. */
export function deleteMealOps(meal: Pick<Meal, 'id' | 'expenseId'>, alsoExpense = false): Op[] {
  const ops: Op[] = [{ t: 'delete', table: 'meals', id: meal.id }];
  if (alsoExpense && meal.expenseId) ops.push({ t: 'delete', table: 'expenses', id: meal.expenseId });
  return ops;
}

/** Delete a spend; linked meals are deleted too when asked, otherwise just unlinked. */
export function deleteExpenseOps(expenseId: string, meals: Pick<Meal, 'id' | 'expenseId'>[], alsoMeals = false): Op[] {
  const ops: Op[] = [{ t: 'delete', table: 'expenses', id: expenseId }];
  for (const m of meals) {
    if (m.expenseId !== expenseId) continue;
    ops.push(alsoMeals ? { t: 'delete', table: 'meals', id: m.id } : { t: 'upsert', table: 'meals', row: { id: m.id, expenseId: '' } });
  }
  return ops;
}

/** Log a meal again now (copy without its spend link). */
export function duplicateMealOps(meal: Meal, now: number): Op[] {
  const { expenseId: _e, eventId: _ev, photoUrl: _p, ...rest } = meal;
  void _e;
  void _ev;
  void _p;
  // The copy is not tied to the stock the original took: without this, removing a food from the
  // copy would hand back stock that the original meal still counts as eaten.
  const components = rest.components?.map(({ eventId: _c, ...c }) => {
    void _c;
    return c;
  });
  return [{ t: 'upsert', table: 'meals', row: clean({ ...rest, ...(components ? { components } : {}), id: newId(), ts: now }) }];
}

/** Save a food (My food or recipe) for a member. Re-uses the row id when the key already exists. */
export function saveFoodOps(food: FoodRef, memberId: string, existing: FoodRow[]): Op[] {
  const prev = existing.find((f) => f.key === food.key && (f.memberId ?? '') === memberId);
  const row: FoodRow = { ...food, id: prev?.id ?? newId(), memberId: memberId || undefined };
  return [{ t: 'upsert', table: 'foods', row: clean({ ...row }) }];
}

/** CSV of spends and meals (amounts in RM). */
export function toCSV(expenses: Pick<Expense, 'ts' | 'item' | 'category' | 'amountSen' | 'merchant' | 'scope'>[], meals: Meal[] = []): string {
  const esc = (v: string | number | undefined) => {
    const s = v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = ['type,iso_time,item,category_or_meal,merchant,scope,amount_rm,kcal,protein_g,carbs_g,fat_g,linked'];
  for (const e of expenses) {
    rows.push(
      ['expense', new Date(e.ts).toISOString(), e.item, e.category, e.merchant ?? '', e.scope ?? '', (e.amountSen / 100).toFixed(2), '', '', '', '', '']
        .map(esc)
        .join(','),
    );
  }
  for (const m of meals) {
    rows.push(
      ['meal', new Date(m.ts).toISOString(), m.foodName, m.mealType, '', '', '', m.kcal ?? '', m.proteinG ?? '', m.carbsG ?? '', m.fatG ?? '', m.expenseId ? 'yes' : '']
        .map(esc)
        .join(','),
    );
  }
  return rows.join('\n');
}

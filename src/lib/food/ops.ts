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
  return [{ t: 'upsert', table: 'meals', row: clean({ ...patch, id }, ['kcal', 'proteinG', 'carbsG', 'fatG', 'note', 'unit', 'expenseId', 'photoUrl']) }];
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
  return [{ t: 'upsert', table: 'meals', row: clean({ ...rest, id: newId(), ts: now }) }];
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

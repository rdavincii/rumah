// What was done with the same lines and the same shop before, read back from the receipts already saved:
// which group a line went in, whether it is kept in stock, its calories, and how that shop is usually paid.
import type { Expense, ExpenseLine, Meal, SpendScope } from './food/types';
import { normaliseReceiptName, normaliseStore } from './receiptLines';
import { defaultReceiptCategory } from './receiptSave';
import type { Receipt } from './types';

export interface LineMemory {
  kind: ExpenseLine['kind'];
  /** The stock item it went to. */
  itemId?: string;
  /** Bought as something to keep, but left out of the inventory. */
  notStocked: boolean;
  /** The meal it was logged as, to use the same numbers again. */
  meal?: Meal;
  /** Eaten or drunk, but not logged as a meal. */
  notLogged: boolean;
}

export interface StoreMemory {
  /** The shop as the person calls it. */
  name: string;
  paymentMethod?: string;
  scope: SpendScope;
  /** Only when they picked another category than the usual one. */
  category?: string;
}

export interface ReceiptMemory {
  line(raw: string | undefined, name: string): LineMemory | undefined;
  store(read: string | undefined): StoreMemory | undefined;
}

type History = { expenses: readonly Expense[]; meals: readonly Meal[]; receipts: readonly Receipt[] };

export function receiptMemory(t: History, memberId: string): ReceiptMemory {
  const saved = t.expenses.filter((e) => Array.isArray(e.lines) && e.lines.length && (e.source === 'receipt' || e.receiptId)).sort((a, b) => b.ts - a.ts);
  const lines = new Map<string, ExpenseLine>();
  for (const e of saved)
    for (const l of e.lines!)
      for (const n of [l.raw, l.name]) {
        const key = normaliseReceiptName(n);
        if (key && !lines.has(key)) lines.set(key, l);
      }
  return {
    line(raw, name) {
      const l = lines.get(normaliseReceiptName(raw)) ?? lines.get(normaliseReceiptName(name));
      if (!l) return undefined;
      const meal = l.mealId ? t.meals.find((m) => m.id === l.mealId) : undefined;
      return { kind: l.kind, ...(l.itemId ? { itemId: l.itemId } : {}), notStocked: l.kind === 'grocery' && !l.itemId, notLogged: l.kind === 'meal' && !l.mealId, ...(meal ? { meal } : {}) };
    },
    store(read) {
      const want = normaliseStore(read);
      if (!want) return undefined;
      const hit = saved.find((e) => {
        if (e.memberId && memberId && e.memberId !== memberId) return false;
        if (normaliseStore(e.merchant) === want) return true;
        const r = e.receiptId ? t.receipts.find((x) => x.id === e.receiptId) : undefined;
        return !!r?.storeRead && normaliseStore(r.storeRead) === want;
      });
      if (!hit?.merchant) return undefined;
      const usual = defaultReceiptCategory(hit.lines!);
      return { name: hit.merchant, scope: hit.scope, ...(hit.paymentMethod ? { paymentMethod: hit.paymentMethod } : {}), ...(hit.category !== usual ? { category: hit.category } : {}) };
    },
  };
}

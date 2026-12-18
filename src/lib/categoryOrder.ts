// Per-device order for the fixed category lists (inventory + money).
// These lists are constants in code (not synced rows), so their order lives in
// localStorage via useListOrder — see lib/order.ts for the persistence notes.
import { useMemo } from 'react';
import { CATEGORIES, type CategoryInfo } from './categories';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from './food/types';
import { applyOrder, useListOrder } from './order';

export function useInventoryCategories(): { list: CategoryInfo[]; save: (ids: string[]) => void; reset: () => void } {
  const { order, save, reset } = useListOrder('inventoryCategories');
  const list = useMemo(() => applyOrder(CATEGORIES, order, (c) => c.id), [order]);
  return { list, save, reset };
}

export function useExpenseCategories(): { list: ExpenseCategory[]; save: (ids: string[]) => void; reset: () => void } {
  const { order, save, reset } = useListOrder('moneyCategories');
  const list = useMemo(() => applyOrder([...EXPENSE_CATEGORIES], order, (c) => c), [order]);
  return { list, save, reset };
}

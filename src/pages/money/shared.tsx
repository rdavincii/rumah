// Icons and colours for spend categories (expense categories + inventory categories for groceries).
import { useCallback, useMemo } from 'react';
import {
  BookOpen,
  Bus,
  Clapperboard,
  HeartPulse,
  Home,
  Lightbulb,
  Package,
  Plane,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  UtensilsCrossed,
  type LucideIcon,
} from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { categoryInfo } from '@/lib/categories';
import { DEFAULT_TZ, dayKey } from '@/lib/food/time';
import type { Expense } from '@/lib/food/types';
import type { Purchase } from '@/lib/types';
import { budgetAlertText, entryToSpend, spendEntries, type Entry, type ScopedSpend } from './model';

export const TZ = DEFAULT_TZ;

const EXPENSE_ICON: Record<string, LucideIcon> = {
  'Food & Drinks': UtensilsCrossed,
  Groceries: ShoppingBasket,
  Transport: Bus,
  Shopping: ShoppingBag,
  Housing: Home,
  'Bills & Utilities': Lightbulb,
  Healthcare: HeartPulse,
  Entertainment: Clapperboard,
  Subscriptions: Repeat,
  Education: BookOpen,
  'Personal Care': Sparkles,
  Travel: Plane,
  Other: Package,
};

/** Icon for an entry's breakdown key ('inv:<cat>' for groceries). */
export function catIcon(catKey: string): LucideIcon {
  return catKey.startsWith('inv:') ? categoryInfo(catKey.slice(4)).icon : (EXPENSE_ICON[catKey] ?? Package);
}

/** Every spend in the household: grocery purchases + all logged expenses (a receipt spend once). */
export function useAllEntries(): Entry[] {
  const { tables } = useApp();
  return useMemoEntries(tables.purchases, tables.expenses);
}

function useMemoEntries(purchases: Purchase[], expenses: Expense[]): Entry[] {
  return useMemo(() => spendEntries(purchases, expenses, TZ), [purchases, expenses]);
}

/** Returns a checker: given a change to one spend, the budget toast text (or null). */
export function useBudgetCheck(): (change: { removeId?: string; add?: ScopedSpend }) => string | null {
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? '';
  return useCallback(
    (change) => {
      if (!tables.budgets.length) return null;
      const spends: ScopedSpend[] = spendEntries(tables.purchases, tables.expenses, TZ).map(entryToSpend);
      return budgetAlertText(tables.budgets, spends, change, memberId, dayKey(Date.now(), TZ), TZ);
    },
    [tables.budgets, tables.purchases, tables.expenses, memberId],
  );
}

/** Join a base toast message with an optional budget alert. */
export const withAlert = (msg: string, alert: string | null) => (alert ? `${msg}. ${alert}` : msg);

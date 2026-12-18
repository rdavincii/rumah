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
import { budgetAlertText, entryToSpend, fromExpense, fromPurchase, type Entry, type ScopedSpend } from './model';

export const TZ = DEFAULT_TZ;

const EXPENSE_STYLE: Record<string, { icon: LucideIcon; color: string }> = {
  'Food & Drinks': { icon: UtensilsCrossed, color: '#f97316' },
  Groceries: { icon: ShoppingBasket, color: '#16a34a' },
  Transport: { icon: Bus, color: '#2563eb' },
  Shopping: { icon: ShoppingBag, color: '#db2777' },
  Housing: { icon: Home, color: '#7c3aed' },
  'Bills & Utilities': { icon: Lightbulb, color: '#ca8a04' },
  Healthcare: { icon: HeartPulse, color: '#dc2626' },
  Entertainment: { icon: Clapperboard, color: '#9333ea' },
  Subscriptions: { icon: Repeat, color: '#0891b2' },
  Education: { icon: BookOpen, color: '#4f46e5' },
  'Personal Care': { icon: Sparkles, color: '#c026d3' },
  Travel: { icon: Plane, color: '#0d9488' },
  Other: { icon: Package, color: '#6b7280' },
};

/** Icon + colour for an entry's breakdown key ('inv:<cat>' for groceries). */
export function catStyle(catKey: string): { icon: LucideIcon; color: string } {
  if (catKey.startsWith('inv:')) {
    const info = categoryInfo(catKey.slice(4));
    return { icon: info.icon, color: info.color };
  }
  return EXPENSE_STYLE[catKey] ?? { icon: Package, color: '#6b7280' };
}

/** Every spend in the household: grocery purchases + all logged expenses. */
export function useAllEntries(): Entry[] {
  const { tables } = useApp();
  return useMemoEntries(tables.purchases, tables.expenses);
}

function useMemoEntries(purchases: Purchase[], expenses: Expense[]): Entry[] {
  return useMemo(() => {
    const out: Entry[] = [];
    for (const p of purchases) {
      const e = fromPurchase(p, TZ);
      if (e) out.push(e);
    }
    for (const x of expenses) out.push(fromExpense(x, TZ));
    return out;
  }, [purchases, expenses]);
}

/** Returns a checker: given a change to one spend, the budget toast text (or null). */
export function useBudgetCheck(): (change: { removeId?: string; add?: ScopedSpend }) => string | null {
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? '';
  return useCallback(
    (change) => {
      if (!tables.budgets.length) return null;
      const spends: ScopedSpend[] = [];
      for (const p of tables.purchases) {
        const e = fromPurchase(p, TZ);
        if (e) spends.push(entryToSpend(e));
      }
      for (const x of tables.expenses) spends.push(entryToSpend(fromExpense(x, TZ)));
      return budgetAlertText(tables.budgets, spends, change, memberId, dayKey(Date.now(), TZ), TZ);
    },
    [tables.budgets, tables.purchases, tables.expenses, memberId],
  );
}

/** Join a base toast message with an optional budget alert. */
export const withAlert = (msg: string, alert: string | null) => (alert ? `${msg} · ${alert}` : msg);

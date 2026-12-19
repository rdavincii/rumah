// The member's saved money lists (custom categories, payment methods, accounts). Stored as JSON
// on their FoodProfiles row (id = member id), which already syncs with the Sheet.
import { useCallback, useMemo } from 'react';
import { commit, useApp } from '@/app/state';
import { extraPayments, normalizePrefs, uniqueNames, type MoneyPrefs } from '@/lib/moneyForm';

export function useMoneyPrefs(memberId: string): [MoneyPrefs, (next: MoneyPrefs) => void] {
  const { tables } = useApp();
  const raw = tables.foodProfiles.find((p) => p.id === memberId)?.moneyPrefs;
  const prefs = useMemo(() => normalizePrefs(raw), [raw]);
  const save = useCallback(
    (next: MoneyPrefs) => {
      if (!memberId) return;
      commit([{ t: 'upsert', table: 'foodProfiles', row: { id: memberId, moneyPrefs: normalizePrefs(next) } }]);
    },
    [memberId],
  );
  return [prefs, save];
}

/** Saved + recently used custom payment chips (beyond Cash / QR / Card / Bank), keeping `current` and the default. */
export function usePaymentExtras(prefs: MoneyPrefs, current: string): string[] {
  const { tables } = useApp();
  return useMemo(() => {
    const recent = [...tables.expenses]
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .map((e) => e.paymentMethod)
      .concat((tables.incomes ?? []).map((i) => i.paymentMethod))
      .concat((tables.bills ?? []).map((b) => b.paymentMethod));
    const extras = extraPayments(prefs, uniqueNames(recent).slice(0, 6), current);
    const def = prefs.defaultPayment?.trim();
    return def ? extraPayments({ ...prefs, payments: [...(prefs.payments ?? []), def] }, extras, current) : extras;
  }, [tables.expenses, tables.incomes, tables.bills, prefs, current]);
}

/** Accounts used before on expenses, purchases and income (newest first). */
export function useUsedAccounts(): string[] {
  const { tables } = useApp();
  return useMemo(() => {
    const rows: { ts: number; a?: string }[] = [
      ...tables.expenses.map((e) => ({ ts: Number(e.ts) || 0, a: e.account })),
      ...(tables.incomes ?? []).map((i) => ({ ts: Number(i.ts) || 0, a: i.account })),
      ...tables.purchases.map((p) => ({ ts: Date.parse(p.date) || 0, a: p.account })),
    ];
    return rows.filter((r) => r.a).sort((x, y) => y.ts - x.ts).map((r) => r.a!);
  }, [tables.expenses, tables.incomes, tables.purchases]);
}

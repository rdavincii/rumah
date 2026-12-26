// What reading and checking a statement needs to know about this household: shops, categories, accounts,
// what was learned from earlier statements and what is already in Money.
import { useCallback, useMemo } from 'react';
import { remoteConfig, useApp } from '@/app/state';
import { useKnownStores } from '@/components/BuySheet';
import { api } from '@/lib/api';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { formatDate, isoDate } from '@/lib/dates';
import { rmToSen } from '@/lib/food/money';
import { INCOME_SOURCES } from '@/lib/money';
import { accountOptions, catOptions } from '@/lib/moneyForm';
import { isStatement, knownFrom, statementMemory, statementsOf, type Known, type Statement } from '@/lib/statement';
import type { ReadContext } from '@/lib/statementRead';
import { inView, receiptsWithSpend, spendEntries } from '@/pages/money/model';
import { useMoneyPrefs, useUsedAccounts } from '@/pages/money/prefs';
import { TZ } from '@/pages/money/shared';

/** "1 to 31 Dec 2026", "28 Nov to 27 Dec 2026", "5 Dec 2026". */
export function periodLabel(from: string, to: string): string {
  if (!from || !to) return '';
  if (from === to) return formatDate(to, true);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} to ${formatDate(to, true)}`;
  return `${formatDate(from, from.slice(0, 4) !== to.slice(0, 4))} to ${formatDate(to, true)}`;
}

export const statementName = (s: Pick<Statement, 'bank'>) => s.bank || 'Statement';

/** The member's own name for the bank account ("Maybank savings"), or the bank's name when it is new. */
export function accountFor(bank: string, accounts: readonly string[]): string {
  if (!bank) return '';
  const key = (s: string) => s.toLowerCase().replace(/touch.{0,3}n.{0,2}go|\btng\b/g, 'tng').replace(/\b(bank|berhad|islamic|account|savings|wallet|ewallet)\b/g, '').replace(/[^a-z0-9]/g, '');
  const want = key(bank);
  return accounts.find((a) => want.length >= 2 && key(a).includes(want)) ?? bank;
}

export function useStatements(memberId: string): Statement[] {
  const { tables } = useApp();
  return useMemo(() => statementsOf(tables, memberId), [tables, memberId]);
}

export function useStatementTools(memberId: string) {
  const { tables } = useApp();
  const [prefs] = useMoneyPrefs(memberId);
  const ordered = useExpenseCategories().list;
  const usedAccounts = useUsedAccounts();
  const stores = useKnownStores();
  const categories = useMemo(() => catOptions(ordered, prefs, 'expense').map((c) => c.name), [ordered, prefs]);
  const incomeTypes = useMemo(() => catOptions(INCOME_SOURCES, prefs, 'income').map((c) => c.name), [prefs]);
  const accounts = useMemo(() => accountOptions(prefs, usedAccounts), [prefs, usedAccounts]);

  /** What is in Money already, without what this statement itself added. */
  const known = useCallback(
    (statementId?: string): Known[] => {
      const other = <T extends { statementId?: string }>(r: T) => !statementId || r.statementId !== statementId;
      const expenses = tables.expenses.filter(other);
      const covered = receiptsWithSpend(tables.expenses);
      return [
        ...knownFrom(
          spendEntries(tables.purchases, expenses, TZ).filter((e) => inView(e, 'both', memberId)),
          (tables.incomes ?? []).filter((i) => other(i) && inView(i, 'both', memberId)),
          TZ,
        ),
        // A groceries receipt is in Money item by item, and on the statement as one amount.
        ...tables.receipts
          .filter((r) => !isStatement(r) && !covered.has(r.id) && Number(r.total) > 0)
          .map((r): Known => ({ id: r.id, kind: 'expense', sen: rmToSen(Number(r.total)), day: r.date, name: r.store || 'Receipt', ...(r.store ? { shop: r.store } : {}) })),
      ];
    },
    [tables, memberId],
  );

  const context = useCallback(
    (signal: AbortSignal, onStep: (text: string) => void): ReadContext => {
      const cfg = remoteConfig();
      return {
        ask: cfg ? (req) => api.ai(cfg, req, { signal }) : null,
        today: isoDate(),
        memory: statementMemory(tables, memberId),
        stores,
        categories,
        incomeTypes,
        onStep,
      };
    },
    [tables, memberId, stores, categories, incomeTypes],
  );

  return { categories, incomeTypes, accounts, stores, known, context };
}

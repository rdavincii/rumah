import { describe, expect, it } from 'vitest';
import { buildStatementDrafts, parseSignedAmount, parseStatementCsv, statementSaveOps } from '@/lib/statement';
import type { Expense } from '@/lib/food/types';
import type { Income } from '@/lib/money';

describe('bank statement parser and deduplicator', () => {
  it('parses trailing and leading +/- signs and DR/CR accurately', () => {
    expect(parseSignedAmount('130.45-')).toEqual({ amountSen: 13045, kind: 'expense' });
    expect(parseSignedAmount('-130.45')).toEqual({ amountSen: 13045, kind: 'expense' });
    expect(parseSignedAmount('RM 45.90 DR')).toEqual({ amountSen: 4590, kind: 'expense' });
    expect(parseSignedAmount('20.00+')).toEqual({ amountSen: 2000, kind: 'income' });
    expect(parseSignedAmount('+1,250.00')).toEqual({ amountSen: 125000, kind: 'income' });
    expect(parseSignedAmount('88.00 CR')).toEqual({ amountSen: 8800, kind: 'income' });
  });

  it('flags already-logged expenses and incomes and unticks them by default', () => {
    const existingExpenses: Expense[] = [
      {
        id: 'exp-1',
        ts: Date.parse('2026-12-20T12:00:00+08:00'),
        item: "Lotus's Kepong",
        category: 'Groceries',
        amountSen: 13045,
        currency: 'MYR',
        scope: 'household',
        memberId: 'm1',
        source: 'receipt',
      },
    ];
    const existingIncomes: Income[] = [
      {
        id: 'inc-1',
        ts: Date.parse('2026-12-20T14:00:00+08:00'),
        source: 'DuitNow Transfer',
        amountSen: 2000,
        scope: 'personal',
      },
    ];

    const drafts = buildStatementDrafts(
      [
        { date: '2026-12-20', description: "Lotus's Kepong", rawAmount: '130.45-', amount: 130.45, kind: 'expense' },
        { date: '2026-12-20', description: 'DuitNow Transfer', rawAmount: '20.00+', amount: 20, kind: 'income' },
        { date: '2026-12-21', description: 'ZUS Coffee', rawAmount: '11.90-', amount: 11.9, kind: 'expense' },
      ],
      existingExpenses,
      existingIncomes,
      'Maybank',
      '2026-12-21',
      'Asia/Kuala_Lumpur',
    );

    expect(drafts).toHaveLength(3);
    expect(drafts[0]!.duplicateOf?.id).toBe('exp-1');
    expect(drafts[0]!.selected).toBe(false);
    expect(drafts[1]!.duplicateOf?.id).toBe('inc-1');
    expect(drafts[1]!.selected).toBe(false);
    expect(drafts[2]!.duplicateOf).toBeUndefined();
    expect(drafts[2]!.selected).toBe(true);
    expect(drafts[2]!.category).toBe('Food & Drinks');

    const saved = statementSaveOps(drafts, { memberId: 'm1', scope: 'personal' });
    expect(saved.expenseCount).toBe(1);
    expect(saved.totalExpenseSen).toBe(1190);
    expect(saved.incomeCount).toBe(0);
  });

  it('parses CSV statement lines with trailing +/- signs', () => {
    const csv = [
      '20/12/2026, LOTUS KEPONG, 130.45-',
      '20/12/2026, DUITNOW TRANSFER, 20.00+',
    ].join('\n');
    const parsed = parseStatementCsv(csv);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ date: '2026-12-20', kind: 'expense', amount: 130.45 });
    expect(parsed[1]).toMatchObject({ date: '2026-12-20', kind: 'income', amount: 20 });
  });
});

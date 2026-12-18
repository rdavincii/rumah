import { describe, expect, it } from 'vitest';
import { formatRM } from '@/lib/food/money';
import { zonedToEpoch } from '@/lib/food/time';
import type { Budget } from '@/lib/food/types';
import { billAfterPayment, filterTx, groupByDay, weekSummary, type Bill, type TxRow } from '@/lib/money';
import {
  budgetAlertText,
  dayHeading,
  fromExpense,
  fromPurchase,
  inView,
  markBillPaidOps,
  moneyCSV,
  receiptSyncOps,
  rmTextToSen,
  shiftMonth,
  sortBills,
  spendsForBudget,
  totalsBy,
  type ScopedSpend,
  weekDaily,
} from '@/pages/money/model';

const TZ = 'Asia/Kuala_Lumpur';

const tx = (over: Partial<TxRow>): TxRow => ({
  id: Math.random().toString(36).slice(2),
  kind: 'expense',
  ts: 0,
  day: '2026-12-18',
  sen: 100,
  item: 'Item',
  category: 'Other',
  scope: 'personal',
  ...over,
});

describe('money.ts transactions', () => {
  const rows = [
    tx({ item: 'Nasi lemak', store: 'Mamak', category: 'Food & Drinks', paymentMethod: 'Cash', sen: 850, day: '2026-12-18', ts: 2, location: 'Bangsar' }),
    tx({ item: 'Petrol', store: 'Petronas', category: 'Transport', paymentMethod: 'TNG eWallet', sen: 5000, day: '2026-12-17', ts: 1, account: 'Maybank' }),
    tx({ item: 'Milk', store: 'AEON', category: 'Fresh', paymentMethod: 'Debit card', sen: 1290, day: '2026-12-18', ts: 3 }),
  ];
  it('filterTx searches across item, shop, category and payment', () => {
    expect(filterTx(rows, { query: 'aeon' }).map((r) => r.item)).toEqual(['Milk']);
    expect(filterTx(rows, { query: 'tng' }).map((r) => r.item)).toEqual(['Petrol']);
    expect(filterTx(rows, { query: 'maybank' }).map((r) => r.item)).toEqual(['Petrol']);
    expect(filterTx(rows, { query: 'bangsar' }).map((r) => r.item)).toEqual(['Nasi lemak']);
    expect(filterTx(rows, { categories: ['food & drinks', 'Transport'] })).toHaveLength(2);
    expect(filterTx(rows, { minSen: 1000, maxSen: 2000 }).map((r) => r.item)).toEqual(['Milk']);
  });
  it('groupByDay sorts days newest first with totals', () => {
    const g = groupByDay(rows);
    expect(g.map((d) => d.day)).toEqual(['2026-12-18', '2026-12-17']);
    expect(g[0]?.totalSen).toBe(2140);
    expect(g[0]?.rows.map((r) => r.item)).toEqual(['Milk', 'Nasi lemak']);
  });
  it('weekSummary compares to the same days of last week', () => {
    // 2026-12-18 is a Friday; week starts Mon 14th.
    const w = weekSummary(
      [
        { day: '2026-12-14', sen: 1000, category: 'A' },
        { day: '2026-12-18', sen: 500, category: 'B' },
        { day: '2026-12-08', sen: 700, category: 'A' }, // last Tue, counted
        { day: '2026-12-12', sen: 900, category: 'A' }, // last Sat, after same day: not counted
      ],
      '2026-12-18',
    );
    expect(w.totalSen).toBe(1500);
    expect(w.lastWeekSen).toBe(700);
    expect(w.start).toBe('2026-12-14');
    const daily = weekDaily([{ day: '2026-12-14', sen: 1000 }, { day: '2026-12-18', sen: 500 }, { day: '2026-12-21', sen: 9 }], w.start);
    expect(daily[0]).toBe(1000);
    expect(daily[4]).toBe(500);
    expect(daily.reduce((a, b) => a + b, 0)).toBe(1500);
    expect(w.topCategory?.name).toBe('A');
  });
  it('billAfterPayment moves the due date on and keeps the anchor day', () => {
    const bill: Bill = { id: 'b', name: 'TNB', amountSen: 12000, category: 'Bills & Utilities', frequency: 'monthly', nextDue: '2026-01-31', dueDay: 31, scope: 'household' };
    expect(billAfterPayment(bill, '2026-01-30')).toEqual({ nextDue: '2026-02-28', lastPaid: '2026-01-30' });
    expect(billAfterPayment({ ...bill, nextDue: '2026-02-28' }, '2026-02-28').nextDue).toBe('2026-03-31');
  });
});

describe('money page model', () => {
  it('maps purchases and expenses to entries', () => {
    const p = fromPurchase({ id: 'p1', name: 'Milk', category: 'fresh', qty: 2, unitPrice: 6.45, total: 12.9, date: '2026-12-18', store: 'AEON', receiptId: 'r1' }, TZ);
    expect(p).toMatchObject({ kind: 'purchase', sen: 1290, category: 'Groceries', catKey: 'inv:fresh', catLabel: 'Fresh', scope: 'household', receiptId: 'r1' });
    expect(fromPurchase({ id: 'x', name: 'x', category: 'other', qty: 1, unitPrice: 1, total: 1, date: '' }, TZ)).toBeNull();
    const ts = zonedToEpoch('2026-12-18', 9, 0, TZ);
    const e = fromExpense({ id: 'e1', scope: 'personal', ts, item: '', category: 'Transport', amountSen: 5000, paymentMethod: 'Cash' }, TZ);
    expect(e).toMatchObject({ day: '2026-12-18', item: 'Transport', paymentMethod: 'Cash', sen: 5000 });
  });

  it('inView splits household / mine / both', () => {
    const h = { scope: 'household' as const, memberId: 'a' };
    const mine = { scope: 'personal' as const, memberId: 'me' };
    const theirs = { scope: 'personal' as const, memberId: 'b' };
    expect([h, mine, theirs].map((r) => inView(r, 'household', 'me'))).toEqual([true, false, false]);
    expect([h, mine, theirs].map((r) => inView(r, 'mine', 'me'))).toEqual([false, true, false]);
    expect([h, mine, theirs].map((r) => inView(r, 'both', 'me'))).toEqual([true, true, false]);
  });

  it('receiptSyncOps updates or deletes the receipt', () => {
    const purchases = [
      { id: 'a', receiptId: 'r', total: 10 },
      { id: 'b', receiptId: 'r', total: 5.5 },
      { id: 'c', receiptId: 'other', total: 99 },
    ];
    const receipts = [{ id: 'r' }];
    expect(receiptSyncOps(purchases, receipts, 'r', { upsert: { id: 'a', total: 12.25 } })).toEqual([
      { t: 'upsert', table: 'receipts', row: { id: 'r', total: 17.75, itemCount: 2 } },
    ]);
    expect(receiptSyncOps(purchases, receipts, 'r', { deleteId: 'b' })).toEqual([{ t: 'upsert', table: 'receipts', row: { id: 'r', total: 10, itemCount: 1 } }]);
    expect(receiptSyncOps([purchases[0]!], receipts, 'r', { deleteId: 'a' })).toEqual([{ t: 'delete', table: 'receipts', id: 'r' }]);
    expect(receiptSyncOps(purchases, receipts, undefined, { deleteId: 'a' })).toEqual([]);
    expect(receiptSyncOps(purchases, [], 'r', { deleteId: 'a' })).toEqual([]);
  });

  it('budgetAlertText reports 80% and over crossings', () => {
    const ts = zonedToEpoch('2026-12-10', 12, 0, TZ);
    const budgets: Budget[] = [{ id: 'b1', category: 'Groceries', period: 'monthly', limitSen: 10000 }];
    const spends: ScopedSpend[] = [{ id: 's1', ts, amountSen: 7000, category: 'Groceries', scope: 'household' }];
    const add = (sen: number): ScopedSpend => ({ id: 'new', ts, amountSen: sen, category: 'Groceries', scope: 'household' });
    expect(budgetAlertText(budgets, spends, { add: add(500) }, 'me', '2026-12-18', TZ)).toBeNull();
    expect(budgetAlertText(budgets, spends, { add: add(1500) }, 'me', '2026-12-18', TZ)).toBe('Groceries budget 85% used');
    expect(budgetAlertText(budgets, spends, { add: add(4200) }, 'me', '2026-12-18', TZ)).toBe(`Over your Groceries budget by ${formatRM(1200)}`);
    // Editing an existing spend replaces it rather than adding.
    expect(budgetAlertText(budgets, spends, { removeId: 's1', add: { ...add(7500), id: 's1' } }, 'me', '2026-12-18', TZ)).toBeNull();
    // Personal spends don't count toward a household budget.
    expect(budgetAlertText(budgets, spends, { add: { ...add(5000), scope: 'personal', memberId: 'me' } }, 'me', '2026-12-18', TZ)).toBeNull();
  });

  it('spendsForBudget picks household or my own spends', () => {
    const s: ScopedSpend[] = [
      { id: '1', ts: 0, amountSen: 1, scope: 'household' },
      { id: '2', ts: 0, amountSen: 1, scope: 'personal', memberId: 'me' },
      { id: '3', ts: 0, amountSen: 1, scope: 'personal', memberId: 'x' },
    ];
    expect(spendsForBudget({}, s).map((x) => x.id)).toEqual(['1']);
    expect(spendsForBudget({ memberId: 'me' }, s).map((x) => x.id)).toEqual(['2']);
  });

  it('markBillPaidOps logs an expense and advances the bill', () => {
    const bill: Bill = { id: 'b', name: 'Unifi', amountSen: 12900, category: 'Bills & Utilities', merchant: 'TM', paymentMethod: 'Credit card', frequency: 'monthly', nextDue: '2026-12-15', dueDay: 15, scope: 'household' };
    const ops = markBillPaidOps(bill, 123, '2026-12-18', 'me', 'e1');
    expect(ops[0]).toMatchObject({ t: 'upsert', table: 'expenses', row: { id: 'e1', ts: 123, item: 'Unifi', merchant: 'TM', amountSen: 12900, paymentMethod: 'Credit card', scope: 'household', memberId: 'me', source: 'manual', notes: 'Bill' } });
    expect(ops[1]).toEqual({ t: 'upsert', table: 'bills', row: { id: 'b', nextDue: '2027-01-15', lastPaid: '2026-12-18' } });
  });

  it('sortBills puts paused last and soonest first', () => {
    const list = sortBills([
      { name: 'C', nextDue: '2026-12-01', active: false },
      { name: 'B', nextDue: '2026-12-20' },
      { name: 'A', nextDue: '2026-12-19' },
    ]);
    expect(list.map((b) => b.name)).toEqual(['A', 'B', 'C']);
  });

  it('moneyCSV writes payment method and signed amounts', () => {
    const csv = moneyCSV([
      { type: 'expense', ts: Date.UTC(2026, 11, 18), item: 'Kopi, kaw', category: 'Food & Drinks', paymentMethod: 'Cash', scope: 'personal', sen: 350, account: 'Maybank', location: 'Bangsar' },
      { type: 'income', ts: Date.UTC(2026, 11, 1), item: 'Salary', category: 'Income', sen: 500000 },
    ]).split('\n');
    expect(csv[0]).toBe('type,iso_time,item,category,merchant,payment_method,scope,amount_rm,account,location');
    expect(csv[1]).toContain('income,');
    expect(csv[1]).toContain(',5000.00,,');
    expect(csv[2]).toContain('"Kopi, kaw"');
    expect(csv[2]).toContain(',Cash,personal,-3.50,Maybank,Bangsar');
  });

  it('small helpers', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(dayHeading('2026-12-18')).toBe('Fri, 18 Dec');
    expect(rmTextToSen('RM 12.5')).toBe(1250);
    expect(rmTextToSen('')).toBeUndefined();
    expect(totalsBy([{ sen: 1, k: 'a' }, { sen: 5, k: 'b' }, { sen: 2, k: 'a' }], (r) => r.k)).toEqual([
      { key: 'b', sen: 5, count: 1 },
      { key: 'a', sen: 3, count: 2 },
    ]);
  });
});

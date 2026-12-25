// Money tab: household grocery spending (receipts / Bought) plus everyone's logged expenses, income and bills.
// Household = purchases + household expenses. Mine = my personal expenses. Both = all of that.
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronRight, CreditCard, Download, List, PiggyBank, Receipt, Trash, Wallet } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { commitWithUndo } from '@/components/toast';
import { Button, Card, Empty, IconButton, ProgressBar, SectionTitle, Segmented, cx } from '@/components/ui';
import { formatDate, isoDate, monthLabel } from '@/lib/dates';
import { formatRM, rmToSen } from '@/lib/food/money';
import { formatSen } from '@/lib/price';
import { deleteExpenseOps } from '@/lib/food/ops';
import { budgetProgress } from '@/lib/food/stats';
import { dayKey } from '@/lib/food/time';
import { monthNet, type Bill, type Income, type TxFilter } from '@/lib/money';
import type { Op } from '@/lib/types';
import { BillsSection } from './money/Bills';
import { BreakdownDonut, type Part } from './money/BreakdownDonut';
import { budgetName, periodWord } from './money/BudgetsSheet';
import { useCatStyle } from './money/catIcons';
import { entryToSpend, incomeDay, inView, moneyCSV, movesStock, pct, receiptSpendDeleteOps, receiptSyncOps, shiftMonth, sumSen, totalsBy, type CsvRow, type Entry, type View } from './money/model';
import { MoneySheets, type MoneySheetsApi } from './money/MoneySheets';
import { SpendChart } from './money/SpendChart';
import { AccountingRM, EntryRow, titleCaseWords } from './money/rows';
import { TZ, useAllEntries } from './money/shared';
import { TransactionsSheet } from './money/TransactionsSheet';
import { WeekCard } from './money/WeekCard';
import { MONEY_SECTIONS, MoneyArrangeSheet, type MoneySection } from './money/MoneyArrange';
import { ArrangeButton, Slot } from '@/components/Arrange';
import { useSectionLayout } from '@/lib/order';

type Breakdown = 'months' | 'category' | 'store';

const PALETTE = ['#14b8a6', '#3f8f88', '#7fb8b1', '#b26a00', '#7c3aed', '#be185d', '#2563eb', '#848c8a', '#15803d', '#c2410c', '#0891b2', '#a16207', '#6b7280'];

export function SpendingPage() {
  const { tables } = useApp();
  const me = useMe();
  // Add / edit sheets live in MoneySheets so opening one doesn't re-render this page.
  const sheets = useRef<MoneySheetsApi>(null);
  const memberId = me?.id ?? '';
  const styleOf = useCatStyle();
  const todayKey = dayKey(Date.now(), TZ);
  const thisMonth = todayKey.slice(0, 7);
  const months = useMemo(() => [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(thisMonth, -i)), [thisMonth]);
  const [view, setView] = useState<View>('both');
  const [selected, setSelected] = useState(thisMonth);
  const [breakdown, setBreakdown] = useState<Breakdown>('months');
  const [tx, setTx] = useState<{ month: string; filter?: TxFilter; key: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [arrange, setArrange] = useState(false);
  const [layout, saveLayout] = useSectionLayout<MoneySection>('rumah.layout.money', MONEY_SECTIONS);

  const onEditBill = useCallback((b: Partial<Bill>) => sheets.current?.editBill(b), []);

  // ---- All spends as one list (integer sen) ----
  const all = useAllEntries();
  const entries = useMemo(() => all.filter((e) => inView(e, view, memberId)), [all, view, memberId]);
  const incomes = useMemo(() => tables.incomes ?? [], [tables.incomes]);

  // ---- Month totals ----
  const monthly = useMemo(() => {
    const totals = new Map(months.map((k) => [k, 0]));
    for (const e of entries) {
      const k = e.day.slice(0, 7);
      const cur = totals.get(k);
      if (cur !== undefined) totals.set(k, cur + e.sen);
    }
    return months.map((k) => ({ key: k, label: monthLabel(k), total: (totals.get(k) ?? 0) / 100 }));
  }, [entries, months]);

  // ---- Month bars split by category: the top 5 over these months, the rest as "Other" ----
  const stack = useMemo(() => {
    const inRange = new Set(months);
    const byCat = new Map<string, { label: string; sen: number }>();
    for (const e of entries) {
      if (!inRange.has(e.day.slice(0, 7))) continue;
      const c = byCat.get(e.catKey) ?? { label: e.catLabel, sen: 0 };
      c.sen += e.sen;
      byCat.set(e.catKey, c);
    }
    const ranked = [...byCat.entries()].sort((a, b) => b[1].sen - a[1].sen);
    const top = ranked.slice(0, 5).map(([k, v]) => ({ key: k, label: v.label, color: styleOf(k).color }));
    const hasOther = ranked.length > 5;
    const cats = hasOther ? [...top, { key: '__other', label: 'Other', color: 'var(--ink-3)' }] : top;
    const topKeys = new Set(top.map((c) => c.key));
    const rows = months.map((k) => {
      const row: Record<string, string | number | undefined> = { key: k, label: monthLabel(k) };
      let sum = 0;
      for (const e of entries) {
        if (!e.day.startsWith(k)) continue;
        const ck = topKeys.has(e.catKey) ? e.catKey : '__other';
        row[ck] = (Number(row[ck]) || 0) + e.sen / 100;
        sum += e.sen;
      }
      row.total = sum / 100;
      return row;
    });
    return { cats, rows };
  }, [entries, months, styleOf]);

  const inMonth = useMemo(() => entries.filter((e) => e.day.startsWith(selected)).sort((a, b) => b.ts - a.ts), [entries, selected]);
  const total = useMemo(() => sumSen(inMonth), [inMonth]);
  const prevKey = shiftMonth(selected, -1);
  const isCurrent = selected === thisMonth;
  const dayCut = todayKey.slice(8, 10);
  const prevEntries = useMemo(
    () => entries.filter((e) => e.day.startsWith(prevKey) && (!isCurrent || e.day.slice(8, 10) <= dayCut)),
    [entries, prevKey, isCurrent, dayCut],
  );
  const prevTotal = useMemo(() => sumSen(prevEntries), [prevEntries]);
  const delta = pct(total, prevTotal);
  const avg = monthly.slice(0, -1).filter((m) => m.total > 0);
  const avgSen = avg.length ? Math.round((avg.reduce((s, m) => s + m.total, 0) / avg.length) * 100) : 0;

  // ---- Income & net ----
  const monthIncomeSen = useMemo(
    () => incomes.filter((i) => inView(i, view, memberId) && incomeDay(i, TZ).startsWith(selected)).reduce((s, i) => s + (Number(i.amountSen) || 0), 0),
    [incomes, view, memberId, selected],
  );
  const net = monthNet(monthIncomeSen, total);

  // ---- Breakdown ----
  const parts = useMemo<Part[]>(() => {
    const mode = breakdown === 'store' ? 'store' : 'category';
    const map = new Map<string, { label: string; sen: number; color?: string }>();
    for (const e of inMonth) {
      const k = mode === 'category' ? e.catKey : e.store || (e.kind === 'purchase' ? 'Unknown shop' : 'No shop');
      const cur = map.get(k) ?? { label: mode === 'category' ? e.catLabel : k, sen: 0, color: mode === 'category' ? styleOf(k).color : undefined };
      cur.sen += e.sen;
      map.set(k, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].sen - a[1].sen).map(([k, v], i) => ({ key: k, label: v.label, sen: v.sen, color: v.color ?? PALETTE[i % PALETTE.length]! }));
  }, [inMonth, breakdown, styleOf]);
  const byPayment = useMemo(() => totalsBy(inMonth, (e) => e.paymentMethod || 'Not set'), [inMonth]);

  // ---- Month vs last month by category ----
  const compare = useMemo(() => {
    const sum = (list: Entry[]) => {
      const m = new Map<string, number>();
      for (const e of list) m.set(e.category, (m.get(e.category) ?? 0) + e.sen);
      return m;
    };
    const a = sum(inMonth);
    const b = sum(prevEntries);
    const keys = new Set([...a.keys(), ...b.keys()]);
    return [...keys]
      .map((k) => ({ k, now: a.get(k) ?? 0, before: b.get(k) ?? 0 }))
      .sort((x, y) => Math.abs(y.now - y.before) - Math.abs(x.now - x.before))
      .slice(0, 6);
  }, [inMonth, prevEntries]);

  const largest = useMemo(() => [...inMonth].sort((a, b) => b.sen - a.sen).slice(0, 5), [inMonth]);
  const topItems = useMemo(() => totalsBy(inMonth, (e) => e.item).slice(0, 5), [inMonth]);

  // ---- Budgets ----
  const budgets = useMemo(() => {
    const spends = all.map(entryToSpend);
    const household = spends.filter((s) => s.scope === 'household');
    const mine = spends.filter((s) => s.scope !== 'household' && s.memberId === memberId);
    return tables.budgets
      .filter((b) => (b.memberId ? b.memberId === memberId && view !== 'household' : view !== 'mine'))
      .map((b) => ({ b, p: budgetProgress(b, b.memberId ? mine : household, todayKey, TZ) }))
      .sort((x, y) => y.p.ratio - x.p.ratio);
  }, [tables.budgets, all, memberId, view, todayKey]);

  // ---- Household-only extras ----
  const showHousehold = view !== 'mine';
  const waste = useMemo(() => {
    const items = new Map(tables.items.map((i) => [i.id, i]));
    let value = 0;
    const list: { name: string; value: number }[] = [];
    for (const e of tables.events) {
      if (e.type !== 'expired' || !isoDate(e.at).startsWith(selected)) continue;
      const item = items.get(e.itemId);
      const v = (item?.defaultPrice ?? 0) * e.qty;
      value += v;
      list.push({ name: item?.name ?? 'Item', value: v });
    }
    return { value, list };
  }, [tables.events, tables.items, selected]);
  const receipts = useMemo(
    () => tables.receipts.filter((r) => r.date.startsWith(selected)).sort((a, b) => b.date.localeCompare(a.date)),
    [tables.receipts, selected],
  );

  // ---- Edit / delete (expenses and purchases) ----
  const onEdit = useCallback(
    (e: Entry) => {
      if (e.kind === 'purchase') {
        const p = tables.purchases.find((x) => x.id === e.id);
        if (p) sheets.current?.editPurchase(p);
      } else {
        const row = tables.expenses.find((x) => x.id === e.id);
        if (row) sheets.current?.editSpend(row);
      }
    },
    [tables.purchases, tables.expenses],
  );
  const onDelete = useCallback(
    (e: Entry) => {
      if (e.kind === 'purchase') {
        const ops: Op[] = [
          { t: 'delete', table: 'purchases', id: e.id },
          ...receiptSyncOps(tables.purchases, tables.receipts, e.receiptId, { deleteId: e.id }),
        ];
        commitWithUndo(ops, `Deleted ${e.item}`);
        return;
      }
      const linked = tables.meals.some((m) => m.expenseId === e.id);
      // A receipt spend with lines also takes its grocery purchases, their stock and the receipt row.
      const ops = [...deleteExpenseOps(e.id, tables.meals, false), ...receiptSpendDeleteOps(tables.expenses.find((x) => x.id === e.id), tables)];
      commitWithUndo(ops, `${linked ? 'Spend deleted (meal kept)' : 'Spend deleted'}${movesStock(ops) ? '. Stock taken back.' : ''}`);
    },
    [tables],
  );
  const onEditIncome = useCallback((i: Income) => sheets.current?.editIncome(i), []);
  const onDeleteIncome = useCallback((i: Income) => commitWithUndo([{ t: 'delete', table: 'incomes', id: i.id }], 'Income deleted'), []);

  const openTx = (month: string, filter?: TxFilter) => setTx({ month, filter, key: Date.now() });

  function exportCSV() {
    const rows: CsvRow[] = inMonth.map((e) => ({
      type: e.kind,
      ts: e.ts,
      item: e.item,
      category: e.kind === 'purchase' ? `Groceries (${e.catLabel})` : e.category,
      merchant: e.store,
      paymentMethod: e.paymentMethod,
      scope: e.scope,
      account: e.account,
      location: e.location,
      sen: e.sen,
    }));
    for (const i of incomes) {
      if (!inView(i, view, memberId) || !incomeDay(i, TZ).startsWith(selected)) continue;
      rows.push({ type: 'income', ts: Number(i.ts) || 0, item: i.source, category: 'Income', paymentMethod: i.paymentMethod, scope: i.scope, account: i.account, location: i.location, sen: Number(i.amountSen) || 0 });
    }
    const blob = new Blob([moneyCSV(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `money-${view}-${selected}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const shown = showAll ? inMonth : inMonth.slice(0, 8);

  return (
    <>
      <PageHeader
        title="Money"
        subtitle={monthLabel(selected, true)}
        main
        actions={
          <IconButton label="Download CSV" onClick={exportCSV} disabled={!inMonth.length && !monthIncomeSen}>
            <Download size={20} />
          </IconButton>
        }
        sort={<ArrangeButton onClick={() => setArrange(true)} />}
      />

      <div className="mb-3">
        <Segmented aria-label="Whose spending" value={view} onChange={setView} options={[{ value: 'household', label: 'Household' }, { value: 'mine', label: 'Mine' }, { value: 'both', label: 'Both' }]} />
      </div>

      <div className="flex flex-col">
      <Slot layout={layout} k="summary">
      {/* Income / spent / net for the month, set like the foot of a receipt */}
      <Card className="mb-3 px-4 py-2">
        <button type="button" onClick={() => (monthIncomeSen ? openTx(selected) : sheets.current?.newIncome())} className="flex min-h-10 w-full items-center justify-between gap-3 text-left">
          <span className="text-[15px] text-ink-2">Income</span>
          <span className="flex items-baseline gap-2">
            {!monthIncomeSen && <span className="text-[13px] text-accent">Add</span>}
            <span className="text-[15px] font-medium text-ok">{formatRM(net.incomeSen)}</span>
          </span>
        </button>
        <button type="button" onClick={() => openTx(selected)} className="flex min-h-10 w-full items-center justify-between gap-3 text-left">
          <span className="text-[15px] text-ink-2">Spent</span>
          <span className="text-[15px] font-medium">{formatRM(net.spentSen)}</span>
        </button>
        <div className="receipt-rule flex min-h-11 items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Net</span>
          <span className={cx('text-[17px] font-semibold', net.netSen >= 0 ? 'text-ok' : 'text-danger')}>
            {net.netSen > 0 ? '+' : ''}
            {formatRM(net.netSen)}
          </span>
        </div>
      </Card>
      </Slot>

      <Slot layout={layout} k="week"><WeekCard entries={entries} today={todayKey} /></Slot>

      <Slot layout={layout} k="chart">
      <Card className="mt-3 p-4">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-3">Spent in {monthLabel(selected)}</p>
            <p className="font-rounded text-[34px] font-semibold leading-tight tracking-tight tabular-nums">{formatRM(total)}</p>
          </div>
          <div className="text-right text-xs text-ink-3">
            {delta != null && (
              <p className={delta > 0 ? 'text-warn' : 'text-ok'}>
                {delta > 0 ? '+' : '−'}{Math.abs(delta)}%<span className="text-ink-3"> vs {isCurrent ? `same days in ${monthLabel(prevKey)}` : monthLabel(prevKey)}</span>
              </p>
            )}
            {avgSen > 0 && <p className="mt-0.5 tabular-nums">Avg {formatRM(avgSen)} / month</p>}
          </div>
        </div>
        <div className="mt-3">
          <Segmented
            aria-label="Chart view"
            value={breakdown}
            onChange={setBreakdown}
            options={[
              { value: 'months', label: 'Months' },
              { value: 'category', label: 'By category' },
              { value: 'store', label: 'By shop' },
            ]}
          />
        </div>
        {breakdown === 'months' ? (
          <>
            <div className="mt-4 h-40">
              <SpendChart stack={stack} selected={selected} onSelect={setSelected} />
            </div>
            {stack.cats.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                {stack.cats.map((c) => (
                  <span key={c.key} className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
                    <span className="size-2 rounded-full" style={{ background: c.color }} aria-hidden="true" />
                    {c.label}
                  </span>
                ))}
              </div>
            )}
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="min-w-0 text-[11px] text-ink-3">Tap a month to view it</p>
              <Button size="sm" variant="soft" onClick={() => openTx(selected)}>
                <List size={15} /> Transactions
              </Button>
            </div>
          </>
        ) : parts.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-3">No spending recorded in {monthLabel(selected)}.</p>
        ) : (
          <>
            <BreakdownDonut
              embedded
              parts={parts}
              total={total}
              caption={monthLabel(selected)}
              onPick={(p) => {
                if (breakdown === 'category') openTx(selected, { categories: [p.label] });
                else openTx(selected, p.key === 'Unknown shop' || p.key === 'No shop' ? undefined : { stores: [p.key] });
              }}
            />
            <div className="mt-2 flex justify-end">
              <Button size="sm" variant="soft" onClick={() => openTx(selected)}>
                <List size={15} /> Transactions
              </Button>
            </div>
          </>
        )}
      </Card>
      </Slot>

      <Slot layout={layout} k="budgets">
      {/* Budgets */}
      <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => sheets.current?.budgets()}>{budgets.length ? 'Manage' : 'Set up'}</Button>}>Budgets</SectionTitle>
      {budgets.length === 0 ? (
        <Card className="flex items-center gap-3 p-4">
          <PiggyBank size={22} className="shrink-0 text-accent" />
          <p className="flex-1 text-sm text-ink-2">Set a daily, weekly or monthly limit and get a heads-up at 80% and when you go over.</p>
          <Button size="sm" variant="primary" onClick={() => sheets.current?.budgets()}>Add</Button>
        </Card>
      ) : (
        <div className="space-y-2">
          {budgets.map(({ b, p }) => (
            <Card key={b.id} className={cx('p-4', p.level === 'over' && 'bg-danger-soft!', p.level === 'warn' && 'bg-warn-soft!')}>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium">{budgetName(b)}</span>
                <span className="shrink-0 text-ink-2 tabular-nums">
                  {formatRM(p.spentSen)} <span className="text-ink-3">/ {formatRM(p.limitSen)}</span>
                </span>
              </div>
              <ProgressBar value={Math.min(1, p.ratio)} tone={p.level === 'over' ? 'danger' : p.level === 'warn' ? 'warn' : 'accent'} />
              <p className={p.level === 'over' ? 'mt-1 text-xs font-medium text-danger tabular-nums' : p.level === 'warn' ? 'mt-1 text-xs font-medium text-warn tabular-nums' : 'mt-1 text-xs text-ink-3 tabular-nums'}>
                {p.level === 'over'
                  ? `Over by ${formatRM(-p.remainingSen)}`
                  : p.level === 'warn'
                    ? `${Math.floor(p.ratio * 100)}% used · ${formatRM(p.remainingSen)} left`
                    : `${formatRM(p.remainingSen)} left`}{' '}
                {periodWord(b.period)}
              </p>
            </Card>
          ))}
        </div>
      )}
      </Slot>

      <Slot layout={layout} k="bills"><BillsSection view={view} memberId={memberId} onEdit={onEditBill} /></Slot>

      {inMonth.length === 0 ? (
        <Slot layout={layout} k="breakdown">
        <Card className="mt-4">
          <Empty
            icon={<Wallet size={28} />}
            figure="plot"
            title="No spending this month"
            body={view === 'mine' ? 'Add a spend with the + button or log it from the Food tab, e.g. “teh tarik 2.50”.' : 'Purchases are recorded when you tap Bought or scan a receipt. Add other spends with the + button.'}
          />
        </Card>
        </Slot>
      ) : (
        <>
          <Slot layout={layout} k="compare">
          {compare.length > 0 && prevTotal > 0 && (
            <>
              <SectionTitle>Compared with {monthLabel(prevKey)}</SectionTitle>
              <Card className="divide-y divide-line">
                {compare.map((c) => {
                  const d = c.now - c.before;
                  return (
                    <div key={c.k} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0 flex-1 truncate">{c.k}</span>
                      <span className="shrink-0 whitespace-nowrap text-xs text-ink-3 tabular-nums">{formatRM(c.before)} →</span>
                      <AccountingRM sen={c.now} />
                      <span className={d > 0 ? 'min-w-16 shrink-0 whitespace-nowrap text-right text-xs text-warn tabular-nums' : 'min-w-16 shrink-0 whitespace-nowrap text-right text-xs text-ok tabular-nums'}>
                        {d === 0 ? '–' : `${d > 0 ? '+' : '−'}${formatSen(Math.abs(d), { symbol: false })}`}
                      </span>
                    </div>
                  );
                })}
              </Card>
              {isCurrent && <p className="mt-1 text-[11px] text-ink-3">Last month counted up to the same day.</p>}
            </>
          )}
          </Slot>

          <Slot layout={layout} k="payment">
          {byPayment.length > 0 && !(byPayment.length === 1 && byPayment[0]?.key === 'Not set') && (
            <>
              <SectionTitle>By payment method</SectionTitle>
              <Card className="divide-y divide-line overflow-hidden">
                {byPayment.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => openTx(selected, m.key === 'Not set' ? undefined : { paymentMethods: [m.key] })}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm active:bg-muted"
                  >
                    <CreditCard size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
                    <span className={cx('min-w-0 flex-1 truncate', m.key === 'Not set' && 'text-ink-3')}>{m.key === 'Not set' ? m.key : titleCaseWords(m.key)}</span>
                    <span className="shrink-0 text-xs text-ink-3 tabular-nums">{m.count}×</span>
                    <AccountingRM sen={m.sen} />
                  </button>
                ))}
              </Card>
            </>
          )}
          </Slot>

          <Slot layout={layout} k="biggest">
          <SectionTitle>Biggest spends</SectionTitle>
          <Card className="divide-y divide-line overflow-hidden [--sep-inset:62px]">
            {largest.map((e) => (
              <EntryRow key={e.kind + e.id} e={e} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </Card>
          </Slot>

          <Slot layout={layout} k="topitems">
          {topItems.length > 1 && (
            <>
              <SectionTitle>Top items</SectionTitle>
              <Card className="divide-y divide-line">
                {topItems.map((t) => (
                  <div key={t.key} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0 truncate">{titleCaseWords(t.key)}</span>
                    <AccountingRM sen={t.sen} />
                  </div>
                ))}
              </Card>
            </>
          )}
          </Slot>

          <Slot layout={layout} k="allspends">
          <SectionTitle
            action={
              <Button size="sm" variant="ghost" onClick={() => openTx(selected)}>
                See all <ChevronRight size={15} />
              </Button>
            }
          >
            All spends
          </SectionTitle>
          <Card className="divide-y divide-line overflow-hidden [--sep-inset:62px]">
            {shown.map((e) => (
              <EntryRow key={e.kind + e.id} e={e} onEdit={onEdit} onDelete={onDelete} />
            ))}
          </Card>
          <p className="mt-1 text-[11px] text-ink-3">Swipe a spend left to edit, right to delete. Or tap it.</p>
          {inMonth.length > 8 && (
            <Button variant="ghost" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all (${inMonth.length})`}
            </Button>
          )}
          </Slot>
        </>
      )}

      <Slot layout={layout} k="wasted">
      {showHousehold && waste.list.length > 0 && (
        <>
          <SectionTitle>Wasted</SectionTitle>
          <Card className="p-4">
            <div className="mb-2 flex items-center gap-2 text-danger">
              <Trash size={16} />
              <span className="font-semibold tabular-nums">{formatRM(rmToSen(waste.value))}</span>
              <span className="text-sm text-ink-3">thrown away this month</span>
            </div>
            {waste.list.map((w, i) => (
              <p key={i} className="flex justify-between gap-3 text-sm text-ink-2">
                <span className="min-w-0 truncate">{w.name}</span>
                <span className="shrink-0 tabular-nums">{formatRM(rmToSen(w.value))}</span>
              </p>
            ))}
          </Card>
        </>
      )}
      </Slot>

      <Slot layout={layout} k="receipts">
      {showHousehold && receipts.length > 0 && (
        <>
          <SectionTitle>Receipts</SectionTitle>
          <Card className="divide-y divide-line [--sep-inset:44px]">
            {receipts.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Receipt size={16} className="shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate">
                  {titleCaseWords(r.store || 'Receipt')} · <span className="tabular-nums">{r.itemCount}</span> {r.itemCount === 1 ? 'item' : 'items'}
                </span>
                <span className="shrink-0 text-xs text-ink-3">{formatDate(r.date)}</span>
                <AccountingRM sen={rmToSen(r.total)} />
              </div>
            ))}
          </Card>
        </>
      )}
      </Slot>
      </div>

      {arrange && <MoneyArrangeSheet layout={layout} saveLayout={saveLayout} onClose={() => setArrange(false)} />}

      {tx && (
        <TransactionsSheet
          key={tx.key}
          month={tx.month}
          initialView={view}
          initialFilter={tx.filter}
          entries={all}
          incomes={incomes}
          memberId={memberId}
          onEdit={onEdit}
          onDelete={onDelete}
          onEditIncome={onEditIncome}
          onDeleteIncome={onDeleteIncome}
          onClose={() => setTx(null)}
        />
      )}

      <MoneySheets ref={sheets} view={view} memberId={memberId} />
    </>
  );
}

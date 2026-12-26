// Money tab: household grocery spending (receipts / Bought) plus everyone's logged expenses, income and bills.
// Household = purchases + household expenses. Mine = my personal expenses. Both = all of that.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, CreditCard, Download, Receipt, Wallet } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { useStatements } from '@/components/statement/tools';
import { ArrangeFooter, PageHeader } from '@/components/Layout';
import { Fold } from '@/components/Fold';
import { commitWithUndo } from '@/components/toast';
import { Button, Card, Empty, IconButton, SectionTitle, Segmented, cx } from '@/components/ui';
import { formatDate, isoDate, monthLabel } from '@/lib/dates';
import { formatRM, rmToSen } from '@/lib/food/money';
import { deleteExpenseOps } from '@/lib/food/ops';
import { budgetProgress } from '@/lib/food/stats';
import { dayKey } from '@/lib/food/time';
import type { Budget } from '@/lib/food/types';
import { monthNet, type Bill, type Income, type TxFilter } from '@/lib/money';
import { oldImports } from '@/lib/statement';
import type { Op } from '@/lib/types';
import { useWide } from '@/lib/useMedia';
import { BillsSection } from './money/Bills';
import { BreakdownList, type BreakdownBy, type Part } from './money/BreakdownList';
import { BudgetShelf } from './money/BudgetShelf';
import { entryToSpend, incomeDay, inView, moneyCSV, movesStock, pct, receiptSpendDeleteOps, receiptSyncOps, shiftMonth, sumSen, totalsBy, type CsvRow, type Entry, type View } from './money/model';
import { MoneySheets, type MoneySheetsApi } from './money/MoneySheets';
import { SpendChart } from './money/SpendChart';
import { AccountingRM, EntryRow, titleCaseWords } from './money/rows';
import { TZ, useAllEntries } from './money/shared';
import { TransactionsSheet } from './money/TransactionsSheet';
import { WaitingPhotos } from './money/WaitingPhotos';
import { WeekCard } from './money/WeekCard';
import { MONEY_SECTIONS, MoneyArrangeSheet, type MoneySection } from './money/MoneyArrange';
import { useSectionLayout } from '@/lib/order';

/** Sections that wait as one line and open in place. */
const FOLDED = new Set<MoneySection>(['compare', 'payment', 'biggest', 'topitems', 'wasted', 'receipts', 'statements']);
/** On a laptop: where the money went on the left, what is planned on the right. */
const RIGHT = new Set<MoneySection>(['budgets', 'summary', 'bills', 'week', 'wasted', 'receipts', 'statements']);

/** What an entry counts under in the breakdown. */
const partKey = (e: Entry, by: BreakdownBy) => (by === 'category' ? e.catKey : e.store || (e.kind === 'purchase' ? 'Unknown shop' : 'No shop'));

export function SpendingPage() {
  const { tables } = useApp();
  const me = useMe();
  // Add / edit sheets live in MoneySheets so opening one doesn't re-render this page.
  const sheets = useRef<MoneySheetsApi>(null);
  const memberId = me?.id ?? '';
  const todayKey = dayKey(Date.now(), TZ);
  const thisMonth = todayKey.slice(0, 7);
  const months = useMemo(() => [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(thisMonth, -i)), [thisMonth]);
  const [view, setView] = useState<View>('both');
  const [selected, setSelected] = useState(thisMonth);
  const [by, setBy] = useState<BreakdownBy>('category');
  /** The category or shop that is open in the list, and lit up in the chart. */
  const [part, setPart] = useState<string | null>(null);
  const [tx, setTx] = useState<{ month: string; filter?: TxFilter; query?: string; key: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [arrange, setArrange] = useState(false);
  const [layout, saveLayout] = useSectionLayout<MoneySection>('rumah.layout.money', MONEY_SECTIONS);

  const onEditBill = useCallback((b: Partial<Bill>) => sheets.current?.editBill(b), []);

  // ---- All spends as one list (integer sen) ----
  const all = useAllEntries();
  const entries = useMemo(() => all.filter((e) => inView(e, view, memberId)), [all, view, memberId]);
  const incomes = useMemo(() => tables.incomes ?? [], [tables.incomes]);

  // ---- Month totals, and what the open category or shop took of each ----
  const monthly = useMemo(() => {
    const totals = new Map(months.map((k) => [k, { key: k, sen: 0, partSen: 0 }]));
    for (const e of entries) {
      const m = totals.get(e.day.slice(0, 7));
      if (!m) continue;
      m.sen += e.sen;
      if (part && partKey(e, by) === part) m.partSen += e.sen;
    }
    return [...totals.values()];
  }, [entries, months, part, by]);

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

  // ---- Income & net ----
  const monthIncomeSen = useMemo(
    () => incomes.filter((i) => inView(i, view, memberId) && incomeDay(i, TZ).startsWith(selected)).reduce((s, i) => s + (Number(i.amountSen) || 0), 0),
    [incomes, view, memberId, selected],
  );
  const net = monthNet(monthIncomeSen, total);

  // ---- Where the open month went ----
  const parts = useMemo<Part[]>(() => {
    const map = new Map<string, Part>();
    for (const e of [...inMonth].sort((a, b) => b.sen - a.sen)) {
      const k = partKey(e, by);
      const cur = map.get(k) ?? { key: k, label: by === 'category' ? e.catLabel : k, sen: 0, rows: [] };
      cur.sen += e.sen;
      cur.rows.push(e);
      map.set(k, cur);
    }
    return [...map.values()].sort((a, b) => b.sen - a.sen);
  }, [inMonth, by]);
  const focus = part ? (parts.find((p) => p.key === part)?.label ?? entries.find((e) => partKey(e, by) === part)?.catLabel ?? null) : null;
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
  const statements = useStatements(memberId);
  const untidy = useMemo(() => {
    const old = oldImports(tables, memberId);
    return old.spends.length + old.incomes.length;
  }, [tables, memberId]);
  const receipts = useMemo(
    () => tables.receipts.filter((r) => r.kind !== 'statement' && r.date.startsWith(selected)).sort((a, b) => b.date.localeCompare(a.date)),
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

  const openTx = (month: string, filter?: TxFilter, query?: string) => setTx({ month, filter, query, key: Date.now() });
  // Find opens a spend's month with its name already searched: ?month=YYYY-MM&q=…
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const month = params.get('month');
    if (!month) return;
    if (/^\d{4}-\d{2}$/.test(month)) {
      if (months.includes(month)) setSelected(month);
      setTx({ month, query: params.get('q') ?? undefined, key: Date.now() });
    }
    setParams({}, { replace: true });
  }, [params, setParams, months]);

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
      rows.push({ type: 'income', ts: Number(i.ts) || 0, item: i.source, category: 'Income', merchant: i.from, paymentMethod: i.paymentMethod, scope: i.scope, account: i.account, location: i.location, sen: Number(i.amountSen) || 0 });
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

  const rows = showAll ? inMonth : inMonth.slice(0, 8);
  const none = inMonth.length === 0;
  const list = 'divide-y divide-line [--sep-inset:64px]';
  const line = 'flex min-h-12 items-center gap-3 px-4 py-2 text-[15px]';
  const same = isCurrent ? `the same days in ${monthLabel(prevKey, true)}` : monthLabel(prevKey, true);

  const blocks: Record<MoneySection, ReactNode> = {
    chart: (
      <SpendChart
        months={monthly}
        selected={selected}
        onSelect={setSelected}
        focus={focus}
        note={delta == null ? '' : delta === 0 ? `, the same as ${same}` : `, ${Math.abs(delta)}% ${delta > 0 ? 'more' : 'less'} than ${same}`}
      />
    ),
    breakdown: none ? (
      <Card>
        <Empty
          icon={<Wallet size={28} />}
          figure="plot"
          title={`No spending in ${monthLabel(selected, true)}`}
          body={view === 'mine' ? 'Tap Add and type it, for example “teh tarik 2.50”.' : 'Purchases are recorded when you tap Bought or scan a receipt. Tap Add for any other spend.'}
          action={<Button onClick={() => sheets.current?.newSpend()}>Add a spend</Button>}
        />
      </Card>
    ) : (
      <BreakdownList
        by={by}
        onBy={(b) => {
          setBy(b);
          setPart(null);
        }}
        parts={parts}
        total={total}
        open={part}
        onOpen={setPart}
        onAll={(p) => {
          if (by === 'category') openTx(selected, { categories: [p.label] });
          else openTx(selected, p.key === 'Unknown shop' || p.key === 'No shop' ? undefined : { stores: [p.key] });
        }}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    ),
    budgets: (
      <BudgetShelf
        budgets={budgets}
        onManage={() => sheets.current?.budgets()}
        // Groceries are split by what was bought in the list, so a groceries budget opens the whole month.
        onSpends={(b: Budget) => openTx(thisMonth, b.category && b.category !== 'Groceries' ? { categories: [b.category] } : undefined)}
      />
    ),
    summary: (
      <>
        <SectionTitle flush>In and out in {monthLabel(selected, true)}</SectionTitle>
        <Card className="px-4 py-1">
          <button type="button" onClick={() => (monthIncomeSen ? openTx(selected) : sheets.current?.newIncome())} className="press-dim flex min-h-11 w-full items-center justify-between gap-3 text-left text-[15px]">
            <span className="text-ink-2">Income</span>
            {monthIncomeSen ? <span className="font-medium">{formatRM(net.incomeSen)}</span> : <span className="font-medium text-accent">Add income</span>}
          </button>
          <button type="button" onClick={() => openTx(selected)} className="press-dim flex min-h-11 w-full items-center justify-between gap-3 text-left text-[15px]">
            <span className="text-ink-2">Spent</span>
            <span className="font-medium">{formatRM(net.spentSen)}</span>
          </button>
          <div className="receipt-rule flex min-h-13 items-center justify-between gap-3">
            <span className="text-[15px] font-medium">Left over</span>
            <span className={cx('font-rounded text-lg font-semibold', net.netSen >= 0 ? 'text-ink' : 'text-danger')}>{formatRM(net.netSen)}</span>
          </div>
        </Card>
      </>
    ),
    week: <WeekCard entries={entries} today={todayKey} />,
    bills: <BillsSection view={view} memberId={memberId} onEdit={onEditBill} />,
    allspends: !none && (
      <>
        <SectionTitle
          flush
          action={
            <button type="button" onClick={() => openTx(selected)} className="hit-44 text-[15px] font-medium text-accent">
              Search and filter
            </button>
          }
        >
          All spends
        </SectionTitle>
        <Card className={cx(list, 'overflow-hidden')}>
          {rows.map((e) => (
            <EntryRow key={e.kind + e.id} e={e} onEdit={onEdit} onDelete={onDelete} />
          ))}
        </Card>
        {inMonth.length > 8 && (
          <Button variant="ghost" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${inMonth.length}`}
          </Button>
        )}
        <p className="mt-1 text-[13px] text-ink-3">Tap a spend to change it. Swipe left to edit, right to delete.</p>
      </>
    ),
    compare: !none && compare.length > 0 && prevTotal > 0 && (
      <Fold id="money.compare" title={`Against ${monthLabel(prevKey, true)}`} note={delta != null && delta !== 0 ? `${Math.abs(delta)}% ${delta > 0 ? 'more' : 'less'}` : 'About the same'}>
        <ul className="divide-y divide-line">
          {compare.map((c) => {
            const d = c.now - c.before;
            return (
              <li key={c.k} className={line}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.k}</span>
                  <span className="block text-[13px] text-ink-3">
                    {formatRM(c.now)}, was {formatRM(c.before)}
                  </span>
                </span>
                <span className={cx('shrink-0 font-medium', d > 0 ? 'text-warn' : d < 0 ? 'text-ok' : 'text-ink-3')}>{d === 0 ? 'Same' : `${formatRM(Math.abs(d))} ${d > 0 ? 'more' : 'less'}`}</span>
              </li>
            );
          })}
        </ul>
        {isCurrent && <p className="px-4 pb-3 pt-1 text-[13px] text-ink-3">{monthLabel(prevKey, true)} is counted up to the same day.</p>}
      </Fold>
    ),
    payment: !none && byPayment.length > 0 && !(byPayment.length === 1 && byPayment[0]?.key === 'Not set') && (
      <Fold id="money.payment" title="How you paid" note={titleCaseWords(byPayment[0]!.key)}>
        <ul className={list}>
          {byPayment.map((m) => (
            <li key={m.key}>
              <button type="button" onClick={() => openTx(selected, m.key === 'Not set' ? undefined : { paymentMethods: [m.key] })} className={cx(line, 'press-dim w-full text-left')}>
                <CreditCard size={18} strokeWidth={1.75} className="mx-1 shrink-0 text-ink-3" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={cx('block truncate font-medium', m.key === 'Not set' && 'text-ink-3')}>{m.key === 'Not set' ? m.key : titleCaseWords(m.key)}</span>
                  <span className="block text-[13px] text-ink-3">
                    {m.count} {m.count === 1 ? 'spend' : 'spends'}
                  </span>
                </span>
                <AccountingRM sen={m.sen} />
              </button>
            </li>
          ))}
        </ul>
      </Fold>
    ),
    biggest: !none && (
      <Fold id="money.biggest" title="Biggest spends" note={largest[0] && titleCaseWords(largest[0].item)}>
        <div className={list}>
          {largest.map((e) => (
            <EntryRow key={e.kind + e.id} e={e} onEdit={onEdit} onDelete={onDelete} />
          ))}
        </div>
      </Fold>
    ),
    topitems: topItems.length > 1 && (
      <Fold id="money.topitems" title="Top items" note={titleCaseWords(topItems[0]!.key)}>
        <ul className="divide-y divide-line">
          {topItems.map((t) => (
            <li key={t.key} className={line}>
              <span className="min-w-0 flex-1 truncate font-medium">{titleCaseWords(t.key)}</span>
              <AccountingRM sen={t.sen} />
            </li>
          ))}
        </ul>
      </Fold>
    ),
    wasted: showHousehold && waste.list.length > 0 && (
      <Fold id="money.wasted" title="Thrown away" note={formatRM(rmToSen(waste.value))}>
        <ul className="divide-y divide-line">
          {waste.list.map((w, i) => (
            <li key={i} className={line}>
              <span className="min-w-0 flex-1 truncate font-medium">{w.name}</span>
              <AccountingRM sen={rmToSen(w.value)} />
            </li>
          ))}
        </ul>
      </Fold>
    ),
    receipts: showHousehold && receipts.length > 0 && (
      <Fold id="money.receipts" title="Receipts" note={`${receipts.length} this month`}>
        <ul className={list}>
          {receipts.map((r) => (
            <li key={r.id} className={line}>
              <Receipt size={18} strokeWidth={1.75} className="mx-1 shrink-0 text-ink-3" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{titleCaseWords(r.store || 'Receipt')}</span>
                <span className="block text-[13px] text-ink-3">
                  {formatDate(r.date)}, {r.itemCount} {r.itemCount === 1 ? 'item' : 'items'}
                </span>
              </span>
              <AccountingRM sen={rmToSen(r.total)} />
            </li>
          ))}
        </ul>
      </Fold>
    ),
    statements: (
      <Link to="/spending/statements" className="panel press-dim flex min-h-14 items-center gap-3 px-4">
        <span className="shrink-0 text-[17px] font-semibold">Bank statements</span>
        <span className="min-w-0 flex-1 truncate text-right text-[15px] text-ink-3">{untidy ? `${untidy} to tidy up` : statements.length ? `${statements.length} scanned` : 'Scan a PDF'}</span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden="true" />
      </Link>
    ),
  };
  const wide = useWide();
  const order = layout.order.filter((k) => !layout.hidden.includes(k));
  const left = order.filter((k) => !RIGHT.has(k));
  const right = order.filter((k) => RIGHT.has(k));
  const columns = wide && left.length && right.length ? [left, right] : [order];

  return (
    <>
      <PageHeader
        title="Money"
        main
        actions={
          <IconButton label="Download this month as a spreadsheet file" onClick={exportCSV} disabled={!inMonth.length && !monthIncomeSen}>
            <Download size={20} strokeWidth={1.75} />
          </IconButton>
        }
      />

      <div className="mb-5 lg:max-w-md">
        <Segmented aria-label="Whose spending" value={view} onChange={setView} options={[{ value: 'both', label: 'Both' }, { value: 'mine', label: 'Mine' }, { value: 'household', label: 'Household' }]} />
      </div>

      <WaitingPhotos memberId={memberId} />

      <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-14')}>
        {columns.map((keys, i) => (
          <div key={i} className="min-w-0 *:empty:hidden">
            {keys.map((k, n) => (
              <div key={k} className={cx(n > 0 && (k === 'breakdown' && keys[n - 1] === 'chart' ? 'mt-4' : FOLDED.has(k) ? (FOLDED.has(keys[n - 1]!) ? 'mt-3' : 'mt-8') : 'mt-9'))}>
                {blocks[k]}
              </div>
            ))}
          </div>
        ))}
      </div>

      <ArrangeFooter onClick={() => setArrange(true)} />

      {arrange && <MoneyArrangeSheet layout={layout} saveLayout={saveLayout} onClose={() => setArrange(false)} />}

      {tx && (
        <TransactionsSheet
          key={tx.key}
          month={tx.month}
          initialView={view}
          initialFilter={tx.filter}
          initialQuery={tx.query}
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

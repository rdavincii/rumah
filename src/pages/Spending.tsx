// Money tab: household grocery spending (receipts / Bought) plus everyone's logged expenses.
// Household = purchases + household expenses. Mine = my personal expenses. Both = all of that.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Pencil, PiggyBank, Plus, Receipt, Trash, Trash2, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { commit, useApp, useMe } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { SwipeRow } from '@/components/SwipeRow';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, Button, Card, Empty, Field, IconButton, Input, ProgressBar, SectionTitle, Segmented, Select, Sheet, DateInput } from '@/components/ui';
import { categoryInfo } from '@/lib/categories';
import { formatDate, monthLabel } from '@/lib/dates';
import { formatRM, parseToSen, rmToSen, senToInput } from '@/lib/food/money';
import { deleteExpenseOps, toCSV } from '@/lib/food/ops';
import { budgetProgress, type SpendLike } from '@/lib/food/stats';
import { dayKey, DEFAULT_TZ, fromFormFields, toFormFields, zonedToEpoch } from '@/lib/food/time';
import { EXPENSE_CATEGORIES, type Budget, type BudgetPeriod, type Expense, type SpendScope } from '@/lib/food/types';
import { newId } from '@/lib/ops';

const TZ = DEFAULT_TZ;
type View = 'both' | 'household' | 'mine';
type Breakdown = 'category' | 'store';

interface Entry {
  id: string;
  kind: 'purchase' | 'expense';
  ts: number;
  day: string; // YYYY-MM-DD (KL)
  sen: number;
  item: string;
  /** Budget / spend category (purchases count as Groceries). */
  category: string;
  /** Breakdown key: inventory category for purchases, expense category otherwise. */
  catKey: string;
  catLabel: string;
  store?: string;
  scope: SpendScope;
  memberId?: string;
}

const PALETTE = ['#14b8a6', '#3f8f88', '#7fb8b1', '#b26a00', '#7c3aed', '#be185d', '#2563eb', '#848c8a', '#15803d', '#c2410c', '#0891b2', '#a16207', '#6b7280'];
const tooltipProps = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)' },
  itemStyle: { color: 'var(--ink)' },
  labelStyle: { color: 'var(--ink-2)', fontWeight: 600 },
};
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const pct = (a: number, b: number) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);

export function SpendingPage() {
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? '';
  const todayKey = dayKey(Date.now(), TZ);
  const thisMonth = todayKey.slice(0, 7);
  const months = useMemo(() => [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(thisMonth, -i)), [thisMonth]);
  const [view, setView] = useState<View>('both');
  const [selected, setSelected] = useState(thisMonth);
  const [breakdown, setBreakdown] = useState<Breakdown>('category');
  const [editing, setEditing] = useState<Partial<Expense> | null>(null);
  const [budgetsOpen, setBudgetsOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // The round + button (Layout) opens "Add a spend" via ?add=1.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get('add') !== '1') return;
    setEditing({ scope: view === 'household' ? 'household' : 'personal' });
    setParams({}, { replace: true });
  }, [params, setParams, view]);

  // ---- All spends as one list (integer sen) ----
  const household = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const p of tables.purchases) {
      const day = (p.date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const info = categoryInfo(p.category);
      out.push({
        id: p.id, kind: 'purchase', ts: zonedToEpoch(day, 12, 0, TZ), day, sen: rmToSen(p.total), item: p.name,
        category: 'Groceries', catKey: 'inv:' + (p.category || 'other'), catLabel: info.label, store: p.store, scope: 'household', memberId: p.memberId,
      });
    }
    for (const e of tables.expenses) if (e.scope === 'household') out.push(fromExpense(e));
    return out;
  }, [tables.purchases, tables.expenses]);
  const mine = useMemo<Entry[]>(
    () => tables.expenses.filter((e) => e.scope !== 'household' && e.memberId === memberId).map(fromExpense),
    [tables.expenses, memberId],
  );
  const entries = view === 'household' ? household : view === 'mine' ? mine : [...household, ...mine];

  // ---- Month totals ----
  const monthly = useMemo(() => {
    const totals = new Map(months.map((k) => [k, 0]));
    for (const e of entries) {
      const k = e.day.slice(0, 7);
      if (totals.has(k)) totals.set(k, totals.get(k)! + e.sen);
    }
    return months.map((k) => ({ key: k, label: monthLabel(k), total: totals.get(k)! / 100 }));
  }, [entries, months]);

  const inMonth = useMemo(() => entries.filter((e) => e.day.startsWith(selected)).sort((a, b) => b.ts - a.ts), [entries, selected]);
  const total = inMonth.reduce((s, e) => s + e.sen, 0);
  const prevKey = shiftMonth(selected, -1);
  const isCurrent = selected === thisMonth;
  const dayCut = todayKey.slice(8, 10);
  const prevEntries = entries.filter((e) => e.day.startsWith(prevKey) && (!isCurrent || e.day.slice(8, 10) <= dayCut));
  const prevTotal = prevEntries.reduce((s, e) => s + e.sen, 0);
  const delta = pct(total, prevTotal);
  const avg = monthly.slice(0, -1).filter((m) => m.total > 0);
  const avgSen = avg.length ? Math.round((avg.reduce((s, m) => s + m.total, 0) / avg.length) * 100) : 0;

  // ---- Breakdown ----
  const parts = useMemo(() => {
    const map = new Map<string, { label: string; sen: number; color?: string }>();
    for (const e of inMonth) {
      const k = breakdown === 'category' ? e.catKey : e.store || (e.kind === 'purchase' ? 'Unknown shop' : 'No shop');
      const cur = map.get(k) ?? { label: breakdown === 'category' ? e.catLabel : k, sen: 0, color: breakdown === 'category' && e.kind === 'purchase' ? categoryInfo(k.slice(4)).color : undefined };
      cur.sen += e.sen;
      map.set(k, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].sen - a[1].sen).map(([k, v], i) => ({ key: k, ...v, color: v.color ?? PALETTE[i % PALETTE.length]! }));
  }, [inMonth, breakdown]);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inMonth, entries, prevKey, isCurrent, dayCut]);

  const largest = useMemo(() => [...inMonth].sort((a, b) => b.sen - a.sen).slice(0, 5), [inMonth]);
  const topItems = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of inMonth) map.set(e.item, (map.get(e.item) ?? 0) + e.sen);
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [inMonth]);

  // ---- Budgets ----
  const toSpend = (list: Entry[]): SpendLike[] => list.map((e) => ({ ts: e.ts, amountSen: e.sen, category: e.category }));
  const householdSpends = useMemo(() => toSpend(household), [household]);
  const mySpends = useMemo(() => toSpend(mine), [mine]);
  const budgets = useMemo(
    () =>
      tables.budgets
        .filter((b) => (b.memberId ? b.memberId === memberId && view !== 'household' : view !== 'mine'))
        .map((b) => ({ b, p: budgetProgress(b, b.memberId ? mySpends : householdSpends, todayKey, TZ) }))
        .sort((x, y) => y.p.ratio - x.p.ratio),
    [tables.budgets, memberId, view, mySpends, householdSpends, todayKey],
  );

  // ---- Household-only extras (kept from the old Spending page) ----
  const showHousehold = view !== 'mine';
  const waste = useMemo(() => {
    const items = new Map(tables.items.map((i) => [i.id, i]));
    let value = 0;
    const list: { name: string; value: number }[] = [];
    for (const e of tables.events) {
      if (e.type !== 'expired' || !e.at.startsWith(selected)) continue;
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

  function openExpense(e: Entry) {
    if (e.kind !== 'expense') return toast('Grocery purchases come from receipts and Bought taps. Edit them in Stock.');
    const row = tables.expenses.find((x) => x.id === e.id);
    if (row) setEditing(row);
  }

  function quickDelete(e: Entry) {
    if (e.kind !== 'expense') return toast('Grocery purchases come from receipts and Bought taps. Edit them in Stock.');
    const linked = tables.meals.some((m) => m.expenseId === e.id);
    commitWithUndo(deleteExpenseOps(e.id, tables.meals, false), linked ? 'Spend deleted (meal kept)' : 'Spend deleted');
  }
  const row = (e: Entry) =>
    e.kind === 'expense' ? (
      <SwipeRow
        key={e.kind + e.id}
        right={{ label: 'Edit', icon: <Pencil size={18} />, className: 'bg-accent text-accent-ink', onTrigger: () => openExpense(e) }}
        left={{ label: 'Delete', icon: <Trash2 size={18} />, className: 'bg-danger text-white', onTrigger: () => quickDelete(e) }}
      >
        <EntryRow e={e} onClick={() => openExpense(e)} />
      </SwipeRow>
    ) : (
      <EntryRow key={e.kind + e.id} e={e} onClick={() => openExpense(e)} />
    );

  function exportCSV() {
    const rows = inMonth.map((e) => ({ ts: e.ts, item: e.item, category: e.kind === 'purchase' ? `Groceries (${e.catLabel})` : e.category, amountSen: e.sen, merchant: e.store, scope: e.scope }));
    const myMeals = view === 'household' ? [] : tables.meals.filter((m) => m.memberId === memberId && dayKey(m.ts, TZ).startsWith(selected));
    const blob = new Blob([toCSV(rows, myMeals)], { type: 'text/csv;charset=utf-8' });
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
        actions={
          <>
            <IconButton label="Download CSV" onClick={exportCSV} disabled={!inMonth.length}>
              <Download size={20} />
            </IconButton>
          </>
        }
      />

      <div className="mb-3">
        <Segmented aria-label="Whose spending" value={view} onChange={setView} options={[{ value: 'household', label: 'Household' }, { value: 'mine', label: 'Mine' }, { value: 'both', label: 'Both' }]} />
      </div>

      <Card className="p-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-sm text-ink-3">Total</p>
            <p className="text-[32px] font-semibold leading-tight tracking-tight tabular-nums">{formatRM(total)}</p>
          </div>
          <div className="text-right text-xs text-ink-3">
            {delta != null && (
              <p className={delta > 0 ? 'text-warn tabular-nums' : 'text-ok tabular-nums'}>
                <span aria-hidden="true">{delta > 0 ? '▲' : '▼'}</span>
                <span className="sr-only">{delta > 0 ? 'Up' : 'Down'}</span> {Math.abs(delta)}% vs {isCurrent ? `same days in ${monthLabel(prevKey)}` : monthLabel(prevKey)}
              </p>
            )}
            {avgSen > 0 && <p className="mt-0.5 tabular-nums">Avg {formatRM(avgSen)} / month</p>}
          </div>
        </div>
        <div className="mt-4 h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={monthly} margin={{ top: 4, right: 0, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--ink-3)' }} width={48} />
              <Tooltip cursor={{ fill: 'var(--muted)' }} formatter={(v) => [formatRM(Math.round(Number(v) * 100)), 'Total']} {...tooltipProps} />
              <Bar
                dataKey="total"
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
                onClick={(d) => {
                  const key = (d as unknown as { payload?: { key?: string } }).payload?.key;
                  if (key) setSelected(key);
                }}
                className="cursor-pointer"
              >
                {monthly.map((m) => (
                  <Cell key={m.key} fill={m.key === selected ? 'var(--accent)' : 'var(--muted)'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-1 text-center text-[11px] text-ink-3">Tap a month to see its breakdown</p>
      </Card>

      {/* Budgets */}
      <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => setBudgetsOpen(true)}>{budgets.length ? 'Manage' : 'Set up'}</Button>}>Budgets</SectionTitle>
      {budgets.length === 0 ? (
        <Card className="flex items-center gap-3 p-4">
          <PiggyBank size={22} className="shrink-0 text-accent" />
          <p className="flex-1 text-sm text-ink-2">Set a daily, weekly or monthly limit and get a heads-up before you go over.</p>
          <Button size="sm" variant="primary" onClick={() => setBudgetsOpen(true)}>Add</Button>
        </Card>
      ) : (
        <Card className="space-y-3 p-4">
          {budgets.map(({ b, p }) => (
            <div key={b.id}>
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-medium">{budgetName(b)}</span>
                <span className="shrink-0 text-ink-2 tabular-nums">
                  {formatRM(p.spentSen)} <span className="text-ink-3">/ {formatRM(p.limitSen)}</span>
                </span>
              </div>
              <ProgressBar value={Math.min(1, p.ratio)} tone={p.level === 'over' ? 'danger' : p.level === 'warn' ? 'warn' : 'accent'} />
              <p className={p.level === 'over' ? 'mt-1 text-xs text-danger tabular-nums' : p.level === 'warn' ? 'mt-1 text-xs text-warn tabular-nums' : 'mt-1 text-xs text-ink-3 tabular-nums'}>
                {p.level === 'over' ? `Over by ${formatRM(-p.remainingSen)}` : p.level === 'warn' ? `Almost there: ${formatRM(p.remainingSen)} left` : `${formatRM(p.remainingSen)} left`} {periodWord(b.period)}
              </p>
            </div>
          ))}
        </Card>
      )}

      {inMonth.length === 0 ? (
        <Card className="mt-4">
          <Empty
            icon={<Wallet size={28} />}
            title="No spending this month"
            body={view === 'mine' ? 'Add a spend with the + button or log it from the Food tab, e.g. “teh tarik 2.50”.' : 'Purchases are recorded when you tap Bought or scan a receipt. Add other spends with the + button.'}
          />
        </Card>
      ) : (
        <>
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
                      <span className="min-w-20 shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatRM(c.now)}</span>
                      <span className={d > 0 ? 'min-w-16 shrink-0 whitespace-nowrap text-right text-xs text-warn tabular-nums' : 'min-w-16 shrink-0 whitespace-nowrap text-right text-xs text-ok tabular-nums'}>
                        {d === 0 ? '–' : `${d > 0 ? '+' : '−'}${formatRM(Math.abs(d)).replace('RM', '')}`}
                      </span>
                    </div>
                  );
                })}
              </Card>
              {isCurrent && <p className="mt-1 px-1 text-[11px] text-ink-3">Last month counted up to the same day.</p>}
            </>
          )}

          <SectionTitle>Breakdown</SectionTitle>
          <div className="mb-3">
            <Segmented aria-label="Breakdown" value={breakdown} onChange={setBreakdown} options={[{ value: 'category', label: 'By category' }, { value: 'store', label: 'By shop' }]} />
          </div>
          <Card className="p-4">
            <div className="mb-4 flex h-3 overflow-hidden rounded-full">
              {parts.map((p) => (
                <div key={p.key} style={{ width: `${(p.sen / total) * 100}%`, background: p.color }} />
              ))}
            </div>
            <div className="space-y-2.5">
              {parts.map((p) => (
                <div key={p.key} className="flex items-center gap-3 text-sm">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                  <span className="shrink-0 text-ink-3 tabular-nums">{Math.round((p.sen / total) * 100)}%</span>
                  <span className="min-w-20 shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatRM(p.sen)}</span>
                </div>
              ))}
            </div>
          </Card>

          <SectionTitle>Biggest spends</SectionTitle>
          <Card className="divide-y divide-line overflow-hidden">
            {largest.map(row)}
          </Card>

          {topItems.length > 1 && (
            <>
              <SectionTitle>Top items</SectionTitle>
              <Card className="divide-y divide-line">
                {topItems.map(([name, v]) => (
                  <div key={name} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <span className="min-w-0 truncate">{name}</span>
                    <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{formatRM(v)}</span>
                  </div>
                ))}
              </Card>
            </>
          )}

          <SectionTitle>All spends</SectionTitle>
          <Card className="divide-y divide-line overflow-hidden">
            {shown.map(row)}
          </Card>
          <p className="mt-1 px-1 text-[11px] text-ink-3">Swipe a spend right to edit, left to delete. Or tap it.</p>
          {inMonth.length > 8 && (
            <Button variant="ghost" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all (${inMonth.length})`}
            </Button>
          )}
        </>
      )}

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
              <p key={i} className="flex justify-between text-sm text-ink-2">
                <span>{w.name}</span>
                <span className="tabular-nums">{formatRM(rmToSen(w.value))}</span>
              </p>
            ))}
          </Card>
        </>
      )}

      {showHousehold && receipts.length > 0 && (
        <>
          <SectionTitle>Receipts</SectionTitle>
          <Card className="divide-y divide-line">
            {receipts.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <Receipt size={16} className="text-ink-3" />
                <span className="min-w-0 flex-1 truncate">
                  {r.store || 'Receipt'} · <span className="tabular-nums">{r.itemCount}</span> {r.itemCount === 1 ? 'item' : 'items'}
                </span>
                <span className="shrink-0 text-xs text-ink-3">{formatDate(r.date)}</span>
                <span className="min-w-20 shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatRM(rmToSen(r.total))}</span>
              </div>
            ))}
          </Card>
        </>
      )}

      {editing && <ExpenseSheet initial={editing} memberId={memberId} onClose={() => setEditing(null)} />}
      {budgetsOpen && <BudgetsSheet memberId={memberId} onClose={() => setBudgetsOpen(false)} />}
    </>
  );
}

function fromExpense(e: Expense): Entry {
  const cat = e.category || 'Other';
  return {
    id: e.id, kind: 'expense', ts: e.ts, day: dayKey(e.ts, TZ), sen: Math.round(Number(e.amountSen) || 0), item: e.item || cat,
    category: cat, catKey: cat, catLabel: cat, store: e.merchant, scope: e.scope === 'household' ? 'household' : 'personal', memberId: e.memberId,
  };
}

function EntryRow({ e, onClick }: { e: Entry; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm active:bg-muted">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{e.item}</p>
        <p className="truncate text-xs text-ink-3">
          {formatDate(e.day)} · {e.kind === 'purchase' ? `Groceries · ${e.catLabel}` : e.category}
          {e.store ? ` · ${e.store}` : ''}
        </p>
      </div>
      {e.scope === 'household' && e.kind === 'expense' && <Badge>Household</Badge>}
      <span className="min-w-20 shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatRM(e.sen)}</span>
    </button>
  );
}

const periodWord = (p: BudgetPeriod) => (p === 'daily' ? 'today' : p === 'weekly' ? 'this week' : 'this month');
const budgetName = (b: Budget) => `${b.memberId ? 'My' : 'Household'} ${b.category || 'spending'} · ${b.period === 'daily' ? 'daily' : b.period === 'weekly' ? 'weekly' : 'monthly'}`;

// ---------------------------------------------------------------------------

function ExpenseSheet({ initial, memberId, onClose }: { initial: Partial<Expense>; memberId: string; onClose: () => void }) {
  const { tables } = useApp();
  const isNew = !initial.id;
  const start = toFormFields(initial.ts ?? Date.now(), TZ);
  const [amount, setAmount] = useState(initial.amountSen ? senToInput(initial.amountSen) : '');
  const [item, setItem] = useState(initial.item ?? '');
  const [merchant, setMerchant] = useState(initial.merchant ?? '');
  const [category, setCategory] = useState(initial.category || 'Food & Drinks');
  const [date, setDate] = useState(start.date);
  const [scope, setScope] = useState<SpendScope>(initial.scope ?? 'personal');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const linkedMeals = initial.id ? tables.meals.filter((m) => m.expenseId === initial.id) : [];
  const cats = EXPENSE_CATEGORIES.includes(category as (typeof EXPENSE_CATEGORIES)[number]) ? [...EXPENSE_CATEGORIES] : [...EXPENSE_CATEGORIES, category];

  function save() {
    const sen = parseToSen(amount);
    if (!sen || sen <= 0) return setErr('Enter an amount, e.g. 12.50');
    const ts = fromFormFields(date || start.date, start.time, TZ);
    if (ts == null) return setErr('Pick a valid date');
    const row = {
      id: initial.id ?? newId(),
      memberId: initial.memberId || memberId,
      scope,
      ts,
      item: item.trim() || category,
      merchant: merchant.trim(),
      category,
      amountSen: sen,
      currency: 'MYR',
      notes: notes.trim(),
      ...(isNew ? { source: 'manual' } : {}),
    };
    commitWithUndo([{ t: 'upsert', table: 'expenses', row }], isNew ? `Added ${formatRM(sen)}` : 'Spend updated');
    onClose();
  }
  function remove(alsoMeals: boolean) {
    if (!initial.id) return;
    commitWithUndo(deleteExpenseOps(initial.id, tables.meals, alsoMeals), alsoMeals ? 'Spend and meal deleted' : 'Spend deleted');
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'Add a spend' : 'Edit spend'}
      footer={
        asking ? (
          <div className="space-y-2">
            <p className="text-sm text-ink-2">This spend is linked to a logged meal. Delete the meal too?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => remove(false)}>Spend only</Button>
              <Button variant="danger" onClick={() => remove(true)}>Both</Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex gap-2">
            {!isNew && (
              <Button variant="danger" aria-label="Delete spend" onClick={() => (linkedMeals.length ? setAsking(true) : remove(false))}>
                <Trash2 size={16} />
              </Button>
            )}
            <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
          </div>
        )
      }
    >
      <Field label="Amount (RM)">
        <Input inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="What">
        <Input name="item" autoComplete="off" value={item} placeholder="e.g. Petrol…" onChange={(e) => setItem(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Date">
          <DateInput value={date} onChange={setDate} max={dayKey(Date.now(), TZ)} />
        </Field>
      </div>
      <Field label="Shop (optional)">
        <Input name="merchant" autoComplete="off" value={merchant} placeholder="e.g. Petronas…" onChange={(e) => setMerchant(e.target.value)} />
      </Field>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Who is it for?</span>
        <Segmented aria-label="Who is it for?" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'Just me' }, { value: 'household', label: 'Household' }]} />
      </div>
      <Field label="Note (optional)">
        <Input name="notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------

function BudgetsSheet({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const { tables } = useApp();
  const list = tables.budgets.filter((b) => !b.memberId || b.memberId === memberId);
  const [edit, setEdit] = useState<Partial<Budget> | null>(null);

  if (edit) return <BudgetEditor initial={edit} memberId={memberId} onDone={() => setEdit(null)} />;
  return (
    <Sheet open onClose={onClose} title="Budgets" footer={<Button variant="primary" className="w-full" onClick={() => setEdit({ period: 'monthly' })}><Plus size={16} /> Add a budget</Button>}>
      {list.length === 0 ? (
        <p className="py-4 text-sm text-ink-3">No budgets yet. Household budgets count groceries and household spends; personal budgets count only your own spends.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => setEdit(b)} className="flex w-full items-center gap-3 py-3 text-left text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{budgetName(b)}</span>
                <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{formatRM(b.limitSen)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function BudgetEditor({ initial, memberId, onDone }: { initial: Partial<Budget>; memberId: string; onDone: () => void }) {
  const [who, setWho] = useState<'household' | 'me'>(initial.id && !initial.memberId ? 'household' : initial.memberId ? 'me' : 'household');
  const [category, setCategory] = useState(initial.category ?? '');
  const [period, setPeriod] = useState<BudgetPeriod>(initial.period ?? 'monthly');
  const [limit, setLimit] = useState(initial.limitSen ? senToInput(initial.limitSen) : '');
  const [err, setErr] = useState<string | null>(null);

  function save() {
    const sen = parseToSen(limit);
    if (!sen || sen <= 0) return setErr('Enter a limit, e.g. 800');
    commit([{ t: 'upsert', table: 'budgets', row: { id: initial.id ?? newId(), memberId: who === 'me' ? memberId : '', category, period, limitSen: sen } }]);
    toast('Budget saved');
    onDone();
  }

  return (
    <Sheet
      open
      onClose={onDone}
      title={initial.id ? 'Edit budget' : 'New budget'}
      footer={
        <div className="flex gap-2">
          {initial.id && (
            <Button
              variant="danger"
              aria-label="Delete budget"
              onClick={() => {
                commitWithUndo([{ t: 'delete', table: 'budgets', id: initial.id! }], 'Budget deleted');
                onDone();
              }}
            >
              <Trash2 size={16} />
            </Button>
          )}
          <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
        </div>
      }
    >
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Whose spending</span>
        <Segmented aria-label="Whose spending" value={who} onChange={setWho} options={[{ value: 'household', label: 'Household' }, { value: 'me', label: 'Just me' }]} />
      </div>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">How often</span>
        <Segmented aria-label="How often" value={period} onChange={setPeriod} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
      </div>
      <Field label="Category" hint={who === 'household' ? 'Grocery purchases count as Groceries.' : undefined}>
        <Select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Everything</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Field>
      <Field label="Limit (RM)">
        <Input inputMode="decimal" name="limit" autoComplete="off" className="tabular-nums" value={limit} placeholder="e.g. 800…" onChange={(e) => setLimit(e.target.value)} />
      </Field>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

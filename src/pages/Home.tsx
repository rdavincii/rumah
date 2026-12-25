import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Package, Plus } from 'lucide-react';
import { useApp, useForecasts, useMe, type ItemWithForecast } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { ArrangeFooter, PageHeader, useShoppingCount } from '@/components/Layout';
import { openAdd } from '@/components/AddSheet';
import { ArrangeSheet } from '@/components/Arrange';
import { ChoreRow } from '@/components/ChoreRow';
import { CountFigure, Gauge } from '@/components/Dots';
import { Shelf } from '@/components/Shelf';
import { SORT_ITEM, SortableList } from '@/components/Sortable';
import { Button, Card, Empty, IconButton, SectionTitle, cx } from '@/components/ui';
import { normalizeLayout, TODAY_SECTIONS, TRACKERS, useTodayLayout, type TodayKey, type TrackerKey } from '@/lib/todayLayout';
import { toggleHidden } from '@/lib/order';
import { choreStatus, sortChores } from '@/lib/chores';
import { monthKey, monthLabel } from '@/lib/dates';
import { rm } from '@/lib/format';
import { useSettings } from '@/lib/me/data';
import { useWide } from '@/lib/useMedia';
import { PlanRow } from '@/features/me/planner/PlanRow';
import { usePlans } from '@/features/me/planner/planData';
import '@/features/me/me.css';
import { inView, spendEntries } from '@/pages/money/model';
import { TZ } from '@/pages/food/useFood';
import { DayShelf } from './today/DayShelf';

/** What needs you first: gone off, out, about to go off, low; then what you reach for most. */
export function shelfPicks(all: readonly ItemWithForecast[], limit: number): { picks: ItemWithForecast[]; low: number; expiring: number; soon: number } {
  const rank = ({ f }: ItemWithForecast) => (f.expiry === 'expired' ? 0 : f.status === 'out' ? 1 : f.expiry ? 2 : f.status === 'low' ? 3 : 9);
  const urgent = all
    .filter((x) => rank(x) < 9)
    .sort((a, b) => rank(a) - rank(b) || (a.f.daysToExpiry ?? a.f.daysLeft ?? 99) - (b.f.daysToExpiry ?? b.f.daysLeft ?? 99) || a.item.name.localeCompare(b.item.name));
  const inUse = all.filter((x) => rank(x) === 9 && x.f.lastUsed).sort((a, b) => b.f.lastUsed!.localeCompare(a.f.lastUsed!));
  return {
    picks: [...urgent, ...inUse].slice(0, limit),
    low: all.filter(({ f }) => f.status === 'out' || f.status === 'low').length,
    expiring: all.filter(({ f }) => f.expiry).length,
    soon: all.filter(({ f }) => f.status === 'soon').length,
  };
}

export function HomePage() {
  const { tables } = useApp();
  const me = useMe();
  const { openItemForm } = useSheets();
  const [layout, saveLayout] = useTodayLayout(me?.id ?? '');
  const [arranging, setArranging] = useState(false);

  const blocks: Record<TodayKey, ReactNode> = {
    day: <DayShelf trackers={layout.trackers.filter((k) => !layout.off.includes(k))} />,
    todo: <TodoBlock />,
    shelf: tables.items.length > 0 ? <KitchenBlock /> : null,
    groceries: <GroceriesBlock />,
  };
  const shown = layout.order.filter((k) => !layout.hidden.includes(k));
  // On a laptop the page has two sides: the person on the left, the household on the right.
  const wide = useWide();
  const left = shown.filter((k) => k === 'day' || k === 'todo');
  const right = shown.filter((k) => k !== 'day' && k !== 'todo');
  const columns = wide && left.length && right.length ? [left, right] : [shown];

  return (
    <>
      <PageHeader title={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).replace(/^(\w+) /, '$1, ')} main />

      {tables.items.length === 0 && (
        <Card className="mb-6">
          <Empty
            icon={<Package size={28} />}
            figure="drawer"
            title="Nothing in stock yet"
            body="Add the things you buy regularly, or scan a barcode or receipt to get started."
            action={
              <Button variant="primary" onClick={() => openItemForm()}>
                Add first item
              </Button>
            }
          />
        </Card>
      )}

      <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-14')}>
        {columns.map((keys, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-9 *:empty:hidden">
            {keys.map((k) => (
              <div key={k}>{blocks[k]}</div>
            ))}
          </div>
        ))}
      </div>

      <ArrangeFooter onClick={() => setArranging(true)} />

      {arranging && (
        <ArrangeSheet
          title="Arrange Today"
          entries={TODAY_SECTIONS}
          order={layout.order}
          hidden={layout.hidden}
          onReorder={(ids) => saveLayout((l) => ({ ...l, order: ids as TodayKey[] }))}
          onToggle={(k) => saveLayout((l) => ({ ...l, hidden: toggleHidden(l, k as TodayKey).hidden }))}
          onReset={() => saveLayout(() => normalizeLayout(null))}
          onClose={() => setArranging(false)}
        >
          <h3 className="mb-2 mt-6 text-[15px] font-semibold">In “Your day”</h3>
          <Card className="bg-muted/40">
            <SortableList
              className="divide-y divide-line"
              itemClassName={SORT_ITEM}
              items={layout.trackers.map((k) => TRACKERS.find((t) => t.key === k)!)}
              getId={(t) => t.key}
              getLabel={(t) => t.label}
              onReorder={(ids) => saveLayout((l) => ({ ...l, trackers: ids as TrackerKey[] }))}
              renderItem={(t, { handle }) => {
                const off = layout.off.includes(t.key);
                return (
                  <div className="flex min-h-13 items-center gap-1 px-1 py-1">
                    <IconButton
                      label={off ? `Show ${t.label}` : `Hide ${t.label}`}
                      aria-pressed={!off}
                      onClick={() => saveLayout((l) => ({ ...l, off: l.off.includes(t.key) ? l.off.filter((x) => x !== t.key) : [...l.off, t.key] }))}
                    >
                      {off ? <EyeOff size={18} /> : <Eye size={18} className="text-accent" />}
                    </IconButton>
                    <span className={cx('min-w-0 flex-1 truncate text-[15px]', off ? 'text-ink-3 line-through' : 'font-medium')}>{t.label}</span>
                    {handle}
                  </div>
                );
              }}
            />
          </Card>
        </ArrangeSheet>
      )}
    </>
  );
}

const linkCls = 'hit-44 text-[15px] font-medium text-accent';

/** The household's chores and your own to-dos that are due, in one list. */
function TodoBlock() {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const { today } = useSettings();
  const plans = usePlans();
  const chores = useMemo(() => sortChores(tables.chores.filter((c) => !c.archived && choreStatus(c).status !== 'upcoming')), [tables.chores]);
  const mine = useMemo(() => (me ? plans.all.filter((p) => (p.status === 'open' && p.plan_date < today) || p.plan_date === today) : []), [plans, today, me]);
  const open = chores.length + mine.filter((p) => p.status === 'open').length;
  const LIMIT = 6;
  // A long day still shows both kinds.
  const choreRows = chores.slice(0, Math.max(LIMIT - mine.length, Math.ceil(LIMIT / 2)));
  const planRows = mine.slice(0, LIMIT - choreRows.length);
  const more = chores.length + mine.length - choreRows.length - planRows.length;
  return (
    <div>
      <SectionTitle
        flush
        action={
          <Link to="/chores" className={linkCls}>
            All to-dos
          </Link>
        }
      >
        To-dos{open > 0 && <span className="ml-2 font-normal text-ink-3">{open}</span>}
      </SectionTitle>
      <Card>
        {choreRows.length + planRows.length === 0 ? (
          <div className="flex items-center gap-3 py-3 pl-4 pr-3">
            <p className="min-w-0 flex-1 text-[15px] text-ink-2">Nothing due today</p>
            <Button size="sm" onClick={openAdd}>
              <Plus size={16} aria-hidden="true" /> Add
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-line [--sep-inset:52px]">
            {choreRows.map((c) => (
              <li key={c.id}>
                <ChoreRow chore={c} onOpen={() => navigate('/chores')} />
              </li>
            ))}
            {planRows.map((p) => (
              <PlanRow key={p.id} plan={p} flat showDate={p.plan_date < today} />
            ))}
            {more > 0 && (
              <li>
                <Link to="/chores" className="flex h-11 items-center px-4 text-[15px] font-medium text-accent">
                  {more} more
                </Link>
              </li>
            )}
          </ul>
        )}
      </Card>
    </div>
  );
}

/** The few things that need you today, then the ones you used last. */
function KitchenBlock() {
  const forecasts = useForecasts();
  const { picks, low, expiring, soon } = useMemo(() => shelfPicks(forecasts, 24), [forecasts]);
  const said = [
    low > 0 && { to: '/inventory?filter=low', text: `${low} low or out` },
    expiring > 0 && { to: '/inventory?filter=expiring', text: `${expiring} to use soon` },
    soon > 0 && { to: '/shopping', text: `${soon} to buy this week` },
  ].filter((x): x is { to: string; text: string } => !!x);
  return (
    <div>
      <SectionTitle
        flush
        action={
          <Link to="/inventory" className={linkCls}>
            All stock
          </Link>
        }
      >
        Stock
      </SectionTitle>
      {said.length > 0 && (
        <p className="-mt-1 mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[15px] text-ink-2">
          {said.map((x) => (
            <Link key={x.text} to={x.to} className="hit-44 underline decoration-ink-3/50 underline-offset-4">
              {x.text}
            </Link>
          ))}
        </p>
      )}
      <Shelf items={picks} max={low + expiring > 4 ? 2 : 1} />
    </div>
  );
}

/** What the shopping list and this month's groceries come to. */
function GroceriesBlock() {
  const { tables } = useApp();
  const me = useMe();
  const toBuy = useShoppingCount();
  const months = useMemo(() => {
    const now = new Date();
    const keys: string[] = [];
    for (let i = 5; i >= 0; i--) keys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    const totals = new Map(keys.map((k) => [k, 0]));
    // The same entries as Money: each receipt once, plus groceries typed in as a spend.
    for (const e of spendEntries(tables.purchases, tables.expenses, TZ)) {
      if (e.category !== 'Groceries' || !inView(e, 'both', me?.id ?? '')) continue;
      const k = e.day.slice(0, 7);
      if (totals.has(k)) totals.set(k, totals.get(k)! + e.sen);
    }
    return keys.map((k) => ({ key: k, label: monthLabel(k), total: totals.get(k)! / 100 }));
  }, [tables.purchases, tables.expenses, me?.id]);
  const thisMonth = months[months.length - 1]!;
  const tile = 'flex min-w-0 flex-1 flex-col panel p-4';
  return (
    <div className="flex gap-3">
      <Link to="/shopping" className={tile}>
        <span className="text-[15px] font-medium text-ink-2">Shopping list</span>
        <CountFigure value={toBuy} size="lg" className="mb-1 mt-3" />
        <span className="mt-auto flex items-center gap-1 pt-2 text-[13px] text-ink-3">
          {toBuy === 0 ? 'All bought' : toBuy === 1 ? 'thing to buy' : 'things to buy'} <ArrowRight size={14} aria-hidden="true" />
        </span>
      </Link>
      <Link to="/spending" className={tile}>
        <span className="truncate text-[15px] font-medium text-ink-2">Groceries in {thisMonth.label}</span>
        <CountFigure value={thisMonth.total} format={(v) => `RM ${Math.round(v).toLocaleString('en-MY')}`} size="lg" className="mb-1 mt-3" />
        <MonthBars months={months} />
      </Link>
    </div>
  );
}

/** Six small month bars. Plain CSS, so the Today page does not load any chart code. */
function MonthBars({ months }: { months: { key: string; label: string; total: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.total));
  return (
    <span className="mt-auto flex items-end gap-1.5 pt-3" role="img" aria-label={`Groceries by month: ${months.map((m) => `${m.label} ${rm(m.total)}`).join(', ')}`}>
      {months.map((m, i) => (
        <Gauge key={m.key} fill={m.total / max} cols={2} rows={5} tone={i === months.length - 1 ? 'hot' : 'lit'} className="min-w-0 flex-1" />
      ))}
    </span>
  );
}

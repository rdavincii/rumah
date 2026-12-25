import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ClipboardCheck, Hourglass, Package } from 'lucide-react';
import { useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { PageHeader } from '@/components/Layout';
import { ItemCard, ItemThumb, StatusBadge } from '@/components/ItemCard';
import { ItemDetailsList, ItemGrid, ItemSmallGrid } from '@/components/ItemViews';
import { useViewMode, ViewToggle } from '@/components/ViewToggle';
import { VIEW_KEYS } from '@/components/viewMode';
import { ChoreRow } from '@/components/ChoreRow';
import { Button, Card, Empty, SectionTitle } from '@/components/ui';
import { ArrangeButton, ArrangeSheet } from '@/components/Arrange';
import { normalizeLayout, TODAY_SECTIONS, useTodayLayout, type TodayKey } from '@/lib/todayLayout';
import { toggleHidden } from '@/lib/order';
import { choreStatus, sortChores } from '@/lib/chores';
import { monthKey, monthLabel } from '@/lib/dates';
import { rm } from '@/lib/format';
import { TodayCheckin, TodayMeSummary, TodaySkincare, TodayWater, TodayWorkout, QuickAddAll } from '@/features/me/today';
import { TodayFoodCard, TodayKcalWidget } from '@/pages/food/TodayFoodCard';
import { inView, spendEntries } from '@/pages/money/model';
import { TZ } from '@/pages/food/useFood';

export function HomePage() {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const { openItemForm } = useSheets();
  const forecasts = useForecasts();

  const attention = useMemo(
    () =>
      forecasts
        .filter(({ f }) => f.status === 'out' || f.status === 'low')
        .sort((a, b) => (a.f.daysLeft ?? (a.item.qty <= 0 ? -1 : 999)) - (b.f.daysLeft ?? (b.item.qty <= 0 ? -1 : 999))),
    [forecasts],
  );
  const expiring = useMemo(
    () => forecasts.filter(({ f }) => f.expiry).sort((a, b) => (a.f.daysToExpiry ?? 0) - (b.f.daysToExpiry ?? 0)),
    [forecasts],
  );
  const soon = useMemo(() => forecasts.filter(({ f }) => f.status === 'soon'), [forecasts]);

  const chores = useMemo(() => sortChores(tables.chores.filter((c) => !c.archived)), [tables.chores]);
  const dueChores = chores.filter((c) => choreStatus(c).status !== 'upcoming');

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

  const [layout, saveLayout] = useTodayLayout(me?.id ?? '');
  const [arranging, setArranging] = useState(false);
  const [view, setView] = useViewMode(VIEW_KEYS.home);
  const toggle = <ViewToggle value={view} onChange={setView} />;
  const lowCount = view === 'small' ? 6 : view === 'grid' ? 4 : 3;
  const soonCount = view === 'small' ? 6 : 4;

  const blocks: Record<TodayKey, ReactNode> = {
    stats: (
      <div className="grid grid-cols-3 gap-2">
        <StatChip icon={<Hourglass size={18} />} value={expiring.length} label="expiring" onClick={() => navigate('/inventory?filter=expiring')} />
        <StatChip icon={<ArrowDown size={18} />} value={attention.length} label="running low" onClick={() => navigate('/inventory?filter=low')} />
        <StatChip icon={<ClipboardCheck size={18} />} value={dueChores.length} label="chores due" onClick={() => navigate('/chores')} />
      </div>
    ),
    quickadd: <QuickAddAll />,
    me: <TodayMeSummary />,
    food: <TodayFoodCard />,
    skincare: (
      <div className="grid grid-cols-2 gap-3">
        <TodaySkincare compact />
        <TodayCheckin compact journal />
      </div>
    ),
    workout: <TodayWorkout />,
    water: (
      <div className="grid grid-cols-2 gap-3">
        <TodayKcalWidget />
        <TodayWater compact />
      </div>
    ),
    low:
      attention.length > 0 ? (
        <div>
          <SectionTitle
            action={
              <div className="flex items-center gap-2">
                {attention.length > lowCount && (
                  <button className="hit-44 text-sm font-medium text-accent" onClick={() => navigate('/inventory?filter=low')}>
                    See all <span className="tabular-nums">{attention.length}</span>
                  </button>
                )}
                {toggle}
              </div>
            }
          >
            Running low
          </SectionTitle>
          {view === 'small' ? (
            <ItemSmallGrid items={attention.slice(0, lowCount)} />
          ) : view === 'grid' ? (
            <ItemGrid items={attention.slice(0, lowCount)} />
          ) : view === 'details' ? (
            <ItemDetailsList items={attention.slice(0, lowCount)} />
          ) : (
          <div className="space-y-2.5">
            {attention.slice(0, lowCount).map((x) => (
              <ItemCard key={x.item.id} {...x} />
            ))}
          </div>
          )}
        </div>
      ) : null,
    expiring:
      expiring.length > 0 ? (
        <div>
          <SectionTitle action={attention.length === 0 || layout.hidden.includes('low') ? toggle : undefined}>Use soon</SectionTitle>
          {view === 'small' ? (
            <ItemSmallGrid items={expiring.slice(0, soonCount)} />
          ) : view === 'grid' ? (
            <ItemGrid items={expiring.slice(0, 4)} />
          ) : view === 'details' ? (
            <ItemDetailsList items={expiring.slice(0, 4)} />
          ) : (
          <Card className="divide-y divide-line">
            {expiring.slice(0, 4).map(({ item, f }) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                className="flex cursor-pointer items-center gap-3 px-4 py-2.5"
                onClick={() => navigate(`/item/${item.id}`)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/item/${item.id}`);
                  }
                }}
              >
                <ItemThumb item={item} size={36} />
                <p className="min-w-0 flex-1 truncate text-[15px] font-medium">{item.name}</p>
                <StatusBadge f={f} />
              </div>
            ))}
          </Card>
          )}
        </div>
      ) : null,
    chores:
      chores.length > 0 ? (
        <div>
          <SectionTitle
            action={
              <button className="hit-44 text-sm font-medium text-accent" onClick={() => navigate('/chores')}>
                All chores
              </button>
            }
          >
            Chores today
          </SectionTitle>
          <Card className="divide-y divide-line [--sep-inset:54px]">
            {dueChores.length === 0 ? (
              <p className="px-4 py-4 text-sm text-ink-3">All caught up. Nothing due today.</p>
            ) : (
              dueChores.slice(0, 5).map((c) => <ChoreRow key={c.id} chore={c} onOpen={() => navigate('/chores')} />)
            )}
          </Card>
          {soon.length > 0 && (
            <p className="mt-3 text-center text-xs text-ink-3">
              {soon.length} more item{soon.length === 1 ? '' : 's'} will need buying within a week.
            </p>
          )}
        </div>
      ) : null,
    groceries: (
      <div>
        <SectionTitle>Groceries this month</SectionTitle>
        <Card className="flex items-end justify-between gap-4 p-4" onClick={() => navigate('/spending')}>
          <div>
            <p className="text-sm text-ink-3">{monthLabel(thisMonth.key, true)}</p>
            <p className="font-rounded mt-0.5 text-[28px] font-semibold tracking-tight tabular-nums">{rm(thisMonth.total)}</p>
          </div>
          <MonthBars months={months} />
        </Card>
      </div>
    ),
  };

  return (
    <>
      <PageHeader
        title={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).replace(/^(\w+) /, '$1, ')}
        main
        sort={<ArrangeButton label="Arrange Today" onClick={() => setArranging(true)} />}
      />

      {tables.items.length === 0 && (
        <Card className="mb-4">
          <Empty
            icon={<Package size={28} />}
            figure="drawer"
            title="Nothing tracked yet"
            body="Add the things you buy regularly, or scan a barcode or receipt to get started."
            action={
              <Button variant="primary" onClick={() => openItemForm()}>
                Add first item
              </Button>
            }
          />
        </Card>
      )}

      <div className="flex flex-col gap-3 *:empty:hidden">
        {layout.order
          .filter((k) => !layout.hidden.includes(k))
          .map((k) => (
            <div key={k}>{blocks[k]}</div>
          ))}
      </div>

      {arranging && (
        <ArrangeSheet
          title="Arrange Today"
          hint="Drag the handles to move cards."
          entries={TODAY_SECTIONS}
          order={layout.order}
          hidden={layout.hidden}
          onReorder={(ids) => saveLayout((l) => ({ ...l, order: ids as TodayKey[] }))}
          onToggle={(k) => saveLayout((l) => toggleHidden(l, k as TodayKey))}
          onReset={() => saveLayout(() => normalizeLayout(null))}
          onClose={() => setArranging(false)}
        />
      )}
    </>
  );
}

/** Six small month bars. Plain CSS, so the Today page does not load the charting library. */
function MonthBars({ months }: { months: { key: string; label: string; total: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.total));
  return (
    <div
      className="flex h-20 w-40 shrink-0 items-stretch gap-1"
      role="img"
      aria-label={`Groceries by month: ${months.map((m) => `${m.label} ${rm(m.total)}`).join(', ')}`}
    >
      {months.map((m, i) => (
        <div key={m.key} className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <div className="flex w-full flex-1 items-end">
            <div
              className={`w-full rounded-t-[4px] ${i === months.length - 1 ? 'bg-accent' : 'bg-muted'}`}
              style={{ height: m.total > 0 ? `${Math.max(4, (m.total / max) * 100)}%` : 2 }}
            />
          </div>
          <span className="text-[11px] leading-none text-ink-3">{m.label}</span>
        </div>
      ))}
    </div>
  );
}

function StatChip({ icon, value, label, onClick }: { icon: ReactNode; value: number; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-surface px-3 py-2.5 text-left transition active:opacity-60"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="shrink-0 text-accent">{icon}</span>
        <span className="font-rounded text-[22px] font-semibold leading-none tabular-nums">{value}</span>
      </span>
      <span className="block truncate text-[13px] font-medium text-ink-3">{label}</span>
    </button>
  );
}

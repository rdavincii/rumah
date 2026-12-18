import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUpDown, ChevronDown, ChevronUp, ClipboardCheck, Eye, EyeOff, Hourglass, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, XAxis } from 'recharts';
import { useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { PageHeader } from '@/components/Layout';
import { ItemCard, ItemThumb, StatusBadge } from '@/components/ItemCard';
import { ItemDetailsList, ItemGrid } from '@/components/ItemViews';
import { useViewMode, ViewToggle } from '@/components/ViewToggle';
import { VIEW_KEYS } from '@/components/viewMode';
import { ChoreRow } from '@/components/ChoreRow';
import { Button, Card, Empty, IconButton, SectionTitle, Sheet, cx } from '@/components/ui';
import { moveKey, normalizeLayout, TODAY_SECTIONS, useTodayLayout, type TodayKey, type TodayLayout } from '@/lib/todayLayout';
import { choreStatus, sortChores } from '@/lib/chores';
import { monthKey, monthLabel } from '@/lib/dates';
import { greeting, rm } from '@/lib/format';
import { TodayCheckin, TodayGame, TodayHabits, TodaySkincare, TodayWater, TodayWorkout, QuickAddAll } from '@/features/me/today';
import { TodayFoodCard } from '@/pages/food/TodayFoodCard';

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
    for (const p of tables.purchases) {
      const k = p.date.slice(0, 7);
      if (totals.has(k)) totals.set(k, totals.get(k)! + (p.total || 0));
    }
    return keys.map((k) => ({ key: k, label: monthLabel(k), total: Math.round(totals.get(k)! * 100) / 100 }));
  }, [tables.purchases]);
  const thisMonth = months[months.length - 1]!;

  const firstName = me?.name.split(' ')[0] ?? 'there';
  const [layout, saveLayout] = useTodayLayout(me?.id ?? '');
  const [arranging, setArranging] = useState(false);
  const [view, setView] = useViewMode(VIEW_KEYS.home);
  const toggle = <ViewToggle value={view} onChange={setView} />;
  const lowCount = view === 'grid' ? 4 : 3;

  const blocks: Record<TodayKey, ReactNode> = {
    stats: (
      <div className="grid grid-cols-3 gap-2">
        <StatChip icon={<Hourglass size={18} />} value={expiring.length} label="expiring" onClick={() => navigate('/inventory?filter=expiring')} />
        <StatChip icon={<ArrowDown size={18} />} value={attention.length} label="running low" onClick={() => navigate('/inventory?filter=low')} />
        <StatChip icon={<ClipboardCheck size={18} />} value={dueChores.length} label="chores due" onClick={() => navigate('/chores')} />
      </div>
    ),
    quickadd: <QuickAddAll />,
    checkin: <TodayCheckin />,
    game: <TodayGame />,
    habits: <TodayHabits />,
    food: <TodayFoodCard />,
    skincare: <TodaySkincare />,
    workout: <TodayWorkout />,
    water: <TodayWater />,
    low:
      attention.length > 0 ? (
        <div>
          <SectionTitle
            action={
              <div className="flex items-center gap-2">
                {attention.length > lowCount && (
                  <button className="text-sm font-medium text-accent" onClick={() => navigate('/inventory?filter=low')}>
                    See all <span className="tabular-nums">{attention.length}</span>
                  </button>
                )}
                {toggle}
              </div>
            }
          >
            Running low
          </SectionTitle>
          {view === 'grid' ? (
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
          {view === 'grid' ? (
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
                className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5"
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
              <button className="text-sm font-medium text-accent" onClick={() => navigate('/chores')}>
                All chores
              </button>
            }
          >
            Chores today
          </SectionTitle>
          <Card className="divide-y divide-line">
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
            <p className="mt-0.5 text-[28px] font-semibold tracking-tight tabular-nums">{rm(thisMonth.total)}</p>
          </div>
          <div className="h-20 w-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={months} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: 'var(--ink-3)' }} interval={0} />
                <Bar dataKey="total" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {months.map((m, i) => (
                    <Cell key={m.key} fill={i === months.length - 1 ? 'var(--accent)' : 'var(--muted)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    ),
  };

  return (
    <>
      <PageHeader
        title={
          <>
            {greeting()},
            <br />
            {firstName}
          </>
        }
        actions={
          <>
            <IconButton label="Arrange Today" onClick={() => setArranging(true)}>
              <ArrowUpDown size={20} />
            </IconButton>
            <IconButton label="Settings" onClick={() => navigate('/settings')}>
              <SettingsIcon size={20} />
            </IconButton>
          </>
        }
      />

      {tables.items.length === 0 && (
        <Card className="mb-4">
          <Empty
            icon={<Sparkles size={28} />}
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

      <div className="flex flex-col gap-2.5 *:empty:hidden">
        {layout.order
          .filter((k) => !layout.hidden.includes(k))
          .map((k) => (
            <div key={k}>{blocks[k]}</div>
          ))}
      </div>

      {arranging && <ArrangeSheet layout={layout} onChange={saveLayout} onClose={() => setArranging(false)} />}
    </>
  );
}

function ArrangeSheet({ layout, onChange, onClose }: { layout: TodayLayout; onChange: (change: (l: TodayLayout) => TodayLayout) => void; onClose: () => void }) {
  const label = (k: TodayKey) => TODAY_SECTIONS.find((s) => s.key === k)?.label ?? k;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Arrange Today"
      footer={
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => confirm('Reset Today to the default layout?') && onChange(() => normalizeLayout(null))}>
            Reset
          </Button>
          <Button variant="primary" className="flex-1" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <p className="-mt-1 mb-3 text-sm text-ink-3">Move cards up or down. Tap the eye to hide one you don’t use.</p>
      <ul className="divide-y divide-line">
        {layout.order.map((k, i) => {
          const hidden = layout.hidden.includes(k);
          return (
            <li key={k} className="flex items-center gap-1 py-1.5">
              <span className={cx('min-w-0 flex-1 truncate text-[15px]', hidden ? 'text-ink-3 line-through' : 'font-medium')}>{label(k)}</span>
              <IconButton label={hidden ? `Show ${label(k)}` : `Hide ${label(k)}`} onClick={() => onChange((l) => ({ ...l, hidden: l.hidden.includes(k) ? l.hidden.filter((h) => h !== k) : [...l.hidden, k] }))}>
                {hidden ? <EyeOff size={18} /> : <Eye size={18} />}
              </IconButton>
              <IconButton label={`Move ${label(k)} up`} disabled={i === 0} onClick={() => onChange((l) => ({ ...l, order: moveKey(l.order, k, -1) }))}>
                <ChevronUp size={20} />
              </IconButton>
              <IconButton label={`Move ${label(k)} down`} disabled={i === layout.order.length - 1} onClick={() => onChange((l) => ({ ...l, order: moveKey(l.order, k, 1) }))}>
                <ChevronDown size={20} />
              </IconButton>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

function StatChip({ icon, value, label, onClick }: { icon: ReactNode; value: number; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-2xl bg-muted px-3 py-2.5 text-left transition active:scale-[0.98]"
    >
      <span className="text-accent">{icon}</span>
      <span className="min-w-0">
        <span className="block text-lg font-semibold leading-none tabular-nums">{value}</span>
        <span className="mt-1 block truncate text-[11px] text-ink-2">{label}</span>
      </span>
    </button>
  );
}

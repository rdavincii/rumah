import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ClipboardCheck, Hourglass, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, XAxis } from 'recharts';
import { useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { PageHeader } from '@/components/Layout';
import { ItemCard, ItemThumb, StatusBadge } from '@/components/ItemCard';
import { ChoreRow } from '@/components/ChoreRow';
import { Button, Card, Empty, IconButton, SectionTitle } from '@/components/ui';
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
          <IconButton label="Settings" onClick={() => navigate('/settings')}>
            <SettingsIcon size={20} />
          </IconButton>
        }
      />

      <div className="grid grid-cols-3 gap-2">
        <StatChip icon={<Hourglass size={18} />} value={expiring.length} label="expiring" onClick={() => navigate('/inventory?filter=expiring')} />
        <StatChip icon={<ArrowDown size={18} />} value={attention.length} label="running low" onClick={() => navigate('/inventory?filter=low')} />
        <StatChip icon={<ClipboardCheck size={18} />} value={dueChores.length} label="chores due" onClick={() => navigate('/chores')} />
      </div>

      <div className="mt-4">
        <QuickAddAll />
      </div>

      <SectionTitle>Your day</SectionTitle>
      <div className="space-y-2.5">
        <TodayCheckin />
        <TodayGame />
        <TodayHabits />
        <TodayFoodCard />
        <TodaySkincare />
        <TodayWorkout />
        <TodayWater />
      </div>

      {tables.items.length === 0 && (
        <Card className="mt-6">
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

      {attention.length > 0 && (
        <>
          <SectionTitle
            action={
              attention.length > 3 && (
                <button className="text-sm font-medium text-accent" onClick={() => navigate('/inventory?filter=low')}>
                  See all {attention.length}
                </button>
              )
            }
          >
            Running low
          </SectionTitle>
          <div className="space-y-2.5">
            {attention.slice(0, 3).map((x) => (
              <ItemCard key={x.item.id} {...x} />
            ))}
          </div>
        </>
      )}

      {expiring.length > 0 && (
        <>
          <SectionTitle>Use soon</SectionTitle>
          <Card className="divide-y divide-line">
            {expiring.slice(0, 4).map(({ item, f }) => (
              <div key={item.id} className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5" onClick={() => navigate(`/item/${item.id}`)}>
                <ItemThumb item={item} size={36} />
                <p className="min-w-0 flex-1 truncate text-[15px] font-medium">{item.name}</p>
                <StatusBadge f={f} />
              </div>
            ))}
          </Card>
        </>
      )}

      {chores.length > 0 && (
        <>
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
        </>
      )}

      {soon.length > 0 && (
        <p className="mt-4 text-center text-xs text-ink-3">
          {soon.length} more item{soon.length === 1 ? '' : 's'} will need buying within a week.
        </p>
      )}

      <SectionTitle>Groceries this month</SectionTitle>
      <Card className="flex items-end justify-between gap-4 p-4" onClick={() => navigate('/spending')}>
        <div>
          <p className="text-sm text-ink-3">{monthLabel(thisMonth.key, true)}</p>
          <p className="mt-0.5 text-[28px] font-semibold tracking-tight">{rm(thisMonth.total)}</p>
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
    </>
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
        <span className="block text-lg font-semibold leading-none">{value}</span>
        <span className="mt-1 block truncate text-[11px] text-ink-2">{label}</span>
      </span>
    </button>
  );
}

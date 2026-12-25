import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ChevronLeft, ChevronRight, Check, Minus, Trash2 } from 'lucide-react';
import { useRows } from '@/lib/me/data';
import { useSettings } from '@/lib/me/data';
import { archiveHabit, clearCompletion, completionId, deleteHabit, logHabitValue, restoreHabit, setCompletion, skipHabit } from '@/lib/me/actions';
import { Button, IconButton } from '@/features/me/ui/Button';
import { Card, Section } from '@/features/me/ui/Card';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { Bars, Readout, useScrub } from '@/components/Chart';
import { CountFigure } from '@/components/Dots';
import { growth, flowerOf } from '@/lib/me/garden';
import { Sheet } from '@/features/me/ui/Sheet';
import { TextInput } from '@/features/me/ui/Field';
import { selectOnFocusProps } from '@/lib/decimal';
import { useConfirm } from '@/features/me/ui/Confirm';
import { cn } from '@/features/me/ui/cn';
import { toast } from '@/lib/me/toast';
import { addDays, addMonths, formatDate, monthName, parts, startOfWeek, endOfWeek, startOfMonth, endOfMonth, type LocalDate } from '@/lib/me/dates';
import { monthGrid, weekdayLabelsLong } from '@/lib/me/calendar';
import { dayState as libDayState, rangeStats, type DayState } from '@/lib/me/streaks';
import { Flower } from './Flower';
import { doneDays } from './Garden';
import { HabitForm } from './HabitForm';
import { STATE_LABEL, describeSchedule, habitStreak, useHabitData } from './habitData';

const pct = (r: number | null) => (r === null ? 'Not due' : `${Math.round(r * 100)}%`);

export function HabitDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { ctx, today, weekStart } = useSettings();
  const all = useRows('habits');
  const data = useHabitData();
  const habit = all.find(h => h.id === id);
  const [month, setMonth] = useState<LocalDate>(today);
  const [editing, setEditing] = useState(false);
  const [dayOpen, setDayOpen] = useState<LocalDate | null>(null);
  const [amount, setAmount] = useState('');

  const map = habit ? data.mapFor(habit.id) : new Map();
  const grid = useMemo(() => monthGrid(month, weekStart), [month, weekStart]);

  const scrub = useScrub(8);
  const stats = useMemo(() => {
    if (!habit) return null;
    const m = data.mapFor(habit.id);
    const s = habitStreak(habit, m, today, weekStart);
    const last7 = rangeStats(habit, m, addDays(today, -6), today, today, weekStart);
    const last30 = rangeStats(habit, m, addDays(today, -29), today, today, weekStart);
    const thisWeek = rangeStats(habit, m, startOfWeek(today, weekStart), endOfWeek(today, weekStart), today, weekStart);
    const thisMonth = rangeStats(habit, m, startOfMonth(today), endOfMonth(today), today, weekStart);
    const total = [...m.values()].filter(c => c.status === 'done').length;
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const ws = addDays(startOfWeek(today, weekStart), -7 * (7 - i));
      return { ws, ...rangeStats(habit, m, ws, addDays(ws, 6), today, weekStart) };
    });
    return { s, last7, last30, thisWeek, thisMonth, total, weeks };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habit, data, today, weekStart]);

  if (!habit || !stats) {
    return <div className="py-10 text-center space-y-3"><p className="text-ink-2">That habit doesn’t exist (it may have been deleted on another device).</p><Link to="/me/habits" className="text-accent font-medium">Back to habits</Link></div>;
  }

  const numeric = habit.target_value != null;
  const g = growth(doneDays(habit, data, today));
  const unitOf = (n: number) => (stats.s.unit === 'weeks' ? (n === 1 ? 'week' : 'weeks') : n === 1 ? 'day' : 'days');
  const share = (r: { done: number; scheduled: number }) => (r.scheduled ? `${r.done} of ${r.scheduled}` : 'Nothing due yet');
  const wk = scrub.at != null ? stats.weeks[scrub.at]! : null;
  const dayState = (d: LocalDate): DayState => libDayState(habit, d, map, today);

  async function remove() {
    const ok = await confirm({ title: 'Delete this habit?', message: 'This permanently deletes the habit and all of its history. If you just want to pause it, archive it instead.', confirmLabel: 'Delete forever', danger: true });
    if (!ok) return;
    deleteHabit(ctx, habit!.id);
    toast('Habit deleted');
    navigate('/me/habits', { replace: true });
  }

  const { y, m } = parts(month);
  const labels = weekdayLabelsLong(weekStart);

  return (
    <div className="space-y-8">
      <div>
        <MeHeader title={habit.name} back="/me/habits" backLabel="Habits" actions={<Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>} />
        <div className="flex items-end gap-5">
          <div className="w-20 shrink-0"><Flower stage={g.stage} species={flowerOf(habit)} resting={map.get(today)?.status !== 'done'} /></div>
          <div className="min-w-0 flex-1 pb-1">
            <p className="mb-2"><CountFigure value={stats.s.current} format={v => `${Math.round(v)} ${unitOf(stats.s.current)} in a row`} size="xl" /></p>
            <p className="text-[15px] text-ink-2">{stats.s.best > stats.s.current ? `Best was ${stats.s.best} ${unitOf(stats.s.best)}` : stats.s.best > 0 ? 'Your best so far' : 'Tick it once to start'}</p>
            <p className="text-[13px] text-ink-3">{describeSchedule(habit)}{numeric ? `, ${habit.target_value}${habit.target_unit ? ' ' + habit.target_unit : ''} a day` : ''}{habit.archived_at ? ', archived' : ''}</p>
          </div>
        </div>
        <p className="mt-2 text-[13px] text-ink-3">{g.name}{g.toNext != null && `, ${g.toNext} more ${g.toNext === 1 ? 'day' : 'days'} to ${g.nextName!.toLowerCase()}`}</p>
        {habit.description && <p className="mt-2 text-[15px] text-ink-2">{habit.description}</p>}
      </div>

      <Section title="History">
        <Card className="p-3 sm:p-4">
          <div className="flex items-center justify-between mb-2">
            <IconButton label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft size={20} /></IconButton>
            <h3 className="font-semibold" aria-live="polite">{monthName(m, true)} {y}</h3>
            <IconButton label="Next month" disabled={startOfMonth(month) >= startOfMonth(today)} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight size={20} /></IconButton>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-2 mb-1" aria-hidden>{labels.map(l => <span key={l}>{l}</span>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {grid.flat().map(({ date, inMonth }) => {
              const st = dayState(date);
              const future = date > today;
              return (
                <button key={date} type="button" disabled={future || !inMonth}
                  aria-label={`${formatDate(date, 'auto', { long: true })}: ${STATE_LABEL[st]}`}
                  onClick={() => { setDayOpen(date); const v = map.get(date)?.value; setAmount(v != null ? String(v) : ''); }}
                  className={cn('press relative aspect-square rounded-xl text-sm grid place-items-center border',
                    !inMonth && 'opacity-0 pointer-events-none',
                    st === 'done' && 'bg-accent text-accent-ink border-accent',
                    st === 'progress' && 'bg-accent-soft text-accent border-accent',
                    st === 'skipped' && 'bg-muted text-ink-2 border-line',
                    st === 'missed' && 'border-line text-ink',
                    st === 'pending' && 'border-accent text-ink',
                    (st === 'off' || st === 'upcoming') && 'border-transparent text-ink-2/60',
                    date === today && 'ring-2 ring-accent/40')}>
                  <span className="text-xs leading-none absolute top-1 left-1.5">{parts(date).d}</span>
                  {st === 'done' && <Check size={16} strokeWidth={3} className="check-draw" aria-hidden />}
                  {st === 'skipped' && <Minus size={16} aria-hidden />}
                  {st === 'progress' && <span className="size-2 rounded-full bg-accent" aria-hidden />}
                </button>
              );
            })}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-ink-2">
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-accent" /> Done</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-accent-soft border border-accent" /> Partly</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded bg-muted border border-line" /> Skipped</li>
            <li className="flex items-center gap-1.5"><span className="size-3 rounded border border-line" /> Not done</li>
          </ul>
        </Card>
      </Section>

      <Section title="Last 8 weeks">
        <Card className="p-4">
          {stats.weeks.every(w => w.rate === null) ? <p className="text-[15px] text-ink-2">Your weeks appear here after the first full one.</p> : (
            <>
              <Readout
                figure={wk ? pct(wk.rate) : pct(stats.last30.rate)}
                note={wk ? `${wk.rate === null ? 'nothing due' : `${wk.done} of ${wk.scheduled} done`} in the week of ${formatDate(wk.ws)}` : stats.last30.scheduled ? `${stats.last30.done} of ${stats.last30.scheduled} done in the last 30 days` : 'nothing due yet'}
              />
              <Bars
                label="Share done each week"
                cols={stats.weeks.map(w => ({ label: `${parts(w.ws).d} ${monthName(parts(w.ws).m)}`, value: w.rate === null ? null : w.rate * 100, spoken: `Week of ${formatDate(w.ws)}: ${w.rate === null ? 'nothing due' : `${w.done} of ${w.scheduled}`}` }))}
                scrub={scrub}
                mark={7}
                goal={100}
                tickText={v => `${v}%`}
                room={4}
                axis={42}
                height={112}
              />
            </>
          )}
          <dl className="mt-4 divide-y divide-line border-t border-sep text-[15px] [&>div]:flex [&>div]:min-h-11 [&>div]:items-center [&>div]:justify-between [&_dd]:font-medium [&_dt]:text-ink-2">
            <div><dt>Last 7 days</dt><dd>{share(stats.last7)}</dd></div>
            <div><dt>This month</dt><dd>{share(stats.thisMonth)}</dd></div>
            <div><dt>All time</dt><dd>{stats.total} done</dd></div>
          </dl>
        </Card>
      </Section>

      <div className="flex flex-wrap gap-3">
        {habit.archived_at
          ? <Button variant="secondary" icon={<ArchiveRestore size={18} />} onClick={() => { restoreHabit(ctx, habit.id); toast('Habit restored', { kind: 'success' }); }}>Restore</Button>
          : <Button variant="secondary" icon={<Archive size={18} />} onClick={() => { archiveHabit(ctx, habit.id); toast('Archived. Your history is kept.', { action: { label: 'Undo', run: () => restoreHabit(ctx, habit.id) } }); }}>Archive</Button>}
        <Button variant="ghost" className="text-danger" icon={<Trash2 size={18} />} onClick={remove}>Delete</Button>
      </div>

      <Sheet open={!!dayOpen} onClose={() => setDayOpen(null)} title={dayOpen ? formatDate(dayOpen, 'auto', { long: true }) : ''}>
        {dayOpen && (
          <div className="space-y-3">
            <p className="text-sm text-ink-2">Currently: <strong className="text-ink">{STATE_LABEL[dayState(dayOpen)]}</strong></p>
            <Button block onClick={() => { setCompletion(ctx, habit, dayOpen, { status: 'done', value: habit.target_value }); setDayOpen(null); }}>Mark done</Button>
            {numeric && (
              <form className="flex gap-2 items-end" onSubmit={e => { e.preventDefault(); const n = Number(amount.replace(',', '.')); if (Number.isFinite(n) && n >= 0) { logHabitValue(ctx, habit, dayOpen, n); setDayOpen(null); } }}>
                <div className="flex-1"><TextInput label={`Log an amount${habit.target_unit ? ` (${habit.target_unit})` : ''}`} inputMode="decimal" {...selectOnFocusProps} value={amount} onChange={e => setAmount(e.target.value)} /></div>
                <Button type="submit" variant="secondary">Save</Button>
              </form>
            )}
            <Button block variant="secondary" onClick={() => { skipHabit(ctx, habit, dayOpen); setDayOpen(null); }}>Skip this day</Button>
            {map.get(dayOpen) && <Button block variant="ghost" onClick={() => {
              const day = dayOpen;
              const prev = ctx.engine.get('habit_completions', completionId(ctx, habit.id, day));
              clearCompletion(ctx, habit.id, day);
              setDayOpen(null);
              if (prev && !prev.deleted_at) {
                const snap = { status: prev.status, value: prev.value, note: prev.note };
                toast('Day cleared', { action: { label: 'Undo', run: () => setCompletion(ctx, habit, day, snap) } });
              }
            }}>Clear this day</Button>}
          </div>
        )}
      </Sheet>

      {editing && <HabitForm open={editing} onClose={() => setEditing(false)} habit={habit} />}
    </div>
  );
}

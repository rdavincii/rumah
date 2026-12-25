// Habits as pots on the board. Tap a pot to tick it: the flower grows with every day you do it.
// The pot you touched opens underneath for the rest: an amount, this week, skip, history.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Plus, X } from 'lucide-react';
import { GaugeRow, useColumns } from '@/components/Shelf';
import { Button, IconButton, NumberInput, cx } from '@/components/ui';
import { toast } from '@/lib/me/toast';
import { play } from '@/lib/sfx';
import { clearCompletion, completionId, logHabitValue, setCompletion, skipHabit, toggleHabit } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import type { Habit } from '@/lib/me/db';
import { growth, flowerOf } from '@/lib/me/garden';
import { Flower } from './Flower';
import { doneDays } from './Garden';
import { WeekDots } from './WeekDots';
import { describeSchedule, habitStreak, habitToday, weekStates, type HabitData } from './habitData';

const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** A step that takes about eight taps to reach the target: 0.25 of 2 L, 5 of 30 min, 1 of 8 cups. */
export function habitStep(target: number): number {
  const raw = target / 8;
  if (!(raw > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2.5, 5, 10].map((m) => m * pow).reduce((a, b) => (Math.abs(Math.log(b / raw)) < Math.abs(Math.log(a / raw)) ? b : a));
}

export function HabitShelf({ habits, data }: { habits: Habit[]; data: HabitData }) {
  const [ref, cols] = useColumns(74);
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => {
    const out: Habit[][] = [];
    for (let i = 0; i < habits.length; i += cols) out.push(habits.slice(i, i + cols));
    return out;
  }, [habits, cols]);
  return (
    <div className="panel p-3">
    <div ref={ref} className="space-y-1">
      {rows.map((row) => {
        const current = row.find((h) => h.id === open);
        return (
          <div key={row[0]!.id}>
            <GaugeRow cols={cols}>
              {row.map((h) => (
                <Pot key={h.id} habit={h} data={data} open={open === h.id} onOpen={setOpen} />
              ))}
            </GaugeRow>
            {current && <PotDrawer key={current.id} habit={current} data={data} onClose={() => setOpen(null)} />}
          </div>
        );
      })}
    </div>
    </div>
  );
}

function Pot({ habit, data, open, onOpen }: { habit: Habit; data: HabitData; open: boolean; onOpen: (id: string | null) => void }) {
  const { ctx, today, weekStart } = useSettings();
  const map = data.mapFor(habit.id);
  const t = habitToday(habit, map, today, today, weekStart);
  const streak = habitStreak(habit, map, today, weekStart);
  const stage = growth(doneDays(habit, data, today)).stage;
  const numeric = habit.target_value != null;
  const done = t.state === 'done';
  const text =
    t.state === 'skipped'
      ? 'Skipped'
      : numeric
        ? `${fmt(t.value ?? 0)} of ${fmt(habit.target_value!)}`
        : habit.frequency_type === 'weekly_target'
          ? `${t.weekDone ?? 0} of ${habit.weekly_target}`
          : streak.current > 0
            ? `${streak.current} ${streak.unit === 'weeks' ? 'wk' : streak.current === 1 ? 'day' : 'days'}`
            : 'Start';
  return (
    <button
      type="button"
      aria-pressed={done}
      aria-expanded={open}
      aria-label={`${habit.name}, ${done ? 'done' : t.state === 'skipped' ? 'skipped' : 'not done'}, ${text}`}
      onClick={() => {
        // An amount opens first, so you can say how much. A yes-or-no habit is ticked by the tap itself.
        if (numeric && !done) return onOpen(open ? null : habit.id);
        navigator.vibrate?.(done ? 6 : 12);
        play(done ? 'untick' : 'habit');
        toggleHabit(ctx, habit, today);
        onOpen(habit.id);
      }}
      className={cx('relative flex min-w-0 select-none flex-col items-center rounded-xl px-0.5 py-2 text-center hover:bg-muted', open && 'bg-muted')}
    >
      <span className="relative block h-20 w-12">
        <span key={done ? 'on' : 'off'} className={cx('absolute inset-x-0 bottom-0 block origin-bottom', done && 'dm-pop')}>
          <Flower stage={stage} species={flowerOf(habit)} resting={!done} />
        </span>
        <span
          className={cx(
            'absolute -bottom-0.5 -right-2.5 grid size-6 place-items-center rounded-full ring-2 ring-surface',
            done ? 'bg-accent text-accent-ink' : t.state === 'skipped' ? 'bg-grey text-white' : 'bg-surface text-transparent',
          )}
          aria-hidden="true"
        >
          {done ? <Check key="on" size={15} strokeWidth={3} className="dm-check" /> : t.state === 'skipped' ? <Minus size={14} strokeWidth={3} /> : <span className="size-full rounded-full border-2 border-line" />}
        </span>
      </span>
      <span className={cx('mt-2.5 line-clamp-2 w-full text-[13px] font-medium leading-4', open && 'text-accent')}>{habit.name}</span>
      <span className={cx('mt-0.5 w-full truncate text-xs', done ? 'text-ok' : 'text-ink-3')}>{text}</span>
    </button>
  );
}

function PotDrawer({ habit, data, onClose }: { habit: Habit; data: HabitData; onClose: () => void }) {
  const { ctx, today, weekStart } = useSettings();
  const map = data.mapFor(habit.id);
  const t = habitToday(habit, map, today, today, weekStart);
  const streak = habitStreak(habit, map, today, weekStart);
  const g = growth(doneDays(habit, data, today));
  const target = habit.target_value;
  const unit = habit.target_unit ?? '';
  const step = target ? habitStep(target) : 1;
  const value = t.value ?? 0;
  const set = (v: number) => {
    play(target && v >= target && value < target ? 'habit' : 'step');
    logHabitValue(ctx, habit, today, Math.max(0, Math.round(v * 100) / 100));
  };
  const clear = () => {
    const prev = ctx.engine.get('habit_completions', completionId(ctx, habit.id, today));
    clearCompletion(ctx, habit.id, today);
    if (!prev || prev.deleted_at) return;
    const snap = { status: prev.status, value: prev.value, note: prev.note };
    toast('Day cleared', { action: { label: 'Undo', run: () => setCompletion(ctx, habit, today, snap) } });
  };
  return (
    <section aria-label={habit.name} className="drawer-in -mx-3 my-2 border-y border-sep p-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-semibold">{habit.name}</p>
          <p className="text-[13px] text-ink-3">
            {describeSchedule(habit)}
            {streak.current > 0 && `, ${streak.current} ${streak.unit === 'weeks' ? (streak.current === 1 ? 'week' : 'weeks') : streak.current === 1 ? 'day' : 'days'} in a row`}
            {g.toNext != null && `, ${g.toNext} more ${g.toNext === 1 ? 'day' : 'days'} to ${g.nextName!.toLowerCase()}`}
          </p>
        </div>
        <IconButton label="Close" onClick={onClose} className="-mr-2 -mt-2">
          <X size={18} />
        </IconButton>
      </div>
      {target != null && (
        <div className="mt-3 flex items-center gap-2">
          <IconButton label={`Less ${habit.name}`} disabled={value <= 0} onClick={() => set(value - step)} className="size-11! bg-muted">
            <Minus size={18} />
          </IconButton>
          <NumberInput aria-label={`${habit.name}${unit ? ` in ${unit}` : ''}`} value={value || undefined} placeholder="0" min={0} onChange={(v) => set(v ?? 0)} className="w-20 text-center" />
          <IconButton label={`More ${habit.name}`} onClick={() => set(value + step)} className="size-11! bg-muted">
            <Plus size={18} />
          </IconButton>
          <span className="min-w-0 flex-1 truncate text-[15px] text-ink-2">
            of {fmt(target)} {unit}
          </span>
          {value < target && (
            <Button size="sm" variant="filled" onClick={() => set(target)}>
              All done
            </Button>
          )}
        </div>
      )}
      <WeekDots days={weekStates(habit, map, today, weekStart)} today={today} className="mt-4" />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {t.state !== 'skipped' && t.state !== 'done' && (
          <Button size="sm" onClick={() => skipHabit(ctx, habit, today)}>
            Skip today
          </Button>
        )}
        {t.completion && (
          <Button size="sm" onClick={clear}>
            Clear today
          </Button>
        )}
        <Link to={`/me/habits/${habit.id}`} className="ml-auto flex h-9 items-center px-1 text-[15px] font-medium text-accent">
          History
        </Link>
      </div>
    </section>
  );
}

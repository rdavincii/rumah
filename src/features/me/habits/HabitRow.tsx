import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { IconButton } from '@/features/me/ui/Button';
import { Sheet } from '@/features/me/ui/Sheet';
import { Button } from '@/features/me/ui/Button';
import { TextInput } from '@/features/me/ui/Field';
import { selectOnFocusProps } from '@/lib/decimal';
import { useSettings } from '@/lib/me/data';
import { clearCompletion, completionId, logHabitValue, setCompletion, skipHabit, toggleHabit } from '@/lib/me/actions';
import { toast } from '@/lib/me/toast';
import type { Habit } from '@/lib/me/db';
import type { LocalDate } from '@/lib/me/dates';
import { growth, flowerOf } from '@/lib/me/garden';
import { Flower } from './Flower';
import { doneDays } from './Garden';
import { HabitCheck } from './HabitCheck';
import { WeekDots } from './WeekDots';
import { describeSchedule, habitStreak, habitToday, weekStates, type HabitData } from './habitData';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function HabitRow({ habit, data, date }: { habit: Habit; data: HabitData; date?: LocalDate }) {
  const { ctx, today, weekStart } = useSettings();
  const day = date ?? today;
  const map = data.mapFor(habit.id);
  const stage = growth(doneDays(habit, data, today)).stage;
  const t = habitToday(habit, map, day, today, weekStart);
  const streak = habitStreak(habit, map, today, weekStart);
  const [menu, setMenu] = useState(false);
  const [amount, setAmount] = useState('');

  const checkState = t.state === 'done' ? 'done' : t.state === 'skipped' ? 'skipped' : t.state === 'progress' ? 'progress' : 'open';
  const numeric = habit.target_value != null;
  const unit = habit.target_unit ? ` ${habit.target_unit}` : '';

  let sub: string;
  if (numeric) sub = `${fmt(t.value ?? 0)} of ${fmt(habit.target_value!)}${unit} today`;
  else if (habit.frequency_type === 'weekly_target') sub = `${t.weekDone ?? 0} of ${habit.weekly_target} this week`;
  else if (t.state === 'skipped') sub = 'Skipped today';
  else sub = streak.current > 0 ? `${streak.current} ${streak.unit === 'weeks' ? (streak.current === 1 ? 'week' : 'weeks') : streak.current === 1 ? 'day' : 'days'} in a row` : describeSchedule(habit);

  const label = `${habit.name}, ${checkState === 'done' ? 'done' : checkState === 'skipped' ? 'skipped' : 'not done'}. Tap to ${checkState === 'done' ? 'undo' : 'mark done'}.`;

  return (
    <li className="flex items-center gap-1 py-2.5 pl-4 pr-2">
      <Link to={`/me/habits/${habit.id}`} className="press-dim flex min-w-0 flex-1 items-center gap-3 rounded-xl">
        <span className="w-9 shrink-0"><Flower stage={stage} species={flowerOf(habit)} resting={t.state !== 'done'} /></span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-medium leading-5">{habit.name}</span>
          <span className="block truncate text-[13px] text-ink-3">{sub}</span>
          <WeekDots days={weekStates(habit, map, today, weekStart)} today={today} className="mt-1.5" />
        </span>
      </Link>
      <HabitCheck state={checkState} label={label} onToggle={() => toggleHabit(ctx, habit, day)} />
      <IconButton label={`More for ${habit.name}`} onClick={() => { setAmount(t.value != null ? String(t.value) : ''); setMenu(true); }}><MoreHorizontal size={20} /></IconButton>

      <Sheet open={menu} onClose={() => setMenu(false)} title={habit.name}>
        <div className="space-y-3">
          {numeric && (
            <form className="flex gap-2 items-end" onSubmit={e => {
              e.preventDefault();
              const n = Number(amount.replace(',', '.'));
              if (Number.isFinite(n) && n >= 0) { logHabitValue(ctx, habit, day, n); setMenu(false); }
            }}>
              <div className="flex-1"><TextInput label={`How much${habit.target_unit ? ` (${habit.target_unit})` : ''}?`} inputMode="decimal" {...selectOnFocusProps} value={amount} onChange={e => setAmount(e.target.value)} autoComplete="off" /></div>
              <Button type="submit">Save</Button>
            </form>
          )}
          <Button block variant="secondary" onClick={() => { skipHabit(ctx, habit, day); setMenu(false); }}>Skip {day === today ? 'today' : 'this day'} (keeps your streak)</Button>
          {(t.completion) && <Button block variant="secondary" onClick={() => {
            const prev = ctx.engine.get('habit_completions', completionId(ctx, habit.id, day));
            clearCompletion(ctx, habit.id, day);
            setMenu(false);
            if (prev && !prev.deleted_at) {
              const snap = { status: prev.status, value: prev.value, note: prev.note };
              toast('Day cleared', { action: { label: 'Undo', run: () => setCompletion(ctx, habit, day, snap) } });
            }
          }}>Clear this day</Button>}
          <Link to={`/me/habits/${habit.id}`} className="press flex min-h-11 items-center justify-center rounded-xl bg-muted font-medium" onClick={() => setMenu(false)}>Open history and details</Link>
        </div>
      </Sheet>
    </li>
  );
}

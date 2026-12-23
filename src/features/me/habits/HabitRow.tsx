import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Flame, MoreHorizontal } from 'lucide-react';
import { cn } from '@/features/me/ui/cn';
import { Icon } from '@/features/me/ui/Icon';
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
import { HabitCheck } from './HabitCheck';
import { WeekDots } from './WeekDots';
import { habitStreak, habitToday, weekStates, type HabitCompletionMap } from './habitData';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

export function HabitRow({ habit, map, date, showDots = false, compact = false }: { habit: Habit; map: HabitCompletionMap; date?: LocalDate; showDots?: boolean; compact?: boolean }) {
  const { ctx, today, weekStart } = useSettings();
  const day = date ?? today;
  const t = habitToday(habit, map, day, today, weekStart);
  const streak = habitStreak(habit, map, today, weekStart);
  const [menu, setMenu] = useState(false);
  const [amount, setAmount] = useState('');

  const checkState = t.state === 'done' ? 'done' : t.state === 'skipped' ? 'skipped' : t.state === 'progress' ? 'progress' : 'open';
  const numeric = habit.target_value != null;
  const unit = habit.target_unit ? ` ${habit.target_unit}` : '';

  let sub: string;
  if (numeric) sub = `${fmt(t.value ?? 0)} / ${fmt(habit.target_value!)}${unit}`;
  else if (habit.frequency_type === 'weekly_target') sub = `${t.weekDone ?? 0} of ${habit.weekly_target} this week`;
  else if (t.state === 'skipped') sub = 'Skipped today';
  else sub = streak.current > 0 ? `${streak.current}-${streak.unit === 'weeks' ? 'week' : 'day'} streak` : 'Start a streak';

  const label = `${habit.name}, ${checkState === 'done' ? 'done' : checkState === 'skipped' ? 'skipped' : 'not done'}. Tap to ${checkState === 'done' ? 'undo' : 'mark done'}.`;

  return (
    <li className={cn('flex items-center bg-surface rounded-2xl pl-2.5 pr-1', compact ? 'gap-2.5 py-1.5' : 'gap-3 py-2.5')}>
      <HabitCheck state={checkState} label={label} color={habit.color} onToggle={() => toggleHabit(ctx, habit, day)} />
      <Link to={`/me/habits/${habit.id}`} className={cn('flex-1 min-w-0 flex items-center rounded-xl', compact ? 'gap-2.5 py-0.5' : 'gap-3 py-1')}>
        <span className={cn('rounded-xl grid place-items-center shrink-0 bg-accent-soft text-accent', compact ? 'size-8' : 'size-9')} style={habit.color ? { color: habit.color } : undefined}>
          <Icon name={habit.icon} size={compact ? 17 : 20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block font-medium leading-tight line-clamp-1 break-words transition-colors', compact ? 'text-[14px]' : 'text-[15px]', t.state === 'done' && 'text-ink-2 line-through decoration-1')}>{habit.name}</span>
          <span className="flex items-center gap-1.5 text-[11px] text-ink-2 mt-0.5">
            {streak.current >= 3 && !numeric && habit.frequency_type !== 'weekly_target' && <Flame size={12} className="text-accent shrink-0" aria-hidden />}
            <span className="truncate tabular-nums">{sub}</span>
          </span>
          {showDots && <WeekDots days={weekStates(habit, map, today, weekStart)} today={today} className="mt-2" />}
        </span>
      </Link>
      <IconButton label={`More options for ${habit.name}`} onClick={() => { setAmount(t.value != null ? String(t.value) : ''); setMenu(true); }}><MoreHorizontal size={compact ? 18 : 20} /></IconButton>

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

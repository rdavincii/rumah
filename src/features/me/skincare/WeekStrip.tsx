import { Check, ChevronLeft, ChevronRight, Moon, Sun } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';
import { Card } from '@/features/me/ui/Card';
import { logSkincare } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { formatDate } from '@/lib/dates';
import { addDays, startOfWeek, weekdayName, type LocalDate } from '@/lib/me/dates';
import { weekRotation, type SkincareConfig } from '@/lib/me/skincare';
import { STEP_ACTIVE_NAME, customWeekRotation, type Routines, type StepActive } from '@/lib/me/skincareRoutine';
import type { RoutineState } from './skincareData';

export const SHORT: Record<StepActive, string> = { vitamin_c: 'Vit C', niacinamide: 'Niac', retinol: 'Retin', aha_bha: 'Acid' };

/** Per-active colours: vitamin C orange, niacinamide light blue, retinol light red, acids green. Tuned for light and dark mode. */
export const ACTIVE_TONE: Record<StepActive, { border: string; text: string; fill: string; dot: string }> = {
  vitamin_c: { border: 'border-orange-400', text: 'text-orange-700 dark:text-orange-300', fill: 'bg-orange-400/20 dark:bg-orange-400/25', dot: 'bg-orange-400' },
  niacinamide: { border: 'border-sky-300 dark:border-sky-400', text: 'text-sky-700 dark:text-sky-300', fill: 'bg-sky-300/30 dark:bg-sky-400/25', dot: 'bg-sky-300 dark:bg-sky-400' },
  retinol: { border: 'border-red-300 dark:border-red-400', text: 'text-red-700 dark:text-red-300', fill: 'bg-red-300/30 dark:bg-red-400/25', dot: 'bg-red-300 dark:bg-red-400' },
  aha_bha: { border: 'border-emerald-400', text: 'text-emerald-700 dark:text-emerald-300', fill: 'bg-emerald-400/20 dark:bg-emerald-400/25', dot: 'bg-emerald-400' },
};
/** A routine with no active that day (just the basics). */
const PLAIN_TONE = { border: 'border-line', text: 'text-ink-2', fill: 'bg-muted', dot: 'bg-line' };

/**
 * This week, Monday to Sunday, with the active for each morning and night.
 * Tapping a day pill (Mon..Sun) selects that day to inspect or edit its routine;
 * tapping a morning/night cell marks it done (or selects that day & period when in the future).
 */
export function WeekStrip({
  cfg,
  on,
  compact,
  header,
  routines,
  paused = false,
  selectedDate,
  onSelectDay,
  embedded = false,
}: {
  cfg: SkincareConfig;
  on: (period: 'am' | 'pm', date: LocalDate) => RoutineState;
  /** Shorter legend for the Me page. */
  compact?: boolean;
  /** Optional title row shown inside the card. */
  header?: ReactNode;
  /** The routine in use (custom steps). Without it the suggested rotation is shown. */
  routines?: Routines;
  paused?: boolean;
  /** Currently selected date on the Skincare page. */
  selectedDate?: LocalDate;
  /** Called when the user taps a day pill (Mon..Sun) or a cell to inspect/edit that day. */
  onSelectDay?: (date: LocalDate, weekday: number, period?: 'am' | 'pm') => void;
  /** Render without an outer Card wrapper so it can merge cleanly into the Routine card. */
  embedded?: boolean;
}) {
  const { ctx, today } = useSettings();
  const [weekOffset, setWeekOffset] = useState(0);
  const monday = addDays(startOfWeek(today, 1), weekOffset * 7);
  const sunday = addDays(monday, 6);
  const week: { weekday: number; am: StepActive | null; pm: StepActive | null }[] = routines ? customWeekRotation(routines, paused) : weekRotation(cfg, false);
  const used = (['vitamin_c', 'niacinamide', 'retinol', 'aha_bha'] as StepActive[]).filter(a => routines ? week.some(d => d.am === a || d.pm === a) : a !== 'aha_bha');
  const weekLabel = weekOffset === 0 ? 'This week' : weekOffset === -1 ? `Last week (${formatDate(monday)} – ${formatDate(sunday)})` : `${formatDate(monday)} – ${formatDate(sunday)}`;
  const activeDate = selectedDate ?? today;

  const cell = (period: 'am' | 'pm', active: StepActive | null, date: LocalDate, weekday: number, dayLabel: string) => {
    const future = date > today;
    const done = !future && on(period, date).done;
    const tone = active ? ACTIVE_TONE[active] : PLAIN_TONE;
    const Icon = done ? Check : period === 'am' ? Sun : Moon;
    const name = `${dayLabel} ${period === 'am' ? 'morning' : 'night'}, ${active ? STEP_ACTIVE_NAME[active] : 'basics'}`;
    return (
      <button
        type="button"
        disabled={future && !onSelectDay}
        aria-pressed={done}
        aria-label={future ? `${name}, tap to view routine` : `${name}, ${done ? 'done. Tap to undo' : 'tap to mark done'}`}
        onClick={() => {
          onSelectDay?.(date, weekday, period);
          if (!future) logSkincare(ctx, period, date, done ? 'none' : 'done');
        }}
        className={cn(
          'press flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg border-2 px-0.5 py-1 text-[11px] font-medium leading-tight',
          tone.border, tone.text,
          done && tone.fill,
          future && 'opacity-65',
        )}
      >
        <Icon size={done ? 14 : 12} strokeWidth={done ? 3 : 2} aria-hidden />
        <span>{active ? SHORT[active] : 'Basic'}</span>
      </button>
    );
  };

  const inner = (
    <div className="space-y-3">
      {header}
      <div className="flex items-center justify-between gap-2 text-xs text-ink-2">
        <button
          type="button"
          aria-label="Previous week"
          onClick={() => setWeekOffset(w => w - 1)}
          className="press flex h-7 w-7 items-center justify-center rounded-full bg-muted text-ink"
        >
          <ChevronLeft size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            if (weekOffset !== 0) setWeekOffset(0);
            onSelectDay?.(today, (new Date(today + 'T12:00:00').getDay()));
          }}
          className={cn('font-medium tabular-nums', weekOffset !== 0 && 'text-accent')}
        >
          {weekLabel}
        </button>
        <button
          type="button"
          aria-label="Next week"
          disabled={weekOffset >= 0}
          onClick={() => setWeekOffset(w => Math.min(0, w + 1))}
          className="press flex h-7 w-7 items-center justify-center rounded-full bg-muted text-ink disabled:opacity-35"
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="list" aria-label="This week's rotation">
        {week.map((d, i) => {
          const date = addDays(monday, i);
          const isToday = date === today;
          const isSelected = date === activeDate;
          const long = weekdayName(d.weekday, true);
          return (
            <div
              key={d.weekday}
              role="listitem"
              className={cn(
                'space-y-1 rounded-xl p-0.5 transition-colors',
                onSelectDay && isSelected && 'bg-accent-soft/50 ring-1 ring-accent/40',
              )}
            >
              <button
                type="button"
                onClick={() => onSelectDay?.(date, d.weekday)}
                aria-pressed={onSelectDay ? isSelected : undefined}
                aria-label={`${long}${isToday ? ' (today)' : ''}: view or edit routine`}
                className={cn(
                  'press mx-auto block w-full rounded-full py-0.5 text-[11px] font-semibold transition-colors',
                  isSelected
                    ? 'bg-accent text-accent-ink'
                    : isToday
                      ? 'bg-accent-soft text-accent'
                      : 'text-ink-2 hover:text-ink',
                )}
              >
                {weekdayName(d.weekday)}
              </button>
              {cell('am', d.am, date, d.weekday, long)}
              {cell('pm', d.pm, date, d.weekday, long)}
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
        {used.map(a => (
          <li key={a} className="inline-flex items-center gap-1">
            <span className={cn('size-2 rounded-full', ACTIVE_TONE[a].dot)} aria-hidden />
            {compact ? STEP_ACTIVE_NAME[a] : `${SHORT[a]} = ${a === 'aha_bha' ? STEP_ACTIVE_NAME[a] : STEP_ACTIVE_NAME[a].charAt(0).toLowerCase() + STEP_ACTIVE_NAME[a].slice(1)}`}
          </li>
        ))}
      </ul>
      {!compact && (
        <p className="text-xs text-ink-2">
          Tap a day (Mon–Sun) to view or edit that day’s routine, or tap a morning/night cell to mark it done.
        </p>
      )}
    </div>
  );

  if (embedded) return inner;
  return <Card className="p-3">{inner}</Card>;
}

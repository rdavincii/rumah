import { Check, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';
import { Card } from '@/features/me/ui/Card';
import { logSkincare } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { addDays, startOfWeek, weekdayName, type LocalDate } from '@/lib/me/dates';
import { ACTIVE_NAME, weekRotation, type Active, type SkincareConfig } from '@/lib/me/skincare';
import type { RoutineState } from './skincareData';

export const SHORT: Record<Active, string> = { vitamin_c: 'Vit C', niacinamide: 'Niac', retinol: 'Retin' };

/** Per-active colours: vitamin C orange, niacinamide light blue, retinol light red. Tuned for light and dark mode. */
export const ACTIVE_TONE: Record<Active, { border: string; text: string; fill: string; dot: string }> = {
  vitamin_c: { border: 'border-orange-400', text: 'text-orange-700 dark:text-orange-300', fill: 'bg-orange-400/20 dark:bg-orange-400/25', dot: 'bg-orange-400' },
  niacinamide: { border: 'border-sky-300 dark:border-sky-400', text: 'text-sky-700 dark:text-sky-300', fill: 'bg-sky-300/30 dark:bg-sky-400/25', dot: 'bg-sky-300 dark:bg-sky-400' },
  retinol: { border: 'border-red-300 dark:border-red-400', text: 'text-red-700 dark:text-red-300', fill: 'bg-red-300/30 dark:bg-red-400/25', dot: 'bg-red-300 dark:bg-red-400' },
};

/**
 * This week, Monday to Sunday, with the active for each morning and night.
 * Tapping a routine on today or an earlier day this week marks it done (or undoes it),
 * writing the same completion as "Mark morning done" / "Mark night done".
 */
export function WeekStrip({ cfg, on, compact, header }: {
  cfg: SkincareConfig;
  on: (period: 'am' | 'pm', date: LocalDate) => RoutineState;
  /** Shorter legend for the Me page. */
  compact?: boolean;
  /** Optional title row shown inside the card. */
  header?: ReactNode;
}) {
  const { ctx, today } = useSettings();
  const monday = startOfWeek(today, 1);

  const cell = (period: 'am' | 'pm', active: Active, date: LocalDate, dayLabel: string) => {
    const future = date > today;
    const done = !future && on(period, date).done;
    const tone = ACTIVE_TONE[active];
    const Icon = done ? Check : period === 'am' ? Sun : Moon;
    const name = `${dayLabel} ${period === 'am' ? 'morning' : 'night'}, ${ACTIVE_NAME[active]}`;
    return (
      <button
        type="button"
        disabled={future}
        aria-pressed={done}
        aria-label={future ? `${name}, upcoming` : `${name}, ${done ? 'done. Tap to undo' : 'tap to mark done'}`}
        onClick={() => logSkincare(ctx, period, date, done ? 'none' : 'done')}
        className={cn(
          'press flex min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-lg border-2 px-0.5 py-1 text-[11px] font-medium leading-tight',
          tone.border, tone.text,
          done && tone.fill,
          future && 'opacity-60',
        )}
      >
        <Icon size={done ? 14 : 12} strokeWidth={done ? 3 : 2} aria-hidden />
        <span>{SHORT[active]}</span>
      </button>
    );
  };

  return (
    <Card className="p-3 space-y-3">
      {header}
      <div className="grid grid-cols-7 gap-1 text-center" role="list" aria-label="This week's rotation">
        {weekRotation(cfg, false).map((d, i) => {
          const date = addDays(monday, i);
          const isToday = date === today;
          const long = weekdayName(d.weekday, true);
          return (
            <div key={d.weekday} role="listitem" className="space-y-1">
              <p className={cn('mx-auto w-fit rounded-full px-1.5 text-[11px] font-medium', isToday ? 'bg-accent text-accent-ink' : 'text-ink-2')}>
                {weekdayName(d.weekday)}
              </p>
              {cell('am', d.am, date, long)}
              {cell('pm', d.pm, date, long)}
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
        {(['vitamin_c', 'niacinamide', 'retinol'] as Active[]).map(a => (
          <li key={a} className="inline-flex items-center gap-1">
            <span className={cn('size-2 rounded-full', ACTIVE_TONE[a].dot)} aria-hidden />
            {compact ? ACTIVE_NAME[a] : `${SHORT[a]} = ${ACTIVE_NAME[a].toLowerCase()}`}
          </li>
        ))}
      </ul>
      {!compact && <p className="text-xs text-ink-2">Tap a morning or night to mark it done. Sunscreen and moisturiser every day.</p>}
    </Card>
  );
}

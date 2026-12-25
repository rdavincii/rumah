// The top of Meals: pick a day, then see how full it is. Calories in big dots, protein, carbs and fat
// in a line each, all filling towards the day's targets.
import { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CountFigure, Gauge } from '@/components/Dots';
import { Card, Chip, IconButton, cx } from '@/components/ui';
import { useEnergy } from '@/lib/food/energy';
import type { nutritionOnDay } from '@/lib/food/stats';
import { addDays, dayHeading, dayKey } from '@/lib/food/time';
import type { Meal } from '@/lib/food/types';
import { TZ } from './useFood';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The seven days around the chosen one. Each day has a bar for how much of the target was eaten. */
export function DayStrip({ day, todayKey, meals, target, onDay }: { day: string; todayKey: string; meals: Meal[]; target: number; onDay: (day: string) => void }) {
  const back = Math.max(0, Math.round((Date.parse(todayKey) - Date.parse(day)) / 86400000));
  const end = addDays(todayKey, -Math.floor(back / 7) * 7);
  const days = useMemo(() => {
    const kcal = new Map<string, number>();
    for (const m of meals) {
      const k = dayKey(m.ts, TZ);
      kcal.set(k, (kcal.get(k) ?? 0) + (m.kcal ?? 0));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const key = addDays(end, i - 6);
      return { key, kcal: kcal.get(key) };
    });
  }, [meals, end]);
  return (
    <div className="mb-6">
      <div className="mb-1 flex items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{dayHeading(day, todayKey)}</h2>
        {day !== todayKey && <Chip onClick={() => onDay(todayKey)}>Today</Chip>}
        <IconButton label="Previous day" onClick={() => onDay(addDays(day, -1))}>
          <ChevronLeft size={20} />
        </IconButton>
        <IconButton label="Next day" disabled={day >= todayKey} onClick={() => onDay(addDays(day, 1))} className="-mr-2">
          <ChevronRight size={20} />
        </IconButton>
      </div>
      <div className="flex gap-1" role="group" aria-label="Days">
        {days.map(({ key, kcal }) => {
          const on = key === day;
          const [y, m, d] = key.split('-').map(Number) as [number, number, number];
          const full = target > 0 ? Math.min(1, (kcal ?? 0) / target) : 0;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              aria-label={dayHeading(key, todayKey)}
              onClick={() => onDay(key)}
              className={cx('flex min-w-0 flex-1 flex-col items-center rounded-xl pb-2 pt-1.5', on ? 'bg-accent-soft' : 'hover:bg-muted')}
            >
              <span className={cx('text-xs', on ? 'text-ink' : 'text-ink-3')}>{WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}</span>
              <span className={cx('text-[17px] leading-6', on ? 'font-semibold text-accent' : 'font-medium text-ink')}>{d}</span>
              <Gauge fill={full} cols={4} rows={1} dir="right" tone={kcal && target > 0 && kcal > target ? 'bad' : on ? 'hot' : 'lit'} className="mt-1 w-6" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DayNutrition({ n, targets, burned, streak }: { n: ReturnType<typeof nutritionOnDay>; targets: { kcal: number; protein: number; carbs: number; fat: number }; burned: number; streak: number }) {
  const en = useEnergy();
  const goal = targets.kcal + burned;
  const left = goal - n.kcal;
  const things = [
    { name: 'Protein', v: n.proteinG, t: targets.protein },
    { name: 'Carbs', v: n.carbsG, t: targets.carbs },
    { name: 'Fat', v: n.fatG, t: targets.fat },
  ];
  const notes = [
    burned > 0 && `${en.s(burned)} burned added`,
    n.mealsWithoutKcal > 0 && `${n.mealsWithoutKcal} meal${n.mealsWithoutKcal === 1 ? '' : 's'} without calories`,
    streak > 1 && `Logged ${streak} days in a row`,
  ].filter((x): x is string => !!x);
  return (
    <Card className="p-4">
      <div className="flex items-end justify-between gap-3">
        <CountFigure value={Math.abs(left)} format={(v) => en.s(v)} size="xl" className={left >= 0 ? undefined : 'text-danger'} />
        <p className="shrink-0 text-right text-[15px] leading-5 text-ink-2">
          {en.unit} {left >= 0 ? 'left' : 'over'}
          <span className="block text-[13px] leading-4 text-ink-3">
            {en.s(n.kcal)} of {en.s(goal)}
          </span>
        </p>
      </div>
      <Gauge fill={goal > 0 ? n.kcal / goal : 0} cols={30} rows={4} dir="right" tone={left < 0 ? 'bad' : 'lit'} edge={left < 0 ? 0 : 8} className="mt-4 w-full" />
      <div className="mt-5 grid grid-cols-3 gap-4">
        {things.map((x) => {
          const over = x.t > 0 && x.v > x.t * 1.15;
          return (
            <div key={x.name} role="img" aria-label={`${x.name}: ${Math.round(x.v)} of ${x.t} g`}>
              <p className="text-[13px] font-medium">{x.name}</p>
              <Gauge fill={x.t > 0 ? x.v / x.t : 0} cols={10} rows={2} dir="right" tone={over ? 'bad' : x.t > 0 && x.v >= x.t ? 'hot' : 'lit'} className="my-1.5 w-full" />
              <p className={cx('text-xs', over ? 'text-danger' : 'text-ink-3')}>
                {Math.round(x.v)} of {x.t} g
              </p>
            </div>
          );
        })}
      </div>
      {notes.length > 0 && <p className="mt-4 text-[13px] text-ink-3">{notes.join('. ')}.</p>}
    </Card>
  );
}

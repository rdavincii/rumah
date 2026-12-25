// "Your day" on the board: calories on top in big dots, a gauge for everything else. Each opens in place when tapped.
import { useMemo, useState, type ReactNode } from 'react';
import { CountFigure, Gauge } from '@/components/Dots';
import { GaugeRow } from '@/components/Shelf';
import { cx } from '@/components/ui';
import { TodayCheckin, TodayHabits, TodaySkincare, TodayWater, TodayWorkout } from '@/features/me/today';
import { useTodayStats } from '@/features/me/today/useTodayStats';
import { useWaterHabit } from '@/features/me/today/TodayWater';
import { useSkincare } from '@/features/me/skincare/skincareData';
import { useWorkoutData } from '@/features/me/workout/workoutData';
import { useEnergy } from '@/lib/food/energy';
import { nutritionOnDay } from '@/lib/food/stats';
import { burnedKcalFrom } from '@/lib/me/burned';
import { workoutHabitDone } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import type { TrackerKey } from '@/lib/todayLayout';
import { TodayFoodCard } from '@/pages/food/TodayFoodCard';
import { TZ, useFood } from '@/pages/food/useFood';

const NAME: Record<TrackerKey, string> = { food: 'Food', water: 'Water', habits: 'Habits', skincare: 'Skincare', journal: 'Journal', workout: 'Workout' };

interface Level {
  fill: number;
  text: string;
  done?: boolean;
  over?: boolean;
  /** Calories: the figure itself and what it is out of. */
  value?: number;
  goal?: number;
}

/** How far along each tracker is today. A tracker you have not set up is left out (null). */
function useLevels(): Record<TrackerKey, Level | null> {
  const { ctx, today } = useSettings();
  const en = useEnergy();
  const { tables, memberId, meals, targets, todayKey } = useFood();
  const { done, due, data, checkin } = useTodayStats();
  const water = useWaterHabit(data);
  const skin = useSkincare();
  const work = useWorkoutData();
  const eaten = useMemo(() => nutritionOnDay(meals, todayKey, TZ), [meals, todayKey]);
  const burned = useMemo(() => burnedKcalFrom(tables, memberId, todayKey), [tables, memberId, todayKey]);

  const goal = targets.kcal + burned;
  const pages = Number(!!checkin?.morning_completed_at) + Number(!!checkin?.evening_completed_at);
  const routines = Number(skin.am.done) + Number(skin.pm.done) + Number(skin.bath.done);
  const trained = work.rows.some((r) => r.finished_at && r.local_date === today) || (!!work.active && workoutHabitDone(ctx, today));
  return {
    food: { fill: goal > 0 ? eaten.kcal / goal : 0, text: !eaten.meals ? 'Not yet' : eaten.kcal > 0 ? en.s(eaten.kcal) : `${eaten.meals} logged`, over: goal > 0 && eaten.kcal > goal, value: eaten.kcal, goal },
    water: water.state === 'other' ? null : water.state === 'none' ? { fill: 0, text: 'Start' } : { fill: water.value / water.target, text: `${water.value} ${water.unit}`, done: water.value >= water.target },
    habits: data.active.length === 0 ? { fill: 0, text: 'Start' } : due > 0 ? { fill: done / due, text: `${done} of ${due}`, done: done >= due } : { fill: 1, text: 'Rest day', done: true },
    skincare: skin.configured ? { fill: routines / 3, text: `${routines} of 3`, done: routines === 3 } : { fill: 0, text: 'Set up' },
    journal: { fill: pages / 2, text: `${pages} of 2`, done: pages === 2 },
    workout: !work.active ? null : trained ? { fill: 1, text: 'Done', done: true } : work.inProgress ? { fill: 0.5, text: 'Started' } : { fill: 0, text: work.next.kind === 'rest' ? 'Rest day' : 'To do' },
  };
}

const PANEL: Record<TrackerKey, () => ReactNode> = {
  food: () => <TodayFoodCard />,
  water: () => <TodayWater />,
  habits: () => <TodayHabits title="Habits" />,
  skincare: () => <TodaySkincare compact />,
  journal: () => <TodayCheckin />,
  workout: () => <TodayWorkout />,
};

/** Stays open while you move around the app, so the second glass of water is one tap. */
let lastOpen: TrackerKey | null = null;

export function DayShelf({ trackers }: { trackers: TrackerKey[] }) {
  const levels = useLevels();
  const en = useEnergy();
  const [open, setOpenState] = useState<TrackerKey | null>(lastOpen);
  const setOpen = (k: TrackerKey | null) => {
    lastOpen = k;
    setOpenState(k);
  };
  const shown = trackers.filter((k) => levels[k]);
  if (shown.length === 0) return null;
  const current = open && shown.includes(open) ? open : null;
  const food = shown.includes('food') ? levels.food! : null;
  const rest = shown.filter((k) => k !== 'food');
  const toggle = (k: TrackerKey) => ({ 'aria-expanded': current === k, onClick: () => setOpen(current === k ? null : k) });
  return (
    <div>
      <div className="panel overflow-hidden">
        {food && (
          <button type="button" {...toggle('food')} aria-label={`Calories, ${food.text}`} className={cx('press-dim block w-full p-4 text-left', current === 'food' && 'bg-muted')}>
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-[17px] font-semibold">Calories</span>
              <span className={cx('text-[13px]', food.over ? 'text-danger' : 'text-ink-3')}>
                {food.over ? `${en.fmt(food.value! - food.goal!)} over` : `of ${en.fmt(food.goal!)}`}
              </span>
            </span>
            <CountFigure value={food.value!} format={(v) => en.s(v)} size="xl" className="mb-4 mt-3.5" />
            <Gauge fill={food.fill} cols={30} rows={4} dir="right" tone={food.over ? 'bad' : 'lit'} edge={food.over ? 0 : 8} className="w-full" />
          </button>
        )}
        {rest.length > 0 && (
          <GaugeRow cols={rest.length} className={cx('p-2', food && 'border-t border-sep')}>
            {rest.map((k) => {
              const l = levels[k]!;
              const on = current === k;
              return (
                <button key={k} type="button" {...toggle(k)} aria-label={`${NAME[k]}, ${l.text}`} className={cx('flex min-w-0 flex-col items-center rounded-xl px-0.5 py-2.5 text-center hover:bg-muted', on && 'bg-muted')}>
                  <Gauge fill={l.fill} cols={4} rows={6} tone={l.done ? 'hot' : 'lit'} className="h-[54px]" />
                  <span className={cx('mt-2.5 w-full truncate text-[13px] font-medium leading-4', on && 'text-accent')}>{NAME[k]}</span>
                  <span className="mt-0.5 w-full truncate text-xs text-ink-3">{l.text}</span>
                </button>
              );
            })}
          </GaugeRow>
        )}
      </div>
      {current && (
        <div key={current} className="drawer-in mt-3">
          {PANEL[current]()}
        </div>
      )}
    </div>
  );
}

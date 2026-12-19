// Small card for the Today page: calories eaten vs target and a shortcut to log food.
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Flame, Plus, UtensilsCrossed } from 'lucide-react';
import { Button, Card, ProgressBar } from '@/components/ui';
import { nutritionOnDay } from '@/lib/food/stats';
import { useEnergy } from '@/lib/food/energy';
import { TZ, useFood } from './useFood';
import { burnedKcalFrom } from '@/lib/me/burned';

/** Half-width calories widget for the Today page: a donut of kcal eaten against the day's target (plus anything burned). */
export function TodayKcalWidget() {
  const nav = useNavigate();
  const { tables, memberId, meals, targets, todayKey } = useFood();
  const n = useMemo(() => nutritionOnDay(meals, todayKey, TZ), [meals, todayKey]);
  const burned = useMemo(() => burnedKcalFrom(tables, memberId, todayKey), [tables, memberId, todayKey]);
  const goal = targets.kcal + burned;
  const en = useEnergy();
  const ratio = goal > 0 ? n.kcal / goal : 0;
  const left = goal - n.kcal;
  const over = ratio > 1;
  const r = 15.9155; // circumference 100
  const dash = Math.round(Math.min(1, ratio) * 100);
  return (
    <Card className="flex aspect-square flex-col justify-between gap-2 p-3" onClick={() => nav('/food')}>
      <p className="flex items-center gap-1.5 text-[15px] font-semibold">
        <Flame size={16} className="text-accent" aria-hidden /> Calories
        <ChevronRight size={16} className="ml-auto text-ink-3" aria-hidden />
      </p>
      <div className="relative mx-auto aspect-square h-full max-h-24 min-h-0">
        <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" role="img" aria-label={`${en.s(n.kcal)} of ${en.fmt(goal)} eaten today`}>
          <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeWidth="3.5" className="text-muted" />
          <circle
            cx="18"
            cy="18"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${dash} 100`}
            className={`${over ? 'text-danger' : 'text-accent'} transition-[stroke-dasharray] duration-500 motion-reduce:transition-none`}
            opacity={dash === 0 ? 0 : 1}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-lg font-semibold tabular-nums tracking-tight">{en.s(n.kcal)}</span>
          <span className="mt-0.5 text-[11px] text-ink-3 tabular-nums">/ {en.s(goal)}</span>
        </div>
      </div>
      <p className="truncate text-center text-[13px] text-ink-2 tabular-nums">
        {n.meals === 0 ? 'Nothing logged yet' : left >= 0 ? `${en.fmt(left)} left` : `${en.fmt(-left)} over`}
      </p>
    </Card>
  );
}

export function TodayFoodCard() {
  const nav = useNavigate();
  const { tables, memberId, meals, targets, todayKey } = useFood();
  const n = useMemo(() => nutritionOnDay(meals, todayKey, TZ), [meals, todayKey]);
  const burned = useMemo(() => burnedKcalFrom(tables, memberId, todayKey), [tables, memberId, todayKey]);
  const ratio = targets.kcal > 0 ? n.kcal / (targets.kcal + burned) : 0;
  const left = targets.kcal + burned - n.kcal;
  const en = useEnergy();
  return (
    <Card className="p-4" onClick={() => nav('/food')}>
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <UtensilsCrossed size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tabular-nums">
            {en.s(n.kcal)} <span className="font-normal text-ink-3">/ {en.fmt(targets.kcal)}</span>
          </p>
          <p className="text-[13px] text-ink-3 tabular-nums">
            {n.meals === 0 ? 'Nothing logged today' : left >= 0 ? `${en.fmt(left)} left today` : `${en.fmt(-left)} over today`}
            {burned > 0 && ` · ${en.s(burned)} burned`}
          </p>
        </div>
        <Button
          size="sm"
          variant="soft"
          onClick={(e) => {
            e.stopPropagation();
            nav('/food');
          }}
        >
          <Plus size={14} /> Log food
        </Button>
      </div>
      <div className="mt-3">
        <ProgressBar value={Math.min(1, ratio)} tone={ratio > 1 ? 'danger' : 'accent'} />
      </div>
    </Card>
  );
}

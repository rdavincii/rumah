// Small card for the Today page: calories eaten vs target and a shortcut to log food.
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, UtensilsCrossed } from 'lucide-react';
import { Button, Card, ProgressBar } from '@/components/ui';
import { nutritionOnDay } from '@/lib/food/stats';
import { TZ, useFood } from './useFood';
import { burnedKcalFrom } from '@/lib/me/burned';

export function TodayFoodCard() {
  const nav = useNavigate();
  const { tables, memberId, meals, targets, todayKey } = useFood();
  const n = useMemo(() => nutritionOnDay(meals, todayKey, TZ), [meals, todayKey]);
  const burned = useMemo(() => burnedKcalFrom(tables, memberId, todayKey), [tables, memberId, todayKey]);
  const ratio = targets.kcal > 0 ? n.kcal / (targets.kcal + burned) : 0;
  const left = targets.kcal + burned - n.kcal;
  return (
    <Card className="p-4" onClick={() => nav('/food')}>
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <UtensilsCrossed size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold tabular-nums">
            {n.kcal} <span className="font-normal text-ink-3">/ {targets.kcal} kcal</span>
          </p>
          <p className="text-xs text-ink-3 tabular-nums">
            {n.meals === 0 ? 'Nothing logged today' : left >= 0 ? `${left} kcal left today` : `${-left} kcal over today`}
            {burned > 0 && ` · ${burned} burned`}
          </p>
        </div>
        <Button
          size="sm"
          variant="primary"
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

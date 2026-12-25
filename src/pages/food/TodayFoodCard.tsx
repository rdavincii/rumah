// Today's food in one panel: how much is eaten against the goal, and the usual things one tap away.
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, ChevronRight, Keyboard, Mic, Plus } from 'lucide-react';
import { commitWithUndo } from '@/components/toast';
import { Card, IconButton } from '@/components/ui';
import { againOps, usuals } from '@/lib/food/again';
import { useEnergy } from '@/lib/food/energy';
import { nutritionOnDay } from '@/lib/food/stats';
import type { Meal } from '@/lib/food/types';
import { burnedKcalFrom } from '@/lib/me/burned';
import { mealTypeAt } from './mealType';
import { TZ, useFood } from './useFood';

/** One tap logs the same food and amount again, now. */
export function useEatAgain() {
  const { memberId } = useFood();
  const en = useEnergy();
  return (m: Meal, ts = Date.now()) => commitWithUndo(againOps(m, memberId, ts, mealTypeAt(ts)), `Logged ${m.foodName}${m.kcal != null ? `, ${en.fmt(m.kcal)}` : ''}`);
}

/** The foods you usually have around now, as one-tap buttons. */
export function UsualFoods({ limit = 4, at }: { limit?: number; /** Log onto this moment (a past day) instead of now. */ at?: () => number }) {
  const { meals } = useFood();
  const en = useEnergy();
  const again = useEatAgain();
  const type = mealTypeAt(Date.now());
  const list = useMemo(() => usuals(meals, type, Date.now(), limit), [meals, type, limit]);
  if (list.length === 0) return null;
  return (
    <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" aria-label="Log again">
      {list.map((m) => (
        <li key={m.id} className="min-w-0">
          <button type="button" onClick={() => again(m, at?.())} className="flex h-11 w-full min-w-0 items-center gap-2 rounded-xl px-2 text-left text-[15px] hover:bg-muted">
            <Plus size={16} strokeWidth={2.2} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{m.foodName}</span>
            {m.kcal != null && <span className="shrink-0 text-[13px] text-ink-3">{en.s(m.kcal)}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TodayFoodCard() {
  const nav = useNavigate();
  const { tables, memberId, meals, targets, todayKey } = useFood();
  const n = useMemo(() => nutritionOnDay(meals, todayKey, TZ), [meals, todayKey]);
  const burned = useMemo(() => burnedKcalFrom(tables, memberId, todayKey), [tables, memberId, todayKey]);
  const goal = targets.kcal + burned;
  const left = goal - n.kcal;
  const en = useEnergy();
  return (
    <Card className="p-4">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold">{left >= 0 ? `${en.fmt(left)} left` : `${en.fmt(-left)} over`}</p>
          <p className="text-[13px] text-ink-3">{burned > 0 ? `With ${en.s(burned)} burned added` : 'Tap a food you eat often'}</p>
        </div>
        <IconButton label="Take a photo of a meal" onClick={() => nav('/food?scan=1')}>
          <Camera size={20} strokeWidth={1.75} />
        </IconButton>
        <IconButton label="Say what you ate" onClick={() => nav('/food?add=voice')}>
          <Mic size={20} strokeWidth={1.75} />
        </IconButton>
        <IconButton label="Type what you ate" onClick={() => nav('/food?add=type')} className="-mr-2">
          <Keyboard size={20} strokeWidth={1.75} />
        </IconButton>
      </div>
      <div className="-mx-2 mt-3">
        <UsualFoods />
      </div>
      <Link to="/food" className="mt-1 flex h-9 items-center gap-1 text-[15px] font-medium text-accent">
        All meals <ChevronRight size={16} aria-hidden="true" />
      </Link>
    </Card>
  );
}

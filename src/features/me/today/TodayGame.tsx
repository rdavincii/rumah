import { useEffect } from 'react';
import { Check, Gift } from 'lucide-react';
import { Count } from '@/components/Count';
import { Card } from '@/features/me/ui/Card';
import { ProgressBar } from '@/components/ui';
import { cn } from '@/features/me/ui/cn';
import { toast } from '@/lib/me/toast';
import { awardXp } from '@/lib/me/actions';
import { useRows } from '@/lib/me/data';
import { useSettings } from '@/lib/me/data';
import { QUEST_BONUS, chestReady, dailyQuests, questKey } from '@/lib/me/quests';
import { levelProgress, levelTitle } from '@/lib/me/xp';
import { useWorkoutData } from '@/features/me/workout/workoutData';
import type { HabitData } from '@/features/me/habits/habitData';
import { WATER } from './TodayWater';
import { useTodayStats } from './useTodayStats';

/** Level bar and today's quests. Finishing every quest opens the daily chest for bonus XP. Hidden when rewards are off. */
export function TodayGame(props: { data?: HabitData; due?: number; done?: number; reflected?: boolean; streak?: number } = {}) {
  const stats = useTodayStats();
  const data = props.data ?? stats.data;
  const due = props.due ?? stats.due, done = props.done ?? stats.done;
  const reflected = props.reflected ?? stats.reflected, streak = props.streak ?? stats.streak.current;
  const { ctx, today, gamification } = useSettings();
  const xp = useRows('xp_events').reduce((s, e) => s + e.xp, 0);
  const w = useWorkoutData();
  const water = data.active.find(h => WATER.test(h.name));
  const workedOut = w.rows.some(r => r.finished_at && r.local_date === today);
  const quests = dailyQuests({
    due, done,
    water: water ? data.mapFor(water.id).get(today)?.status === 'done' : null,
    workout: !w.active ? null : workedOut ? 'done' : w.restDay ? 'rest' : 'todo',
    reflected,
  });
  const ready = gamification && chestReady(quests);

  useEffect(() => {
    // awardXp returns true only the first time (the ledger key is per day), so this never pays twice.
    if (ready && awardXp(ctx, { event_key: questKey(today), kind: 'milestone', xp: QUEST_BONUS, local_date: today })) {
      toast('Daily chest opened', { kind: 'reward', detail: `All quests done. +${QUEST_BONUS} XP.` });
    }
  }, [ready, ctx, today]);

  if (!gamification) return null;
  const lp = levelProgress(xp);

  return (
    <Card>
      <div className="p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 truncate font-semibold">{levelTitle(lp.level)}</p>
          <p className="shrink-0 text-[15px] text-ink-2">
            Level <Count value={lp.level} className="font-semibold text-ink" />
          </p>
        </div>
        <div className="mt-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lp.fraction * 100)} aria-label="Progress to next level">
          <ProgressBar value={lp.fraction} />
        </div>
        <p className="mt-2 text-[13px] text-ink-3">
          {lp.toNext} XP to level {lp.level + 1}
          {streak > 1 && `, ${streak} days in a row`}
        </p>
      </div>
      <ul className="divide-y divide-line border-t border-sep [--sep-inset:52px]" aria-label="Today’s quests">
        {quests.map(q => (
          <li key={q.key} className="flex min-h-12 items-center gap-3 px-4 text-[15px]">
            <span className={cn('grid size-6 shrink-0 place-items-center rounded-full', q.done ? 'bg-accent text-accent-ink' : 'border-2 border-line')} aria-hidden>
              {q.done && <Check size={15} strokeWidth={3} className="dm-check" />}
            </span>
            <span className={cn('min-w-0 flex-1', q.done && 'text-ink-3')}>{q.title}</span>
            {q.progress && <span className="text-[13px] text-ink-3">{q.progress}</span>}
            <span className="sr-only">{q.done ? 'done' : 'not done'}</span>
          </li>
        ))}
        <li className={cn('flex min-h-12 items-center gap-3 px-4 text-[15px]', ready ? 'font-semibold text-accent' : 'text-ink-2')}>
          <Gift size={20} strokeWidth={1.75} className="mx-0.5 shrink-0" aria-hidden />
          {ready ? `Chest opened, +${QUEST_BONUS} XP` : quests.length >= 2 ? `Finish them all for +${QUEST_BONUS} XP` : 'The chest needs two quests'}
        </li>
      </ul>
    </Card>
  );
}

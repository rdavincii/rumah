import { useEffect } from 'react';
import { Check, Circle, Flame, Gift } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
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
  const opened = ready;

  return (
    <Card className="p-4 space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <p className="tracking-tight font-semibold">Level {lp.level} · {levelTitle(lp.level)}</p>
          <p className="text-sm text-ink-2 flex items-center gap-3 tabular-nums">
            {streak > 0 && <span className="flex items-center gap-1"><Flame size={14} className="text-accent" aria-hidden />{streak}<span className="sr-only"> day streak</span></span>}
            <span>{xp} XP</span>
          </p>
        </div>
        <div className="h-2.5 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(lp.fraction * 100)} aria-label="Progress to next level">
          <div className="h-full w-full bg-accent dm-bar" style={{ transform: `scaleX(${lp.fraction})` }} />
        </div>
        <p className="text-xs text-ink-2 tabular-nums">{lp.toNext} XP to level {lp.level + 1}</p>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Today’s quests</h2>
          <span className={cn('flex items-center gap-1 text-xs font-medium rounded-full px-2.5 py-1', opened ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}>
            <Gift size={13} aria-hidden /> {opened ? `Chest opened +${QUEST_BONUS}` : quests.length >= 2 ? `Chest +${QUEST_BONUS} XP` : 'Chest needs 2 quests'}
          </span>
        </div>
        <ul className="space-y-1.5">
          {quests.map(q => (
            <li key={q.key} className={cn('flex items-center gap-2.5 text-sm rounded-xl px-3 py-2 border', q.done ? 'border-accent/30 bg-accent-soft' : 'border-line')}>
              {q.done ? <Check size={16} className="text-accent shrink-0" aria-hidden /> : <Circle size={16} className="text-ink-2 shrink-0" aria-hidden />}
              <span className={cn('flex-1 min-w-0', q.done && 'line-through text-ink-2')}>{q.title}</span>
              {q.progress && <span className="text-xs text-ink-2 tabular-nums">{q.progress}</span>}
              <span className="sr-only">{q.done ? 'done' : 'not done'}</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

import { useMemo } from 'react';
import { useRows, useSettings } from '@/lib/me/data';
import { entryStreak } from '@/lib/me/streaks';
import { habitToday, scheduledOn, useHabitData } from '@/features/me/habits/habitData';
import { useCheckins, useGratitude } from '@/features/me/journal/journalData';

/** Today's habit numbers, shared by the Today widgets so each can stand alone. */
export function useTodayStats() {
  const { today, weekStart } = useSettings();
  const data = useHabitData();
  const comps = useRows('habit_completions');
  const gratitude = useGratitude();
  const { byDate: checkins } = useCheckins();

  return useMemo(() => {
    const scheduled = scheduledOn(data.active, today);
    const weekly = data.active.filter(h => h.frequency_type === 'weekly_target');
    const states = scheduled.map(h => habitToday(h, data.mapFor(h.id), today, today, weekStart).state);
    const done = states.filter(s => s === 'done').length;
    const due = states.filter(s => s !== 'skipped').length;
    const doneDates = new Set(comps.filter(c => c.status === 'done').map(c => c.local_date));
    const streak = entryStreak(doneDates, today);
    const ck = checkins.get(today);
    // Only dates and timestamps are read here, so this works while the journal is locked.
    const reflected = !!(ck?.morning_completed_at || ck?.evening_completed_at || gratitude.byDate.get(today));
    return { data, scheduled, weekly, done, due, streak, doneDates, reflected, checkin: ck };
  }, [data, comps, gratitude, checkins, today, weekStart]);
}

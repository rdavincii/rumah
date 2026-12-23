import { useMemo } from 'react';
import { useApp } from '@/app/state';
import { useRows, useSettings } from '@/lib/me/data';
import { addDays, type LocalDate } from '@/lib/me/dates';
import { IRRITATED_NOTE, pausedNow, suggestions } from '@/lib/me/skincare';
import { skincarePrefs } from '@/lib/me/actions';
import { defaultRoutines, mergeInventoryIntoRoutines } from '@/lib/me/skincareRoutine';

export interface RoutineState { done: boolean; irritated: boolean }

/** Skincare settings plus what was done today, recent irritation and the suggestions that follow from them. */
export function useSkincare() {
  const { ctx, today, profile } = useSettings();
  const { tables } = useApp();
  const comps = useRows('habit_completions');
  const prefs = useMemo(() => skincarePrefs(ctx), [ctx, profile]);   // profile changes when settings are saved
  return useMemo(() => {
    const mine = comps.filter(c => c.status === 'done' && (c.habit_id === prefs.amHabit || c.habit_id === prefs.pmHabit || c.habit_id === prefs.bathHabit));
    const state = (id: string | null, date: LocalDate): RoutineState => {
      const c = mine.find(x => x.habit_id === id && x.local_date === date);
      return { done: !!c, irritated: !!c?.note?.includes(IRRITATED_NOTE) };
    };
    const irritated = [...new Set(mine.filter(c => c.note?.includes(IRRITATED_NOTE)).map(c => c.local_date))];
    const from = addDays(today, -27);
    const pmDone28 = mine.filter(c => c.habit_id === prefs.pmHabit && c.local_date >= from && c.local_date <= today).length;
    const baseRoutines = prefs.routines ?? defaultRoutines(prefs);
    const routines = mergeInventoryIntoRoutines(baseRoutines, tables.items, ctx.userId);
    return {
      cfg: prefs, configured: prefs.configured,
      /** The routine in use: the person's own steps + any inventory items scheduled for AM/PM. */
      routines,
      /** True once the person has edited their steps. */
      custom: !!prefs.routines,
      am: state(prefs.amHabit, today), pm: state(prefs.pmHabit, today), bath: state(prefs.bathHabit, today),
      /** Morning, night or bath routine state on any date (the week strip marks past days too). */
      on: (period: 'am' | 'pm' | 'bath', date: LocalDate) =>
        state(period === 'am' ? prefs.amHabit : period === 'pm' ? prefs.pmHabit : prefs.bathHabit, date),
      paused: pausedNow(irritated, today),
      suggestions: suggestions(prefs, { today, irritated, pmDone28 }),
    };
  }, [comps, prefs, today, tables.items, ctx.userId]);
}

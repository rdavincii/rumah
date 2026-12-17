import { appStore } from '@/app/state';
import type { LocalDate } from './dates';
import { burnedKcalFrom } from './workout/kcal';

export { burnedKcalFrom, estimateKcal, memberWeightKg, sessionKcal, savedKcal } from './workout/kcal';

/**
 * Calories burned in a member's finished workouts on a date (YYYY-MM-DD), from the live store.
 * Uses the number saved on each workout, else an estimate from its duration (MET 5 x weight x hours).
 * For React, read inside a component that already re-renders on store changes (e.g. uses useApp()).
 */
export function burnedKcal(memberId: string, date: LocalDate | string): number {
  return burnedKcalFrom(appStore.getState().tables, memberId, date as LocalDate);
}

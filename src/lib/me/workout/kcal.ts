/**
 * Calories burned in workouts (a rough estimate you can edit).
 *
 *   kcal = MET x body weight (kg) x hours
 *
 * Strength training sits around MET 3.5 (light) to 6 (vigorous); 5 is a fair default for a normal
 * gym session with rests. The member can overwrite the number on the workout; it is then kept in the
 * session's log JSON as `kcal` (no new column).
 */
import type { Tables } from '@/lib/types';
import type { LocalDate } from '../dates';

export const DEFAULT_MET = 5;
export const DEFAULT_WEIGHT_KG = 70;

export function estimateKcal(durationMin: number | null | undefined, weightKg: number = DEFAULT_WEIGHT_KG, met: number = DEFAULT_MET): number {
  const mins = Number(durationMin);
  if (!Number.isFinite(mins) || mins <= 0) return 0;
  const kg = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : DEFAULT_WEIGHT_KG;
  return Math.round(met * kg * (mins / 60));
}

/** The member's weight: latest weigh-in, else the food profile's current weight, else 70 kg. */
export function memberWeightKg(tables: Pick<Tables, 'weights' | 'foodProfiles'>, memberId: string): number {
  let best: { ts: number; kg: number } | null = null;
  for (const w of tables.weights ?? []) {
    if (w.memberId !== memberId || !(Number(w.weightKg) > 0)) continue;
    const ts = Number(w.ts) || 0;
    if (!best || ts > best.ts) best = { ts, kg: Number(w.weightKg) };
  }
  if (best) return best.kg;
  const p = (tables.foodProfiles ?? []).find(f => f.id === memberId);
  return p?.currentWeightKg && p.currentWeightKg > 0 ? p.currentWeightKg : DEFAULT_WEIGHT_KG;
}

/** The kcal saved on a session log, if the member set one (0 is a valid choice). */
export function savedKcal(log: unknown): number | null {
  if (!log || typeof log !== 'object') return null;
  const v = (log as { kcal?: unknown }).kcal;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Calories for one session: the saved number, else the estimate from its duration. */
export function sessionKcal(s: { log?: unknown; duration_min?: number | null }, weightKg: number): number {
  return savedKcal(s.log) ?? estimateKcal(s.duration_min ?? null, weightKg);
}

/** Total calories burned in this member's finished workouts on a date. Pure (pass the store's tables). */
export function burnedKcalFrom(tables: Pick<Tables, 'workout_sessions' | 'weights' | 'foodProfiles'>, memberId: string, date: LocalDate): number {
  const sessions = (tables.workout_sessions ?? []).filter(s =>
    s.user_id === memberId && !s.deleted_at && !!s.finished_at && s.local_date === date);
  if (sessions.length === 0) return 0;
  const kg = memberWeightKg(tables, memberId);
  return sessions.reduce((sum, s) => sum + sessionKcal(s, kg), 0);
}

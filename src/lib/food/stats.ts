import { addDays, dayKey, monthKey, weekStart } from './time';
import { DEFAULT_TARGETS, type Category } from './model';
import type { Budget, FoodProfile, Meal } from './types';
import { formatSen } from '../price';

// Every number on every dashboard comes from these functions, from saved records only.
// They take plain arrays (already filtered to a member / scope by the caller).

/** Anything with a time and an amount in sen (expenses, converted purchases). */
export interface SpendLike {
  ts: number;
  amountSen: number;
  category?: string;
}

/** Meal fields the stats need (Rumah meals use undefined for "unknown"). */
export type MealLike = Pick<Meal, 'ts' | 'foodName'> & {
  kcal?: number | null;
  proteinG?: number | null;
  carbsG?: number | null;
  fatG?: number | null;
};

export function spendOnDay(spends: SpendLike[], day: string, tz: string): number {
  return spends.reduce((t, e) => (dayKey(e.ts, tz) === day ? t + e.amountSen : t), 0);
}

export function spendInRange(spends: SpendLike[], fromDay: string, toDay: string, tz: string): number {
  return spends.reduce((t, e) => {
    const k = dayKey(e.ts, tz);
    return k >= fromDay && k <= toDay ? t + e.amountSen : t;
  }, 0);
}

export function spendInMonth(spends: SpendLike[], mKey: string, tz: string): number {
  return spends.reduce((t, e) => (monthKey(e.ts, tz) === mKey ? t + e.amountSen : t), 0);
}

export function categoryTotals(
  spends: SpendLike[],
  fromDay: string,
  toDay: string,
  tz: string,
): { category: Category | string; sen: number }[] {
  const m = new Map<string, number>();
  for (const e of spends) {
    const k = dayKey(e.ts, tz);
    const c = e.category || 'Other';
    if (k >= fromDay && k <= toDay) m.set(c, (m.get(c) ?? 0) + e.amountSen);
  }
  return [...m.entries()].map(([category, sen]) => ({ category, sen })).sort((a, b) => b.sen - a.sen);
}

export interface DayNutrition {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  meals: number;
  /** meals that have no calorie value (counted as 0, but flagged so totals are not overstated) */
  mealsWithoutKcal: number;
}

const known = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

export function nutritionOnDay(meals: MealLike[], day: string, tz: string): DayNutrition {
  const out: DayNutrition = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, meals: 0, mealsWithoutKcal: 0 };
  for (const m of meals) {
    if (dayKey(m.ts, tz) !== day) continue;
    out.meals += 1;
    if (!known(m.kcal)) out.mealsWithoutKcal += 1;
    out.kcal += known(m.kcal) ? m.kcal : 0;
    out.proteinG += known(m.proteinG) ? m.proteinG : 0;
    out.carbsG += known(m.carbsG) ? m.carbsG : 0;
    out.fatG += known(m.fatG) ? m.fatG : 0;
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  out.kcal = Math.round(out.kcal);
  out.proteinG = r1(out.proteinG);
  out.carbsG = r1(out.carbsG);
  out.fatG = r1(out.fatG);
  return out;
}

export function lastNDays(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)));
}

/** n-day trend. Days with no meals are `null` (no data), never a made-up 0 or average. */
export function calorieTrend(meals: MealLike[], today: string, tz: string, n = 7): { day: string; kcal: number | null }[] {
  return lastNDays(today, n).map((day) => {
    const nut = nutritionOnDay(meals, day, tz);
    return { day, kcal: nut.meals > 0 ? nut.kcal : null };
  });
}

/** Average over days that actually have logged meals. */
export function averageIntake(trend: { kcal: number | null }[]): { avg: number; days: number } | null {
  const logged = trend.filter((t) => t.kcal !== null) as { kcal: number }[];
  if (!logged.length) return null;
  return { avg: Math.round(logged.reduce((t, x) => t + x.kcal, 0) / logged.length), days: logged.length };
}

export function topFoods(meals: MealLike[], limit = 5): { name: string; count: number }[] {
  const m = new Map<string, number>();
  for (const x of meals) m.set(x.foodName, (m.get(x.foodName) ?? 0) + 1);
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function weekRange(today: string) {
  const start = weekStart(today);
  return { start, end: addDays(start, 6) };
}

/** Consecutive days with at least one meal, ending today (or yesterday if today has none yet). */
export function mealStreak(meals: Pick<Meal, 'ts'>[], today: string, tz: string): number {
  const days = new Set(meals.map((m) => dayKey(m.ts, tz)));
  let cur = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(cur)) {
    n += 1;
    cur = addDays(cur, -1);
  }
  return n;
}

/** Insights are only returned when the saved records genuinely support them. */
export function insights(
  spends: SpendLike[],
  meals: MealLike[],
  today: string,
  tz: string,
  kcalTarget: number,
): string[] {
  const out: string[] = [];
  const thisW = weekRange(today);
  const lastW = { start: addDays(thisW.start, -7), end: addDays(thisW.start, -1) };
  const eatOut = (from: string, to: string) =>
    categoryTotals(spends, from, to, tz).find((c) => c.category === 'Food & Drinks')?.sen ?? 0;
  const hasLast = spends.some((e) => {
    const k = dayKey(e.ts, tz);
    return e.category === 'Food & Drinks' && k >= lastW.start && k <= lastW.end;
  });
  if (hasLast) {
    const elapsed = Math.round((Date.parse(today) - Date.parse(thisW.start)) / 86400000);
    const thisSpend = eatOut(thisW.start, today);
    const lastSpend = eatOut(lastW.start, addDays(lastW.start, elapsed));
    const diff = lastSpend - thisSpend;
    if (diff > 0) out.push(`Food & Drinks spending is ${formatSen(diff)} lower than the same days last week.`);
    else if (diff < 0) out.push(`Food & Drinks spending is ${formatSen(-diff)} higher than the same days last week.`);
  }
  const n = nutritionOnDay(meals, today, tz);
  if (kcalTarget > 0 && n.meals > 0 && n.kcal >= kcalTarget * 0.9) {
    out.push(n.kcal > kcalTarget ? 'You are over your calorie target today.' : "You're approaching your calorie target.");
  }
  return out;
}

export function suggestMacros(targetKcal: number, weightKg: number) {
  // Protein: 1.8g per kg body weight (floor 60g)
  const pG = Math.round(Math.max(60, weightKg * 1.8));
  // Fat: 0.9g per kg body weight (floor 45g)
  const fG = Math.round(Math.max(45, weightKg * 0.9));
  // Carbs: remainder of calories (4 kcal per g)
  const rem = Math.max(0, targetKcal - (pG * 4 + fG * 9));
  const cG = Math.round(rem / 4);
  return { proteinTarget: pG, fatTarget: fG, carbsTarget: cG };
}

export function calculateSuggestedTargetDate(currentKg: number, targetKg: number, todayStr: string): string {
  const delta = Math.abs(currentKg - targetKg);
  if (delta === 0) return todayStr;
  // Realistic safe adjustment: 0.5 kg per week
  const weeks = Math.ceil(delta / 0.5);
  return addDays(todayStr, weeks * 7);
}

const ACTIVITY: Record<string, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };

/** Mifflin-St Jeor BMR, or null when the profile is incomplete. */
export function bmr(p: FoodProfile): number | null {
  if (!p.age || !p.heightCm || !p.currentWeightKg || !p.gender) return null;
  return 10 * p.currentWeightKg + 6.25 * p.heightCm - 5 * p.age + (p.gender === 'male' ? 5 : -161);
}

/** Suggested daily calories (TDEE adjusted for the goal), or null when the profile is incomplete. */
export function suggestedCalories(p: FoodProfile): number | null {
  const b = bmr(p);
  if (b === null || !p.activityLevel) return null;
  const tdee = b * (ACTIVITY[p.activityLevel] ?? 1.2);
  if (p.weightGoal === 'lose') return Math.round(tdee - 500);
  if (p.weightGoal === 'gain') return Math.round(tdee + 350);
  return Math.round(tdee);
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Targets for a member, falling back to sensible defaults. */
export function targetsFor(p: FoodProfile | undefined): Targets {
  return {
    kcal: p?.kcalTarget || DEFAULT_TARGETS.kcal,
    protein: p?.proteinTarget || DEFAULT_TARGETS.protein,
    carbs: p?.carbsTarget || DEFAULT_TARGETS.carbs,
    fat: p?.fatTarget || DEFAULT_TARGETS.fat,
  };
}

/** Spending per day for the last `n` days, oldest first. Days with nothing logged are a real 0. */
export function spendSeries(spends: SpendLike[], today: string, n: number, tz: string): { day: string; sen: number; count: number }[] {
  const by = new Map<string, { sen: number; count: number }>();
  for (const e of spends) {
    const k = dayKey(e.ts, tz);
    const cur = by.get(k) ?? { sen: 0, count: 0 };
    by.set(k, { sen: cur.sen + e.amountSen, count: cur.count + 1 });
  }
  return lastNDays(today, n).map((day) => ({ day, ...(by.get(day) ?? { sen: 0, count: 0 }) }));
}

/** First and last day key of the budget period containing `today`. */
export function periodRange(period: Budget['period'], today: string): { start: string; end: string } {
  if (period === 'daily') return { start: today, end: today };
  if (period === 'weekly') return weekRange(today);
  const m = today.slice(0, 7);
  const [y, mo] = m.split('-').map(Number);
  const last = new Date(Date.UTC(y ?? 1970, mo ?? 1, 0)).getUTCDate();
  return { start: `${m}-01`, end: `${m}-${String(last).padStart(2, '0')}` };
}

export interface BudgetProgress {
  spentSen: number;
  limitSen: number;
  /** spent / limit (0 when no limit). */
  ratio: number;
  remainingSen: number;
  level: 'ok' | 'warn' | 'over';
}

/** How much of a budget is used. `spends` must already be filtered to the budget's owner/scope. */
export function budgetProgress(b: Budget, spends: SpendLike[], today: string, tz: string): BudgetProgress {
  const { start, end } = periodRange(b.period, today);
  const spentSen = spendInRange(
    b.category ? spends.filter((s) => s.category === b.category) : spends,
    start,
    end,
    tz,
  );
  const ratio = b.limitSen > 0 ? spentSen / b.limitSen : 0;
  return {
    spentSen,
    limitSen: b.limitSen,
    ratio,
    remainingSen: b.limitSen - spentSen,
    level: ratio > 1 ? 'over' : ratio >= 0.8 ? 'warn' : 'ok',
  };
}

import { hourOf } from '@/lib/food/time';
import type { MealType } from '@/lib/food/types';
import { TZ } from './useFood';

/** Which meal of the day a moment belongs to. */
export function mealTypeAt(ts: number): MealType {
  const h = hourOf(ts, TZ);
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
}

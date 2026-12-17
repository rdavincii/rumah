// Shared data for the Food pages: the current member's meals, weights, foods and targets.
import { useMemo } from 'react';
import { useApp, useMe } from '@/app/state';
import type { FoodRef } from '@/lib/food/model';
import { targetsFor } from '@/lib/food/stats';
import { dayKey, DEFAULT_TZ } from '@/lib/food/time';
import type { FoodRow, Meal, WeightRow } from '@/lib/food/types';

export const TZ = DEFAULT_TZ;

export function toRef(f: FoodRow): FoodRef {
  const { id: _id, memberId: _m, barcode: _b, ...rest } = f;
  void _id;
  void _m;
  void _b;
  return { ...rest, aliases: Array.isArray(rest.aliases) ? rest.aliases : [] };
}

export function useFood() {
  const { tables, config } = useApp();
  const me = useMe();
  const memberId = me?.id ?? '';
  const meals = useMemo<Meal[]>(
    () => tables.meals.filter((m) => m.memberId === memberId).sort((a, b) => a.ts - b.ts),
    [tables.meals, memberId],
  );
  const weights = useMemo<WeightRow[]>(
    () => tables.weights.filter((w) => w.memberId === memberId).sort((a, b) => a.ts - b.ts),
    [tables.weights, memberId],
  );
  const foodRows = useMemo<FoodRow[]>(
    () => tables.foods.filter((f) => !f.memberId || f.memberId === memberId),
    [tables.foods, memberId],
  );
  const myFoods = useMemo<FoodRef[]>(() => foodRows.map(toRef), [foodRows]);
  const profile = useMemo(() => tables.foodProfiles.find((p) => p.id === memberId), [tables.foodProfiles, memberId]);
  const targets = useMemo(() => targetsFor(profile), [profile]);
  const todayKey = dayKey(Date.now(), TZ);
  return { tables, config, me, memberId, meals, weights, foodRows, myFoods, profile, targets, todayKey };
}

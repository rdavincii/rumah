// Turn a Daywell backup (its exported AppState JSON) into Rumah ops.
// Pure: no state, no I/O. Ids are deterministic so importing the same file twice
// just overwrites the same rows instead of adding duplicates.
import type { Op } from '@/lib/types';
import type { Budget, Expense, FoodProfile, FoodRow, Meal, RecipeIngredient, WeightRow } from './types';

export interface DaywellImportPlan {
  ops: Op[];
  /** Rows per table, e.g. { expenses: 12, meals: 30, ... }. */
  counts: Record<string, number>;
  /** Records that were broken or unreadable and left out. */
  skipped: number;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : undefined;

/** Drop undefined fields so an upsert never writes empty values. */
function clean<T extends object>(row: T): T {
  const out: Obj = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v;
  return out as T;
}

const MEAL_TYPES = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;
const PORTIONS = ['small', 'regular', 'large'] as const;
const CONFIDENCE = ['high', 'medium', 'low', 'none'] as const;
const NUTRITION_SOURCES = ['reference-estimate', 'web', 'ai', 'manual', 'unknown'] as const;
const SOURCES = ['manual', 'text', 'voice', 'image', 'receipt'] as const;

export const daywellId = (memberId: string, kind: string, oldId: string | number) => `dw-${memberId}-${kind}-${oldId}`;
export const daywellFoodId = (key: string) => `dw-food-${key}`;

export function planDaywellImport(text: string, memberId: string): DaywellImportPlan {
  if (!memberId) throw new Error('Pick who this backup belongs to first.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file isn't a Daywell backup (it couldn't be read as JSON).");
  }
  if (!isObj(data)) throw new Error("This file isn't a Daywell backup.");
  const known = ['expenses', 'meals', 'weightLogs', 'customFoods', 'settings'];
  if (!known.some((k) => k in data)) throw new Error("This file isn't a Daywell backup (no spends, meals or settings found).");
  for (const k of ['expenses', 'meals', 'weightLogs', 'customFoods']) {
    if (k in data && data[k] != null && !Array.isArray(data[k])) throw new Error(`This Daywell backup looks damaged ("${k}" is not a list).`);
  }

  const ops: Op[] = [];
  const counts: Record<string, number> = { expenses: 0, meals: 0, weights: 0, foods: 0, foodProfiles: 0, budgets: 0 };
  let skipped = 0;
  const add = (table: keyof typeof counts & string, row: { id: string }) => {
    ops.push({ t: 'upsert', table, row: clean(row) } as Op);
    counts[table] = (counts[table] ?? 0) + 1;
  };

  // Spends: all personal to this member.
  const expenseIds = new Map<string, string>();
  for (const e of (data.expenses as unknown[] | undefined) ?? []) {
    const id = isObj(e) ? str(e.id) : undefined;
    const ts = isObj(e) ? num(e.ts) : undefined;
    const amountSen = isObj(e) ? num(e.amountSen) : undefined;
    if (!isObj(e) || !id || ts === undefined || amountSen === undefined || amountSen < 0) {
      skipped++;
      continue;
    }
    const newIdStr = daywellId(memberId, 'e', id);
    expenseIds.set(id, newIdStr);
    const row: Expense = {
      id: newIdStr,
      memberId,
      scope: 'personal',
      ts,
      item: str(e.item) ?? 'Spend',
      merchant: str(e.merchant),
      category: str(e.category) ?? 'Other',
      amountSen: Math.round(amountSen),
      currency: str(e.currency) ?? 'MYR',
      notes: str(e.notes),
      source: oneOf(e.source, SOURCES) ?? 'import',
      transcript: str(e.transcript),
    };
    add('expenses', row);
  }

  // Meals: keep links to spends that were imported too.
  for (const m of (data.meals as unknown[] | undefined) ?? []) {
    const id = isObj(m) ? str(m.id) : undefined;
    const ts = isObj(m) ? num(m.ts) : undefined;
    const foodName = isObj(m) ? str(m.foodName) : undefined;
    if (!isObj(m) || !id || ts === undefined || !foodName) {
      skipped++;
      continue;
    }
    const oldExpense = str(m.expenseId);
    const row: Meal = {
      id: daywellId(memberId, 'm', id),
      memberId,
      ts,
      mealType: oneOf(m.mealType, MEAL_TYPES) ?? 'Snack',
      foodName,
      servingLabel: str(m.servingLabel) ?? '1 serving',
      quantity: num(m.quantity) ?? 1,
      unit: str(m.unit),
      portion: oneOf(m.portion, PORTIONS) ?? 'regular',
      kcal: num(m.kcal),
      proteinG: num(m.proteinG),
      carbsG: num(m.carbsG),
      fatG: num(m.fatG),
      nutritionSource: oneOf(m.nutritionSource, NUTRITION_SOURCES) ?? 'unknown',
      confidence: oneOf(m.confidence, CONFIDENCE) ?? 'none',
      note: str(m.note),
      expenseId: oldExpense ? expenseIds.get(oldExpense) : undefined,
      source: oneOf(m.source, SOURCES) ?? 'import',
      transcript: str(m.transcript),
    };
    add('meals', row);
  }

  // Weights have no id in Daywell; the timestamp is unique enough.
  for (const w of (data.weightLogs as unknown[] | undefined) ?? []) {
    const ts = isObj(w) ? num(w.ts) : undefined;
    const weightKg = isObj(w) ? num(w.weightKg) : undefined;
    if (ts === undefined || weightKg === undefined || weightKg <= 0) {
      skipped++;
      continue;
    }
    const row: WeightRow = { id: daywellId(memberId, 'w', ts), memberId, ts, weightKg };
    add('weights', row);
  }

  // Custom foods and recipes: shared with the household.
  for (const f of (data.customFoods as unknown[] | undefined) ?? []) {
    const key = isObj(f) ? str(f.key) : undefined;
    const name = isObj(f) ? str(f.name) : undefined;
    const kcal = isObj(f) ? num(f.kcal) : undefined;
    if (!isObj(f) || !key || !name || kcal === undefined) {
      skipped++;
      continue;
    }
    const ingredients = Array.isArray(f.ingredients)
      ? f.ingredients.filter(isObj).map(
          (i): RecipeIngredient => ({
            name: str(i.name) ?? '',
            qty: num(i.qty) ?? 1,
            serving: str(i.serving) ?? '1 serving',
            kcal: num(i.kcal) ?? 0,
            proteinG: num(i.proteinG) ?? 0,
            carbsG: num(i.carbsG) ?? 0,
            fatG: num(i.fatG) ?? 0,
          }),
        )
      : undefined;
    const row: FoodRow = {
      id: daywellFoodId(key),
      key,
      name,
      aliases: Array.isArray(f.aliases) ? f.aliases.filter((a): a is string => typeof a === 'string') : [],
      serving: str(f.serving) ?? '1 serving',
      kcal,
      proteinG: num(f.proteinG) ?? 0,
      carbsG: num(f.carbsG) ?? 0,
      fatG: num(f.fatG) ?? 0,
      kcalLow: num(f.kcalLow) ?? kcal,
      kcalHigh: num(f.kcalHigh) ?? kcal,
      drink: f.drink === true ? true : undefined,
      note: str(f.note),
      source: oneOf(f.source, ['web', 'ai'] as const),
      servingG: num(f.servingG),
      pieceG: num(f.pieceG),
      mine: f.mine === true ? true : undefined,
      ingredients: ingredients && ingredients.length ? ingredients : undefined,
    };
    add('foods', row);
  }

  // Settings: food profile + personal budgets.
  const s = data.settings;
  if (isObj(s)) {
    const profile: FoodProfile = {
      id: memberId,
      kcalTarget: num(s.kcalTarget),
      proteinTarget: num(s.proteinTarget),
      carbsTarget: num(s.carbsTarget),
      fatTarget: num(s.fatTarget),
      currentWeightKg: num(s.currentWeightKg),
      targetWeightKg: num(s.targetWeightKg),
      targetWeightDate: str(s.targetWeightDate),
      weightGoal: oneOf(s.weightGoal, ['lose', 'maintain', 'gain'] as const),
      age: num(s.age),
      heightCm: num(s.heightCm),
      gender: oneOf(s.gender, ['male', 'female'] as const),
      activityLevel: oneOf(s.activityLevel, ['sedentary', 'light', 'moderate', 'active'] as const),
      voiceLang: oneOf(s.voiceLang, ['en-MY', 'ms-MY'] as const),
      aiEnabled: typeof s.aiEnabled === 'boolean' ? s.aiEnabled : undefined,
    };
    if (Object.keys(clean(profile)).length > 1) add('foodProfiles', profile);

    const budget = (period: Budget['period'], limit: unknown, category?: string) => {
      const limitSen = num(limit);
      if (limitSen === undefined || limitSen <= 0) return;
      const row: Budget = {
        id: daywellId(memberId, 'b', category ? `${period}-${category}` : period),
        memberId,
        category,
        period,
        limitSen: Math.round(limitSen),
      };
      add('budgets', row);
    };
    budget('daily', s.dailyBudgetSen);
    budget('monthly', s.monthlyBudgetSen);
    if (isObj(s.categoryBudgetsSen)) {
      for (const [cat, limit] of Object.entries(s.categoryBudgetsSen)) budget('monthly', limit, cat);
    }
  }

  return { ops, counts, skipped };
}

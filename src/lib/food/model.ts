// Shared in-memory types for the food libs (ported from Daywell). Row shapes
// stored in the Sheet live in ./types; these are the working shapes.
import type {
  Confidence,
  ExpenseCategory,
  FoodRow,
  Meal as MealRow,
  MealType,
  Portion,
} from './types';

export type {
  Confidence,
  MealType,
  Portion,
  RecipeIngredient,
  Gender,
  ActivityLevel,
  WeightGoal,
  InputSource,
} from './types';
export { MEAL_TYPES, EXPENSE_CATEGORIES as CATEGORIES } from './types';

export type Category = ExpenseCategory;

/** A food from the built-in table, My foods, a recipe or the web. */
export type FoodRef = Omit<FoodRow, 'id' | 'memberId' | 'barcode'>;

/** A parsed, not-yet-saved entry shown on the review screen. */
export interface Draft {
  draftId: string;
  text: string; // original clause
  item: string;
  expense: null | { amountSen: number; category: Category; merchant?: string };
  meal: null | {
    eaten: boolean; // user confirmation that this was consumed
    foodName: string;
    servingLabel: string;
    quantity: number;
    unit?: string;
    portion: Portion;
    kcal: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    nutritionSource: MealRow['nutritionSource'];
    confidence: Confidence;
    mealType: MealType;
    note?: string;
    baseKey?: string; // food table key, for re-scaling on portion change
  };
  ts: number;
  tsInferred: boolean;
  warnings: string[];
}

export const DEFAULT_TARGETS = { kcal: 2000, protein: 75, carbs: 250, fat: 65 };

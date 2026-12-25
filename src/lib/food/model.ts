// Shared in-memory types for the food libs (ported from Daywell). Row shapes
// stored in the Sheet live in ./types; these are the working shapes.
import type {
  Confidence,
  ExpenseCategory,
  FoodRow,
  Meal as MealRow,
  MealComponent,
  MealType,
  Portion,
} from './types';
import type { Spot } from '@/lib/dotPhoto';

export type {
  Confidence,
  MealType,
  Portion,
  RecipeIngredient,
  Gender,
  ActivityLevel,
  WeightGoal,
  InputSource,
  MealComponent,
} from './types';
export { MEAL_TYPES, EXPENSE_CATEGORIES as CATEGORIES } from './types';

export type Category = ExpenseCategory;

/** A food from the built-in table, My foods, a recipe or the web. */
export type FoodRef = Omit<FoodRow, 'id' | 'memberId' | 'barcode'>;

/** What a photo scan knows about one food besides its numbers. */
export interface ScanNote {
  /** Where it is in the photo, when the reader said so. */
  spot?: Spot;
  /** Weight as shown in the photo, for a normal helping. */
  grams?: number;
  /** Other foods it could be, for the same amount. */
  alts?: MealComponent[];
  unsure?: boolean;
  /** Changed because the person changed it last time. */
  learned?: boolean;
}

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
    /** Foods inside a combined (scanned) meal; totals are their sum. */
    components?: MealComponent[];
  };
  ts: number;
  tsInferred: boolean;
  warnings: string[];
  /** The meal photo (kept in memory until saved). */
  photo?: Blob;
  /** Set on a photo scan: what it said about each food, by the name it gave (seenKey). Only for the review screen, never saved. */
  scan?: Record<string, ScanNote>;
  /** Pre-set meal id (so a photo upload can find the row). */
  mealId?: string;
}

export const DEFAULT_TARGETS = { kcal: 2000, protein: 75, carbs: 250, fat: 65 };

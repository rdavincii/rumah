// Food & money rows (ported from Daywell). Each table is a tab in the household
// Google Sheet. Money is stored in integer sen (RM 1.00 = 100) to avoid float drift.
import type { MoneyPrefs } from '../moneyForm';

export const EXPENSE_CATEGORIES = [
  'Food & Drinks',
  'Groceries',
  'Transport',
  'Shopping',
  'Housing',
  'Bills & Utilities',
  'Healthcare',
  'Entertainment',
  'Subscriptions',
  'Education',
  'Personal Care',
  'Travel',
  'Other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type MealType = 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack';
export const MEAL_TYPES: MealType[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

export type InputSource = 'manual' | 'text' | 'voice' | 'image' | 'receipt' | 'inventory' | 'import' | 'shortcut' | 'statement';
export type Portion = 'small' | 'regular' | 'large';
export type Confidence = 'high' | 'medium' | 'low' | 'none';
export type WeightGoal = 'lose' | 'maintain' | 'gain';
export type Gender = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';

/** Who a spend belongs to. Household spends count toward the household budget. */
export type SpendScope = 'household' | 'personal';

export interface Expense {
  id: string;
  /** Member who paid / logged it. */
  memberId?: string;
  scope: SpendScope;
  /** Epoch ms. */
  ts: number;
  item: string;
  merchant?: string;
  category: ExpenseCategory | string;
  amountSen: number;
  currency?: string;
  notes?: string;
  source?: InputSource;
  transcript?: string;
  /** Set when it came from a scanned receipt. */
  receiptId?: string;
  /** How it was paid, e.g. "Cash", "Debit card", "TNG eWallet". */
  paymentMethod?: string;
  /** Which account it came out of, e.g. "Maybank", "TnG". */
  account?: string;
  /** Where it was spent (typed or from GPS). */
  location?: string;
  /** A scanned receipt saved as one spend: what was on it, line by line (net of discounts). */
  lines?: ExpenseLine[];
  /** Set when it came from a scanned bank statement (lib/statement.ts). */
  statementId?: string;
  /** The bank's own words for it, so the next statement with the same words is right straight away. */
  printed?: string;
}

/** One line of a receipt spend. Lines add up to the spend's amountSen (tax and rounding go in an 'other' line). */
export interface ExpenseLine {
  name: string;
  qty: number;
  /** Line total in sen, after any discount spread onto it. */
  totalSen: number;
  kind: 'grocery' | 'meal' | 'other';
  /** Inventory item restocked by this line. */
  itemId?: string;
  /** Meal logged from this line. */
  mealId?: string;
  /** The line as printed, when it differs from `name`: what was done with it is remembered for the next receipt. */
  raw?: string;
}

export interface Meal {
  id: string;
  memberId: string;
  ts: number;
  mealType: MealType;
  foodName: string;
  /** e.g. "1 plate" */
  servingLabel: string;
  quantity: number;
  /** 'serving' (default) | 'g' | 'oz' | 'piece': what `quantity` counts. */
  unit?: string;
  portion: Portion;
  /** Missing = no nutrition data yet (never invented). */
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  nutritionSource: 'reference-estimate' | 'web' | 'ai' | 'manual' | 'unknown' | 'inventory';
  confidence: Confidence;
  note?: string;
  /** Link to a spend (e.g. a takeaway). */
  expenseId?: string;
  /** Link to a Rumah inventory item / usage event when eaten from stock. */
  itemId?: string;
  eventId?: string;
  source?: InputSource;
  transcript?: string;
  /** What's in a scanned meal; the meal totals are the sum of these. */
  components?: MealComponent[];
  /** Compressed photo of the meal (Drive thumbnail URL, or a small data URL on device-only setups). */
  photoUrl?: string;
  /** Logged from the iPhone Shortcut and not yet checked; saving the meal in the app clears it. */
  needsReview?: boolean;
  /** This meal's own price in sen. Set when the linked spend covers more than this meal (a receipt with several lines); else the price is the linked spend's amountSen. */
  priceSen?: number;
}

/** One food inside a combined meal (totals for the amount eaten). */
export interface MealComponent {
  name: string;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** Portion eaten, e.g. 2 senduk (set by the quick log meal builder). Optional. */
  qty?: number;
  unit?: string;
  /** Picked from inventory: the item it came from (qty counts its portions). */
  itemId?: string;
  /** The "used" event that took it from stock; '' = nothing was left. Unset = not taken yet. */
  eventId?: string;
  /** A small or large helping (unset = a normal one). The numbers above already include it. */
  size?: Exclude<Portion, 'regular'>;
  /** What the photo scan called this food, so a fix made here is right the next time. */
  seen?: string;
  /** The calories were typed by the person. */
  typed?: boolean;
}

export interface WeightRow {
  id: string;
  memberId: string;
  ts: number;
  weightKg: number;
}

/** One line of a recipe: the totals already include qty. */
export interface RecipeIngredient {
  name: string;
  qty: number;
  serving: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Unit qty is in (g, cup, senduk…). Unset = multiples of `serving`. */
  unit?: string;
  /** Food servings the amount comes to (set with `unit`). */
  n?: number;
  /** Grams in one `serving`, when known, so g/kg stay editable. */
  servingG?: number;
}

/** A saved food or recipe. memberId empty = shared with the household. */
export interface FoodRow {
  id: string;
  memberId?: string;
  key: string;
  name: string;
  aliases: string[];
  serving: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  kcalLow: number;
  kcalHigh: number;
  drink?: boolean;
  note?: string;
  source?: 'web' | 'ai';
  servingG?: number;
  pieceG?: number;
  mine?: boolean;
  ingredients?: RecipeIngredient[];
  barcode?: string;
  /** Recipe photo (Drive URL, or a small data URL on device-only). */
  photoUrl?: string;
}

export type BudgetPeriod = 'daily' | 'weekly' | 'monthly';

/** A spending limit. memberId empty = household; category empty = everything. */
export interface Budget {
  id: string;
  memberId?: string;
  category?: string;
  period: BudgetPeriod;
  limitSen: number;
}

/** Per-member calorie targets and body profile. id = member id. */
export interface FoodProfile {
  id: string;
  kcalTarget?: number;
  proteinTarget?: number;
  carbsTarget?: number;
  fatTarget?: number;
  currentWeightKg?: number;
  targetWeightKg?: number;
  targetWeightDate?: string;
  weightGoal?: WeightGoal;
  age?: number;
  heightCm?: number;
  gender?: Gender;
  activityLevel?: ActivityLevel;
  voiceLang?: 'en-MY' | 'ms-MY';
  aiEnabled?: boolean;
  /** Save scanned meal photos (default on). */
  keepMealPhotos?: boolean;
  /** Money lists (custom categories, payment methods, accounts), JSON. See lib/moneyForm. */
  moneyPrefs?: MoneyPrefs;
}

// Core data model. Each table maps 1:1 to a tab in the Google Sheet
// (see apps-script/Code.gs). All dates are ISO strings.
import type { Budget, Expense, FoodProfile, FoodRow, Meal, WeightRow } from './food/types';
import type { Bill, Income } from './money';
import type { PackedRows } from './statement';
import type {
  Achievement,
  DailyCheckin,
  GratitudeEntry,
  Habit,
  HabitCompletion,
  JournalEntry,
  Plan,
  Profile,
  WorkoutRoutine,
  WorkoutSession,
  XpEvent,
} from './me/db';

export type Category =
  | 'pantry'
  | 'fresh'
  | 'frozen'
  | 'beverages'
  | 'bath'
  | 'skincare'
  | 'toiletries'
  | 'cleaning'
  | 'laundry'
  | 'household'
  | 'other';

export interface Member {
  id: string;
  name: string;
  color: string;
}

export interface Location {
  id: string;
  name: string;
}

export interface Item {
  id: string;
  name: string;
  brand?: string;
  category: Category;
  locationId?: string;
  /** Purchase/usage unit, e.g. "bottle", "kg", "pack". */
  unit: string;
  /** Quantity currently on hand, in `unit`. May be fractional. */
  qty: number;
  /** At or below this quantity the item counts as running low. */
  lowThreshold: number;
  /** How much one tap of "Used" consumes (default 1). */
  useStep: number;
  /** Optional manual estimate: how many days one unit lasts. Used until real usage data exists. */
  lifetimeDays?: number;
  /** Days of warning before predicted run-out (default from settings). */
  bufferDays?: number;
  expiryDate?: string;
  barcode?: string;
  imageUrl?: string;
  defaultStore?: string;
  defaultPrice?: number;
  notes?: string;
  /** Hide from auto-shopping suggestions until this date. */
  snoozeUntil?: string;
  archived?: boolean;
  createdAt: string;
  /** Member who uses this (e.g. their own skincare). Empty = shared. */
  ownerId?: string;
  /**
   * How usage is tracked. 'count' = tap Used / Finished. 'duration' = one unit is
   * "in use" from the day it's opened until it's finished (skincare, toiletries),
   * so nothing needs tapping day to day. Default: duration for skincare.
   */
  usageMode?: UsageMode;
  /** When the unit currently in use was opened (ISO). */
  openedAt?: string;
  /** Period after opening, in months (the open-jar "12M" symbol). */
  paoMonths?: number;
  /** Daily routine, used to estimate how long a unit lasts before there's history. */
  routine?: Routine;
  /** Weekdays the routine is used on, e.g. "Mon,Wed,Fri". Empty = every day. */
  routineDays?: string;
  /**
   * How many portions one unit splits into (14 slices in a loaf, 120 pumps in a bottle).
   * When set, "Used" takes portions instead of whole units, and stock shows as e.g. "1 loaf + 9 slices".
   * Days-in-use items also use it with `routine` to estimate how long one lasts.
   */
  usesPerUnit?: number;
  /** Name of one portion, singular (e.g. "slice", "pump"). */
  portionName?: string;
  /** Nutrition in one whole unit (a whole loaf). "Used" divides by `usesPerUnit`. */
  unitKcal?: number;
  unitProteinG?: number;
  unitCarbsG?: number;
  unitFatG?: number;
  /** What the nutrition was entered per (the values above stay per whole unit). */
  nutritionBasis?: 'serving' | 'unit' | '100g' | '';
  /** Net weight / volume of one unit, g or ml (for per 100 g). */
  packG?: number;
  /** Label serving size, g or ml (for per serving). */
  servingG?: number;
  /** "Skip next shopping": when it was skipped (ISO). Off the auto list until that trip ends. */
  skipTripAt?: string;
  /** Count each use (+1 button, skincare ticks) to predict when the pack runs out. */
  countUses?: boolean;
  /** Manual uses per pack, used until a counted pack has been finished. */
  usesPerPack?: number;
  /** Optional starting percentage of the open pack (1..100, e.g. 80 for a bottle that's ~80% full when you start counting). */
  packPercent?: number;
  /** Added quickly (e.g. from a receipt): listed under "Needs details" until the item form is saved. */
  needsDetails?: boolean;
  /** Receipt line names confirmed as this item (normalised, e.g. "munchys oatkrunch 208g"), matched exactly on later scans. */
  receiptNames?: string[];
  /** What it looks like on the shelf (a ShapeName). Empty: picked from its name. */
  shape?: string;
  /** Optional pack weight / size text shown next to the item name (e.g. "1kg", "500ml"). */
  size?: string;
}

export type UsageMode = 'count' | 'duration';
export type Routine = 'am' | 'pm' | 'both';

/** 'counted' = uses tapped on a "Count uses" item (qty = number of uses); stock does not change. */
export type EventType = 'used' | 'finished' | 'bought' | 'adjusted' | 'expired' | 'opened' | 'counted';

export interface ItemEvent {
  id: string;
  itemId: string;
  type: EventType;
  /** Amount consumed / bought / thrown away. For `adjusted`, the signed change (new - old). */
  qty: number;
  memberId?: string;
  at: string;
}

export interface Purchase {
  id: string;
  itemId?: string;
  name: string;
  category: Category;
  qty: number;
  unitPrice: number;
  total: number;
  store?: string;
  date: string;
  receiptId?: string;
  memberId?: string;
  /** How it was paid, e.g. "Cash", "Debit card", "TNG eWallet". */
  paymentMethod?: string;
  /** Which account it came out of, e.g. "Maybank". */
  account?: string;
}

export interface Receipt {
  id: string;
  store?: string;
  date: string;
  total: number;
  itemCount: number;
  memberId?: string;
  /** The shop as printed, when the person calls it something else: the next receipt gets their name straight away. */
  storeRead?: string;
  /** Its photo, private in the Drive photo folder. Opened with api.sharedPhoto(receipt id). */
  fileId?: string;
  /** "statement": a scanned bank statement, not a receipt. The fields below are only used by those (lib/statement.ts). */
  kind?: 'statement';
  /** When it was read (ms). */
  ts?: number;
  bank?: string;
  /** The name of the file it came from. */
  file?: string;
  /** First and last day on it. */
  from?: string;
  to?: string;
  /** "new" until it was checked. */
  state?: 'new' | 'done';
  /** Its lines that are not in Money. */
  rows?: PackedRows;
}

/** A photo sent with the iPhone Shortcut that still has to be checked. Written by Code.gs, removed when it is saved. */
export interface InboxPhoto {
  id: string;
  memberId?: string;
  /** When it was sent (ms). */
  ts: number;
  /** "photo": the script could not tell what it shows, so the app reads it again. */
  kind: 'receipt' | 'photo';
  /** What the script could already read from a receipt. */
  store?: string;
  /** RM. */
  total?: number;
  date?: string;
  /** The photo in the household's Drive folder; only the script can open it. */
  fileId: string;
}

export interface ShoppingEntry {
  id: string;
  itemId?: string;
  text?: string;
  qty: number;
  store?: string;
  addedBy?: string;
  checked?: boolean;
  createdAt: string;
}

export interface Chore {
  id: string;
  name: string;
  area?: string;
  frequencyDays: number;
  /** Member id, or empty for "anyone". */
  assigneeId?: string;
  /** Pass to the next member after each completion. */
  rotate?: boolean;
  lastDone?: string;
  nextDue: string;
  notes?: string;
  archived?: boolean;
}

export interface ChoreLog {
  id: string;
  choreId: string;
  memberId?: string;
  at: string;
}

export interface Tables {
  members: Member[];
  locations: Location[];
  items: Item[];
  events: ItemEvent[];
  purchases: Purchase[];
  receipts: Receipt[];
  shopping: ShoppingEntry[];
  chores: Chore[];
  choreLog: ChoreLog[];
  // Food & money (from Daywell)
  expenses: Expense[];
  meals: Meal[];
  weights: WeightRow[];
  foods: FoodRow[];
  budgets: Budget[];
  foodProfiles: FoodProfile[];
  // Money extras
  bills: Bill[];
  incomes: Income[];
  /** Sent with the iPhone Shortcut, waiting to be checked. */
  inbox: InboxPhoto[];
  // Habits, journal, workouts (from Daymark). user_id = member id.
  profiles: Profile[];
  habits: Habit[];
  habit_completions: HabitCompletion[];
  plans: Plan[];
  gratitude_entries: GratitudeEntry[];
  journal_entries: JournalEntry[];
  daily_checkins: DailyCheckin[];
  xp_events: XpEvent[];
  achievements: Achievement[];
  workout_routines: WorkoutRoutine[];
  workout_sessions: WorkoutSession[];
}

export type TableName = keyof Tables;

export const TABLE_NAMES: TableName[] = [
  'members',
  'locations',
  'items',
  'events',
  'purchases',
  'receipts',
  'shopping',
  'chores',
  'choreLog',
  'expenses',
  'meals',
  'weights',
  'foods',
  'budgets',
  'foodProfiles',
  'bills',
  'incomes',
  'inbox',
  'profiles',
  'habits',
  'habit_completions',
  'plans',
  'gratitude_entries',
  'journal_entries',
  'daily_checkins',
  'xp_events',
  'achievements',
  'workout_routines',
  'workout_sessions',
];

/** Sheet tab name for each table. */
export const SHEET_NAMES: Record<TableName, string> = {
  members: 'Members',
  locations: 'Locations',
  items: 'Items',
  events: 'Events',
  purchases: 'Purchases',
  receipts: 'Receipts',
  shopping: 'ShoppingList',
  chores: 'Chores',
  choreLog: 'ChoreLog',
  expenses: 'Expenses',
  meals: 'Meals',
  weights: 'Weights',
  foods: 'Foods',
  budgets: 'Budgets',
  foodProfiles: 'FoodProfiles',
  bills: 'Bills',
  incomes: 'Incomes',
  inbox: 'Inbox',
  profiles: 'Profiles',
  habits: 'Habits',
  habit_completions: 'HabitCompletions',
  plans: 'Plans',
  gratitude_entries: 'Gratitude',
  journal_entries: 'Journal',
  daily_checkins: 'Checkins',
  xp_events: 'XpEvents',
  achievements: 'Achievements',
  workout_routines: 'WorkoutRoutines',
  workout_sessions: 'WorkoutSessions',
};

/** Fields that must be numbers / booleans after reading from the Sheet. */
export const NUMERIC_FIELDS: Partial<Record<TableName, string[]>> = {
  items: ['qty', 'lowThreshold', 'useStep', 'lifetimeDays', 'bufferDays', 'defaultPrice', 'paoMonths', 'usesPerUnit', 'unitKcal', 'unitProteinG', 'unitCarbsG', 'unitFatG', 'packG', 'servingG', 'usesPerPack', 'packPercent'],
  events: ['qty'],
  purchases: ['qty', 'unitPrice', 'total'],
  receipts: ['total', 'itemCount', 'ts'],
  shopping: ['qty'],
  chores: ['frequencyDays'],
  expenses: ['ts', 'amountSen'],
  meals: ['ts', 'quantity', 'kcal', 'proteinG', 'carbsG', 'fatG', 'priceSen'],
  weights: ['ts', 'weightKg'],
  foods: ['kcal', 'proteinG', 'carbsG', 'fatG', 'kcalLow', 'kcalHigh', 'servingG', 'pieceG'],
  budgets: ['limitSen'],
  bills: ['amountSen', 'dueDay'],
  incomes: ['ts', 'amountSen'],
  inbox: ['ts', 'total'],
  foodProfiles: ['kcalTarget', 'proteinTarget', 'carbsTarget', 'fatTarget', 'currentWeightKg', 'targetWeightKg', 'age', 'heightCm'],
  profiles: ['version', 'week_start', 'weekly_goal_days'],
  habits: ['version', 'weekly_target', 'target_value', 'sort_order'],
  habit_completions: ['version', 'value'],
  plans: ['version', 'priority'],
  gratitude_entries: ['version'],
  journal_entries: ['version', 'mood'],
  daily_checkins: ['version', 'morning_mood', 'evening_mood'],
  xp_events: ['version', 'xp'],
  achievements: ['version'],
  workout_routines: ['version'],
  workout_sessions: ['version', 'duration_min'],
};

export const BOOLEAN_FIELDS: Partial<Record<TableName, string[]>> = {
  items: ['archived', 'countUses', 'needsDetails'],
  shopping: ['checked'],
  chores: ['rotate', 'archived'],
  foods: ['drink', 'mine'],
  foodProfiles: ['aiEnabled', 'keepMealPhotos'],
  profiles: ['gamification_enabled'],
  plans: ['all_day'],
  workout_routines: ['active'],
  bills: ['active'],
  meals: ['needsReview'],
};

/** Fields stored as JSON text in the Sheet (objects / arrays in the app). */
export const JSON_FIELDS: Partial<Record<TableName, string[]>> = {
  items: ['receiptNames'],
  expenses: ['lines'],
  receipts: ['rows'],
  foods: ['aliases', 'ingredients'],
  meals: ['components'],
  foodProfiles: ['moneyPrefs'],
  profiles: ['reminders', 'prompts', 'onboarding'],
  habits: ['weekdays'],
  workout_routines: ['days'],
  workout_sessions: ['log'],
};

/** Default values for JSON fields that are missing (empty cell). */
export const JSON_DEFAULTS: Record<string, () => unknown> = {
  aliases: () => [],
  weekdays: () => [],
  reminders: () => ({}),
  prompts: () => ({}),
  onboarding: () => ({}),
  days: () => ({}),
  log: () => ({}),
};

/**
 * A change to the data. Applied locally right away and queued for the Sheet.
 * `oid` is set by the store when the change is queued: the Sheet remembers the ids it has applied,
 * so a change that is sent twice (the reply got lost on a weak signal) is applied only once.
 */
export type Op = (
  | { t: 'upsert'; table: TableName; row: { id: string } & Record<string, unknown> }
  | { t: 'delete'; table: TableName; id: string }
  | { t: 'inc'; table: TableName; id: string; field: string; delta: number }
) & { oid?: string };

/**
 * The field every new row of a table has. A change that only patches a few fields of a row that no
 * longer exists (it was deleted on another phone, or before a slow photo upload finished) must not
 * bring back a half-empty row, so such a patch is dropped. Tables not listed accept any first write.
 */
export const CREATE_FIELD: Partial<Record<TableName, string>> = {
  items: 'name',
  events: 'itemId',
  purchases: 'name',
  chores: 'name',
  choreLog: 'choreId',
  meals: 'foodName',
  receipts: 'date',
  inbox: 'fileId',
};

export function emptyTables(): Tables {
  return {
    members: [],
    locations: [],
    items: [],
    events: [],
    purchases: [],
    receipts: [],
    shopping: [],
    chores: [],
    choreLog: [],
    expenses: [],
    meals: [],
    weights: [],
    foods: [],
    budgets: [],
    foodProfiles: [],
    bills: [],
    incomes: [],
    inbox: [],
    profiles: [],
    habits: [],
    habit_completions: [],
    plans: [],
    gratitude_entries: [],
    journal_entries: [],
    daily_checkins: [],
    xp_events: [],
    achievements: [],
    workout_routines: [],
    workout_sessions: [],
  };
}

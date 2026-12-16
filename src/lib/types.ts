// Core data model. Each table maps 1:1 to a tab in the Google Sheet
// (see apps-script/Code.gs). All dates are ISO strings.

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
}

export type UsageMode = 'count' | 'duration';
export type Routine = 'am' | 'pm' | 'both';

export type EventType = 'used' | 'finished' | 'bought' | 'adjusted' | 'expired' | 'opened';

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
}

export interface Receipt {
  id: string;
  store?: string;
  date: string;
  total: number;
  itemCount: number;
  memberId?: string;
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
};

/** Fields that must be numbers / booleans after reading from the Sheet. */
export const NUMERIC_FIELDS: Partial<Record<TableName, string[]>> = {
  items: ['qty', 'lowThreshold', 'useStep', 'lifetimeDays', 'bufferDays', 'defaultPrice', 'paoMonths', 'usesPerUnit'],
  events: ['qty'],
  purchases: ['qty', 'unitPrice', 'total'],
  receipts: ['total', 'itemCount'],
  shopping: ['qty'],
  chores: ['frequencyDays'],
};

export const BOOLEAN_FIELDS: Partial<Record<TableName, string[]>> = {
  items: ['archived'],
  shopping: ['checked'],
  chores: ['rotate', 'archived'],
};

/** A change to the data. Applied locally right away and queued for the Sheet. */
export type Op =
  | { t: 'upsert'; table: TableName; row: { id: string } & Record<string, unknown> }
  | { t: 'delete'; table: TableName; id: string }
  | { t: 'inc'; table: TableName; id: string; field: string; delta: number };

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
  };
}

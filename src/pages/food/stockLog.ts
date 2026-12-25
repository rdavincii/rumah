// UI glue for eating from stock: the "Used" tap, a background barcode lookup, and
// removing a "Used" entry. Pure parts live in src/lib/food/stockMeals.ts.
import { appStore, commit } from '@/app/state';
import { commitWithUndo } from '@/components/toast';
import { tapAmount } from '@/lib/actions';
import { stockLabel, usedLabel } from '@/lib/format';
import { macrosForUnits, macrosLine } from '@/lib/itemNutrition';
import type { Item, ItemEvent, Op } from '@/lib/types';
import { lookupBarcode } from '@/lib/food/webFood';
import {
  barcodeDigits,
  barcodeFoodRow,
  consumeWithMealOps,
  deleteUseOps,
  eatLogPref,
  itemFood,
  stockMealNutritionOps,
} from '@/lib/food/stockMeals';
import type { Meal } from '@/lib/food/types';
import { TZ } from './useFood';
import { askConfirm } from '@/features/me/ui/Confirm';

/** "Used" tap (or a pull on the gauge, with its own `take`): takes stock and, when the item's "Log to Food" is on, logs a meal (one Undo for both). */
export function tapUsed(item: Item, memberId: string | undefined, take?: number): void {
  const amount = Math.min(take ?? tapAmount(item), item.qty);
  const tables = appStore.getState().tables;
  const logMeal = !!memberId && eatLogPref(item);
  const food = logMeal ? itemFood(item, tables.foods) : null;
  const { ops, meal } = consumeWithMealOps(item, { memberId }, { logMeal, memberId, food, tz: TZ, amount: take });
  const base = `Used ${usedLabel(item, amount)} of ${item.name}. ${stockLabel({ ...item, qty: item.qty - amount })} left.`;
  const own = macrosLine(macrosForUnits(item, amount));
  const logged = meal ? ` Logged to Food${meal.kcal !== undefined ? ` (${meal.kcal} kcal)` : ''}.` : own ? ` ${own}` : '';
  commitWithUndo(ops, base + logged);
  if (meal && meal.kcal === undefined && !food && barcodeDigits(item.barcode)) void fillFromBarcode(meal, item);
}

/** Fetch nutrition for a barcode once, save it as a shared food, then fill in the meal if it still exists. */
async function fillFromBarcode(meal: Meal, item: Item): Promise<void> {
  const code = barcodeDigits(item.barcode);
  try {
    const found = await lookupBarcode(code);
    if (!found) return;
    const st = appStore.getState().tables;
    const row = barcodeFoodRow(found, code, st.foods);
    const ops: Op[] = [{ t: 'upsert', table: 'foods', row: { ...row } }];
    // Undo may have removed the meal while we were waiting: don't bring it back.
    const still = st.meals.find((m) => m.id === meal.id);
    const ev = st.events.find((e) => e.id === meal.eventId);
    if (still && ev) ops.push(...stockMealNutritionOps(still, item, ev.qty, found));
    commit(ops);
  } catch {
    /* offline or not found: the meal stays "unknown" and can be edited in Food */
  }
}

/** Remove a "Used" entry from an item's history; asks whether to remove the meal it logged. */
export async function removeUse(event: ItemEvent): Promise<void> {
  const meals = appStore.getState().tables.meals.filter((m) => m.eventId === event.id);
  const alsoMeal = meals.length > 0 && (await askConfirm({ title: 'Remove the meal too?', message: 'This was also logged as a meal in Food. Either way the stock goes back.', confirmLabel: 'Remove meal', cancelLabel: 'Keep meal' }));
  commitWithUndo(deleteUseOps(event, meals, alsoMeal), alsoMeal ? 'Removed. Stock and meal updated.' : 'Removed. Stock put back.');
}

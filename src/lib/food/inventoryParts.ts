// Meal items picked from inventory (a slice of Gardenia, a tin of sardines). The item keeps a link
// to the stock row; saving the meal takes those portions from stock once, through the same
// "Used" ops as the inventory screen. Pure: callers commit the ops (with undo).
import { consumeItem, type Ctx } from '@/lib/actions';
import { macrosPerPortion } from '@/lib/itemNutrition';
import type { Item, ItemEvent, Op } from '@/lib/types';
import type { Draft } from './model';
import { isFoodItem, itemFood, stockNutrition } from './stockMeals';
import type { FoodRow, Meal, MealComponent } from './types';

/** Portions in one unit (14 slices in a loaf), or 1 when the item isn't split. */
export const portionsPerUnit = (item: Pick<Item, 'usesPerUnit'>) => (item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 1);

/** What one portion is called: "slice", else the unit ("tin"), else "serving". */
export function portionWord(item: Pick<Item, 'usesPerUnit' | 'portionName' | 'unit'>): string {
  if (portionsPerUnit(item) > 1) return item.portionName?.trim() || 'portion';
  return item.unit?.trim() || 'serving';
}

/** Food items you can eat from stock: not archived, in stock first, then by name. */
export function inventoryFoods(items: Item[], query = ''): Item[] {
  const q = query.trim().toLowerCase();
  return items
    .filter((i) => !i.archived && isFoodItem(i))
    .filter((i) => !q || `${i.name} ${i.brand ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0) || a.name.localeCompare(b.name));
}

/** Calories in one portion: the item's own nutrition, else a saved / built-in food with the same name or barcode. */
export function kcalPerPortion(item: Item, foods: FoodRow[] = []): number | null {
  const own = macrosPerPortion(item);
  if (own?.kcal !== undefined) return Math.round(own.kcal);
  const n = stockNutrition(item, 1 / portionsPerUnit(item), itemFood(item, foods));
  return n.kcal === undefined ? null : Math.round(n.kcal);
}

/** A meal item for `portions` of an inventory item, linked by itemId (stock not taken yet). */
export function itemComponent(item: Item, foods: FoodRow[] = [], portions = 1): MealComponent {
  const q = portions > 0 ? portions : 1;
  const n = stockNutrition(item, q / portionsPerUnit(item), itemFood(item, foods));
  return {
    name: item.name,
    kcal: n.kcal === undefined ? null : Math.round(n.kcal),
    proteinG: n.proteinG ?? null,
    carbsG: n.carbsG ?? null,
    fatG: n.fatG ?? null,
    qty: q,
    unit: portionWord(item),
    itemId: item.id,
  };
}

/** Linked to stock and not taken yet. */
export const needsStock = (c: MealComponent) => !!c.itemId && c.eventId === undefined;

/**
 * Stock ops for saving a meal's items. Linked items that haven't taken stock yet are "used" now
 * (and stamped with their event id, so editing the meal later never takes them twice). Items that
 * took stock before (`prev`) and are gone now put it back. Two items from the same stock row
 * take from what is left after the first.
 */
export function stockUseOps(
  parts: MealComponent[],
  prev: MealComponent[] | undefined,
  items: Item[],
  ctx: Ctx,
  /** Usage events, so a removed item puts back exactly what it took. */
  events: Pick<ItemEvent, 'id' | 'qty'>[] = [],
): { parts: MealComponent[]; ops: Op[]; used: number } {
  const ops: Op[] = [];
  const left = new Map<string, number>();
  let used = 0;
  const out = parts.map((c) => {
    if (!needsStock(c)) return c;
    const item = items.find((i) => i.id === c.itemId);
    if (!item) return c;
    const have = left.get(item.id) ?? item.qty;
    const units = (c.qty && c.qty > 0 ? c.qty : 1) / portionsPerUnit(item);
    const use = consumeItem({ ...item, qty: have }, ctx, units);
    const ev = use.find((o) => o.t === 'upsert' && o.table === 'events');
    if (!ev || ev.t !== 'upsert') return { ...c, eventId: '' };
    const row = ev.row as unknown as ItemEvent;
    left.set(item.id, have - row.qty);
    ops.push(...use);
    used++;
    return { ...c, eventId: row.id };
  });
  const still = new Set(out.map((c) => c.eventId).filter(Boolean));
  for (const c of prev ?? []) {
    if (!c.itemId || !c.eventId || still.has(c.eventId)) continue;
    ops.push({ t: 'delete', table: 'events', id: c.eventId });
    const item = items.find((i) => i.id === c.itemId);
    const ev = events.find((e) => e.id === c.eventId);
    const units = ev ? ev.qty : (c.qty && c.qty > 0 ? c.qty : 1) / (item ? portionsPerUnit(item) : 1);
    if (units > 0) ops.push({ t: 'inc', table: 'items', id: c.itemId, field: 'qty', delta: Math.round(units * 10000) / 10000 });
  }
  return { parts: out, ops, used };
}

type StockTables = { items: Item[]; events: ItemEvent[]; meals: Pick<Meal, 'id' | 'eventId' | 'components'>[] };

/** Is this usage entry also behind another logged meal? Then deleting one meal must not undo it. */
const sharedUse = (eventId: string, mealId: string, meals: StockTables['meals']) =>
  meals.some((m) => m.id !== mealId && (m.eventId === eventId || m.components?.some((c) => c.eventId === eventId)));

/**
 * Deleting a meal: put back the stock its foods took. A usage entry that is gone already (removed on
 * the item page, which gave the stock back) or that another meal also counts is left alone.
 */
export function mealStockBackOps(meal: Pick<Meal, 'id' | 'components'>, t: StockTables): Op[] {
  const took = (meal.components ?? []).filter(
    (c) => c.itemId && c.eventId && t.events.some((e) => e.id === c.eventId) && !sharedUse(c.eventId, meal.id, t.meals),
  );
  return took.length ? stockUseOps([], took, t.items, {}, t.events).ops : [];
}

/** The "Used" tap that logged this meal, when it took stock and no other meal counts it. */
export function mealUse(meal: Pick<Meal, 'id' | 'eventId'>, t: StockTables): { event: ItemEvent; item: Item } | null {
  const event = meal.eventId ? t.events.find((e) => e.id === meal.eventId) : undefined;
  const item = event && t.items.find((i) => i.id === event.itemId);
  if (!event || !item || event.type !== 'used' || !(event.qty > 0) || sharedUse(event.id, meal.id, t.meals)) return null;
  return { event, item };
}

/** stockUseOps for new drafts about to be saved (eaten meals only). */
export function draftsStockOps(drafts: Draft[], items: Item[], ctx: Ctx): { drafts: Draft[]; ops: Op[]; used: number } {
  const ops: Op[] = [];
  let used = 0;
  // Running stock so two drafts eating the same item take from what's left.
  let stock = items;
  const out = drafts.map((d) => {
    const comps = d.meal?.eaten ? d.meal.components : undefined;
    if (!d.meal || !comps?.some(needsStock)) return d;
    const r = stockUseOps(comps, undefined, stock, ctx);
    ops.push(...r.ops);
    used += r.used;
    stock = stock.map((i) => {
      const delta = r.ops.reduce((s, o) => (o.t === 'inc' && o.table === 'items' && o.id === i.id ? s + o.delta : s), 0);
      return delta ? { ...i, qty: i.qty + delta } : i;
    });
    return { ...d, meal: { ...d.meal, components: r.parts } };
  });
  return { drafts: out, ops, used };
}

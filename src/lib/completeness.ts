import { isFoodItem } from './food/stockMeals';
import type { Item, ItemEvent } from './types';

/** Details an item can be missing, in the order they appear in the item form. */
export type DetailField = 'photo' | 'category' | 'location' | 'usage' | 'nutrition' | 'price';

const ORDER: DetailField[] = ['category', 'location', 'usage', 'nutrition', 'price', 'photo'];

/** A missing photo is listed on the item page but doesn't put an item under "Needs details" on its own. */
const MINOR = new Set<DetailField>(['photo']);

export const DETAIL_LABEL: Record<DetailField, string> = {
  photo: 'photo',
  category: 'category',
  location: 'location',
  usage: 'usage',
  nutrition: 'nutrition',
  price: 'price',
};

/** Items whose usage is known from what has happened to them (used, finished, opened, counted). */
export function itemsWithUsage(events: readonly ItemEvent[]): Set<string> {
  const s = new Set<string>();
  for (const e of events) if (e.type === 'used' || e.type === 'finished' || e.type === 'opened' || e.type === 'counted') s.add(e.itemId);
  return s;
}

const pos = (n: number | undefined) => typeof n === 'number' && n > 0;

/** Usage is set when there's an estimate, a routine, portions, uses per pack, or real history. */
export function usageKnown(item: Item, hasHistory = false): boolean {
  return hasHistory || pos(item.lifetimeDays) || !!item.routine || pos(item.usesPerUnit) || pos(item.usesPerPack);
}

/** What the item is missing, most useful first. */
export function missingDetails(item: Item, opts: { hasHistory?: boolean } = {}): DetailField[] {
  const miss = new Set<DetailField>();
  if (!item.category || item.category === 'other') miss.add('category');
  if (!item.locationId) miss.add('location');
  if (!usageKnown(item, opts.hasHistory)) miss.add('usage');
  if (isFoodItem(item) && !pos(item.unitKcal)) miss.add('nutrition');
  if (!pos(item.defaultPrice)) miss.add('price');
  if (!item.imageUrl) miss.add('photo');
  return ORDER.filter((f) => miss.has(f));
}

/** "Needs details": flagged when added from a receipt, or missing something other than a photo. */
export function needsDetails(item: Item, missing: DetailField[] = missingDetails(item)): boolean {
  if (item.archived) return false;
  return !!item.needsDetails || missing.some((f) => !MINOR.has(f));
}

/** "Missing: nutrition, usage" (empty when nothing is missing). */
export function missingLabel(missing: DetailField[]): string {
  return missing.length ? `Missing: ${missing.map((f) => DETAIL_LABEL[f]).join(', ')}` : '';
}

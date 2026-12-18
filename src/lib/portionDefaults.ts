import { singular } from './format';

/**
 * The portion people usually count a unit in: 1 bottle → pumps, 1 loaf → slices.
 * Keys and values are singular; display code pluralises with `portionWord`.
 */
const PORTION_BY_UNIT: Record<string, string> = {
  bottle: 'pump',
  'pump bottle': 'pump',
  dispenser: 'pump',
  loaf: 'slice',
  bread: 'slice',
  cake: 'slice',
  pizza: 'slice',
  block: 'slice',
  tube: 'squeeze',
  jar: 'scoop',
  tub: 'scoop',
  pot: 'scoop',
  tin: 'serving',
  can: 'serving',
  pouch: 'serving',
  pack: 'piece',
  packet: 'piece',
  box: 'piece',
  bag: 'piece',
  bundle: 'piece',
  stick: 'use',
  bar: 'use',
  sachet: 'use',
  refill: 'use',
  carton: 'glass',
  roll: 'sheet',
  'tablet strip': 'tablet',
  strip: 'tablet',
  blister: 'tablet',
  tray: 'egg',
  dozen: 'egg',
};

/** Suggested portion name for a unit ("bottles" → "pump"), or '' when there's no sensible one (kg, pcs). */
export function defaultPortion(unit: string | undefined): string {
  const u = (unit ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!u) return '';
  return PORTION_BY_UNIT[u] ?? PORTION_BY_UNIT[singular(u)] ?? '';
}

/** A saved portion name still counts as automatic when it's empty or equals the unit's default. */
export function isAutoPortion(portionName: string | undefined, unit: string | undefined): boolean {
  const p = singular(portionName ?? '').toLowerCase();
  return !p || p === defaultPortion(unit);
}

/** Portion name after the unit changes: follows the new unit unless the user picked one by hand. */
export function portionForUnit(unit: string, current: string, touched: boolean): string {
  return touched ? current : defaultPortion(unit);
}

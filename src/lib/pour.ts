// Pulling an item's level down to use some of it. Pure maths, so the gesture can be tested without a screen.
import { tapAmount } from './actions';
import { openPackPercent, type Forecast } from './predict';
import type { Item } from './types';

export interface Pour {
  /** amount: takes stock. uses: counts uses of the open pack. finish: the one in use ran out. */
  kind: 'amount' | 'uses' | 'finish';
  /** How many steps empty the gauge. */
  max: number;
  /** Stock units one step takes (amount only). */
  step: number;
  /** How full the gauge looks now, 0..1. */
  fill: number;
}

/** How full the gauge is drawn, 0..1: what is left of the open pack, or how well stocked it is. */
export const jarFill = (item: Item, f: Forecast) => (item.qty <= 0 ? 0 : openPackPercent(item, f) / 100);

/** What pulling the level down means for this item. Null when there is nothing left to use. */
export function pourFor(item: Item, f: Forecast): Pour | null {
  if (item.qty <= 0) return null;
  const fill = Math.max(0.06, jarFill(item, f));
  if (item.countUses) {
    const left = Math.round(f.uses?.usesLeft ?? 0);
    return { kind: 'uses', max: Math.max(1, Math.min(12, left || 6)), step: 0, fill };
  }
  if (f.mode === 'duration') return { kind: 'finish', max: 1, step: 0, fill };
  const step = tapAmount(item);
  const portions = (item.usesPerUnit ?? 0) > 1;
  // With portions the gauge is the open pack: what is left of it, or a whole one when none is started.
  const open = item.qty % 1 > 1e-6 && item.qty % 1 < 1 - 1e-6 ? item.qty % 1 : 1;
  const inJar = portions ? Math.min(item.qty, open) : item.qty;
  return { kind: 'amount', max: Math.max(1, Math.ceil(inJar / step - 1e-6)), step, fill };
}

/** Steps for a pull of `dy` pixels when `travel` pixels is the height of what is lit. */
export function pourSteps(dy: number, travel: number, max: number): number {
  const px = Math.max(12, Math.min(56, travel / max));
  return Math.max(0, Math.min(max, Math.round(dy / px)));
}

/** The level while pulling: follows the finger between steps, never above the start or below empty. */
export function pourLevel(p: Pour, dy: number, travel: number): number {
  const px = Math.max(12, Math.min(56, travel / p.max));
  return Math.max(0, Math.min(p.fill, p.fill * (1 - dy / (px * p.max))));
}

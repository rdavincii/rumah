// Display units chosen on this device (Settings → Units): the nutrition entry basis, metric or imperial,
// and kcal or kJ. Values are always stored metric (g, ml, kg, kcal); these helpers only change what's
// shown and convert what's typed. Pure apart from the small localStorage-backed store at the bottom.
// Tests: tests/units.test.ts.
import { useSyncExternalStore } from 'react';
import { isNutritionBasis, type NutritionBasis } from './itemNutrition';

export type UnitSystem = 'metric' | 'imperial';
export type EnergyUnit = 'kcal' | 'kj';

export interface UnitPrefs {
  /** How item nutrition is entered by default. */
  basis: NutritionBasis;
  system: UnitSystem;
  energy: EnergyUnit;
}

export const DEFAULT_UNIT_PREFS: UnitPrefs = { basis: 'unit', system: 'metric', energy: 'kcal' };

export const KJ_PER_KCAL = 4.184;
export const G_PER_OZ = 28.349523125;
/** US fluid ounce. */
export const ML_PER_FLOZ = 29.5735295625;
export const KG_PER_LB = 0.45359237;

const round = (n: number, dp: number) => {
  const k = 10 ** dp;
  return Math.round(n * k) / k;
};
/** "1,234.5" style without trailing zeros. */
const fmt = (n: number, dp: number) => round(n, dp).toLocaleString('en-MY', { maximumFractionDigits: dp });

/* ── Energy ─────────────────────────────────────────────────────────────────────────── */

export const energyLabel = (e: EnergyUnit) => (e === 'kj' ? 'kJ' : 'kcal');

/** kcal → the shown energy unit (kJ rounded to whole numbers, kcal to 0.1). */
export function kcalTo(kcal: number, e: EnergyUnit): number {
  return e === 'kj' ? Math.round(kcal * KJ_PER_KCAL) : round(kcal, 1);
}

/** A typed energy value back to kcal (unrounded). */
export function toKcal(v: number, e: EnergyUnit): number {
  return e === 'kj' ? v / KJ_PER_KCAL : v;
}

/** "99.5 kcal" or "416 kJ". */
export function formatEnergy(kcal: number, e: EnergyUnit): string {
  return `${fmt(kcalTo(kcal, e), e === 'kj' ? 0 : 1)} ${energyLabel(e)}`;
}

/* ── Weight and volume ──────────────────────────────────────────────────────────────── */

const LIQUID_UNITS = /^(ml|l|ltr|litre|liter|litres|liters|bottle|bottles|botol|carton|cartons|kotak air|can|cans|tin|tins|jug|gallon|fl ?oz)$/i;
const LIQUID_WORDS = /\b(milk|susu|juice|jus|water|air|oil|minyak|sauce|sos|kicap|soy|syrup|sirap|drink|minuman|vinegar|cuka|cream|yogurt drink|coffee|kopi|tea|teh|cordial)\b/i;

/** Sold by volume (ml) rather than weight: by its unit, or by a liquid word in the name. */
export function isLiquid(unit?: string, name?: string): boolean {
  const u = (unit ?? '').trim();
  if (/^(ml|l|ltr|litre|liter)$/i.test(u)) return true;
  if (/^(g|kg|gm|gram|grams)$/i.test(u)) return false;
  return LIQUID_WORDS.test(name ?? '') || (LIQUID_UNITS.test(u) && !/^(can|cans|tin|tins)$/i.test(u));
}

/** Unit word for a pack or serving size: g / ml, or oz / fl oz in imperial. */
export function sizeUnit(system: UnitSystem, liquid: boolean): string {
  if (system === 'imperial') return liquid ? 'fl oz' : 'oz';
  return liquid ? 'ml' : 'g';
}

/** Grams (or ml) → the number shown in `sizeUnit` (imperial to 0.1). */
export function gramsTo(g: number, system: UnitSystem, liquid: boolean): number {
  if (system === 'metric') return round(g, 1);
  return round(g / (liquid ? ML_PER_FLOZ : G_PER_OZ), 1);
}

/** A typed size in `sizeUnit` back to grams (or ml), unrounded. */
export function toGrams(v: number, system: UnitSystem, liquid: boolean): number {
  if (system === 'metric') return v;
  return v * (liquid ? ML_PER_FLOZ : G_PER_OZ);
}

/** "600 g", "1.5 kg", "1 L", "21.2 oz", "2.2 lb", "33.8 fl oz". */
export function formatMass(g: number, system: UnitSystem): string {
  if (system === 'imperial') {
    const oz = g / G_PER_OZ;
    return oz >= 16 ? `${fmt(g / 1000 / KG_PER_LB, 1)} lb` : `${fmt(oz, 1)} oz`;
  }
  return g >= 1000 ? `${fmt(g / 1000, 2)} kg` : `${fmt(g, 1)} g`;
}

export function formatVolume(ml: number, system: UnitSystem): string {
  if (system === 'imperial') return `${fmt(ml / ML_PER_FLOZ, 1)} fl oz`;
  return ml >= 1000 ? `${fmt(ml / 1000, 2)} L` : `${fmt(ml, 1)} ml`;
}

export function formatSize(g: number, system: UnitSystem, liquid: boolean): string {
  return liquid ? formatVolume(g, system) : formatMass(g, system);
}

/* ── Body weight (Food) ─────────────────────────────────────────────────────────────── */

export const bodyWeightLabel = (s: UnitSystem) => (s === 'imperial' ? 'lb' : 'kg');

/** kg → shown body weight (kg or lb, 0.1). */
export function kgTo(kg: number, s: UnitSystem): number {
  return round(s === 'imperial' ? kg / KG_PER_LB : kg, 1);
}

/** Typed body weight back to kg (unrounded). */
export function toKg(v: number, s: UnitSystem): number {
  return s === 'imperial' ? v * KG_PER_LB : v;
}

/** "70.5 kg" or "155.4 lb". */
export function formatBodyWeight(kg: number, s: UnitSystem): string {
  return `${fmt(kgTo(kg, s), 1)} ${bodyWeightLabel(s)}`;
}

/* ── Nutrition basis wording ────────────────────────────────────────────────────────── */

/** Short segment label: "Serving", "Whole loaf", "100 g" / "100 ml". */
export function basisShort(b: NutritionBasis, unitWord: string, liquid: boolean): string {
  if (b === 'serving') return 'Serving';
  if (b === '100g') return liquid ? '100 ml' : '100 g';
  return `Whole ${unitWord}`;
}

/** "Per serving", "Per whole loaf", "Per 100 g". */
export function basisLabel(b: NutritionBasis, unitWord: string, liquid: boolean): string {
  const s = basisShort(b, unitWord, liquid);
  return `Per ${b === 'unit' ? s.toLowerCase() : b === 'serving' ? 'serving' : s}`;
}

/* ── Store (per device) ─────────────────────────────────────────────────────────────── */

const KEY = 'rumah.units.v1';

/** Stored JSON → prefs, ignoring anything unknown. */
export function parseUnitPrefs(raw: string | null | undefined): UnitPrefs {
  try {
    const o = raw ? (JSON.parse(raw) as Partial<Record<keyof UnitPrefs, unknown>>) : {};
    return {
      basis: isNutritionBasis(o.basis) ? o.basis : DEFAULT_UNIT_PREFS.basis,
      system: o.system === 'imperial' ? 'imperial' : 'metric',
      energy: o.energy === 'kj' ? 'kj' : 'kcal',
    };
  } catch {
    return { ...DEFAULT_UNIT_PREFS };
  }
}

let cache: UnitPrefs | null = null;
const listeners = new Set<() => void>();

export function getUnitPrefs(): UnitPrefs {
  if (cache) return cache;
  let raw: string | null = null;
  try {
    raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  } catch {
    /* blocked */
  }
  return (cache = parseUnitPrefs(raw));
}

export function setUnitPrefs(patch: Partial<UnitPrefs>): void {
  cache = { ...getUnitPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage full or blocked: keep for this session */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cache = null;
    l();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}

/** Current unit prefs for this device, re-rendering when they change. */
export function useUnitPrefs(): [UnitPrefs, (patch: Partial<UnitPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, getUnitPrefs, () => DEFAULT_UNIT_PREFS);
  return [prefs, setUnitPrefs];
}

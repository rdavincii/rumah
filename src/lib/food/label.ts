// The nutrition table printed on a pack, read from a photo. For products no database knows (most local ones).
import { api, type RemoteConfig } from '@/lib/api';
import type { FoodRef } from './model';

interface Row {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' },
    brand: { type: 'STRING' },
    servingText: { type: 'STRING' },
    servingGrams: { type: 'NUMBER' },
    servingKcal: { type: 'NUMBER' },
    servingProteinG: { type: 'NUMBER' },
    servingCarbsG: { type: 'NUMBER' },
    servingFatG: { type: 'NUMBER' },
    kcalPer100: { type: 'NUMBER' },
    proteinPer100: { type: 'NUMBER' },
    carbsPer100: { type: 'NUMBER' },
    fatPer100: { type: 'NUMBER' },
  },
};

const PROMPT =
  'This is a photo of a food or drink pack, usually its nutrition information panel (in English or Malay: Tenaga = energy, Protein, Karbohidrat = carbohydrate, Jumlah lemak = total fat, Saiz hidangan = serving size). ' +
  'Copy the numbers exactly as printed. Never estimate: leave out anything that is not printed or cannot be read. ' +
  'servingKcal, servingProteinG, servingCarbsG, servingFatG = the "per serving" column; kcalPer100 and the others = the "per 100 g" or "per 100 ml" column. Energy in kcal, not kJ. ' +
  'servingGrams = grams or ml in one serving; servingText = the serving as printed, e.g. "1 packet" or "3 biscuits". name and brand only if they can be read in the photo, without the pack size.';

const n1 = (v: number) => Math.round(v * 10) / 10;

/** What was read, as a food. Null when the calories are missing or the numbers cannot belong together. */
export function parseLabel(input: unknown, barcode: string): FoodRef | null {
  const o = (input ?? {}) as Record<string, unknown>;
  if (typeof o !== 'object') return null;
  const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const row = (k: string, p: string, c: string, f: string): Row => ({ kcal: num(o[k], 2500), proteinG: num(o[p], 300), carbsG: num(o[c], 500), fatG: num(o[f], 300) });
  // The macros have to roughly make the calories, or a digit was misread (kJ taken for kcal, a lost decimal point).
  const fits = (r: Row) => {
    if (r.kcal == null) return false;
    if (r.proteinG == null || r.carbsG == null || r.fatG == null) return true;
    const sum = 4 * r.proteinG + 4 * r.carbsG + 9 * r.fatG;
    return Math.abs(sum - r.kcal) <= Math.max(25, r.kcal * 0.35);
  };
  const g = num(o.servingGrams, 2000) || null;
  const serving = row('servingKcal', 'servingProteinG', 'servingCarbsG', 'servingFatG');
  const hundred = row('kcalPer100', 'proteinPer100', 'carbsPer100', 'fatPer100');
  let use: Row;
  let label: string;
  let grams: number | undefined;
  const text = typeof o.servingText === 'string' ? o.servingText.trim().slice(0, 40) : '';
  if (fits(serving)) {
    use = serving;
    label = [text || '1 serving', g && !/\d\s*(g|ml)\b/i.test(text) ? `(${n1(g)} g)` : ''].filter(Boolean).join(' ');
    grams = g ?? undefined;
  } else if (fits(hundred)) {
    const k = g ? g / 100 : 1;
    const x = (v: number | null) => (v == null ? null : v * k);
    use = { kcal: x(hundred.kcal), proteinG: x(hundred.proteinG), carbsG: x(hundred.carbsG), fatG: x(hundred.fatG) };
    label = g ? [text || '1 serving', `(${n1(g)} g)`].join(' ') : '100 g';
    grams = g ?? 100;
  } else return null;
  const kcal = Math.round(use.kcal!);
  const brand = typeof o.brand === 'string' ? o.brand.trim().slice(0, 40) : '';
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, 80) : '';
  return {
    key: `pack-${barcode}`,
    name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? [name || 'Food', `(${brand})`].join(' ') : name || 'Food from a pack',
    aliases: [],
    serving: label,
    kcal,
    proteinG: n1(use.proteinG ?? 0),
    carbsG: n1(use.carbsG ?? 0),
    fatG: n1(use.fatG ?? 0),
    kcalLow: kcal,
    kcalHigh: kcal,
    servingG: grams,
    note: 'Read from the pack. Check it against the label.',
    source: 'web',
  };
}

export async function readLabel(cfg: RemoteConfig, img: { data: string; mime: string }, barcode: string): Promise<FoodRef | null> {
  return parseLabel(await api.ai<unknown>(cfg, { prompt: PROMPT, schema: SCHEMA, image: img.data, mimeType: img.mime, level: 'minimal' }), barcode);
}

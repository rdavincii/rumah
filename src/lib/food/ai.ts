// AI helpers for food (replaces Daywell's browser-side Gemini calls). Requests go
// through the household Sheet's Apps Script proxy, so no API key ever reaches the
// browser. The parse functions are pure so they can be tested offline.
import { api, type RemoteConfig } from '@/lib/api';
import type { FoodRef } from './model';

export interface DetectedFood {
  name: string;
  servings: number;
}

/** Accepts a JSON string (optionally fenced) or an already-parsed value. */
function toData(input: unknown): unknown {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input.replace(/^\s*```(?:json)?|```\s*$/g, '').trim());
  } catch {
    return undefined;
  }
}

/** Model reply -> clean list. Tolerates code fences and junk; never throws. */
export function parseDetected(input: unknown): DetectedFood[] {
  const data = toData(input);
  const list = Array.isArray(data) ? data : (data as { foods?: unknown } | undefined)?.foods;
  if (!Array.isArray(list)) return [];
  const out: DetectedFood[] = [];
  for (const x of list as { name?: unknown; servings?: unknown }[]) {
    const name = typeof x?.name === 'string' ? x.name.trim().slice(0, 80) : '';
    if (!name || out.some((o) => o.name.toLowerCase() === name.toLowerCase())) continue;
    const s = Number(x.servings);
    out.push({ name, servings: Number.isFinite(s) && s > 0 ? Math.min(10, Math.max(0.25, s)) : 1 });
    if (out.length === 8) break;
  }
  return out;
}

/** Model reply -> food, or null if numbers are missing or the macros do not add up to the calories. */
export function parseEstimate(input: unknown, query: string): FoodRef | null {
  const o = toData(input) as Record<string, unknown> | undefined;
  if (!o || typeof o !== 'object') return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  const kcal = n(o.kcal), p = n(o.proteinG), c = n(o.carbsG), f = n(o.fatG), g = n(o.servingGrams);
  if (kcal === null || p === null || c === null || f === null || kcal <= 0 || kcal > 3000) return null;
  const fromMacros = 4 * p + 4 * c + 9 * f;
  if (fromMacros < kcal * 0.6 || fromMacros > kcal * 1.5) return null;
  const k = Math.round(kcal);
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 80) : query;
  return {
    key: 'ai-' + query.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40),
    name,
    aliases: [],
    serving: typeof o.serving === 'string' && o.serving.trim() ? o.serving.trim().slice(0, 80) : '1 serving',
    kcal: k,
    proteinG: Math.round(p * 10) / 10,
    carbsG: Math.round(c * 10) / 10,
    fatG: Math.round(f * 10) / 10,
    kcalLow: Math.round(k * 0.75),
    kcalHigh: Math.round(k * 1.25),
    servingG: g && g > 0 && g < 3000 ? Math.round(g) : undefined,
    note: 'AI estimate of a typical serving (no database had it). Check the numbers and edit if you know better.',
    source: 'ai',
  };
}

const DETECT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    foods: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { name: { type: 'STRING' }, servings: { type: 'NUMBER' } },
        required: ['name'],
      },
    },
  },
  required: ['foods'],
};

/** Lists the foods in a meal photo (base64 without the data: prefix). */
export async function detectFoods(cfg: RemoteConfig, base64: string, mimeType = 'image/jpeg'): Promise<DetectedFood[]> {
  const res = await api.ai<unknown>(cfg, {
    prompt:
      'List each distinct food or drink in this photo. name = plain dish name, Malaysian names like "nasi lemak" if that is what it is, no brand unless clearly visible; servings = estimated number of normal servings, plates or pieces, 1 if unsure. Return an empty list if there is no food.',
    schema: DETECT_SCHEMA,
    image: base64,
    mimeType,
    level: 'low',
  });
  return parseDetected(res);
}

/** One AI look at a photo: a meal (with what's in it), a receipt, or neither. */
export interface PhotoScan {
  kind: 'meal' | 'receipt' | 'none';
  mealName: string;
  items: { name: string; servings: number; kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }[];
  /** Price in sen if one is visible (menu board, price tag, bill), else null. */
  priceSen: number | null;
  merchant?: string;
}

/** Model reply -> PhotoScan. Tolerates junk; never throws. */
export function parsePhotoScan(input: unknown): PhotoScan {
  const o = (toData(input) ?? {}) as Record<string, unknown>;
  const kind = o.kind === 'receipt' ? 'receipt' : o.kind === 'meal' ? 'meal' : 'none';
  const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const items: PhotoScan['items'] = [];
  if (Array.isArray(o.items)) {
    for (const x of o.items as Record<string, unknown>[]) {
      const name = typeof x?.name === 'string' ? x.name.trim().slice(0, 80) : '';
      if (!name || items.some((i) => i.name.toLowerCase() === name.toLowerCase())) continue;
      const s = Number(x.servings);
      const kcal = num(x.kcal, 3000);
      items.push({
        name,
        servings: Number.isFinite(s) && s > 0 ? Math.min(10, Math.max(0.25, s)) : 1,
        kcal: kcal == null ? null : Math.round(kcal),
        proteinG: r1(num(x.proteinG, 300)),
        carbsG: r1(num(x.carbsG, 500)),
        fatG: r1(num(x.fatG, 300)),
      });
      if (items.length === 10) break;
    }
  }
  const price = num(o.priceRM, 100000);
  const mealName = typeof o.mealName === 'string' && o.mealName.trim() ? o.mealName.trim().slice(0, 80) : '';
  const merchant = typeof o.merchant === 'string' && o.merchant.trim() ? o.merchant.trim().slice(0, 60) : undefined;
  return {
    kind: kind === 'meal' && !items.length ? 'none' : kind,
    mealName: mealName || items.map((i) => i.name).join(', ').slice(0, 80),
    items,
    priceSen: price ? Math.round(price * 100) : null,
    merchant,
  };
}

const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

const SCAN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: ['meal', 'receipt', 'none'] },
    mealName: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          servings: { type: 'NUMBER' },
          kcal: { type: 'NUMBER' },
          proteinG: { type: 'NUMBER' },
          carbsG: { type: 'NUMBER' },
          fatG: { type: 'NUMBER' },
        },
        required: ['name', 'kcal'],
      },
    },
    priceRM: { type: 'NUMBER' },
    merchant: { type: 'STRING' },
  },
  required: ['kind'],
};

/** Reads a photo in one call: is it a meal or a receipt, and for a meal, what's in it with nutrition. */
export async function scanFoodPhoto(cfg: RemoteConfig, base64: string, mimeType = 'image/jpeg'): Promise<PhotoScan> {
  const res = await api.ai<unknown>(cfg, {
    prompt:
      'Look at this photo. kind = "receipt" if it is a printed shop receipt or bill listing several items, "meal" if it shows food or drink to be eaten, otherwise "none". ' +
      'For a meal, treat everything in the photo as ONE meal. mealName = one short name for the whole meal as a Malaysian would say it (e.g. "Nasi lemak ayam goreng with teh tarik", "Roti canai x2 with dhal"). ' +
      'items = each distinct food or drink as its own line (e.g. "Nasi lemak rice with sambal", "Fried chicken drumstick", "Hard-boiled egg", "Teh tarik"); servings = how many of that item (pieces, plates, glasses; fractions are fine); ' +
      'kcal, proteinG, carbsG and fatG = totals for the WHOLE amount shown, not per 100 g. ' +
      'Know Malaysian, mamak and hawker food: nasi lemak, nasi kandar, nasi campur / economy rice (estimate each dish on the plate), nasi goreng, roti canai, roti telur, thosai, murtabak, mee goreng mamak, maggi goreng, char kuey teow, laksa, mee rebus, satay, ' +
      'kuih (karipap, kuih lapis, onde-onde, seri muka, pisang goreng), teh tarik, kopi O, Milo ais, sirap bandung. ' +
      'Judge portions from the plate (a standard plate is about 25 cm), bowl, cutlery and hands; a plate of rice is usually 200 to 300 g cooked. Count frying oil, santan (coconut milk), sambal and gravy; ' +
      'assume teh tarik, kopi and Milo are sweetened with condensed milk or sugar unless they look plain. Keep kcal consistent with the macros (4 kcal per g of protein and carbs, 9 per g of fat). ' +
      'If unsure about an item, give your best realistic estimate rather than leaving it out. ' +
      'priceRM only if a price is clearly visible in the photo (menu, tag, bill), else omit; merchant only if a shop name is visible. For a receipt or none, items can be empty.',
    schema: SCAN_SCHEMA,
    image: base64,
    mimeType,
    level: 'low',
  });
  return parsePhotoScan(res);
}

const ESTIMATE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' },
    serving: { type: 'STRING' },
    servingGrams: { type: 'NUMBER' },
    kcal: { type: 'NUMBER' },
    proteinG: { type: 'NUMBER' },
    carbsG: { type: 'NUMBER' },
    fatG: { type: 'NUMBER' },
  },
  required: ['kcal', 'proteinG', 'carbsG', 'fatG'],
};

/** Last resort when no database has the food: ask for a typical serving. null = no sane answer. */
export async function estimateFood(cfg: RemoteConfig, query: string): Promise<FoodRef | null> {
  const res = await api.ai<unknown>(cfg, {
    prompt: `Estimate the nutrition of one typical serving of this food as eaten in Malaysia: "${query.slice(0, 80)}". Use realistic values for a standard serving. serving = short description like "1 plate" or "1 piece"; servingGrams = grams in that serving.`,
    schema: ESTIMATE_SCHEMA,
    level: 'minimal',
  });
  return parseEstimate(res, query);
}

/** An estimator for searchWebFoods, or undefined when AI is not available. */
export function aiEstimator(cfg: RemoteConfig | null): ((q: string) => Promise<FoodRef | null>) | undefined {
  return cfg ? (q) => estimateFood(cfg, q) : undefined;
}

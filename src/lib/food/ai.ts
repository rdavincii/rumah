// AI helpers for food (replaces Daywell's browser-side Gemini calls). Requests go
// through the household Sheet's Apps Script proxy, so no API key ever reaches the
// browser. The parse functions are pure so they can be tested offline.
import { api, type RemoteConfig } from '@/lib/api';
import type { Spot } from '@/lib/dotPhoto';
import type { FoodRef, MealComponent } from './model';
import type { ScanHints } from './scanMemory';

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

export interface ScannedFood {
  name: string;
  servings: number;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** What `servings` counts: "piece", "glass" (unset = servings). */
  unit?: string;
  /** Weight of all of it, in grams or ml. */
  grams?: number;
  /** Where it is in the photo. */
  spot?: Spot;
  unsure?: boolean;
  /** Other foods it could be, each with its own numbers for the same amount. */
  alts?: MealComponent[];
}

/** One AI look at a photo: a meal (with what's in it), a receipt, or neither. */
export interface PhotoScan {
  kind: 'meal' | 'receipt' | 'none';
  mealName: string;
  items: ScannedFood[];
  /** Price in sen if one is visible (menu board, price tag, bill), else null. */
  priceSen: number | null;
  merchant?: string;
  /** Only one loose food came back: the rest of the answer was cut off. */
  cut?: boolean;
  /** Nothing to eat in it: what the reader saw instead, in a few words. */
  seen?: string;
}

/** [top, left, bottom, right] in thousandths of the photo -> a spot. Null for anything that cannot be a real place. */
export function parseSpot(v: unknown): Spot | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const n = v.map(Number);
  if (n.some((x) => !Number.isFinite(x) || x < 0 || x > 1000)) return null;
  const [top, left, bottom, right] = n as [number, number, number, number];
  const w = (right - left) / 1000;
  const h = (bottom - top) / 1000;
  return w < 0.015 || h < 0.015 ? null : { x: left / 1000, y: top / 1000, w, h };
}

const UNITS = ['piece', 'plate', 'bowl', 'glass', 'cup', 'slice', 'stick'];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** What a weak reader leaves in when it copies the example instead of looking. */
const FILLER = /^(text|string|name|food|item|none|nothing|n\/?a|null|unknown|no food)$/i;
const LISTS = ['items', 'foods', 'dishes', 'components'];

/** The answer itself, however it was wrapped: a list, one level too deep, or a single food that is left of a cut-off answer. */
function scanAnswer(input: unknown, depth = 0): Record<string, unknown> & { cut?: boolean } {
  const v = toData(input);
  if (Array.isArray(v)) return v.length === 1 && isObject(v[0]) && ('kind' in v[0] || LISTS.some((k) => k in (v[0] as object))) ? v[0] : { items: v };
  if (!isObject(v)) return {};
  if ('kind' in v || LISTS.some((k) => k in v)) return v;
  if (typeof v.name === 'string') return { items: [v], cut: true };
  const inside = Object.values(v);
  return depth < 2 && inside.length === 1 && typeof inside[0] === 'object' ? scanAnswer(inside[0], depth + 1) : v;
}

/** Model reply -> PhotoScan. Tolerates junk; never throws. */
export function parsePhotoScan(input: unknown): PhotoScan {
  const o = scanAnswer(input);
  const label = String(o.kind ?? '').trim().toLowerCase();
  const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const macros = (x: Record<string, unknown>) => {
    const kcal = num(x.kcal, 3000);
    return { kcal: kcal == null ? null : Math.round(kcal), proteinG: r1(num(x.proteinG, 300)), carbsG: r1(num(x.carbsG, 500)), fatG: r1(num(x.fatG, 300)) };
  };
  const items: ScannedFood[] = [];
  const list = LISTS.map((k) => o[k]).find(Array.isArray) as unknown[] | undefined;
  if (list) {
    for (const raw of list) {
      const x: Record<string, unknown> = isObject(raw) ? raw : { name: raw };
      const name = typeof x.name === 'string' ? x.name.trim().slice(0, 80) : '';
      if (!name || FILLER.test(name) || items.some((i) => i.name.toLowerCase() === name.toLowerCase())) continue;
      const s = Number(x.servings);
      const unit = typeof x.unit === 'string' ? x.unit.trim().toLowerCase().replace(/(?<=[a-z]{3})s$/, '') : '';
      const count = UNITS.includes(unit);
      const grams = num(x.grams, 3000);
      const spot = parseSpot(x.box);
      const alts = (Array.isArray(x.alts) ? (x.alts as Record<string, unknown>[]) : [])
        .map((a) => ({ name: typeof a?.name === 'string' ? a.name.trim().slice(0, 80) : '', ...macros(a ?? {}) }))
        .filter((a, i, all) => a.name && a.kcal != null && a.name.toLowerCase() !== name.toLowerCase() && all.findIndex((b) => b.name.toLowerCase() === a.name.toLowerCase()) === i)
        .slice(0, 2);
      items.push({
        name,
        servings: Number.isFinite(s) && s > 0 ? Math.min(count ? 40 : 10, Math.max(0.25, s)) : 1,
        ...macros(x),
        ...(count ? { unit } : {}),
        ...(grams ? { grams: Math.round(grams) } : {}),
        ...(spot ? { spot } : {}),
        ...(x.unsure === true || alts.length ? { unsure: true } : {}),
        ...(alts.length ? { alts } : {}),
      });
      if (items.length === 10) break;
    }
  }
  // The same box for every food: the reader did not really know where they are.
  const boxes = items.map((i) => JSON.stringify(i.spot)).filter(Boolean);
  if (boxes.length > 1 && new Set(boxes).size === 1) for (const i of items) delete i.spot;
  const price = num(o.priceRM, 100000);
  const named = typeof o.mealName === 'string' ? o.mealName.trim().slice(0, 80) : '';
  const mealName = FILLER.test(named) ? '' : named;
  // The foods decide, not the label: weaker readers write "Meal", "food" or nothing at all there.
  const receipt = /receipt|\bbill\b|invoice|resit/.test(label);
  const none = /^(none|other|no\b.*|nothing|unknown)?$/.test(label);
  if (!receipt && !none && !items.length && mealName) items.push({ name: mealName, servings: 1, kcal: null, proteinG: null, carbsG: null, fatG: null });
  const merchant = typeof o.merchant === 'string' && o.merchant.trim() ? o.merchant.trim().slice(0, 60) : undefined;
  return {
    kind: receipt ? 'receipt' : items.length && (!label || !none || items.some((i) => i.kcal)) ? 'meal' : 'none',
    mealName: mealName || items.map((i) => i.name).join(', ').slice(0, 80),
    items,
    priceSen: price ? Math.round(price * 100) : null,
    merchant,
    ...(o.cut ? { cut: true } : {}),
  };
}

const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

const NUMBERS = { kcal: { type: 'NUMBER' }, proteinG: { type: 'NUMBER' }, carbsG: { type: 'NUMBER' }, fatG: { type: 'NUMBER' } };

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
          box: { type: 'ARRAY', items: { type: 'INTEGER' } },
          servings: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          grams: { type: 'NUMBER' },
          ...NUMBERS,
          unsure: { type: 'BOOLEAN' },
          alts: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, ...NUMBERS }, required: ['name', 'kcal'] } },
        },
        required: ['name', 'kcal'],
        propertyOrdering: ['name', 'box', 'servings', 'unit', 'grams', 'kcal', 'proteinG', 'carbsG', 'fatG', 'unsure', 'alts'],
      },
    },
    priceRM: { type: 'NUMBER' },
    merchant: { type: 'STRING' },
  },
  // The foods are asked for every time: with only `kind` required, a reader could say "meal" and stop there.
  required: ['kind', 'mealName', 'items'],
  propertyOrdering: ['kind', 'mealName', 'items', 'priceRM', 'merchant'],
};

const LOOK_AGAIN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    seen: { type: 'STRING' },
    receipt: { type: 'BOOLEAN' },
    foods: {
      type: 'ARRAY',
      items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, servings: { type: 'NUMBER' }, unit: { type: 'STRING' }, grams: { type: 'NUMBER' }, ...NUMBERS }, required: ['name', 'kcal'], propertyOrdering: ['name', 'servings', 'unit', 'grams', 'kcal', 'proteinG', 'carbsG', 'fatG'] },
    },
  },
  required: ['seen', 'receipt', 'foods'],
  propertyOrdering: ['seen', 'receipt', 'foods'],
};

/** Reply to the second look -> PhotoScan. */
export function parseLookAgain(input: unknown): PhotoScan {
  const o = scanAnswer(input);
  const scan = parsePhotoScan({ ...o, kind: o.receipt === true ? 'receipt' : '' });
  const seen = typeof o.seen === 'string' ? o.seen.trim().replace(/[.\s]+$/, '').slice(0, 90) : '';
  return scan.kind === 'none' && seen && !FILLER.test(seen) ? { ...scan, seen } : scan;
}

/** What the person eats and corrected before, as a few extra lines for the reader. */
export function hintText(h: ScanHints | undefined): string {
  if (!h) return '';
  const usual = h.usual.length ? ` This person often eats: ${h.usual.join('; ')}. When one of these is what you see, use exactly that name; never list one that is not in the photo.` : '';
  const wrong = h.wrong.length ? ` Earlier mistakes on their photos: ${h.wrong.map((w) => `"${w.seen}" was really "${w.name}"`).join('; ')}.` : '';
  return usual + wrong;
}

/**
 * Reads a photo: is it a meal or a receipt, and for a meal, what's in it, where, and its nutrition. One call as a
 * rule. When that finds nothing (or its answer was cut off), a stronger reader looks again with a simpler question.
 */
export async function scanFoodPhoto(cfg: RemoteConfig, base64: string, mimeType = 'image/jpeg', hints?: ScanHints, onAgain?: () => void): Promise<PhotoScan> {
  const first = await firstLook(cfg, base64, mimeType, hints);
  if (first.kind !== 'none' && !first.cut) return first;
  onAgain?.();
  try {
    // The stronger reader first. It is free but often busy: then the quick one gets the simpler question.
    const again = await lookAgain(cfg, base64, mimeType, hints, ['Gemini Lite']).catch(() => lookAgain(cfg, base64, mimeType, hints));
    return again.kind === 'none' && first.kind !== 'none' ? first : again;
  } catch (e) {
    if (first.kind !== 'none') return first;
    throw e; // "busy, try again" is truer than "no food"
  }
}

async function lookAgain(cfg: RemoteConfig, image: string, mimeType: string, hints?: ScanHints, aiSkip?: string[]): Promise<PhotoScan> {
  const res = await api.ai<unknown>(
    cfg,
    {
      prompt:
        'Someone took this photo for their food diary. It may be dark, blurry, taken from the side, half eaten, in a packet, a lunch box or a plastic bag, or on a menu or a screen. Look at it carefully. ' +
        'seen = what the photo shows, in at most 10 words. receipt = true only for a printed receipt or bill. ' +
        'foods = every food or drink you can make out, each on its own line, named the way a Malaysian would. If you cannot tell the exact dish, give the closest plain name (e.g. "Rice with chicken", "Noodle soup", "Iced milk tea") rather than leaving it out. ' +
        'servings = how many, unit = piece, plate, bowl, glass, cup, slice or stick, grams = the weight of all of it; kcal, proteinG, carbsG and fatG = totals for the whole amount shown, your best realistic estimate. ' +
        'Do not list food that is not in the photo. foods is empty only when there is truly nothing to eat or drink.' +
        hintText(hints),
      schema: LOOK_AGAIN_SCHEMA,
      image,
      mimeType,
      level: 'low',
      aiSkip,
    },
    { good: (r) => parseLookAgain(r).kind !== 'none' },
  );
  return parseLookAgain(res);
}

async function firstLook(cfg: RemoteConfig, base64: string, mimeType: string, hints?: ScanHints): Promise<PhotoScan> {
  const res = await api.ai<unknown>(cfg, {
    prompt:
      'Look at this photo. kind = "receipt" if it is a printed shop receipt or bill listing several items, "meal" if there is any food or drink in it (on a plate, packed, wrapped, half eaten or in a shop), and "none" only when nothing in it can be eaten or drunk. ' +
      'For a meal, treat everything in the photo as ONE meal. mealName = one short name for the whole meal as a Malaysian would say it (e.g. "Nasi lemak ayam goreng with teh tarik", "Roti canai x2 with dhal"). ' +
      'items = each distinct food or drink as its own line (e.g. "Nasi lemak rice with sambal", "Fried chicken drumstick", "Hard-boiled egg", "Teh tarik"); box = where it is in the photo as [ymin, xmin, ymax, xmax], each from 0 to 1000, tight around that food; ' +
      'servings = how many of that item (fractions are fine) and unit = what you counted: piece, stick, slice, plate, bowl, glass or cup; grams = the weight of all of it as served (ml for drinks); ' +
      'kcal, proteinG, carbsG and fatG = totals for the WHOLE amount shown, not per 100 g. ' +
      'Know Malaysian, mamak and hawker food: nasi lemak, nasi kandar, nasi campur / economy rice (estimate each dish on the plate), nasi goreng, roti canai, roti telur, thosai, murtabak, mee goreng mamak, maggi goreng, char kuey teow, laksa, mee rebus, satay, ' +
      'kuih (karipap, kuih lapis, onde-onde, seri muka, pisang goreng), teh tarik, kopi O, Milo ais, sirap bandung. ' +
      'Judge portions from the plate (a standard plate is about 25 cm), bowl, cutlery and hands; a plate of rice is usually 200 to 300 g cooked. Count frying oil, santan (coconut milk), sambal and gravy; ' +
      'assume teh tarik, kopi and Milo are sweetened with condensed milk or sugar unless they look plain. Keep kcal consistent with the macros (4 kcal per g of protein and carbs, 9 per g of fat). ' +
      'If unsure about an item, give your best realistic estimate rather than leaving it out. ' +
      'Only when you cannot tell which food an item is: unsure = true and alts = one or two other foods it could be, each with its own kcal, proteinG, carbsG and fatG for the same amount. Otherwise leave unsure and alts out. ' +
      'priceRM only if a price is clearly visible in the photo (menu, tag, bill), else omit; merchant only if a shop name is visible. For a receipt or none, items can be empty.' +
      hintText(hints),
    schema: SCAN_SCHEMA,
    image: base64,
    mimeType,
    // Finding things in a photo works best, and fastest, without long thinking.
    level: 'minimal',
  }, { good: (r) => parsePhotoScan(r).kind !== 'none' });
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

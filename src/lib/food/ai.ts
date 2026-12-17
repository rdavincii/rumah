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

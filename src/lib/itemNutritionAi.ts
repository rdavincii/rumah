// Asks for an item's whole-unit nutrition, fastest answer first:
//  1. the 30-day cache (instant),
//  2. a quick answer shown at once: the app's food list, then Open Food Facts by barcode or by
//     name + brand (3 s each),
//  3. the household Sheet's free AI proxy (api.ai, $0) refines it in the background. Text-only
//     AI requests go to the fastest free models first (Groq, then Gemini Flash-Lite), so a few seconds.
// The checking is pure and lives in itemNutrition.ts / itemNutritionQuick.ts.
import { api, isCancelled, type RemoteConfig } from '@/lib/api';
import { offToFood } from '@/lib/food/webFood';
import type { FoodRef } from '@/lib/food/model';
import { SUGGEST_SCHEMA, parseNutritionSuggestion, suggestPrompt, type NutritionSuggestion, type SuggestInput } from './itemNutrition';
import {
  betterQuick,
  fetchOffPack,
  isPackUnit,
  localNutritionGuess,
  offPackNutrition,
  readNutritionCache,
  searchOffPack,
  writeNutritionCache,
} from './itemNutritionQuick';

export interface SuggestRequest extends Omit<SuggestInput, 'label'> {
  barcode?: string;
}

export type SuggestResult = NutritionSuggestion & { fromLabel: boolean };

export interface SuggestOptions {
  signal?: AbortSignal;
  /** Called with each better quick answer (food list / Open Food Facts) while the AI is still working. */
  onQuick?: (r: SuggestResult) => void;
  /** My foods, matched before the built-in list. */
  foods?: FoodRef[];
}

/**
 * null = no usable answer. Throws when the AI can't be reached and there is no quick answer, or
 * when cancelled (see isCancelled).
 */
export async function suggestItemNutrition(cfg: RemoteConfig, req: SuggestRequest, opts: SuggestOptions = {}): Promise<SuggestResult | null> {
  const { signal } = opts;
  const cached = readNutritionCache(req);
  if (cached) return cached;

  let quick = null as SuggestResult | null;
  const offer = (r: SuggestResult | null) => {
    if (signal?.aborted || !betterQuick(quick, r)) return;
    quick = r;
    opts.onQuick?.(r!);
  };
  offer(localNutritionGuess(req, opts.foods));

  const digits = (req.barcode ?? '').replace(/\D/g, '');
  const hasBarcode = digits.length >= 8 && digits.length <= 14;
  // Name + brand search runs alongside everything else; it only ever updates the quick answer.
  if (!hasBarcode) void searchOffPack(req.name, req.brand, signal).then(offer);

  let label: SuggestInput['label'];
  if (hasBarcode) {
    const p = await fetchOffPack(digits, signal);
    if (p) {
      const whole = offPackNutrition(p, 'high');
      // A label total for a pack bought by the pack is exact: no need to wait for the AI.
      if (whole && isPackUnit(req.unit)) {
        writeNutritionCache(req, whole);
        return whole;
      }
      offer(whole);
      const f = offToFood(p, true);
      if (f) label = { name: f.name, serving: f.serving, kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG };
    } else {
      void searchOffPack(req.name, req.brand, signal).then(offer);
    }
  }
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

  try {
    const res = await api.ai<unknown>(cfg, { prompt: suggestPrompt({ ...req, label }), schema: SUGGEST_SCHEMA, level: 'low' }, { signal });
    const s = parseNutritionSuggestion(res);
    if (s) {
      const out: SuggestResult = { ...s, fromLabel: !!label };
      // A quick label answer beats an AI guess that is less sure.
      const best = quick && betterQuick(out, quick) ? quick : out;
      writeNutritionCache(req, best);
      return best;
    }
    return quick;
  } catch (e) {
    if (isCancelled(e) || signal?.aborted) throw e;
    if (quick) return quick;
    throw e;
  }
}

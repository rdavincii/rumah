// Asks for an item's whole-unit nutrition: the barcode's Open Food Facts label first (if any), then the
// household Sheet's free AI proxy (api.ai, $0) to scale it to the whole pack or estimate it from name
// and brand. The checking is pure and lives in itemNutrition.ts.
import { api, type RemoteConfig } from '@/lib/api';
import { lookupBarcode } from '@/lib/food/webFood';
import { SUGGEST_SCHEMA, parseNutritionSuggestion, suggestPrompt, type NutritionSuggestion, type SuggestInput } from './itemNutrition';

export interface SuggestRequest extends Omit<SuggestInput, 'label'> {
  barcode?: string;
}

export type SuggestResult = NutritionSuggestion & { fromLabel: boolean };

/** null = no usable answer. Throws when offline or the Sheet can't be reached. */
export async function suggestItemNutrition(cfg: RemoteConfig, req: SuggestRequest): Promise<SuggestResult | null> {
  const digits = (req.barcode ?? '').replace(/\D/g, '');
  let label: SuggestInput['label'];
  if (digits.length >= 8 && digits.length <= 14) {
    try {
      const f = await lookupBarcode(digits);
      if (f) label = { name: f.name, serving: f.serving, kcal: f.kcal, proteinG: f.proteinG, carbsG: f.carbsG, fatG: f.fatG };
    } catch {
      /* no label: the AI estimates from the name */
    }
  }
  const res = await api.ai<unknown>(cfg, { prompt: suggestPrompt({ ...req, label }), schema: SUGGEST_SCHEMA, level: 'low' });
  const s = parseNutritionSuggestion(res);
  return s ? { ...s, fromLabel: !!label } : null;
}

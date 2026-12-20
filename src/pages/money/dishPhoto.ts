// A photo of one dish from a scanned receipt -> its nutrition. Same free AI route, schema, parser
// and level as Food's meal photo scan (scanFoodPhoto), plus the receipt line as a hint.
import { api, type RemoteConfig } from '@/lib/api';
import { parsePhotoScan } from '@/lib/food/ai';
import { macrosFromScan, type Macros } from '@/lib/food/fromReceipt';

const SCHEMA = {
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
  },
  required: ['kind'],
};

/** Prompt for one receipt line's dish. Exported for tests. */
export function dishPrompt(name: string, qty: number): string {
  const amount = qty > 1 ? `${qty} of "${name}"` : `"${name}"`;
  return (
    `This photo shows food or drink bought on a receipt as ${amount}. kind = "meal" if it shows food or drink to be eaten, otherwise "none". ` +
    'Use the receipt name as a strong hint for what the dish is, and the photo for the portion and what is on the plate. ' +
    'mealName = a short name for it as a Malaysian would say it. items = each distinct food or drink as its own line; servings = how many. ' +
    `kcal, proteinG, carbsG and fatG = totals for the WHOLE amount bought${qty > 1 ? ` (all ${qty})` : ''}, not per 100 g. ` +
    'Know Malaysian, mamak and hawker food (nasi lemak, nasi dagang, nasi kandar, roti canai, mee goreng, char kuey teow, laksa, kuih, teh tarik, kopi O, Milo ais). ' +
    'Judge portions from the plate (about 25 cm), bowl, cutlery and hands. Count frying oil, santan, sambal and gravy; assume teh tarik, kopi and Milo are sweetened unless they look plain. ' +
    'Keep kcal consistent with the macros (4 kcal per g of protein and carbs, 9 per g of fat). If unsure, give your best realistic estimate.'
  );
}

/** Nutrition for the dish in the photo, or null when the AI saw no meal. Throws on network / AI errors. */
export async function scanDishPhoto(cfg: RemoteConfig, base64: string, mimeType: string, name: string, qty: number): Promise<Macros | null> {
  const res = await api.ai<unknown>(cfg, { prompt: dishPrompt(name, qty), schema: SCHEMA, image: base64, mimeType, level: 'low' });
  return macrosFromScan(parsePhotoScan(res));
}

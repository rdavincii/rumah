// A photo added to a logged meal (e.g. one that came off a receipt) -> calories and macros from
// Food's meal photo AI, offered to the person to accept. The totals maths is pure (tested).
import type { RemoteConfig } from '@/lib/api';
import { prepareImage } from '@/lib/photos';
import { scanFoodPhoto, type PhotoScan } from './ai';

export interface PhotoMacros {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

/** Whole-photo totals from a meal photo scan, or null when it isn't a meal or has no calories. */
export function photoScanTotals(scan: Pick<PhotoScan, 'kind' | 'items'>): PhotoMacros | null {
  if (scan.kind !== 'meal' || !scan.items.length) return null;
  const sum = (k: keyof PhotoMacros) => {
    const v = scan.items.map((i) => i[k]).filter((x): x is number => x != null && Number.isFinite(x));
    return v.length ? v.reduce((s, x) => s + x, 0) : null;
  };
  const kcal = sum('kcal');
  if (kcal == null || kcal <= 0) return null;
  const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  return { kcal: Math.round(kcal), proteinG: r1(sum('proteinG')), carbsG: r1(sum('carbsG')), fatG: r1(sum('fatG')) };
}

/** Read a meal photo with the AI. null when it saw no food. Throws on network / AI errors. */
export async function macrosFromPhoto(cfg: RemoteConfig, file: Blob): Promise<PhotoMacros | null> {
  const { data, mime } = await prepareImage(file, 1024, 0.75);
  return photoScanTotals(await scanFoodPhoto(cfg, data, mime));
}

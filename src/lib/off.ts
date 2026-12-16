// Barcode lookup via Open Food Facts, falling back to Open Beauty Facts
// (skincare / bath) and Open Products Facts (household). Free, no key.
import type { Category } from './types';
import { guessCategory } from './receipt';

export interface ProductInfo {
  barcode: string;
  name: string;
  brand?: string;
  imageUrl?: string;
  quantity?: string;
  category: Category;
  source: string;
}

const SOURCES: { host: string; label: string; fallback: Category }[] = [
  { host: 'world.openfoodfacts.org', label: 'Open Food Facts', fallback: 'pantry' },
  { host: 'world.openbeautyfacts.org', label: 'Open Beauty Facts', fallback: 'skincare' },
  { host: 'world.openproductsfacts.org', label: 'Open Products Facts', fallback: 'household' },
];

interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string;
  image_front_small_url?: string;
  image_url?: string;
  quantity?: string;
}

export async function lookupBarcode(barcode: string, signal?: AbortSignal): Promise<ProductInfo | null> {
  const code = barcode.replace(/\D/g, '');
  if (!code) return null;
  for (const src of SOURCES) {
    try {
      const res = await fetch(
        `https://${src.host}/api/v2/product/${code}.json?fields=product_name,product_name_en,generic_name,brands,image_front_small_url,image_url,quantity`,
        { signal },
      );
      if (!res.ok) continue;
      const data = (await res.json()) as { status?: number; product?: OffProduct };
      const p = data.product;
      if (data.status !== 1 || !p) continue;
      const name = (p.product_name_en || p.product_name || p.generic_name || '').trim();
      if (!name) continue;
      const brand = p.brands?.split(',')[0]?.trim();
      const guessed = guessCategory(name);
      return {
        barcode: code,
        name: p.quantity && !name.includes(p.quantity) ? `${name} ${p.quantity}` : name,
        brand,
        imageUrl: p.image_front_small_url || p.image_url,
        quantity: p.quantity,
        category: guessed === 'other' ? src.fallback : guessed,
        source: src.label,
      };
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
    }
  }
  return null;
}

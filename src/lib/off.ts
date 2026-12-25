// Barcode lookup in the free Open Facts databases (food, beauty, household, pet food), all at once. No key.
import type { Category } from './types';
import { codeKey, codeVariants, isShopCode } from './barcode';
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
  { host: 'world.openpetfoodfacts.org', label: 'Open Pet Food Facts', fallback: 'other' },
];

interface OffProduct {
  product_name?: string;
  product_name_en?: string;
  product_name_ms?: string;
  generic_name?: string;
  brands?: string;
  image_front_small_url?: string;
  image_url?: string;
  quantity?: string;
}

const FIELDS = 'product_name,product_name_en,product_name_ms,generic_name,brands,image_front_small_url,image_url,quantity';
/** A database that has not answered by now is left out. */
const LOOKUP_MS = 5000;

/** One product database: the product, or null when it does not have it. Throws when it cannot be reached. */
async function askSource(src: (typeof SOURCES)[number], code: string, signal?: AbortSignal): Promise<ProductInfo | null> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, LOOKUP_MS);
  try {
    const res = await fetch(`https://${src.host}/api/v2/product/${code}.json?fields=${FIELDS}`, { signal: ctl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${src.label} returned ${res.status}`);
    const data = (await res.json()) as { status?: number; product?: OffProduct };
    const p = data.product;
    const name = (p?.product_name_en || p?.product_name_ms || p?.product_name || p?.generic_name || '').trim();
    if (data.status !== 1 || !p || !name) return null;
    const guessed = guessCategory(name);
    return {
      barcode: code,
      name: p.quantity && !name.includes(p.quantity) ? `${name} ${p.quantity}` : name,
      brand: p.brands?.split(',')[0]?.trim(),
      imageUrl: p.image_front_small_url || p.image_url,
      quantity: p.quantity,
      category: guessed === 'other' ? src.fallback : guessed,
      source: src.label,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

const SEEN_KEY = 'rumah.products';
const DAY = 86_400_000;
type Seen = Record<string, { at: number; info: ProductInfo | null }>;

/** What a scan found before: known products for three months, unknown ones for a day (someone may have added them). */
function readSeen(): Seen {
  try {
    return (JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') as Seen) ?? {};
  } catch {
    return {};
  }
}
function writeSeen(key: string, info: ProductInfo | null) {
  try {
    const rows = Object.entries({ ...readSeen(), [key]: { at: Date.now(), info } }).sort((a, b) => b[1].at - a[1].at);
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(rows.slice(0, 150))));
  } catch {
    /* storage is full or off: it is only a shortcut */
  }
}

/**
 * A barcode in the free product databases, all asked at the same time.
 * Null when none of them has it; throws when none could be reached.
 */
export async function lookupBarcode(barcode: string, signal?: AbortSignal): Promise<ProductInfo | null> {
  const codes = codeVariants(barcode);
  if (!codes.length || isShopCode(codes[0]!)) return null;
  const key = codeKey(codes[0]!);
  const seen = readSeen()[key];
  if (seen && Date.now() - seen.at < (seen.info ? 90 * DAY : DAY)) return seen.info;
  let failed = 0;
  const first = SOURCES.map((s) =>
    askSource(s, codes[0]!, signal).catch(() => {
      failed++;
      return null;
    }),
  );
  let info: ProductInfo | null = null;
  // In this order, but none waits for the one before it to start.
  for (const p of first) if ((info = await p)) break;
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (!info && failed === SOURCES.length) throw new Error('No product database could be reached.');
  // The same pack under another way of writing its code.
  for (const c of codes.slice(1, 4)) info ??= await askSource(SOURCES[0]!, c, signal).catch(() => null);
  if (info || !failed) writeSeen(key, info);
  return info;
}

export interface ProductPhotoResult {
  url: string;
  title: string;
  source: string;
}

/**
 * Search Lotus's Malaysia (via Apps Script when connected) and Open Food / Beauty / Products Facts
 * for clean product pack photos.
 */
export async function searchProductPhotos(
  query: string,
  opts: { endpoint?: string; passcode?: string; signal?: AbortSignal } = {},
): Promise<ProductPhotoResult[]> {
  const q = query.trim();
  if (!q) return [];
  const out: ProductPhotoResult[] = [];
  const seen = new Set<string>();
  const add = (url: string | undefined, title: string, source: string) => {
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    out.push({ url, title: title.trim() || q, source });
  };

  const remoteTask = (async () => {
    if (!opts.endpoint || !opts.passcode) return;
    try {
      const res = await fetch(opts.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ passcode: opts.passcode, action: 'searchProductPhotos', query: q }),
        signal: opts.signal,
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; photos?: ProductPhotoResult[] };
      for (const p of data.photos ?? []) add(p.url, p.title, p.source || "Lotus's");
    } catch {
      // ignore if backend not updated yet
    }
  })();

  // 2. Fast Search-a-licious Open Food Facts API (responds in ~200ms with CORS * and Malaysian products)
  const fastOffTask = (async () => {
    try {
      const u = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=12&fields=code,product_name,product_name_en,brands,image_front_url,image_url,image_front_small_url`;
      const res = await fetch(u, { signal: opts.signal });
      if (!res.ok) return;
      const data = (await res.json()) as {
        hits?: {
          product_name?: string;
          product_name_en?: string;
          brands?: string | string[];
          image_front_url?: string;
          image_url?: string;
          image_front_small_url?: string;
        }[];
      };
      for (const h of data.hits ?? []) {
        const img = h.image_front_url || h.image_url || h.image_front_small_url;
        const name = (h.product_name_en || h.product_name || '').trim();
        const brand = Array.isArray(h.brands) ? h.brands[0]?.trim() : h.brands?.split(',')[0]?.trim();
        add(img, [brand, name].filter(Boolean).join(' ') || q, 'Open Food Facts');
      }
    } catch {
      // ignore if offline
    }
  })();

  const offHosts = [
    { host: 'my.openfoodfacts.org', label: 'Open Food Facts MY' },
    ...SOURCES,
  ];
  const offTasks = offHosts.map(async (src) => {
    try {
      const u = `https://${src.host}/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=8&fields=product_name,product_name_en,brands,image_front_url,image_url,image_front_small_url`;
      const res = await fetch(u, { signal: opts.signal });
      if (!res.ok) return;
      const data = (await res.json()) as { products?: (OffProduct & { image_front_url?: string })[] };
      for (const p of data.products ?? []) {
        const img = p.image_front_url || p.image_url || p.image_front_small_url;
        const name = (p.product_name_en || p.product_name || '').trim();
        const brand = p.brands?.split(',')[0]?.trim();
        add(img, [brand, name].filter(Boolean).join(' ') || q, src.label);
      }
    } catch {
      // ignore individual source timeout
    }
  });

  await Promise.all([remoteTask, fastOffTask, ...offTasks]);
  return out.slice(0, 18);
}

/**
 * Loads an online product photo URL or local Blob/File and composites it centered onto a square
 * clean white background (600x600) with adjustable scale (`fillRatio` default 0.86, where smaller
 * adds more white margin around the image) and optional X/Y offset (`-0.5`..`0.5`).
 */
export async function fetchPhotoOnWhiteCanvas(
  source: string | Blob,
  opts: { scale?: number; offsetX?: number; offsetY?: number } = {},
): Promise<Blob | null> {
  let objectUrl: string | null = null;
  try {
    const img = new Image();
    if (typeof source === 'string') {
      img.crossOrigin = 'anonymous';
    } else {
      objectUrl = URL.createObjectURL(source);
    }
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = objectUrl ?? (source as string);
    });
    const side = 600;
    const fillRatio = Math.max(0.25, Math.min(1.5, opts.scale ?? 0.86));
    const offsetX = opts.offsetX ?? 0;
    const offsetY = opts.offsetY ?? 0;
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, side, side);
    const fitScale = Math.min((side * fillRatio) / img.naturalWidth, (side * fillRatio) / img.naturalHeight);
    const w = Math.round(img.naturalWidth * fitScale);
    const h = Math.round(img.naturalHeight * fitScale);
    const x = Math.round((side - w) / 2 + offsetX * side);
    const y = Math.round((side - h) / 2 + offsetY * side);
    ctx.drawImage(img, x, y, w, h);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9));
  } catch {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

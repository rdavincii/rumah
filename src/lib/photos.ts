// Item photos. In Sheets mode they're uploaded to a "Rumah Photos" folder in
// the Sheet owner's Google Drive (through Apps Script), so the whole
// household sees them; the item stores the image URL. On a device-only
// setup a small JPEG is stored directly on the item.
import { useSyncExternalStore } from 'react';
import { appStore } from '@/app/state';
import { api } from './api';
import { startJob } from './jobs';
import type { TableName } from './types';

/** Size presets so every photo is small enough to load fast and store cheaply. */
export const PHOTO_SIZES = {
  /** Read by AI (receipts, labels, meals): sharp enough for text, under ~350 KB. */
  scan: { maxSide: 1280, quality: 0.75, maxBytes: 350_000 },
  /** Kept photos uploaded to Drive (items, meals): 800 px square, under ~150 KB. */
  stored: { maxSide: 800, quality: 0.76, maxBytes: 150_000 },
  /** Device-only setups keep the photo inside the row: 320 px, under ~28 KB (Sheet cells cap at 50k chars). */
  inline: { maxSide: 320, quality: 0.7, maxBytes: 28_000 },
} as const;

/** Decode any picked image. Falls back to an <img> when createImageBitmap can't read the format. */
async function decode(file: Blob): Promise<{ src: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { src: b, width: b.width, height: b.height, close: () => b.close?.() };
  } catch {
    return decodeImg(file);
  }
}

async function decodeImg(file: Blob): Promise<{ src: CanvasImageSource; width: number; height: number; close: () => void }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** One flat colour all over: an iPhone short of memory hands back an empty picture without any error. */
export function isFlat(rgba: ArrayLike<number>): boolean {
  for (let c = 0; c < 3; c++) {
    let lo = 255;
    let hi = 0;
    for (let i = c; i < rgba.length; i += 4) {
      lo = Math.min(lo, rgba[i]!);
      hi = Math.max(hi, rgba[i]!);
    }
    if (hi - lo > 6) return false;
  }
  return rgba.length > 0;
}

function looksEmpty(canvas: HTMLCanvasElement): boolean {
  const probe = document.createElement('canvas');
  probe.width = probe.height = 24;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(canvas, 0, 0, 24, 24);
  return isFlat(ctx.getImageData(0, 0, 24, 24).data);
}

/** Said when a photo came out empty even after a second try. */
export const EMPTY_PHOTO = 'The photo came out blank on this phone. Take it again, or pick it from Photos.';

/**
 * Downscale + JPEG-encode so uploads stay small and fast. Returns base64 without the data: prefix.
 * `square` centre-crops to 1:1 so photos fill their tiles with no bars at the sides.
 * `maxBytes` caps the JPEG size: quality, then size, is lowered until it fits.
 */
export async function prepareImage(
  file: Blob,
  maxSide: number = PHOTO_SIZES.scan.maxSide,
  quality: number = PHOTO_SIZES.scan.quality,
  square = false,
  maxBytes: number = PHOTO_SIZES.scan.maxBytes,
): Promise<{ data: string; mime: string; empty?: boolean }> {
  let bitmap = await decode(file);
  const { width, height } = bitmap; // a closed bitmap forgets its size
  const side = Math.min(width, height);
  const sw = square ? side : width;
  const sh = square ? side : height;
  const sx = (width - sw) / 2;
  const sy = (height - sh) / 2;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d')!;
  const draw = () => {
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; // transparent PNGs become white, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap.src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return looksEmpty(canvas);
  };
  let empty = draw();
  if (empty) {
    // Once more, the way the browser shows pictures itself.
    try {
      const other = await decodeImg(file);
      if (other.width === width && other.height === height) {
        bitmap = other;
        empty = draw();
      } else other.close();
    } catch {
      /* the first copy stays */
    }
  }
  let out: HTMLCanvasElement = canvas;
  let q = quality;
  let data = out.toDataURL('image/jpeg', q).split(',')[1]!;
  // base64 is 4/3 of the bytes. Try lower quality first, then shrink, a few times at most.
  for (let i = 0; i < 8 && (data.length * 3) / 4 > maxBytes; i++) {
    if (q > 0.56) q = Math.max(0.55, q - 0.1);
    else {
      const smaller = document.createElement('canvas');
      smaller.width = Math.max(1, Math.round(out.width * 0.8));
      smaller.height = Math.max(1, Math.round(out.height * 0.8));
      const sctx = smaller.getContext('2d')!;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(out, 0, 0, smaller.width, smaller.height);
      out = smaller;
    }
    data = out.toDataURL('image/jpeg', q).split(',')[1]!;
  }
  // iPhones have little room for canvases and free them late: give this one back now.
  canvas.width = out.width = 0;
  return { data, mime: 'image/jpeg', ...(empty ? { empty: true } : {}) };
}

/**
 * Ask Google Drive for a thumbnail about the size it's shown at (a 48 px tile doesn't need an
 * 800 px image). Other URLs are returned unchanged.
 */
export function photoUrl(url: string | undefined, px: number): string | undefined {
  if (!url) return url;
  const m = /^https:\/\/drive\.google\.com\/thumbnail\?id=([\w-]+)/.exec(url);
  if (!m) return url;
  const size = px <= 160 ? 160 : px <= 400 ? 400 : 900; // a few fixed sizes so the cache is reused
  return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w${size}`;
}

// Photos still uploading, shown straight away from memory: itemId -> data URL.
let pending: Record<string, string> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function setPending(itemId: string, url: string | null) {
  const next = { ...pending };
  if (url) next[itemId] = url;
  else delete next[itemId];
  pending = next;
  emit();
}

/** Local preview of a photo that's still uploading, if any. */
export function usePendingPhoto(itemId: string | undefined): string | undefined {
  const map = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
  return itemId ? map[itemId] : undefined;
}

/**
 * Attach a photo to an item. Returns immediately; in Sheets mode the upload
 * runs as a background job and the item's imageUrl is set when it finishes.
 */
export function attachPhoto(itemId: string, itemName: string, file: Blob): Promise<void> {
  return attachPhotoTo({ table: 'items', field: 'imageUrl', id: itemId, name: itemName, file });
}

/**
 * Attach a compressed 1:1 photo to any row (items.imageUrl, meals.photoUrl…). Sheets mode uploads
 * to Drive in the background (800 px, JPEG ~76%, capped at 150 KB) and stores only the URL;
 * device-only mode stores a small data URL on the row.
 */
export async function attachPhotoTo(opts: { table: TableName; field: string; id: string; name: string; file: Blob; maxSide?: number; quality?: number }): Promise<void> {
  const { table, field, id: itemId, name: itemName, file } = opts;
  const { config } = appStore.getState();
  if (config.mode !== 'sheets' || !config.url) {
    const s = PHOTO_SIZES.inline;
    const small = await prepareImage(file, s.maxSide, s.quality, true, s.maxBytes);
    appStore.commit([{ t: 'upsert', table, row: { id: itemId, [field]: `data:${small.mime};base64,${small.data}` } }]);
    return;
  }
  const s = PHOTO_SIZES.stored;
  const img = await prepareImage(file, opts.maxSide ?? s.maxSide, opts.quality ?? s.quality, true, s.maxBytes);
  setPending(itemId, `data:${img.mime};base64,${img.data}`);
  const cfg = { url: config.url, passcode: config.passcode };
  startJob({
    label: `Uploading photo of ${itemName}`,
    work: () => api.uploadPhoto(cfg, img.data, img.mime, itemName),
    onSuccess: (res) => {
      appStore.commit([{ t: 'upsert', table, row: { id: itemId, [field]: res.url } }]);
      // Keep the local preview a moment so the swap to the Drive copy isn't a flash of empty.
      setTimeout(() => setPending(itemId, null), 4000);
    },
    onError: () => setPending(itemId, null),
    doneLabel: () => `Photo of ${itemName} saved`,
  });
}

export function removePhoto(itemId: string) {
  setPending(itemId, null);
  appStore.commit([{ t: 'upsert', table: 'items', row: { id: itemId, imageUrl: '' } }]);
}

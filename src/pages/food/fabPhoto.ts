// Hands a photo picked elsewhere (camera, gallery, or sent with the iPhone Shortcut) to the Food page's photo scan.
import type { SentPhoto } from '@/lib/inbox';

let pending: { file: File; sent?: SentPhoto } | null = null;

export function setFabPhoto(file: File | null, sent?: SentPhoto) {
  pending = file ? { file, sent } : null;
}

/** Returns the waiting photo once, then forgets it. */
export function takeFabPhoto(): { file: File; sent?: SentPhoto } | null {
  const p = pending;
  pending = null;
  return p;
}

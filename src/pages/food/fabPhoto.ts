// Hands a photo picked from the Food tab's round button (camera / gallery) to the Food page's photo scan.
let pending: File | null = null;

export function setFabPhoto(f: File | null) {
  pending = f;
}

/** Returns the waiting photo once, then forgets it. */
export function takeFabPhoto(): File | null {
  const f = pending;
  pending = null;
  return f;
}

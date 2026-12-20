// Hands a receipt photo from the round + button (press and hold, Layout) to the money sheet that
// MoneySheets opens on /spending?add=receipt. A module slot because a File can't go in the URL.
let pending: File | null = null;

export function setPendingReceipt(file: File): void {
  pending = file;
}

/** The waiting photo, once (null when there is none). */
export function takePendingReceipt(): File | null {
  const f = pending;
  pending = null;
  return f;
}

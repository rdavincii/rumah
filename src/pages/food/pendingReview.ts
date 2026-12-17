// A review waiting to be shown on the Food page (e.g. a photo scan that finished in the
// background while you were elsewhere in the app).
import { useSyncExternalStore } from 'react';
import type { ReviewState } from './ReviewSheet';

let pending: ReviewState | null = null;
const listeners = new Set<() => void>();

export function setPendingReview(r: ReviewState | null) {
  pending = r;
  listeners.forEach((l) => l());
}

export function usePendingReview(): ReviewState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}

import { useCallback, useSyncExternalStore } from 'react';

/** Follows a media query. False where there is no window (tests). */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = window.matchMedia?.(query);
      m?.addEventListener('change', cb);
      return () => m?.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => !!window.matchMedia?.(query).matches, () => false);
}

/** Wide enough for two columns beside the menu. */
export const useWide = () => useMedia('(min-width: 1024px)');

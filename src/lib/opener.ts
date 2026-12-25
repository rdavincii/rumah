// A tiny open / closed flag that any screen can flip (the Add and Find sheets).
import { useSyncExternalStore } from 'react';

export function createOpener() {
  let open = false;
  const listeners = new Set<() => void>();
  const set = (v: boolean) => {
    if (v === open) return;
    open = v;
    listeners.forEach((l) => l());
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  return {
    open: () => set(true),
    close: () => set(false),
    useOpen: () => useSyncExternalStore(subscribe, () => open, () => false),
  };
}

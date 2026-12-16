import { useSyncExternalStore } from 'react';
import { invertOps } from '@/lib/ops';
import type { Op } from '@/lib/types';
import { appStore } from '@/app/state';

interface Toast {
  id: number;
  message: string;
  undo?: () => void;
}

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(message: string, undo?: () => void, ms = 4500) {
  current = { id: Date.now(), message, undo };
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    emit();
  }, ms);
  emit();
}

/** Commit ops and show a toast with an Undo button that reverses them. */
export function commitWithUndo(ops: Op[], message: string) {
  if (ops.length === 0) return;
  const inverse = invertOps(appStore.getState().tables, ops);
  appStore.commit(ops);
  toast(message, () => appStore.commit(inverse));
}

export function Toaster() {
  const t = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
  if (!t) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(140px+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4">
      <div
        key={t.id}
        role="status"
        className="animate-sheet pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-sm text-bg shadow-lg"
      >
        <span className="flex-1">{t.message}</span>
        {t.undo && (
          <button
            type="button"
            className="font-semibold text-accent-soft"
            onClick={() => {
              t.undo?.();
              current = null;
              emit();
            }}
          >
            Undo
          </button>
        )}
      </div>
    </div>
  );
}

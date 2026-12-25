import { useEffect, useState, useSyncExternalStore } from 'react';
import { invertOps } from '@/lib/ops';
import { play } from '@/lib/sfx';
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
  play('save');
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
  // Keep the last toast on screen while it slides out; slide each new one in from below.
  const [shown, setShown] = useState<Toast | null>(t);
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    if (t) {
      setShown(t);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setOpenId(t.id)));
      return () => cancelAnimationFrame(id);
    }
    setOpenId(null);
    const timer = setTimeout(() => setShown(null), 260);
    return () => clearTimeout(timer);
  }, [t]);
  const view = t ?? shown;
  if (!view) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(92px+var(--tray,0px)+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 md:bottom-[calc(24px+var(--tray,0px))] md:pl-58">
      <div
        key={view.id}
        role="status"
        data-state={t && openId === view.id ? 'open' : 'closed'}
        className="toast pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-[15px] text-bg shadow-[0_8px_24px_var(--shade)]"
      >
        <span className="flex-1">{view.message}</span>
        {view.undo && (
          <button
            type="button"
            className="-my-2 -mr-2 min-h-11 px-2 font-semibold text-accent-soft"
            onClick={() => {
              play('undo');
              view.undo?.();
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
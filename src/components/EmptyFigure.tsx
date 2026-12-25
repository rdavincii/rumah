import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { emptyFigures } from './emptyFigures';

export type EmptyFigureName = keyof typeof emptyFigures;

/**
 * A small line drawing for an empty screen that leans toward your finger. Decoration only: hidden from
 * screen readers, still until touched. Shows `fallback` (the icon) until it has loaded, or if it can't.
 */
export function EmptyFigure({ name, fallback }: { name: EmptyFigureName; fallback?: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let figure: { destroy(): void } | undefined;
    let gone = false;
    import('./emptyFigures')
      .then(({ emptyFigures: all }) => {
        if (gone || !host.current) return;
        figure = all[name](host.current, { intensity: 0.6 });
        setReady(true);
      })
      .catch(() => undefined); // offline before it was ever loaded: the icon stays
    return () => {
      gone = true;
      figure?.destroy();
      setReady(false);
    };
  }, [name]);
  return (
    <div aria-hidden="true" className="relative mb-2 aspect-5/4 w-40">
      <div ref={host} className="empty-figure w-full" />
      {!ready && <div className="absolute inset-0 grid place-items-center text-ink-3">{fallback}</div>}
    </div>
  );
}

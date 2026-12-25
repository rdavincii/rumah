import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { pourFor, pourLevel, pourSteps, type Pour } from '@/lib/pour';
import { play } from '@/lib/sfx';
import type { ItemWithForecast } from '@/app/state';

const HOLD_MS = 240;
const SLOP = 8;

/**
 * Pull the level of a gauge down to use some of it.
 * `hold`: on a small gauge in a scrolling page the pull starts after a short press, so a scroll stays a scroll.
 * Nothing is taken until the finger lifts, and going back up to where you started takes nothing.
 */
export function usePull({ item, f, hold, onTake }: ItemWithForecast & { hold?: boolean; onTake: (p: Pour, steps: number) => void }) {
  const [pull, setPull] = useState<{ steps: number; level: number } | null>(null);
  const el = useRef<HTMLElement | null>(null);
  const run = useRef<{ id: number; y0: number; x0: number; on: boolean; timer: number; pour: Pour; travel: number; steps: number } | null>(null);
  /** The click that follows a pull must not also open the item. */
  const swallow = useRef(false);

  // While pulling, the page must not scroll. React's touch handlers are passive, so this one is added by hand.
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const stop = (e: TouchEvent) => {
      if (run.current?.on && e.cancelable) e.preventDefault();
    };
    node.addEventListener('touchmove', stop, { passive: false });
    return () => node.removeEventListener('touchmove', stop);
  }, []);
  useEffect(() => () => window.clearTimeout(run.current?.timer), []);

  const begin = () => {
    const r = run.current;
    if (!r || r.on) return;
    r.on = true;
    swallow.current = true;
    try {
      el.current?.setPointerCapture(r.id);
    } catch {
      /* the finger already lifted */
    }
    navigator.vibrate?.(8);
    setPull({ steps: 0, level: r.pour.fill });
  };
  const end = (take: boolean) => {
    const r = run.current;
    run.current = null;
    if (!r) return;
    window.clearTimeout(r.timer);
    if (r.on) setPull(null);
    if (take && r.on && r.steps > 0) onTake(r.pour, r.steps);
  };

  return {
    pull,
    bind: {
      ref: (n: HTMLElement | null) => {
        el.current = n;
      },
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        swallow.current = false;
        const pour = pourFor(item, f);
        if (!pour || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const h = e.currentTarget.getBoundingClientRect().height;
        run.current = { id: e.pointerId, y0: e.clientY, x0: e.clientX, on: false, pour, steps: 0, timer: 0, travel: Math.max(48, h * 0.75 * pour.fill) };
        if (hold && e.pointerType !== 'mouse') run.current.timer = window.setTimeout(begin, HOLD_MS);
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        const r = run.current;
        if (!r || r.id !== e.pointerId) return;
        const dy = e.clientY - r.y0;
        if (!r.on) {
          if (Math.hypot(dy, e.clientX - r.x0) < SLOP) return;
          // A finger that moves before the press has settled is scrolling.
          if ((hold && e.pointerType !== 'mouse') || dy < Math.abs(e.clientX - r.x0)) return end(false);
          begin();
        }
        const steps = pourSteps(dy, r.travel, r.pour.max);
        if (steps !== r.steps) {
          navigator.vibrate?.(5);
          play('step');
        }
        r.steps = steps;
        setPull({ steps, level: pourLevel(r.pour, dy, r.travel) });
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onClickCapture: (e: React.MouseEvent) => {
        if (!swallow.current) return;
        swallow.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    },
  };
}

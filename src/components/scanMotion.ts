// Small reveal motions for scan results (count a number up, stagger rows in).
// Plain browser APIs, so screens that only show results do not load the animation library
// (the camera and scanning stages in ScanAnimation.tsx still use Anime.js).
import { useEffect, useRef, useState } from 'react';
import { motionOff } from './ui';

const outQuart = (t: number) => 1 - (1 - t) ** 4;

/**
 * Counts a number up from 0 -> target (ease-out quart) the first time `active` is true,
 * then tracks live edits immediately.
 */
export function useAnimeCountUp(target: number, active = true, duration = 680): number {
  const [shown, setShown] = useState(() => (motionOff() ? target : 0));
  const hasRun = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (hasRun.current || motionOff() || target === 0) {
      hasRun.current = true;
      setShown(target);
      return;
    }
    hasRun.current = true;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      setShown(t < 1 ? target * outQuart(t) : target);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, active, duration]);

  return shown;
}

/** Staggers `[data-scan-item]` children inside `containerRef` when `triggerKey` changes. */
export function useStaggerScanItems(containerRef: React.RefObject<HTMLElement | null>, triggerKey: unknown) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root || motionOff()) return;
    const items = root.querySelectorAll<HTMLElement>('[data-scan-item]');
    if (!items.length || typeof items[0]!.animate !== 'function') return;
    const anims = Array.from(items, (el, i) =>
      el.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 280, delay: 40 + i * 32, easing: 'cubic-bezier(0.25, 1, 0.5, 1)', fill: 'backwards' },
      ),
    );
    return () => anims.forEach((a) => a.cancel());
  }, [containerRef, triggerKey]);
}

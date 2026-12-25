import { useEffect, useRef, useState } from 'react';

const still = () =>
  typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Eases a number from what it was to what it is now. The first value shows at once (nothing counts up on load). */
export function useCountTo(value: number, ms = 520): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (still()) {
      from.current = value;
      setShown(value);
      return;
    }
    let raf = 0;
    let t0 = 0;
    const step = (t: number) => {
      t0 ||= t;
      const p = Math.min(1, (t - t0) / ms);
      const v = p === 1 ? value : start + (value - start) * (1 - (1 - p) ** 3);
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Tabs in the background get no animation frames: land on the real number anyway.
    const late = setTimeout(() => {
      from.current = value;
      setShown(value);
    }, ms + 400);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
    };
  }, [value, ms]);
  return shown;
}

/** A figure that counts to its new value when it changes. Screen readers only get the final value. */
export function Count({ value, format = (n) => String(Math.round(n)), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const shown = useCountTo(value);
  return (
    <span className={className}>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

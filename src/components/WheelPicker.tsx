import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent } from 'react';

/**
 * One column of an iOS-style wheel (UIDatePicker look): a scroll-snapped list painted as a 3D drum.
 * Items above and below the middle tilt away (rotateX) and fade; the middle row sits on the grey band
 * drawn by the parent. `loop` repeats the items so hours / minutes / days feel endless.
 */
export const WHEEL_ITEM_H = 32;
const VISIBLE = 7;
export const WHEEL_H = WHEEL_ITEM_H * VISIBLE; // 224
const PAD = (WHEEL_H - WHEEL_ITEM_H) / 2; // 96
const STEP_DEG = 18; // angle between rows on the drum
const RADIUS = WHEEL_ITEM_H / ((STEP_DEG * Math.PI) / 180); // ~102px
const LOOP_TARGET = 600; // rows rendered for a looping column

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function WheelPicker({
  items,
  index,
  onChange,
  loop = false,
  align = 'center',
  className,
  'aria-label': ariaLabel,
}: {
  items: string[];
  index: number;
  /** `steps` = rows moved since the last stop (signed; lets a 12h hour wheel flip AM / PM). */
  onChange: (i: number, steps: number) => void;
  loop?: boolean;
  align?: 'left' | 'center' | 'right';
  className?: string;
  'aria-label'?: string;
}) {
  const len = items.length;
  const copies = loop && len > 0 ? Math.max(3, Math.ceil(LOOP_TARGET / len) | 1) : 1;
  const mid = Math.floor(copies / 2);
  const total = len * copies;

  const scroller = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  const raf = useRef(0);
  const settleTimer = useRef(0);
  const touching = useRef(false);
  const userActive = useRef(false);
  const lastCentre = useRef(-1);
  const settledDisp = useRef(0);
  const mounted = useRef(false);
  const indexRef = useRef(index);
  indexRef.current = index;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const clampIdx = (i: number) => Math.min(Math.max(i, 0), Math.max(len - 1, 0));

  /** Paint the drum: only rows near the middle are touched. */
  const paint = useCallback(() => {
    raf.current = 0;
    const el = scroller.current;
    if (!el) return;
    const centre = el.scrollTop / WHEEL_ITEM_H;
    const near = Math.round(centre);
    for (let i = Math.max(0, near - 8); i <= Math.min(total - 1, near + 8); i++) {
      const row = rows.current[i];
      if (!row) continue;
      const d = i - centre;
      const deg = d * STEP_DEG;
      if (Math.abs(deg) >= 90) {
        row.style.visibility = 'hidden';
        continue;
      }
      const rad = (deg * Math.PI) / 180;
      const y = RADIUS * Math.sin(rad) - d * WHEEL_ITEM_H;
      row.style.visibility = 'visible';
      row.style.transform = `perspective(800px) translateY(${y.toFixed(2)}px) rotateX(${(-deg).toFixed(2)}deg)`;
      row.style.opacity = (0.15 + 0.85 * Math.pow(Math.cos(rad), 2)).toFixed(3);
    }
    if (near !== lastCentre.current) {
      if (lastCentre.current !== -1 && userActive.current) {
        try {
          navigator.vibrate?.(1);
        } catch {
          /* not supported */
        }
      }
      lastCentre.current = near;
    }
  }, [total]);

  const schedulePaint = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(paint);
  }, [paint]);

  /** Scroll so logical index `i` is in the middle, using the copy nearest to where the wheel is now. */
  const scrollToLogical = useCallback(
    (i: number, smooth: boolean) => {
      const el = scroller.current;
      if (!el || len === 0) return;
      let target = i;
      if (loop) {
        const cur = Math.round(el.scrollTop / WHEEL_ITEM_H);
        const base = Math.floor(cur / len) * len;
        const options = [base - len + i, base + i, base + len + i].filter((t) => t >= 0 && t < total);
        target = options.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a), mid * len + i);
      }
      const top = target * WHEEL_ITEM_H;
      if (Math.abs(el.scrollTop - top) < 1) return;
      if (smooth && !prefersReducedMotion() && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
      else el.scrollTop = top;
      schedulePaint();
    },
    [len, loop, mid, total, schedulePaint],
  );

  /** The wheel stopped: report the row in the middle and re-centre a looping column. */
  const settle = useCallback(() => {
    const el = scroller.current;
    if (!el || len === 0 || touching.current) return;
    const disp = Math.round(el.scrollTop / WHEEL_ITEM_H);
    const logical = loop ? ((disp % len) + len) % len : clampIdx(disp);
    const steps = disp - settledDisp.current;
    settledDisp.current = disp;
    if (loop && (disp < len || disp >= total - len || Math.abs(disp - (mid * len + logical)) > len * 2)) {
      el.scrollTop = (mid * len + logical) * WHEEL_ITEM_H;
      lastCentre.current = mid * len + logical;
      settledDisp.current = mid * len + logical;
      schedulePaint();
    }
    userActive.current = false;
    if (logical !== indexRef.current) onChangeRef.current(logical, steps);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [len, loop, mid, total, schedulePaint]);

  // Place the wheel on first render and whenever the number of rows changes (e.g. 31 -> 30 days).
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || len === 0) return;
    const i = clampIdx(indexRef.current);
    el.scrollTop = ((loop ? mid * len : 0) + i) * WHEEL_ITEM_H;
    settledDisp.current = (loop ? mid * len : 0) + i;
    lastCentre.current = -1;
    paint();
    mounted.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [len, loop, mid]);

  // Follow the value when the parent changes it (clamping to min / max springs the wheel back).
  useEffect(() => {
    if (!mounted.current || touching.current) return;
    const el = scroller.current;
    if (!el || len === 0) return;
    const disp = Math.round(el.scrollTop / WHEEL_ITEM_H);
    const logical = loop ? ((disp % len) + len) % len : clampIdx(disp);
    if (logical !== index) scrollToLogical(clampIdx(index), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      schedulePaint();
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(settle, 140);
    };
    const onScrollEnd = () => {
      window.clearTimeout(settleTimer.current);
      settle();
    };
    const onTouchStart = () => {
      touching.current = true;
      userActive.current = true;
    };
    const onTouchEnd = () => {
      touching.current = false;
      window.clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(settle, 140);
    };
    const onWheel = () => {
      userActive.current = true;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', onScrollEnd);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', onScrollEnd);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(settleTimer.current);
      if (raf.current) cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [schedulePaint, settle]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (len === 0) return;
    let next: number | null = null;
    if (e.key === 'ArrowUp') next = loop ? (index - 1 + len) % len : clampIdx(index - 1);
    else if (e.key === 'ArrowDown') next = loop ? (index + 1) % len : clampIdx(index + 1);
    else if (e.key === 'Home' && !loop) next = 0;
    else if (e.key === 'End' && !loop) next = len - 1;
    if (next == null) return;
    e.preventDefault();
    if (next !== index) onChange(next, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : next - index);
  };

  const rowList = useMemo(() => {
    const out: { key: number; label: string; logical: number }[] = [];
    for (let c = 0; c < copies; c++) for (let i = 0; i < len; i++) out.push({ key: c * len + i, label: items[i] ?? '', logical: i });
    return out;
  }, [copies, len, items]);

  const alignCls = align === 'left' ? 'justify-start' : align === 'right' ? 'justify-end' : 'justify-center';

  return (
    <div
      ref={scroller}
      role="spinbutton"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuenow={index}
      aria-valuemin={0}
      aria-valuemax={Math.max(len - 1, 0)}
      aria-valuetext={items[index] ?? ''}
      onKeyDown={onKeyDown}
      className={[
        'wheel-col scrollbar-none relative min-w-0 snap-y snap-mandatory overflow-y-auto overscroll-contain outline-none',
        className ?? '',
      ].join(' ')}
      style={{
        height: WHEEL_H,
        touchAction: 'pan-y',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 30%, #000 70%, transparent 100%)',
        maskImage: 'linear-gradient(to bottom, transparent 0, #000 30%, #000 70%, transparent 100%)',
      }}
    >
      <div style={{ paddingTop: PAD, paddingBottom: PAD }}>
        {rowList.map((r) => (
          <div
            key={r.key}
            ref={(n) => {
              rows.current[r.key] = n;
            }}
            aria-hidden="true"
            onClick={() => {
              userActive.current = true;
              const el = scroller.current;
              if (!el) return;
              const top = r.key * WHEEL_ITEM_H;
              if (!prefersReducedMotion() && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
              else {
                el.scrollTop = top;
                schedulePaint();
              }
            }}
            className={`flex snap-center items-center whitespace-nowrap px-2 tabular-nums ${alignCls}`}
            style={{ height: WHEEL_ITEM_H, backfaceVisibility: 'hidden' }}
          >
            {r.label}
          </div>
        ))}
      </div>
    </div>
  );
}

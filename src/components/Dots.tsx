// The dot board: every figure, gauge and spinner in the app is drawn with these.
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { brailleCells, dotPath, figureParts, glyphCells, gridOrder, litCount, SPINNER_FRAMES, type Cell } from '@/lib/dots';
import { useCountTo } from './Count';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const D = 0.7; // a dot is 70% of its place

/** A path of round dots in the colour of the text around it. */
function Dots({ cells, size = D }: { cells: readonly Cell[]; size?: number }) {
  return <path d={dotPath(cells)} fill="none" stroke="currentColor" strokeWidth={size} strokeLinecap="round" />;
}

const PITCH = { sm: 2.5, md: 3.25, lg: 4.25, xl: 5.5 } as const;
const WORDS = { sm: 'text-[13px]', md: 'text-[15px]', lg: 'text-[15px]', xl: 'text-[17px]' } as const;
export type FigureSize = keyof typeof PITCH;

/** A headline figure in dots. Words and units around the number stay as text: "RM 1,240", "12 days". */
export function Figure({ children: text, size = 'lg', className }: { children: string; size?: FigureSize; className?: string }) {
  const parts = useMemo(() => figureParts(text), [text]);
  const p = PITCH[size];
  return (
    <span className={cx('inline-flex max-w-full items-end gap-1.5', className)}>
      <span className="contents" aria-hidden="true">
        {parts.map((x, i) => {
          if (!x.dots) return x.text.trim() ? <span key={i} className={cx('shrink-0 font-medium leading-none text-ink-2', WORDS[size])}>{x.text.trim()}</span> : null;
          const { cells, width } = glyphCells(x.text);
          return (
            <svg key={i} viewBox={`0 0 ${width} 7`} className="block h-auto min-w-0 max-w-full overflow-visible" style={{ width: width * p }}>
              {/* Figures are read, not counted: their dots nearly touch. */}
              <Dots cells={cells} size={0.86} />
            </svg>
          );
        })}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** A dotted figure that counts to its new value. Screen readers only get the final one. */
export function CountFigure({ value, format = (n) => String(Math.round(n)), size, className }: { value: number; format?: (n: number) => string; size?: FigureSize; className?: string }) {
  const shown = useCountTo(value);
  return (
    <span className={cx('inline-flex max-w-full', className)}>
      <span aria-hidden="true" className="contents">
        <Figure size={size}>{format(shown)}</Figure>
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

export type Tone = 'lit' | 'hot' | 'bad' | 'quiet';
export const TONE: Record<Tone, string> = { lit: 'text-lit', hot: 'text-hot', bad: 'text-danger', quiet: 'text-ink-3' };

/**
 * A level as lit dots. It stands and fills upwards (`up`), or lies down and fills along (`right`).
 * `live`: it follows a finger, so nothing eases. Without it a change counts through the dots.
 * `edge`: that many of the last lit dots are gold, to show where the level is now.
 * `cells`: the dots of a shape, in the order they fill, instead of a full block of `cols` by `rows`.
 */
export function Gauge({ fill, cols = 5, rows = 8, cells, dot = D, dir = 'up', tone = 'lit', edge = 0, live, className }: { fill: number; cols?: number; rows?: number; cells?: readonly Cell[]; dot?: number; dir?: 'up' | 'right'; tone?: Tone; edge?: number; live?: boolean; className?: string }) {
  const order = useMemo(() => cells ?? gridOrder(cols, rows, dir), [cells, cols, rows, dir]);
  const eased = useCountTo(fill);
  const n = litCount(live ? fill : eased, order.length);
  const off = useMemo(() => dotPath(order), [order]);
  const on = useMemo(() => dotPath(order.slice(0, Math.max(0, n - edge))), [order, n, edge]);
  const now = useMemo(() => (edge ? dotPath(order.slice(Math.max(0, n - edge), n)) : ''), [order, n, edge]);
  const box = { viewBox: `0 0 ${cols} ${rows}`, fill: 'none', stroke: 'currentColor', strokeWidth: dot, strokeLinecap: 'round' as const };
  return (
    <span className={cx('relative block', className)} style={{ aspectRatio: `${cols} / ${rows}` }} aria-hidden="true">
      <svg {...box} className="absolute inset-0 size-full text-dot">
        <path d={off} />
      </svg>
      <svg {...box} style={{ '--n': dir === 'up' ? rows : cols } as CSSProperties} className={cx('absolute inset-0 size-full transition-colors duration-(--duration-base)', dir === 'up' ? 'dots-up' : 'dots-along', TONE[tone])}>
        <path d={on} />
        {now && <path d={now} className="text-hot" stroke="currentColor" />}
      </svg>
    </span>
  );
}

/** Dots walking round while something loads. Stands still when the phone asks for less motion. */
export function DotSpinner({ size = 16, className }: { size?: number; className?: string }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setFrame((f) => (f + 1) % SPINNER_FRAMES.length), 90);
    return () => window.clearInterval(id);
  }, []);
  return (
    <svg viewBox="0 0 2 4" width={size / 2} height={size} style={{ marginInline: size / 4 }} className={cx('inline-block shrink-0', className)} aria-hidden="true">
      <g opacity={0.22}>
        <Dots cells={ALL} />
      </g>
      <Dots cells={brailleCells(SPINNER_FRAMES[frame]!)} />
    </svg>
  );
}
const ALL = brailleCells('⣿');

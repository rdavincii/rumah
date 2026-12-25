// Small charts you read with a finger: slide across and the figure above the chart follows.
// Bars grow by lighting dots. Plain HTML and SVG on the app's own colours, so no chart library is loaded.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { columnAt, labelEvery, niceTicks } from '@/lib/chartScale';
import { snapRows } from '@/lib/dots';
import { Figure } from './Dots';
import { cx } from './ui';

export interface Scrub {
  /** The column being read, or null. */
  at: number | null;
  set: (i: number | null) => void;
  bind: Record<string, unknown>;
}

/** Which column a finger, a mouse or the arrow keys point at. A tap keeps its column; a second tap on it lets go. */
export function useScrub(n: number, onPick?: (i: number) => void): Scrub {
  const [raw, setRaw] = useState<number | null>(null);
  const at = raw != null && raw < n ? raw : null;
  const down = useRef<{ was: number | null; moved: boolean } | null>(null);
  const read = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return columnAt(e.clientX - r.left, r.width, n);
  };
  const move = (i: number) => {
    if (i === at) return;
    if (down.current) navigator.vibrate?.(4);
    setRaw(i);
  };
  return {
    at,
    set: setRaw,
    bind: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        down.current = { was: at, moved: false };
        move(read(e));
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType !== 'mouse' && !down.current) return;
        const i = read(e);
        if (down.current && i !== at) down.current.moved = true;
        move(i);
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const d = down.current;
        down.current = null;
        if (!d) return;
        const i = read(e);
        if (onPick) {
          onPick(i);
          setRaw(null);
        } else if (d.moved) return;
        else if (e.pointerType !== 'mouse' && d.was === i) setRaw(null);
      },
      onPointerCancel: () => {
        down.current = null;
        setRaw(null);
      },
      onPointerLeave: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === 'mouse') setRaw(null);
      },
      onBlur: () => setRaw(null),
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const cur = at ?? n;
        const to = { ArrowLeft: cur - 1, ArrowDown: cur - 1, ArrowRight: at == null ? n - 1 : cur + 1, ArrowUp: at == null ? n - 1 : cur + 1, Home: 0, End: n - 1 }[e.key];
        if (to != null) {
          e.preventDefault();
          setRaw(Math.max(0, Math.min(n - 1, to)));
        } else if (e.key === 'Escape' && at != null) {
          e.stopPropagation();
          setRaw(null);
        } else if ((e.key === 'Enter' || e.key === ' ') && onPick && at != null) {
          e.preventDefault();
          onPick(at);
        }
      },
    },
  };
}

interface FrameProps {
  scrub: Scrub;
  labels: string[];
  /** What each column says, for screen readers. */
  spoken: string[];
  label: string;
  ticks: number[];
  tickText: (v: number) => string;
  height: number;
  /** How many labels fit under the chart. */
  room?: number;
  axis?: number;
  children: (y: (v: number) => number) => ReactNode;
}

function Frame({ scrub, labels, spoken, label, ticks, tickText, height, room, axis = 38, children }: FrameProps) {
  const lo = ticks[0]!;
  const hi = ticks[ticks.length - 1]!;
  const y = (v: number) => (hi > lo ? (v - lo) / (hi - lo) : 0);
  const show = labelEvery(labels.length, room);
  const n = labels.length;
  return (
    <div className="flex select-none [-webkit-touch-callout:none]">
      <div className="relative shrink-0" style={{ width: axis, height }} aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} className="absolute left-0 translate-y-1/2 text-xs text-ink-3" style={{ bottom: `${y(t) * 100}%` }}>
            {tickText(t)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={Math.max(1, n)}
          aria-valuenow={(scrub.at ?? n - 1) + 1}
          aria-valuetext={spoken[scrub.at ?? n - 1]}
          className="relative cursor-crosshair touch-pan-y rounded-lg"
          style={{ height }}
          {...scrub.bind}
        >
          {children(y)}
        </div>
        <div className="flex pt-1.5" aria-hidden="true">
          {labels.map((l, i) => (
            <span key={i} className="relative h-4 min-w-0 flex-1">
              {(show(i) || scrub.at === i) && (
                <span className={cx('absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-xs', scrub.at === i ? 'z-10 bg-surface px-1 font-semibold text-ink' : scrub.at != null && Math.abs(scrub.at - i) * (60 / n) < 6 ? 'invisible' : 'text-ink-3')}>{l}</span>
              )}
            </span>
          ))}
        </div>
        <ul className="sr-only" aria-label={`${label}, as a list`}>
          {spoken.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function GoalLine({ at, text }: { at: number; text?: string }) {
  if (at < 0 || at > 1) return null;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-ink-2" style={{ bottom: `${at * 100}%` }}>
      {text && <span className="absolute -top-[19px] right-0 rounded-lg bg-surface px-1.5 text-xs text-ink-2">{text}</span>}
    </span>
  );
}

export interface BarPart {
  color: string;
  value: number;
}
export interface BarCol {
  label: string;
  /** What this column says when read out. */
  spoken: string;
  value: number | null;
  /** Stacked from the bottom up. Without parts the bar is one piece. */
  parts?: BarPart[];
  /** A paler bar behind this one (planned against done). */
  behind?: number;
}

/**
 * Upright bars of dots. One bar is gold (`mark`, e.g. today or the chosen month); the one under the finger turns gold too.
 */
export function Bars({
  cols,
  scrub,
  label,
  tickText = String,
  goal,
  goalText,
  mark,
  height = 144,
  room,
  axis,
}: {
  cols: BarCol[];
  scrub: Scrub;
  label: string;
  tickText?: (v: number) => string;
  goal?: number;
  goalText?: string;
  mark?: number;
  height?: number;
  room?: number;
  axis?: number;
}) {
  const top = Math.max(goal ?? 0, ...cols.map((c) => Math.max(c.value ?? 0, c.behind ?? 0)));
  const ticks = niceTicks(0, top || 1);
  // Many columns get smaller dots. The plot is always a whole number of dots high.
  const pitch = cols.length > 46 ? 4 : cols.length > 32 ? 6 : 8;
  const rows = Math.round(height / pitch);
  return (
    <Frame scrub={scrub} labels={cols.map((c) => c.label)} spoken={cols.map((c) => c.spoken)} label={label} ticks={ticks} tickText={tickText} height={rows * pitch} room={room} axis={axis}>
      {(y) => (
        <>
          <div className="absolute inset-0 flex overflow-hidden" aria-hidden="true">
            {cols.map((c, i) => {
              const on = scrub.at === i;
              const dim = scrub.at != null && !on;
              const drop = (v: number) => ({ transform: `translateY(${(1 - snapRows(y(v), rows)) * 100}%)` });
              let sum = 0;
              const parts = c.parts?.map((p) => ({ ...p, top: (sum += p.value) }));
              return (
                <span key={i} className="relative flex h-full min-w-0 flex-1 justify-center">
                  <span
                    className={cx('dot-mask relative block h-full overflow-hidden bg-dot transition-opacity duration-(--duration-fast)', dim && 'opacity-40')}
                    style={{ '--p': `${pitch}px`, width: `min(round(down, 100% - 1px, ${pitch}px), ${pitch * 3}px)`, minWidth: pitch } as CSSProperties}
                  >
                    {!!c.behind && <span className="fill absolute inset-0 bg-lit-2" style={drop(c.behind)} />}
                    {parts
                      ? [...parts].reverse().map((p, k) => <span key={p.color + k} className="fill absolute inset-0" style={{ background: p.color, ...drop(p.top) }} />)
                      : c.value != null && c.value > 0 && <span className={cx('fill absolute inset-0', i === mark || on ? 'bg-hot' : 'bg-lit')} style={drop(c.value)} />}
                  </span>
                </span>
              );
            })}
          </div>
          {goal != null && goal > 0 && <GoalLine at={y(goal)} text={scrub.at == null ? goalText : undefined} />}
        </>
      )}
    </Frame>
  );
}

export interface LinePoint {
  label: string;
  spoken: string;
  value: number | null;
}

/** One line over time. A thin upright line follows the finger to the nearest point. */
export function LineGraph({
  points,
  scrub,
  label,
  tickText = String,
  goal,
  goalText,
  domain,
  ticks: given,
  height = 132,
  room = 5,
  axis,
}: {
  points: LinePoint[];
  scrub: Scrub;
  label: string;
  tickText?: (v: number) => string;
  goal?: number;
  goalText?: string;
  domain?: [number, number];
  ticks?: number[];
  height?: number;
  room?: number;
  axis?: number;
}) {
  const vals = points.flatMap((p) => (p.value == null ? [] : [p.value]));
  const lo = domain?.[0] ?? Math.min(...vals, goal ?? Infinity);
  const hi = domain?.[1] ?? Math.max(...vals, goal ?? -Infinity);
  const pad = domain ? 0 : Math.max((hi - lo) * 0.12, Math.abs(hi) * 0.01, 0.01);
  const ticks = given ?? niceTicks(Math.max(lo >= 0 ? 0 : -Infinity, lo - pad), hi + pad);
  const n = points.length;
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const last = points.reduce((m, p, i) => (p.value != null ? i : m), -1);
  return (
    <Frame scrub={scrub} labels={points.map((p) => p.label)} spoken={points.map((p) => p.spoken)} label={label} ticks={ticks} tickText={tickText} height={height} room={room} axis={axis}>
      {(y) => {
        const d = points.flatMap((p, i) => (p.value == null ? [] : [`${x(i).toFixed(2)} ${((1 - y(p.value)) * 100).toFixed(2)}`]));
        const dot = scrub.at != null && points[scrub.at]?.value != null ? scrub.at : last;
        return (
          <>
            <span aria-hidden="true" className="dot-field absolute inset-0" />
            {goal != null && <GoalLine at={y(goal)} text={scrub.at == null ? goalText : undefined} />}
            {scrub.at != null && <span aria-hidden="true" className="absolute inset-y-0 w-px bg-ink-3" style={{ left: `${x(scrub.at)}%` }} />}
            <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={`M${d.join('L')}`} fill="none" stroke="var(--hot)" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {n <= 14 &&
              points.map((p, i) =>
                p.value == null || i === dot ? null : (
                  <span key={i} aria-hidden="true" className="absolute size-1.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-hot" style={{ left: `${x(i)}%`, bottom: `${y(p.value) * 100}%` }} />
                ),
              )}
            {dot >= 0 && (
              <span
                aria-hidden="true"
                className="absolute size-3 -translate-x-1/2 translate-y-1/2 rounded-full bg-hot ring-[3px] ring-surface"
                style={{ left: `${x(dot)}%`, bottom: `${y(points[dot]!.value!) * 100}%` }}
              />
            )}
          </>
        );
      }}
    </Frame>
  );
}

/** The figure a chart is read by. It shows the summary at rest and the touched column while you slide. */
export function Readout({ figure, note, aside }: { figure: ReactNode; note: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="flex min-h-[30px] items-end">
          {typeof figure !== 'string' && typeof figure !== 'number' ? figure : /\d/.test(String(figure)) ? <Figure>{String(figure)}</Figure> : <span className="text-xl font-semibold leading-none">{figure}</span>}
        </p>
        <p className="mt-2 min-h-[18px] text-[13px] leading-[18px] text-ink-3">{note}</p>
      </div>
      {aside}
    </div>
  );
}

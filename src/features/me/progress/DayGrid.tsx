// Twelve weeks of days, one dot each. Slide a finger over them to read a day.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Readout } from '@/components/Chart';
import { cn } from '@/features/me/ui/cn';
import type { LocalDate } from '@/lib/me/dates';

export interface DaySquare {
  date: LocalDate;
  /** How many habits were done, or null for a day still to come. */
  n: number | null;
  /** Their share of what was due, 0 to 1. */
  share: number;
}

export function DayGrid({ weeks, say, figure, note }: { weeks: DaySquare[][]; /** A date in words. */ say: (d: LocalDate) => string; figure: string; note: string }) {
  const days = weeks.flat();
  const last = days.reduce((m, d, i) => (d.n != null ? i : m), 0);
  const [at, setAt] = useState<number | null>(null);
  const held = useRef(false);
  const read = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const col = Math.max(0, Math.min(weeks.length - 1, Math.floor(((e.clientX - r.left) / r.width) * weeks.length)));
    const row = Math.max(0, Math.min(6, Math.floor(((e.clientY - r.top) / r.height) * 7)));
    setAt(Math.min(last, col * 7 + row));
  };
  const words = (i: number) => {
    const d = days[i]!;
    return `${say(d.date)}: ${d.n ? `${d.n} ${d.n === 1 ? 'habit' : 'habits'} done` : 'nothing done'}`;
  };
  const cur = at == null ? null : days[at]!;
  return (
    <>
      <Readout figure={cur ? String(cur.n ?? 0) : figure} note={cur ? `${cur.n === 1 ? 'habit' : 'habits'} done on ${say(cur.date)}` : note} />
      <div
        role="slider"
        tabIndex={0}
        aria-label="Habits done each day"
        aria-valuemin={1}
        aria-valuemax={last + 1}
        aria-valuenow={(at ?? last) + 1}
        aria-valuetext={words(at ?? last)}
        className="grid max-w-md cursor-crosshair touch-pan-y select-none grid-flow-col grid-rows-7 rounded-lg"
        style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
        onPointerDown={(e) => {
          held.current = true;
          read(e);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || held.current) read(e);
        }}
        onPointerUp={() => (held.current = false)}
        onPointerCancel={() => {
          held.current = false;
          setAt(null);
        }}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e: KeyboardEvent) => {
          const from = at ?? last;
          const to = { ArrowLeft: from - 7, ArrowRight: from + 7, ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: last }[e.key];
          if (to != null) {
            e.preventDefault();
            setAt(Math.max(0, Math.min(last, to)));
          } else if (e.key === 'Escape') setAt(null);
        }}
      >
        {days.map((d, i) => (
          <span key={d.date} className="p-[14%]" aria-hidden="true">
            <span
              className={cn('block aspect-square rounded-full', d.n == null ? 'invisible' : d.share >= 1 ? 'bg-hot' : 'bg-dot', at === i && 'ring-2 ring-ink ring-offset-2 ring-offset-surface')}
              style={d.share > 0 && d.share < 1 ? { background: `color-mix(in oklab, var(--lit) ${Math.round(30 + d.share * 65)}%, var(--dot))` } : undefined}
            />
          </span>
        ))}
      </div>
    </>
  );
}

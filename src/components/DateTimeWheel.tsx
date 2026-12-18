// iPhone-style scroll wheel for picking a day and a time in one place
// ("Today | 10 | 29 | AM"), like the date & time picker in Apple's Calendar.
import { useEffect, useMemo, useRef } from 'react';
import { cx } from './ui';

const ITEM = 36;
const VISIBLE = 5;
const PAD = ((VISIBLE - 1) / 2) * ITEM;

function WheelColumn({
  items,
  index,
  onChange,
  label,
  className,
  align = 'center',
}: {
  items: readonly string[];
  index: number;
  onChange: (i: number) => void;
  label: string;
  className?: string;
  align?: 'left' | 'center' | 'right';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const busy = useRef(false);

  // Keep the wheel on the picked item when it changes from outside.
  useEffect(() => {
    const el = ref.current;
    if (!el || busy.current) return;
    if (Math.abs(el.scrollTop - index * ITEM) > 1) el.scrollTop = index * ITEM;
  }, [index, items.length]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function onScroll() {
    busy.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      busy.current = false;
      const el = ref.current;
      if (!el) return;
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM)));
      if (i !== index) {
        navigator.vibrate?.(4);
        onChange(i);
      }
    }, 110);
  }

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const i = Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
          ref.current?.scrollTo({ top: i * ITEM, behavior: 'smooth' });
        }
      }}
      className={cx(
        'relative z-10 snap-y snap-mandatory overflow-y-scroll overscroll-contain outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
      style={{
        height: ITEM * VISIBLE,
        maskImage: 'linear-gradient(to bottom, transparent, #000 30%, #000 70%, transparent)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 30%, #000 70%, transparent)',
      }}
    >
      <div style={{ height: PAD }} aria-hidden="true" />
      {items.map((t, i) => (
        <div
          key={`${t}-${i}`}
          role="option"
          aria-selected={i === index}
          onClick={() => ref.current?.scrollTo({ top: i * ITEM, behavior: 'smooth' })}
          className={cx(
            'flex snap-center items-center whitespace-nowrap px-2 text-[20px] tabular-nums transition-colors',
            align === 'left' ? 'justify-start' : align === 'right' ? 'justify-end' : 'justify-center',
            i === index ? 'text-ink' : 'text-ink-3',
          )}
          style={{ height: ITEM }}
        >
          {t}
        </div>
      ))}
      <div style={{ height: PAD }} aria-hidden="true" />
    </div>
  );
}

const DAY = 86400000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isoAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const msOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

function dayText(iso: string, today: string): string {
  if (iso === today) return 'Today';
  const d = new Date(msOf(iso));
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return sameYear
    ? `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`
    : `${d.getUTCDate()} ${MO[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "10:29 AM" from "HH:mm". */
export function time12(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const HALVES = ['AM', 'PM'];

/**
 * Day + hour + minute + AM/PM wheels. Days run back two years (or from `min`) and stop at `max` (today).
 * `dateOnly` shows just the day wheel (e.g. a bill's due date); `today` labels "Today" when `max` is in the future.
 */
export function DateTimeWheel({
  date,
  time,
  max,
  min,
  today,
  dateOnly,
  onChange,
}: {
  date: string;
  time: string;
  max: string;
  min?: string;
  today?: string;
  dateOnly?: boolean;
  onChange: (date: string, time: string) => void;
}) {
  const days = useMemo(() => {
    let end = msOf(max);
    let start = min ? msOf(min) : end - 730 * DAY;
    if (date && msOf(date) < start) start = msOf(date);
    if (date && msOf(date) > end) end = msOf(date);
    const out: string[] = [];
    for (let t = start; t <= end; t += DAY) out.push(isoAt(t));
    return out;
  }, [max, min, date]);
  const todayIso = today ?? max;
  const dayLabels = useMemo(() => days.map((d) => dayText(d, todayIso)), [days, todayIso]);
  const dayIdx = Math.max(0, days.indexOf(date));

  // Latest picked values, so two wheels settling at once don't undo each other.
  const cur = useRef({ date, time });
  cur.current = { date, time };
  const emit = (next: { date?: string; time?: string }) => {
    cur.current = { ...cur.current, ...next };
    onChange(cur.current.date, cur.current.time);
  };

  const [h = 12, m = 0] = (time || '12:00').split(':').map(Number);
  const hourIdx = ((h + 11) % 12);
  const pm = h >= 12;

  // Each wheel changes only its own part of the time.
  const setPart = (part: { hour12?: number; minute?: number; isPm?: boolean }) => {
    const [ch = 12, cm = 0] = (cur.current.time || '12:00').split(':').map(Number);
    const hour12 = part.hour12 ?? ((ch + 11) % 12) + 1;
    const minute = part.minute ?? cm;
    const isPm = part.isPm ?? ch >= 12;
    const hh = (hour12 % 12) + (isPm ? 12 : 0);
    emit({ time: `${String(hh).padStart(2, '0')}:${String(minute).padStart(2, '0')}` });
  };

  return (
    <div className="relative flex items-stretch px-2 py-1">
      <div
        className="pointer-events-none absolute inset-x-2 rounded-lg bg-surface"
        style={{ top: 4 + PAD, height: ITEM }}
        aria-hidden="true"
      />
      <WheelColumn label="Day" items={dayLabels} index={dayIdx} onChange={(i) => emit({ date: days[i] ?? cur.current.date })} className="flex-[2.2]" align={dateOnly ? 'center' : 'right'} />
      {!dateOnly && (
        <>
      <WheelColumn label="Hour" items={HOURS} index={hourIdx} onChange={(i) => setPart({ hour12: i + 1 })} className="flex-1" align="right" />
      <WheelColumn label="Minute" items={MINUTES} index={m} onChange={(i) => setPart({ minute: i })} className="flex-1" align="left" />
      <WheelColumn label="AM or PM" items={HALVES} index={pm ? 1 : 0} onChange={(i) => setPart({ isPm: i === 1 })} className="flex-1" />
        </>
      )}
    </div>
  );
}

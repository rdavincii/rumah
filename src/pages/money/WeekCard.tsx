import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, cx } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import { weekSummary } from '@/lib/money';
import type { Entry } from './model';
import { pct, weekDaily } from './model';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function shiftIsoDays(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** "This week" / past weeks vs the week before, with Mon–Sun mini bars and left/right arrows. */
export function WeekCard({ entries, today }: { entries: Entry[]; today: string }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const anchor = useMemo(() => {
    if (weekOffset === 0) return today;
    // For past weeks, anchor on Sunday of that week so all 7 days (Mon–Sun) are counted and compared against the full prior week.
    const cur = weekSummary(entries, today);
    return shiftIsoDays(cur.end, weekOffset * 7);
  }, [entries, today, weekOffset]);

  const w = useMemo(() => {
    const s = weekSummary(entries, anchor);
    // Daily bars computed locally (robust to the index sign in lib weekSummary).
    return { ...s, dailySen: weekDaily(entries, s.start) };
  }, [entries, anchor]);
  const change = pct(w.totalSen, w.lastWeekSen);
  const max = Math.max(1, ...w.dailySen);
  const todayIdx =
    weekOffset === 0
      ? DAY_NAMES.length - 1 - Math.max(0, Math.min(6, Math.round((Date.parse(w.end) - Date.parse(today)) / 86400000)))
      : 6;
  const heading =
    weekOffset === 0
      ? 'This week'
      : weekOffset === -1
        ? `Last week (${formatDate(w.start)} – ${formatDate(w.end)})`
        : `${formatDate(w.start)} – ${formatDate(w.end)}`;
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setWeekOffset((v) => v - 1)}
              className="-ml-1 flex h-6 w-6 items-center justify-center rounded-full bg-muted text-ink-2 active:opacity-60"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() => weekOffset !== 0 && setWeekOffset(0)}
              className={cx('text-sm font-medium', weekOffset === 0 ? 'text-ink-3' : 'text-accent')}
            >
              {heading}
            </button>
            <button
              type="button"
              aria-label="Next week"
              disabled={weekOffset >= 0}
              onClick={() => setWeekOffset((v) => Math.min(0, v + 1))}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-ink-2 active:opacity-60 disabled:opacity-35"
            >
              <ChevronRight size={14} />
            </button>
          </div>
          <p className="mt-0.5 font-rounded text-[22px] font-semibold leading-tight tracking-tight tabular-nums">{formatRM(w.totalSen)}</p>
          <p className="mt-0.5 truncate text-xs text-ink-3">
            {w.topCategory ? `Most on ${w.topCategory.name} · ${formatRM(w.topCategory.sen)}` : weekOffset === 0 ? 'Nothing spent yet this week' : 'Nothing spent this week'}
          </p>
        </div>
        {change != null && (
          <span className={cx('shrink-0 text-[13px] font-medium tabular-nums', change > 0 ? 'text-warn' : 'text-ok')}>
            {change > 0 ? '+' : '−'}{Math.abs(change)}%
            <span className="text-ink-3"> {weekOffset === 0 ? 'vs last week' : 'vs week before'}</span>
          </span>
        )}
      </div>
      <div className="mt-3 flex h-12 items-end gap-1.5" role="img" aria-label={`Spending by day: ${w.dailySen.map((s, i) => `${DAY_NAMES[i]} ${formatRM(s)}`).join(', ')}`}>
        {w.dailySen.map((s, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <div className="flex w-full flex-1 items-end justify-center">
              <div
                className={cx('w-full max-w-7 rounded-[3px]', weekOffset === 0 && i === todayIdx ? 'bg-accent' : i > todayIdx ? 'bg-muted' : 'bg-ink-3/45')}
                style={{ height: `${Math.max(s > 0 ? 8 : 4, (s / max) * 100)}%` }}
              />
            </div>
            <span className={cx('text-[11px]', weekOffset === 0 && i === todayIdx ? 'font-semibold text-ink' : 'text-ink-3')}>{DAYS[i]}</span>
          </div>
        ))}
      </div>
      {change != null && (
        <p className="mt-2 text-[12px] text-ink-3 tabular-nums">
          {weekOffset === 0 ? 'Same days last week' : 'Previous week'} {formatRM(w.lastWeekSen)}
        </p>
      )}
    </Card>
  );
}

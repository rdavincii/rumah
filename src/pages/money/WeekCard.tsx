import { useMemo } from 'react';
import { Card, cx } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import { weekSummary } from '@/lib/money';
import type { Entry } from './model';
import { pct, weekDaily } from './model';

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** "This week" vs the same days last week, with Mon–Sun mini bars. */
export function WeekCard({ entries, today }: { entries: Entry[]; today: string }) {
  const w = useMemo(() => {
    const s = weekSummary(entries, today);
    // Daily bars computed locally (robust to the index sign in lib weekSummary).
    return { ...s, dailySen: weekDaily(entries, s.start) };
  }, [entries, today]);
  const change = pct(w.totalSen, w.lastWeekSen);
  const max = Math.max(1, ...w.dailySen);
  const todayIdx = DAY_NAMES.length - 1 - Math.max(0, Math.min(6, Math.round((Date.parse(w.end) - Date.parse(today)) / 86400000)));
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-ink-3">This week</p>
          <p className="font-rounded text-[22px] font-semibold leading-tight tracking-tight tabular-nums">{formatRM(w.totalSen)}</p>
          <p className="mt-0.5 truncate text-xs text-ink-3">
            {w.topCategory ? `Most on ${w.topCategory.name} · ${formatRM(w.topCategory.sen)}` : 'Nothing spent yet this week'}
          </p>
        </div>
        {change != null && (
          <span className={cx('shrink-0 text-[13px] font-medium tabular-nums', change > 0 ? 'text-warn' : 'text-ok')}>
            {change > 0 ? '+' : '−'}{Math.abs(change)}%
            <span className="text-ink-3"> vs last week</span>
          </span>
        )}
      </div>
      <div className="mt-3 flex h-12 items-end gap-1.5" role="img" aria-label={`Spending by day: ${w.dailySen.map((s, i) => `${DAY_NAMES[i]} ${formatRM(s)}`).join(', ')}`}>
        {w.dailySen.map((s, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <div className="flex w-full flex-1 items-end justify-center">
              <div
                className={cx('w-full max-w-7 rounded-[3px]', i === todayIdx ? 'bg-accent' : i > todayIdx ? 'bg-muted' : 'bg-ink-3/45')}
                style={{ height: `${Math.max(s > 0 ? 8 : 4, (s / max) * 100)}%` }}
              />
            </div>
            <span className={cx('text-[11px]', i === todayIdx ? 'font-semibold text-ink' : 'text-ink-3')}>{DAYS[i]}</span>
          </div>
        ))}
      </div>
      {change != null && <p className="mt-2 text-[12px] text-ink-3 tabular-nums">Same days last week {formatRM(w.lastWeekSen)}</p>}
    </Card>
  );
}

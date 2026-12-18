import { Link } from 'react-router-dom';
import { ChevronRight, ListChecks } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { useRows, useSettings } from '@/lib/me/data';
import { levelProgress } from '@/lib/me/xp';
import { useTodayStats } from './useTodayStats';

/** One line on Today that sums up the Me tab (habits, check-in, level) and opens it. The full cards live on Me. */
export function TodayMeSummary() {
  const { gamification, minutesNow } = useSettings();
  const { done, due, checkin, data } = useTodayStats();
  const xp = useRows('xp_events').reduce((s, e) => s + e.xp, 0);

  const habits = data.active.length === 0 ? 'No habits' : due > 0 ? `Habits ${done}/${due}` : 'No habits due';
  const evening = minutesNow >= 17 * 60;
  const check = evening
    ? checkin?.evening_completed_at ? 'Evening done' : 'Evening check-in'
    : checkin?.morning_completed_at ? 'Morning done' : 'Morning check-in';
  const parts = [habits, check, gamification ? `Lv ${levelProgress(xp).level}` : null].filter(Boolean);

  return (
    <Link to="/me" className="press block" aria-label={`Me: ${parts.join(', ')}`}>
      <Card className="flex min-h-14 items-center gap-3 px-4 py-3">
        <ListChecks size={18} className="shrink-0 text-ink-3" aria-hidden />
        <p className="min-w-0 flex-1 truncate text-[15px] tabular-nums">
          {parts.map((p, i) => (
            <span key={p as string} className={i === 0 ? 'text-ink' : 'text-ink-2'}>
              {i > 0 && <span className="px-1.5 text-ink-3" aria-hidden>·</span>}
              {p}
            </span>
          ))}
        </p>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
      </Card>
    </Link>
  );
}

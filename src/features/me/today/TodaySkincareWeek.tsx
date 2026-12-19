import { ChevronRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSettings } from '@/lib/me/data';
import { weekdayOf } from '@/lib/me/dates';
import { STEP_ACTIVE_NAME, mainActive } from '@/lib/me/skincareRoutine';
import { useSkincare } from '@/features/me/skincare/skincareData';
import { WeekStrip } from '@/features/me/skincare/WeekStrip';
import { TodaySkincare } from './TodaySkincare';

/** Skincare on the Me page: this week's rotation, tap a morning or night to mark it done. Falls back to the set-up card. */
export function TodaySkincareWeek() {
  const { today } = useSettings();
  const s = useSkincare();
  if (!s.configured) return <TodaySkincare />;
  const night = mainActive(s.routines.pm, weekdayOf(today), s.paused);
  return (
    <WeekStrip
      compact
      cfg={s.cfg}
      on={s.on}
      routines={s.routines}
      paused={s.paused}
      header={
        <Link to="/me/skincare" className="press -m-1 flex min-h-11 items-center gap-2 rounded-xl p-1">
          <Sparkles size={16} className="shrink-0 text-accent" aria-hidden />
          <span className="text-[15px] font-semibold">Skincare</span>
          <span className="ml-auto truncate text-xs text-ink-2">Tonight: {night ? STEP_ACTIVE_NAME[night] : 'basics'}</span>
          <ChevronRight size={16} className="shrink-0 text-ink-2" aria-hidden />
        </Link>
      }
    />
  );
}

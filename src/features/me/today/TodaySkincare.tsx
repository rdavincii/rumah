import { Check, ChevronRight, Droplets, Moon, Sparkles, Sun } from 'lucide-react';
import { logSkincare } from '@/lib/me/actions';
import { Link } from 'react-router-dom';
import { Card } from '@/features/me/ui/Card';
import { cn } from '@/features/me/ui/cn';
import { defaultBathSteps, mainActive, stepsOn, STEP_ACTIVE_NAME, type StepActive } from '@/lib/me/skincareRoutine';
import { ACTIVE_TONE, SHORT } from '@/features/me/skincare/WeekStrip';
import { CompactRow, CompactRows } from './CompactRow';
import { useSettings } from '@/lib/me/data';
import { weekdayOf } from '@/lib/me/dates';
import { useSkincare } from '@/features/me/skincare/skincareData';
import { routineProducts, useMyProducts } from '@/features/me/skincare/MyProducts';

/** Today's skincare at a glance: morning, night and bath & body status, and tonight's active. Opens the full routine. */
export function TodaySkincare({ compact }: { compact?: boolean } = {}) {
  const { ctx, today, minutesNow } = useSettings();
  const s = useSkincare();
  const items = useMyProducts();
  if (!s.configured) {
    if (compact) return (
      <Card className="p-3 flex h-full flex-col justify-between gap-2">
        <p className="font-semibold flex items-center gap-1.5 text-[15px]"><Sparkles size={16} className="text-accent" aria-hidden /> Skincare</p>
        <p className="text-xs text-ink-2 line-clamp-3">Morning, night and bath & body routine with the actives rotated for you.</p>
        <Link to="/me/skincare" className="press flex min-h-10 items-center justify-center rounded-xl bg-accent-soft px-3 text-sm font-medium text-accent">Set up</Link>
      </Card>
    );
    return (
      <Link to="/me/skincare" className="press block"><Card className="p-4 flex items-center gap-3">
        <Sparkles size={20} className="text-accent shrink-0" aria-hidden />
        <div className="min-w-0"><p className="font-semibold">Set up your skincare</p><p className="text-sm text-ink-2">Morning and night routine with retinol, niacinamide and vitamin C rotated.</p></div>
      </Card></Link>
    );
  }
  const wd = weekdayOf(today);
  const night = mainActive(s.routines.pm, wd, s.paused);
  const bathSteps = stepsOn(s.routines.bath ?? defaultBathSteps(), wd, false);
  if (compact) {
    const isNight = minutesNow >= 15 * 60;
    const day = mainActive(s.routines.am, wd, s.paused);
    const note = (a: StepActive | null) => a ? <span className={cn('shrink-0 text-xs', ACTIVE_TONE[a].text)}>{SHORT[a]}</span> : undefined;
    const row = (period: 'am' | 'pm' | 'bath', done: boolean, highlight: boolean) => {
      const label = period === 'am' ? 'Morning' : period === 'pm' ? 'Night' : 'Bath & body';
      const a = period === 'am' ? day : period === 'pm' ? night : null;
      const bathNote = period === 'bath' && bathSteps.length > 0 ? <span className="shrink-0 text-xs text-ink-2">{bathSteps.length} steps</span> : undefined;
      return (
        <CompactRow
          period={period}
          label={label}
          done={done}
          highlight={highlight}
          note={period === 'bath' ? bathNote : note(a)}
          ariaLabel={`${label} routine${a ? `, ${STEP_ACTIVE_NAME[a]}` : ''}, ${done ? 'done. Tap to undo' : 'tap to mark done'}`}
          onClick={() => logSkincare(ctx, period, today, done ? 'none' : 'done')}
        />
      );
    };
    return (
      <Card className="flex h-full flex-col gap-1 px-3 pt-3 pb-1">
        <Link to="/me/skincare" className="press flex min-w-0 items-center gap-2 text-[15px] font-semibold">
          <Sparkles size={16} className="shrink-0 text-accent" aria-hidden /> Skincare
          <ChevronRight size={16} className="ml-auto shrink-0 text-ink-2" aria-hidden />
        </Link>
        <CompactRows>
          {row('am', s.am.done, !s.am.done && !isNight)}
          {row('pm', s.pm.done, !s.pm.done && isNight)}
          {row('bath', s.bath.done, false)}
        </CompactRows>
      </Card>
    );
  }
  const pill = (done: boolean, Icon: typeof Sun, label: string) => (
    <span className={cn('flex items-center gap-1.5 text-sm rounded-full px-3 py-1.5', done ? 'bg-accent-soft text-accent' : 'bg-muted text-ink-2')}>
      {done ? <Check size={14} className="check-draw" aria-hidden /> : <Icon size={14} aria-hidden />} {label}<span className="sr-only">{done ? ' done' : ' not done'}</span>
    </span>
  );
  return (
    <Link to="/me/skincare" className="press block"><Card className="p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold flex items-center gap-2"><Sparkles size={16} className="text-accent" aria-hidden /> Skincare</p>
        <p className="text-xs text-ink-2">Tonight: {night === 'retinol' ? STEP_ACTIVE_NAME.retinol : night === 'niacinamide' ? `${STEP_ACTIVE_NAME.niacinamide} (recovery)` : night ? STEP_ACTIVE_NAME[night] : 'basics'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {pill(s.am.done, Sun, 'Morning')}
        {pill(s.pm.done, Moon, 'Night')}
        {pill(s.bath.done, Droplets, 'Bath & body')}
      </div>
      {items.length > 0 && (() => {
        const am = routineProducts(items, 'am', wd).length, pm = routineProducts(items, 'pm', wd).length;
        return am + pm > 0 ? <p className="text-xs text-ink-2">Your products: {am} in the morning, {pm} at night</p> : null;
      })()}
    </Card></Link>
  );
}

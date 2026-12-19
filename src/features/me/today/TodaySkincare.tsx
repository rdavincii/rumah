import { Check, ChevronRight, Moon, Sparkles, Sun } from 'lucide-react';
import { logSkincare } from '@/lib/me/actions';
import { Link } from 'react-router-dom';
import { Card } from '@/features/me/ui/Card';
import { cn } from '@/features/me/ui/cn';
import { ACTIVE_NAME, nightActive } from '@/lib/me/skincare';
import { useSettings } from '@/lib/me/data';
import { weekdayOf } from '@/lib/me/dates';
import { useSkincare } from '@/features/me/skincare/skincareData';
import { routineProducts, useMyProducts } from '@/features/me/skincare/MyProducts';

/** Today's skincare at a glance: morning and night status, and tonight's active. Opens the full routine. */
export function TodaySkincare({ compact }: { compact?: boolean } = {}) {
  const { ctx, today, minutesNow } = useSettings();
  const s = useSkincare();
  const items = useMyProducts();
  if (!s.configured) {
    if (compact) return (
      <Card className="p-3 flex flex-col justify-between gap-2 aspect-square">
        <p className="font-semibold flex items-center gap-1.5 text-[15px]"><Sparkles size={16} className="text-accent" aria-hidden /> Skincare</p>
        <p className="text-xs text-ink-2 line-clamp-3">Day and night routine with the actives rotated for you.</p>
        <Link to="/me/skincare" className="press flex min-h-9 items-center justify-center rounded-xl bg-accent-soft px-3 text-sm font-medium text-accent">Set up</Link>
      </Card>
    );
    return (
      <Link to="/me/skincare" className="press block"><Card className="p-4 flex items-center gap-3">
        <Sparkles size={20} className="text-accent shrink-0" aria-hidden />
        <div className="min-w-0"><p className="font-semibold">Set up your skincare</p><p className="text-sm text-ink-2">Day and night routine with retinol, niacinamide and vitamin C rotated.</p></div>
      </Card></Link>
    );
  }
  const night = nightActive(weekdayOf(today), s.cfg, s.paused);
  if (compact) {
    const isNight = minutesNow >= 15 * 60;
    const row = (period: 'am' | 'pm', done: boolean, highlight: boolean) => {
      const IconC = period === 'am' ? Sun : Moon;
      const label = period === 'am' ? 'Day' : 'Night';
      return (
        <button
          type="button"
          aria-pressed={done}
          aria-label={`${label} routine, ${done ? 'done. Tap to undo' : 'tap to mark done'}`}
          onClick={() => logSkincare(ctx, period, today, done ? 'none' : 'done')}
          className={cn(
            'press flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 text-sm font-medium',
            done ? 'border-accent/30 bg-accent-soft text-accent' : highlight ? 'border-accent/50 text-ink' : 'border-line text-ink',
          )}
        >
          <IconC size={16} aria-hidden className={done ? undefined : 'text-ink-2'} />
          <span className="flex-1 text-left">{label}</span>
          {done ? <Check size={16} strokeWidth={3} aria-hidden /> : <span className="size-4 rounded-full border-2 border-ink-2/40" aria-hidden />}
        </button>
      );
    };
    return (
      <Card className="p-3 flex flex-col justify-between gap-2 aspect-square">
        <Link to="/me/skincare" className="press -m-1 block min-w-0 rounded-lg p-1">
          <span className="flex items-center gap-1.5 text-[15px] font-semibold">
            <Sparkles size={16} className="text-accent" aria-hidden /> Skincare
            <ChevronRight size={16} className="ml-auto text-ink-2" aria-hidden />
          </span>
          <span className="block truncate text-xs text-ink-2">Tonight: {night === 'retinol' ? ACTIVE_NAME.retinol : ACTIVE_NAME.niacinamide}</span>
        </Link>
        <div className="flex flex-col gap-2">
          {row('am', s.am.done, !s.am.done && !isNight)}
          {row('pm', s.pm.done, !s.pm.done && isNight)}
        </div>
      </Card>
    );
  }
  const pill = (done: boolean, Icon: typeof Sun, label: string) => (
    <span className={cn('flex items-center gap-1.5 text-sm rounded-full px-3 py-1.5 border', done ? 'bg-accent-soft border-accent/30 text-accent' : 'border-line text-ink-2')}>
      {done ? <Check size={14} aria-hidden /> : <Icon size={14} aria-hidden />} {label}<span className="sr-only">{done ? ' done' : ' not done'}</span>
    </span>
  );
  return (
    <Link to="/me/skincare" className="press block"><Card className="p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold flex items-center gap-2"><Sparkles size={16} className="text-accent" aria-hidden /> Skincare</p>
        <p className="text-xs text-ink-2">Tonight: {night === 'retinol' ? ACTIVE_NAME.retinol : `${ACTIVE_NAME.niacinamide} (recovery)`}</p>
      </div>
      <div className="flex gap-2">{pill(s.am.done, Sun, 'Day')}{pill(s.pm.done, Moon, 'Night')}</div>
      {items.length > 0 && (() => {
        const wd = weekdayOf(today);
        const am = routineProducts(items, 'am', wd).length, pm = routineProducts(items, 'pm', wd).length;
        return am + pm > 0 ? <p className="text-xs text-ink-2">Your products: {am} in the morning, {pm} at night</p> : null;
      })()}
    </Card></Link>
  );
}

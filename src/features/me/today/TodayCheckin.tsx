import { Link } from 'react-router-dom';
import { Check, ChevronRight, Moon, NotebookPen, Sun } from 'lucide-react';
import { CompactRow, CompactRows } from './CompactRow';
import { Card } from '@/features/me/ui/Card';
import { cn } from '@/features/me/ui/cn';
import { useSettings } from '@/lib/me/data';
import { quoteFor } from '@/lib/me/quotes';
import { useTodayStats } from './useTodayStats';

/**
 * Morning check-in and evening reflection status for today. Only timestamps are read,
 * so it works while the journal is locked; the buttons open the private journal.
 */
export function TodayCheckin({ compact, journal }: { compact?: boolean; /** Label it as the journal ("Journal", Morning / Night) for Today. */ journal?: boolean } = {}) {
  const { today, minutesNow } = useSettings();
  const { checkin } = useTodayStats();
  const quote = quoteFor(today);
  const morning = !!checkin?.morning_completed_at;
  const evening = !!checkin?.evening_completed_at;
  const isEvening = minutesNow >= 17 * 60;

  const btn = (mode: 'morning' | 'evening', done: boolean, highlight: boolean) => {
    const IconC = mode === 'morning' ? Sun : Moon;
    return (
      <Link
        to={`/me/journal?checkin=${mode}`}
        className={cn(
          'press flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-medium',
          done ? 'bg-muted text-ink-2' : highlight ? 'bg-accent-soft text-accent' : 'bg-muted text-ink',
        )}
      >
        {done ? <Check size={16} className="check-draw" aria-hidden /> : <IconC size={16} aria-hidden />}
        {mode === 'morning' ? 'Morning' : 'Evening'}
        <span className="sr-only">{done ? ' done' : ' not done'}</span>
      </Link>
    );
  };

  if (compact) {
    const row = (mode: 'morning' | 'evening', done: boolean, highlight: boolean) => {
      const label = mode === 'morning' ? 'Morning' : journal ? 'Night' : 'Evening';
      return (
        <CompactRow
          period={mode === 'morning' ? 'am' : 'pm'} label={label} done={done} highlight={highlight}
          to={`/me/journal?checkin=${mode}`} ariaLabel={`${label} ${journal ? 'entry' : 'check-in'}, ${done ? 'done' : 'not done'}`}
        />
      );
    };
    return (
      <Card className="flex h-full flex-col justify-between gap-1.5 px-3 pt-3 pb-1">
        <Link to="/me/journal" className="press flex min-w-0 items-center gap-2 text-[15px] font-semibold">
          <NotebookPen size={16} className="shrink-0 text-accent" aria-hidden /> {journal ? 'Journal' : 'Check-in'}
          <ChevronRight size={16} className="ml-auto shrink-0 text-ink-2" aria-hidden />
        </Link>
        <p className="my-auto py-1 text-center text-xs italic leading-snug text-ink-2">
          “{quote}”
        </p>
        <CompactRows>
          {row('morning', morning, !morning && !isEvening)}
          {row('evening', evening, !evening && isEvening)}
        </CompactRows>
      </Card>
    );
  }

  return (
    <Card className="space-y-2.5 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">Check-in</p>
        <p className="text-xs text-ink-2">
          {morning && evening ? 'All done today' : isEvening ? 'How did today go?' : 'Set your focus for today'}
        </p>
      </div>
      <p className="py-1 text-center text-xs italic leading-snug text-ink-2">
        “{quote}”
      </p>
      <div className="flex gap-2">
        {btn('morning', morning, !morning && !isEvening)}
        {btn('evening', evening, !evening && isEvening)}
      </div>
    </Card>
  );
}

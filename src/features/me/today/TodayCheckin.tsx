import { Link } from 'react-router-dom';
import { Check, Moon, NotebookPen, Sun } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { cn } from '@/features/me/ui/cn';
import { useSettings } from '@/lib/me/data';
import { useTodayStats } from './useTodayStats';

/**
 * Morning check-in and evening reflection status for today. Only timestamps are read,
 * so it works while the journal is locked; the buttons open the private journal.
 */
export function TodayCheckin({ compact, journal }: { compact?: boolean; /** Label it as the journal ("Journal", Morning / Night) for Today. */ journal?: boolean } = {}) {
  const { minutesNow } = useSettings();
  const { checkin } = useTodayStats();
  const morning = !!checkin?.morning_completed_at;
  const evening = !!checkin?.evening_completed_at;
  const isEvening = minutesNow >= 17 * 60;

  const btn = (mode: 'morning' | 'evening', done: boolean, highlight: boolean) => {
    const IconC = mode === 'morning' ? Sun : Moon;
    return (
      <Link
        to={`/me/journal?checkin=${mode}`}
        className={cn(
          'press flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-medium',
          done ? 'border-line text-ink-2' : highlight ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line text-ink',
        )}
      >
        {done ? <Check size={16} aria-hidden /> : <IconC size={16} aria-hidden />}
        {mode === 'morning' ? 'Morning' : 'Evening'}
        <span className="sr-only">{done ? ' done' : ' not done'}</span>
      </Link>
    );
  };

  if (compact) {
    const row = (mode: 'morning' | 'evening', done: boolean, highlight: boolean) => {
      const IconC = mode === 'morning' ? Sun : Moon;
      return (
        <Link
          to={`/me/journal?checkin=${mode}`}
          className={cn(
            'press flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-medium',
            done ? 'border-accent/30 bg-accent-soft text-accent' : highlight ? 'border-accent/50 text-ink' : 'border-line text-ink',
          )}
        >
          <IconC size={16} aria-hidden className={done ? undefined : 'text-ink-2'} />
          <span className="flex-1">{mode === 'morning' ? 'Morning' : journal ? 'Night' : 'Evening'}</span>
          {done
            ? <Check size={16} strokeWidth={3} aria-hidden />
            : <span className="size-4 rounded-full border-2 border-ink-2/40" aria-hidden />}
          <span className="sr-only">{done ? ' done' : ' not done'}</span>
        </Link>
      );
    };
    return (
      <Card className="p-3 flex flex-col justify-between gap-2 aspect-square">
        <p className="font-semibold flex items-center gap-1.5 text-[15px]">
          <NotebookPen size={16} className="text-accent" aria-hidden /> {journal ? 'Journal' : 'Check-in'}
          <span className="sr-only">{morning && evening ? ', all done today' : ''}</span>
        </p>
        <div className="flex flex-col gap-2">
          {row('morning', morning, !morning && !isEvening)}
          {row('evening', evening, !evening && isEvening)}
        </div>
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
      <div className="flex gap-2">
        {btn('morning', morning, !morning && !isEvening)}
        {btn('evening', evening, !evening && isEvening)}
      </div>
    </Card>
  );
}

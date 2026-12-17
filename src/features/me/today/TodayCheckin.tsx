import { Link } from 'react-router-dom';
import { Check, Moon, Sun } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { cn } from '@/features/me/ui/cn';
import { useSettings } from '@/lib/me/data';
import { useTodayStats } from './useTodayStats';

/**
 * Morning check-in and evening reflection status for today. Only timestamps are read,
 * so it works while the journal is locked; the buttons open the private journal.
 */
export function TodayCheckin() {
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
          done ? 'border-accent/30 bg-accent-soft text-accent' : highlight ? 'border-accent bg-accent text-accent-ink' : 'border-line text-ink',
        )}
      >
        {done ? <Check size={16} aria-hidden /> : <IconC size={16} aria-hidden />}
        {mode === 'morning' ? 'Morning' : 'Evening'}
        <span className="sr-only">{done ? ' done' : ' not done'}</span>
      </Link>
    );
  };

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

import { Link } from 'react-router-dom';
import { ListChecks } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { useSettings } from '@/lib/me/data';
import { HabitRow } from '@/features/me/habits/HabitRow';
import { useTodayStats } from './useTodayStats';

/** The current member's habits due today (plus weekly-target habits), with tick boxes. */
export function TodayHabits({ title = 'Habits today' }: { title?: string } = {}) {
  const { today } = useSettings();
  const { data, scheduled, weekly, done, due } = useTodayStats();
  const list = [...scheduled, ...weekly.filter(h => !scheduled.includes(h))];

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-2">
          {title}{due > 0 && <span className="ml-1.5 font-normal">· {done} of {due} done</span>}
        </h2>
        <Link to="/me/habits" className="text-sm font-medium text-accent">{data.active.length ? 'Manage' : 'Add'}</Link>
      </div>
      {list.length === 0 ? (
        <Link to="/me/habits" className="press block">
          <Card className="flex items-center gap-3 p-4">
            <ListChecks size={20} className="shrink-0 text-accent" aria-hidden />
            <div className="min-w-0">
              <p className="font-semibold">{data.active.length ? 'No habits due today' : 'Start a habit'}</p>
              <p className="text-sm text-ink-2">{data.active.length ? 'Enjoy the rest day.' : 'Pick a few small habits to keep up each day.'}</p>
            </div>
          </Card>
        </Link>
      ) : (
        <ul className="space-y-1.5">
          {list.map(h => <HabitRow key={h.id} habit={h} map={data.mapFor(h.id)} date={today} compact />)}
        </ul>
      )}
    </section>
  );
}

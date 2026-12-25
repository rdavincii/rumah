import { Link } from 'react-router-dom';
import { SectionTitle, buttonClass } from '@/components/ui';
import { HabitShelf } from '@/features/me/habits/HabitShelf';
import '@/features/me/me.css';
import { useTodayStats } from './useTodayStats';

/** The current member's habits due today (plus weekly-target habits), as pots you tap to tick. */
export function TodayHabits({ title = 'Habits today' }: { title?: string } = {}) {
  const { data, scheduled, weekly, done, due } = useTodayStats();
  const list = [...scheduled, ...weekly.filter((h) => !scheduled.includes(h))];
  return (
    <section>
      <SectionTitle
        flush
        action={
          data.active.length > 0 && (
            <Link to="/me/habits" className="hit-44 text-[15px] font-medium text-accent">
              All habits
            </Link>
          )
        }
      >
        {title}
        {due > 0 && (
          <span className="ml-2 font-normal text-ink-3">
            {done} of {due}
          </span>
        )}
      </SectionTitle>
      {list.length > 0 ? (
        <HabitShelf habits={list} data={data} />
      ) : (
        <div className="flex items-center gap-3 panel py-3 pl-4 pr-3">
          <p className="min-w-0 flex-1 text-[15px] text-ink-2">{data.active.length ? 'Nothing due today. Enjoy the rest.' : 'Plant your first habit. It grows each day you do it.'}</p>
          {data.active.length === 0 && (
            <Link to="/me/habits?add=1" className={buttonClass('filled', 'sm')}>
              Add
            </Link>
          )}
        </div>
      )}
    </section>
  );
}

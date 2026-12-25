import { Link } from 'react-router-dom';
import { SortableGrid } from '@/components/SortableGrid';
import { cn } from '@/features/me/ui/cn';
import { growth, flowerOf } from '@/lib/me/garden';
import { Flower } from './Flower';
import { useSettings } from '@/lib/me/data';
import type { Habit } from '@/lib/me/db';
import type { HabitData } from './habitData';

/** Days a habit was done up to today (what the flower grows from). */
export function doneDays(h: Habit, data: HabitData, today: string): number {
  let n = 0;
  for (const [d, c] of data.mapFor(h.id)) if (c.status === 'done' && d <= today) n++;
  return n;
}

/**
 * Every active habit as a flower. Each flower grows with the days that habit was done.
 * Pass `habits` to show them in another order, and `sorting` + `onReorder` to drag them around.
 */
export function Garden({ data, compact, habits, sorting, onReorder }: {
  data: HabitData; compact?: boolean; habits?: readonly Habit[]; sorting?: boolean; onReorder?: (ids: string[]) => void;
}) {
  const { today } = useSettings();
  const list = habits ?? data.active;
  if (list.length === 0) return null;
  if (sorting && onReorder) {
    return (
      <SortableGrid
        className="grid grid-cols-3 gap-3 sm:grid-cols-4"
        itemClassName="rounded-2xl"
        items={list}
        getId={h => h.id}
        getLabel={h => h.name}
        onReorder={onReorder}
        renderItem={(h, { dragging }) => {
          const g = growth(doneDays(h, data, today));
          return (
            <div className={cn('rounded-2xl bg-muted px-1 pb-2 pt-1 text-center', dragging && 'bg-surface')}>
              <div className="mx-auto w-14"><Flower stage={g.stage} species={flowerOf(h)} /></div>
              <p className="truncate text-xs font-medium">{h.name}</p>
              <p className="truncate text-xs text-ink-2">{g.name}</p>
            </div>
          );
        }}
      />
    );
  }
  return (
    <ul className={cn(compact ? 'grid grid-cols-4 gap-2' : 'grid grid-cols-3 sm:grid-cols-4 gap-3')} aria-label="Your habit garden">
      {list.map(h => {
        const g = growth(doneDays(h, data, today));
        const sp = flowerOf(h);
        const doneToday = data.mapFor(h.id).get(today)?.status === 'done';
        return (
          <li key={h.id} className="min-w-0">
            <Link to={`/me/habits/${h.id}`} className="press block text-center rounded-2xl px-1 pt-1 pb-2 hover:bg-muted"
              aria-label={`${h.name}: ${sp.name}, ${g.name.toLowerCase()}, ${g.days} ${g.days === 1 ? 'day' : 'days'} done${doneToday ? ', done today' : ''}`}>
              <div className="mx-auto w-14"><Flower stage={g.stage} species={sp} resting={!doneToday} /></div>
              <p className="text-xs font-medium truncate">{h.name}</p>
              <p className="text-xs text-ink-2 truncate">{g.name}{g.toNext ? `, ${g.toNext} to go` : ''}</p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

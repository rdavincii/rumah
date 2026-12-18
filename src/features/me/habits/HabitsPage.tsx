import { useMemo, useState } from 'react';
import { ChevronDown, ListChecks, Plus } from 'lucide-react';
import { Button } from '@/features/me/ui/Button';
import { Chip } from '@/features/me/ui/Field';
import { Card, EmptyState } from '@/features/me/ui/Card';
import { useHabitData } from './habitData';
import { HabitRow } from './HabitRow';
import { HabitForm, categoryLabel } from './HabitForm';
import { StarterPicker } from './StarterPicker';
import { Garden } from './Garden';
import { reorderHabits, restoreHabit } from '@/lib/me/actions';
import { SortToggle } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';
import { useSettings } from '@/lib/me/data';
import { Icon } from '@/features/me/ui/Icon';
import { toast } from '@/lib/me/toast';
import { Link } from 'react-router-dom';
import { MeHeader } from '@/features/me/ui/MeHeader';

export function HabitsPage() {
  const { ctx } = useSettings();
  const data = useHabitData();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [sorting, setSorting] = useState(false);

  const cats = useMemo(() => [...new Set(data.active.map(h => h.category))], [data.active]);
  const shown = filter === 'all' ? data.active : data.active.filter(h => h.category === filter);

  return (
    <div className="space-y-5">
      <MeHeader title="Habits" actions={<div className="flex items-center gap-2">{data.active.length > 1 && <SortToggle on={sorting} onChange={setSorting} />}<Button size="sm" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add</Button></div>} />

      {data.active.length === 0 && data.archived.length === 0 ? (
        <div className="space-y-4">
          <EmptyState icon={<ListChecks size={24} />} title="No habits yet">Start small. One or two habits you can do on your worst day is plenty.</EmptyState>
          <StarterPicker />
        </div>
      ) : (
        <>
          <Card className="p-3"><Garden data={data} /><p className="text-xs text-ink-2 text-center mt-1">Each habit is a flower. It grows a little every day you do it.</p></Card>
          {cats.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 dm-fade-x" role="group" aria-label="Filter by category">
              <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
              {cats.map(c => <Chip key={c} selected={filter === c} onClick={() => setFilter(c)}>{categoryLabel(c)}</Chip>)}
            </div>
          )}
          {sorting && data.active.length > 1 ? (
            <section className="space-y-2">
              <p className="px-1 text-sm text-ink-2">Drag the handles to reorder your habits. The order syncs to your other devices.</p>
              <div className="rounded-2xl bg-muted/40">
                <SortableList
                  className="divide-y divide-line"
                  itemClassName={SORT_ITEM}
                  items={data.active}
                  getId={(h) => h.id}
                  getLabel={(h) => h.name}
                  onReorder={(ids) => reorderHabits(ctx, ids)}
                  renderItem={(h, { handle }) => (
                    <SortRow leading={<span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name={h.icon} size={18} /></span>} title={h.name} subtitle={categoryLabel(h.category)} handle={handle} />
                  )}
                />
              </div>
            </section>
          ) : shown.length === 0 ? <p className="text-ink-2 text-center py-6">No active habits in this category.</p> : (
            <ul className="space-y-2.5 dm-stagger">{shown.map(h => <HabitRow key={h.id} habit={h} map={data.mapFor(h.id)} showDots />)}</ul>
          )}
        </>
      )}

      {data.archived.length > 0 && (
        <section>
          <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}
            className="press flex items-center gap-2 text-sm font-semibold text-ink-2 uppercase tracking-wide min-h-11">
            <ChevronDown size={16} className={showArchived ? '' : '-rotate-90'} aria-hidden /> Archived ({data.archived.length})
          </button>
          {showArchived && (
            <ul className="space-y-2 mt-1">
              {data.archived.map(h => (
                <li key={h.id} className="flex items-center gap-3 bg-muted rounded-2xl px-3 py-2.5">
                  <span className="size-9 rounded-xl grid place-items-center bg-surface text-ink-2"><Icon name={h.icon} size={18} /></span>
                  <Link to={`/me/habits/${h.id}`} className="flex-1 min-w-0 truncate text-ink-2">{h.name}</Link>
                  <Button size="sm" variant="secondary" onClick={() => { restoreHabit(ctx, h.id); toast(`${h.name} restored`, { kind: 'success' }); }}>Restore</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <HabitForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

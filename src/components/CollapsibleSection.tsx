import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { defaultOpen, readSavedOpen, writeSectionOpen } from '@/lib/collapse';
import { Button, cx } from './ui';

/**
 * A list section whose header row toggles it open and closed. Shows the item count while closed,
 * starts closed for long lists, and remembers the choice per section in localStorage.
 * "+ Add" sits outside the toggle and always opens the section before it runs.
 */
export function CollapsibleSection({
  id,
  title,
  count,
  onAdd,
  addLabel,
  children,
}: {
  /** Stable storage id, e.g. "settings.locations". */
  id: string;
  title: string;
  count: number;
  onAdd?: () => void;
  /** Accessible name for the add button, e.g. "Add location". */
  addLabel?: string;
  children: ReactNode;
}) {
  const bodyId = useId();
  const [saved, setSaved] = useState<boolean | null>(() => readSavedOpen(id));
  const open = saved ?? defaultOpen(count);

  const set = (next: boolean) => {
    setSaved(next);
    writeSectionOpen(id, next);
  };

  return (
    <section>
      <div className="mb-2 mt-7 flex h-10 items-center gap-2">
        <h2 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => set(!open)}
            className="flex h-10 w-full min-w-0 items-center gap-2 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span className="truncate text-[22px] font-semibold tracking-tight">{title}</span>
            {!open && (
              <span className="shrink-0 text-[15px] font-normal text-ink-3 tabular-nums" aria-label={`${count} ${count === 1 ? 'item' : 'items'}`}>
                {count}
              </span>
            )}
            <ChevronDown size={18} aria-hidden="true" className={cx('shrink-0 text-ink-3/70 transition-transform duration-200', !open && '-rotate-90')} />
          </button>
        </h2>
        {onAdd && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={addLabel}
            onClick={() => {
              if (!open) set(true);
              onAdd();
            }}
          >
            <Plus size={16} /> Add
          </Button>
        )}
      </div>
      <div id={bodyId} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

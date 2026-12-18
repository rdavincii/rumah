import { useCallback, useState } from 'react';
import { Grid3x3, LayoutGrid, List, TableProperties } from 'lucide-react';
import { cx } from './ui';
import { parseViewMode, type ViewMode } from './viewMode';

/** View mode persisted in localStorage under `key`. */
export function useViewMode(key: string): [ViewMode, (v: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      return parseViewMode(localStorage.getItem(key));
    } catch {
      return parseViewMode(null);
    }
  });
  const set = useCallback(
    (v: ViewMode) => {
      setMode(v);
      try {
        localStorage.setItem(key, v);
      } catch {
        /* storage full or blocked: keep it for this session only */
      }
    },
    [key],
  );
  return [mode, set];
}

const OPTIONS = [
  { value: 'small', label: 'Small grid view', icon: Grid3x3 },
  { value: 'grid', label: 'Grid view', icon: LayoutGrid },
  { value: 'list', label: 'List view', icon: List },
  { value: 'details', label: 'Details view', icon: TableProperties },
] as const;

/** Compact icon segmented control: Small grid / Grid / List / Details. */
export function ViewToggle({ value, onChange, className }: { value: ViewMode; onChange: (v: ViewMode) => void; className?: string }) {
  return (
    <div className={cx('inline-flex shrink-0 rounded-xl bg-muted p-1', className)} role="group" aria-label="View as">
      {OPTIONS.map(({ value: v, label, icon: Icon }) => {
        const active = value === v;
        return (
          <button
            key={v}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onClick={() => onChange(v)}
            className={cx(
              'flex h-8 w-8 items-center justify-center rounded-lg transition-[background-color,color,box-shadow] active:scale-95',
              active ? 'bg-surface text-accent shadow-sm' : 'text-ink-3',
            )}
          >
            <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
          </button>
        );
      })}
    </div>
  );
}

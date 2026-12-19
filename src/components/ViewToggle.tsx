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
    <div className={cx('inline-flex shrink-0 rounded-[9px] bg-muted p-0.5', className)} role="group" aria-label="View as">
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
              'flex h-8 w-9 items-center justify-center rounded-[7px] transition-[background-color,color,box-shadow] active:opacity-60',
              active ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink-2',
            )}
          >
            <Icon size={17} strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}

import { useCallback, useState } from 'react';
import { Grid3x3, LayoutGrid, List, TableProperties } from 'lucide-react';
import { SegmentThumb, cx } from './ui';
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
    <div className={cx('relative inline-flex shrink-0 rounded-[9px] bg-muted p-0.5', className)} role="group" aria-label="View as">
      <SegmentThumb index={Math.max(0, OPTIONS.findIndex((o) => o.value === value))} count={OPTIONS.length} />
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
              'relative flex h-8 w-9 items-center justify-center rounded-[7px] transition-[color,opacity] active:scale-100 active:opacity-60',
              active ? 'text-ink' : 'text-ink-2',
            )}
          >
            <Icon size={17} strokeWidth={1.75} />
          </button>
        );
      })}
    </div>
  );
}

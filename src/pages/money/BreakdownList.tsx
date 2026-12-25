// Where the month went: categories or shops, biggest first. Tap one and its spends open under it, while the
// month chart shows that category's share.
import { useState } from 'react';
import { ChevronDown, Store } from 'lucide-react';
import { Card, ProgressBar, Segmented, cx } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import type { Entry } from './model';
import { CatIcon, EntryRow, titleCaseWords } from './rows';

/** Shown before “Show all”. */
const FEW = 6;

export type BreakdownBy = 'category' | 'store';
export interface Part {
  key: string;
  label: string;
  sen: number;
  rows: Entry[];
}

export function BreakdownList({
  by,
  onBy,
  parts,
  total,
  open,
  onOpen,
  onAll,
  onEdit,
  onDelete,
}: {
  by: BreakdownBy;
  onBy: (b: BreakdownBy) => void;
  parts: Part[];
  total: number;
  open: string | null;
  onOpen: (key: string | null) => void;
  onAll: (p: Part) => void;
  onEdit: (e: Entry) => void;
  onDelete: (e: Entry) => void;
}) {
  const max = Math.max(1, ...parts.map((p) => p.sen));
  const [all, setAll] = useState(false);
  const shown = all || parts.length <= FEW + 1 ? parts : parts.slice(0, FEW);
  return (
    <>
      <div className="mb-3">
        <Segmented aria-label="Show spending by" value={by} onChange={onBy} options={[{ value: 'category', label: 'By category' }, { value: 'store', label: 'By shop' }]} />
      </div>
      <Card className="overflow-hidden">
        <ul>
          {shown.map((p) => {
            const on = open === p.key;
            return (
              <li key={p.key} className="border-sep not-first:border-t">
                <button type="button" aria-expanded={on} onClick={() => onOpen(on ? null : p.key)} className="press-dim flex w-full items-center gap-3 px-4 py-3 text-left">
                  {by === 'category' ? (
                    <CatIcon catKey={p.key} />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-ink-2" aria-hidden="true">
                      <Store size={18} strokeWidth={1.75} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className={cx('min-w-0 truncate text-[15px] font-medium', on && 'text-accent')}>{titleCaseWords(p.label)}</span>
                      <span className="shrink-0 text-[15px] font-medium">{formatRM(p.sen)}</span>
                    </span>
                    <span className="mt-1.5 flex items-center gap-3">
                      <span className="min-w-0 flex-1">
                        <ProgressBar value={p.sen / max} tone={on ? 'accent' : 'plain'} dots={28} />
                      </span>
                      <span className="w-8 shrink-0 text-right text-xs text-ink-3">{total > 0 ? Math.round((p.sen / total) * 100) : 0}%</span>
                    </span>
                  </span>
                  <ChevronDown size={16} className={cx('shrink-0 text-ink-3 transition-transform duration-200', on && 'rotate-180')} aria-hidden="true" />
                </button>
                {on && (
                  <div className="drawer-in divide-y divide-line border-t border-sep bg-muted [--sep-inset:64px]">
                    {p.rows.slice(0, 4).map((e) => (
                      <EntryRow key={e.kind + e.id} e={e} onEdit={onEdit} onDelete={onDelete} />
                    ))}
                    {p.rows.length > 4 && (
                      <button type="button" onClick={() => onAll(p)} className="flex h-11 w-full items-center px-4 text-[15px] font-medium text-accent">
                        See all {p.rows.length}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {parts.length > FEW + 1 && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="press-dim flex h-12 w-full items-center border-t border-sep px-4 text-[15px] font-medium text-accent">
            {all ? 'Show fewer' : `Show all ${parts.length}`}
          </button>
        )}
      </Card>
    </>
  );
}

import type { CSSProperties, ReactNode } from 'react';
import { ArrowUpDown, Check, Eye, EyeOff } from 'lucide-react';
import { sectionSlot, type SectionLayout } from '@/lib/order';
import { SORT_ITEM, SortableList } from './Sortable';
import { Button, Card, IconButton, Sheet, cx } from './ui';
import { askConfirm } from '@/features/me/ui/Confirm';

export interface ArrangeEntry {
  key: string;
  label: string;
  icon?: ReactNode;
}

/**
 * Sheet listing a page's sections (or a list's categories) with drag handles.
 * Pass `hidden` + `onToggle` to also let people hide entries.
 */
export function ArrangeSheet({
  title,
  hint = 'Drag the handles to change the order.',
  entries,
  order,
  hidden,
  onReorder,
  onToggle,
  onReset,
  onClose,
  children,
}: {
  title: string;
  hint?: string;
  entries: readonly ArrangeEntry[];
  order: readonly string[];
  hidden?: readonly string[];
  onReorder: (ids: string[]) => void;
  onToggle?: (key: string) => void;
  onReset?: () => void;
  onClose: () => void;
  /** Extra content under the list (e.g. a second sortable list). */
  children?: ReactNode;
}) {
  const byKey = new Map(entries.map((e) => [e.key, e]));
  const rows = [...order.filter((k) => byKey.has(k)), ...entries.map((e) => e.key).filter((k) => !order.includes(k))].map((k) => byKey.get(k)!);
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <div className="flex gap-2">
          {onReset && (
            <Button variant="outline" onClick={async () => (await askConfirm({ title: 'Go back to the default order?', confirmLabel: 'Reset' })) && onReset()}>
              Reset
            </Button>
          )}
          <Button variant="primary" className="flex-1" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <p className="-mt-1 mb-3 text-sm text-ink-3">
        {hint}
        {onToggle ? ' Tap the eye to hide one you don’t use.' : ''}
      </p>
      <Card className="bg-muted/40">
        <SortableList
          className="divide-y divide-line"
          itemClassName={SORT_ITEM}
          items={rows}
          getId={(e) => e.key}
          getLabel={(e) => e.label}
          onReorder={onReorder}
          renderItem={(e, { handle }) => {
            const off = hidden?.includes(e.key);
            return (
              <div className="flex min-h-13 items-center gap-1 py-1 pl-1 pr-1">
                {onToggle ? (
                  <IconButton label={off ? `Show ${e.label}` : `Hide ${e.label}`} aria-pressed={!off} onClick={() => onToggle(e.key)}>
                    {off ? <EyeOff size={18} /> : <Eye size={18} className="text-accent" />}
                  </IconButton>
                ) : (
                  <span className="w-2" />
                )}
                {e.icon && <span className="grid size-8 shrink-0 place-items-center text-accent">{e.icon}</span>}
                <span className={cx('min-w-0 flex-1 truncate text-[15px]', off ? 'text-ink-3 line-through' : 'font-medium')}>{e.label}</span>
                {handle}
              </div>
            );
          }}
        />
      </Card>
      {children}
    </Sheet>
  );
}

/** Wraps one page section so its place follows the saved layout (the parent must be `flex flex-col`). */
export function Slot<K extends string>({ layout, k, children, className, style }: { layout: SectionLayout<K>; k: K; children: ReactNode; className?: string; style?: CSSProperties }) {
  const pos = sectionSlot(layout, k);
  if (pos == null) return null;
  return (
    <div data-section={k} className={cx('empty:hidden', className)} style={{ ...style, order: pos }}>
      {children}
    </div>
  );
}

/** Header button that opens a page's Arrange sheet. */
export function ArrangeButton({ onClick, label = 'Arrange sections' }: { onClick: () => void; label?: string }) {
  return (
    <IconButton label={label} onClick={onClick}>
      <ArrowUpDown size={20} />
    </IconButton>
  );
}

/** "Sort" / "Done" toggle for lists that can be reordered in place. */
export function SortToggle({ on, onChange, className, icon, disabled }: { on: boolean; onChange: (on: boolean) => void; className?: string; icon?: boolean; disabled?: boolean }) {
  // Round icon version for page headers (sits where the Arrange button is on other tabs).
  if (icon)
    return (
      <button
        type="button"
        aria-pressed={on}
        aria-label={on ? 'Done sorting' : 'Sort'}
        title={on ? 'Done' : 'Sort'}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cx(
          'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:opacity-60 disabled:opacity-35',
          on ? 'bg-accent text-accent-ink' : 'text-accent',
          className,
        )}
      >
        {on ? <Check size={20} strokeWidth={2.6} /> : <ArrowUpDown size={20} />}
      </button>
    );
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition active:opacity-60',
        on ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2',
        className,
      )}
    >
      {on ? <Check size={15} strokeWidth={2.6} /> : <ArrowUpDown size={15} />}
      {on ? 'Done' : 'Sort'}
    </button>
  );
}

import { memo } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { SwipeRow } from '@/components/SwipeRow';
import { Badge } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import type { Income } from '@/lib/money';
import type { Entry } from './model';
import { useCatStyle } from './catIcons';
import type { EntryKind } from '@/lib/moneyForm';

/** Category icon in a tinted circle (uses the member's custom icons). */
export function CatIcon({ catKey, size = 34, kind = 'expense' }: { catKey: string; size?: number; kind?: EntryKind }) {
  const { icon: Icon, color } = useCatStyle()(catKey, kind);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}
    >
      <Icon size={Math.round(size * 0.5)} />
    </span>
  );
}

/** A spend row: icon, item, shop · payment (or date), amount. Tap = edit, swipe right = edit, swipe left = delete. */
export const EntryRow = memo(function EntryRow({
  e,
  onEdit,
  onDelete,
  showDate = true,
}: {
  e: Entry;
  onEdit: (e: Entry) => void;
  onDelete: (e: Entry) => void;
  showDate?: boolean;
}) {
  const meta = [showDate ? formatDate(e.day) : null, e.store || (e.kind === 'purchase' ? 'Groceries' : null), e.paymentMethod, e.account, e.location].filter(Boolean).join(' · ');
  return (
    <SwipeRow
      right={{ label: 'Edit', icon: <Pencil size={18} />, className: 'bg-accent text-accent-ink', onTrigger: () => onEdit(e) }}
      left={{ label: 'Delete', icon: <Trash2 size={18} />, className: 'bg-danger text-white', onTrigger: () => onDelete(e) }}
    >
      <button type="button" onClick={() => onEdit(e)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm active:bg-muted">
        <CatIcon catKey={e.catKey} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{e.item}</p>
          <p className="truncate text-xs text-ink-3">{meta || e.catLabel}</p>
        </div>
        {e.scope === 'household' && e.kind === 'expense' && <Badge>Household</Badge>}
        <span className="shrink-0 whitespace-nowrap text-right font-medium tabular-nums">{formatRM(e.sen)}</span>
      </button>
    </SwipeRow>
  );
});

export const IncomeRow = memo(function IncomeRow({
  i,
  day,
  onEdit,
  onDelete,
}: {
  i: Income;
  day?: string;
  onEdit: (i: Income) => void;
  onDelete: (i: Income) => void;
}) {
  const meta = [day ? formatDate(day) : null, i.paymentMethod, i.account, i.location, i.scope === 'household' ? 'Household' : null].filter(Boolean).join(' · ');
  return (
    <SwipeRow
      right={{ label: 'Edit', icon: <Pencil size={18} />, className: 'bg-accent text-accent-ink', onTrigger: () => onEdit(i) }}
      left={{ label: 'Delete', icon: <Trash2 size={18} />, className: 'bg-danger text-white', onTrigger: () => onDelete(i) }}
    >
      <button type="button" onClick={() => onEdit(i)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm active:bg-muted">
        <CatIcon catKey={i.source || 'Other'} kind="income" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{i.source || 'Income'}</p>
          {(meta || i.notes) && <p className="truncate text-xs text-ink-3">{meta || i.notes}</p>}
        </div>
        <span className="shrink-0 whitespace-nowrap text-right font-medium text-ok tabular-nums">+{formatRM(Number(i.amountSen) || 0)}</span>
      </button>
    </SwipeRow>
  );
});

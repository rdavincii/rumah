import { memo } from 'react';
import { SwipeActions } from '@/components/SwipeActions';
import { Badge, cx } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatSen } from '@/lib/price';
import type { Income } from '@/lib/money';
import type { Entry } from './model';
import { useCatIcon } from './catIcons';
import type { EntryKind } from '@/lib/moneyForm';

const ACRONYMS = new Set(['QR', 'TNG', 'FPX', 'SST', 'ATOME', 'ATM', 'RM', 'MYR', 'KL', 'PJ', 'SS2', 'BNPL', 'COD', 'E-WALLET']);

/** Capitalise each word (Title Case) while keeping known payment/tax acronyms uppercase. */
export function titleCaseWords(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) => {
      const bare = word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
      if (!bare) return word;
      if (ACRONYMS.has(bare.toUpperCase())) return word.toUpperCase();
      return word.toLowerCase().replace(/(^|[-/(&])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
    })
    .join(' ');
}

/** An amount at the end of a row. Figures line up on the right. */
export function AccountingRM({
  sen,
  sign,
  className,
}: {
  sen: number;
  sign?: '+' | '−';
  className?: string;
}) {
  const neg = sen < 0 && !sign;
  return (
    <span className={cx('shrink-0 whitespace-nowrap text-right font-medium', className)}>
      {sign ?? (neg ? '−' : '')}
      {formatSen(Math.abs(sen))}
    </span>
  );
}

/** Category icon (the member's own icon if they chose one). Categories are told apart by picture, not by colour. */
export function CatIcon({ catKey, size = 36, kind = 'expense' }: { catKey: string; size?: number; kind?: EntryKind }) {
  const Icon = useCatIcon()(catKey, kind);
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-xl bg-muted text-ink-2" style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.5)} strokeWidth={1.75} />
    </span>
  );
}

/** A spend row: icon, item, when and where, the amount. */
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
  const shop = [e.store || (e.kind === 'purchase' ? 'Groceries' : null), e.location].filter(Boolean).join(', ');
  const payment = [e.paymentMethod, e.account].filter(Boolean).join(' ');
  const meta = [showDate ? formatDate(e.day) : null, payment ? titleCaseWords(payment) : null, shop ? titleCaseWords(shop) : null]
    .filter(Boolean)
    .join(', ');
  return (
    <SwipeActions label={e.item} onDelete={() => onDelete(e)} onEdit={() => onEdit(e)}>
      <button type="button" onClick={() => onEdit(e)} className="flex w-full items-center gap-3 press-dim px-4 py-2.5 text-left text-[15px]">
        <CatIcon catKey={e.catKey} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{titleCaseWords(e.item)}</p>
          <p className="truncate text-[13px] text-ink-3">{meta || titleCaseWords(e.catLabel)}</p>
        </div>
        {e.scope === 'household' && e.kind === 'expense' && <Badge>Household</Badge>}
        <AccountingRM sen={e.sen} />
      </button>
    </SwipeActions>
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
  const payment = [i.paymentMethod, i.account].filter(Boolean).join(' ');
  const meta = [
    day ? formatDate(day) : null,
    payment ? titleCaseWords(payment) : null,
    i.location ? titleCaseWords(i.location) : null,
    i.scope === 'household' ? 'Household' : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <SwipeActions label={i.source || 'Income'} onDelete={() => onDelete(i)} onEdit={() => onEdit(i)}>
      <button type="button" onClick={() => onEdit(i)} className="flex w-full items-center gap-3 press-dim px-4 py-2.5 text-left text-[15px]">
        <CatIcon catKey={i.source || 'Other'} kind="income" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{titleCaseWords(i.source || 'Income')}</p>
          {(meta || i.notes) && <p className="truncate text-[13px] text-ink-3">{meta || titleCaseWords(i.notes || '')}</p>}
        </div>
        <AccountingRM sen={Number(i.amountSen) || 0} sign="+" className="text-ok" />
      </button>
    </SwipeActions>
  );
});

// One line of a statement while it is being checked: what it was for, who it went to or came from, and
// the bank's own words underneath, so a wrong guess is easy to spot. Tap it to change anything.
import { memo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { Badge, Button, DateInput, Field, Input, Segmented, Select, cx } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { parseToSen, senToInput } from '@/lib/food/money';
import { formatAmount, settlePriceText } from '@/lib/price';
import type { StatementRow } from '@/lib/statement';

/** Shown first in the list of a spend or income, in that order. */
export const rowTitle = (r: Pick<StatementRow, 'what' | 'category'>) => r.what || r.category;

export const RowCard = memo(function RowCard({
  row,
  categories,
  incomeTypes,
  same,
  reveal,
  onChange,
  onSame,
}: {
  row: StatementRow;
  categories: readonly string[];
  incomeTypes: readonly string[];
  /** Lines with the same shop or person that still say something else. */
  same: number;
  reveal?: boolean;
  onChange: (key: string, patch: Partial<StatementRow>) => void;
  onSame: (row: StatementRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(() => senToInput(row.sen));
  const income = row.kind === 'income';
  const set = (patch: Partial<StatementRow>) => onChange(row.key, patch);
  const list = income ? incomeTypes : categories;
  const title = rowTitle(row);
  const sub = [row.who, row.category !== title ? row.category : ''].filter(Boolean).join(', ');

  return (
    <div {...(reveal ? { 'data-scan-item': true } : {})} className={cx('rounded-2xl bg-muted', !row.on && !open && 'opacity-60')}>
      <div className="flex items-stretch">
        <button
          type="button"
          role="checkbox"
          aria-checked={row.on}
          aria-label={`Add ${title}${row.who ? `, ${row.who}` : ''}`}
          onClick={() => set({ on: !row.on })}
          className="grid w-12 shrink-0 place-items-center"
        >
          <span className={cx('grid size-6 place-items-center rounded-full border transition-colors', row.on ? 'border-accent bg-accent text-accent-ink' : 'border-ink-3/50 bg-surface text-transparent')}>
            <Check size={14} strokeWidth={2.5} aria-hidden="true" />
          </span>
        </button>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-15 min-w-0 flex-1 items-center gap-3 py-2.5 pr-3 text-left">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink">{title}</span>
            <span className="block truncate text-[13px] text-ink-3">{sub || 'No shop or person named'}</span>
          </span>
          <span className={cx('shrink-0 text-[15px] font-medium tabular-nums', income ? 'text-ok' : 'text-ink')}>
            {income ? '+' : '−'}RM {formatAmount(row.sen / 100)}
          </span>
          <ChevronDown size={16} className={cx('-mr-0.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      {(row.dup || row.off || row.own) && (
        <div className="-mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-3 pl-12 pr-3 text-[13px] text-ink-3">
          {row.dup ? (
            <>
              <Badge tone="warn">In Money already</Badge>
              <span className="min-w-0 truncate">
                {row.dup.name}, {formatDate(row.dup.day)}
              </span>
            </>
          ) : row.own ? (
            <>
              <Badge>Your own money</Badge>
              <span>{row.what === 'Card payment' ? 'Paying a card is not a new spend' : 'Moved between your accounts'}</span>
            </>
          ) : null}
          {row.off && <Badge tone="danger">Does not fit the balance</Badge>}
        </div>
      )}

      {open && (
        <div className="drawer-in border-t border-line px-3 pb-3 pt-3 [&_input]:bg-surface [&_select]:bg-surface">
          {same > 0 && (
            <Button variant="tinted" className="mb-3 w-full" onClick={() => onSame(row)}>
              Use this for {same} more like it
            </Button>
          )}
          <Field label={income ? 'From (shop, company or person)' : 'Shop or person'}>
            <Input value={row.who} onChange={(e) => set({ who: e.target.value })} list="statement-stores" autoComplete="off" placeholder="Name" />
          </Field>
          <div className="grid grid-cols-2 gap-x-2.5">
            <Field label="What for">
              <Input value={row.what} onChange={(e) => set({ what: e.target.value })} autoComplete="off" placeholder={row.category} />
            </Field>
            <Field label={income ? 'Kind of income' : 'Category'}>
              <Select value={row.category} onChange={(e) => set({ category: e.target.value })}>
                {(list.includes(row.category) ? list : [row.category, ...list]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Amount (RM)">
              <Input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  const sen = parseToSen(e.target.value);
                  if (sen != null && sen > 0) set({ sen });
                }}
                onBlur={() => setAmount((t) => settlePriceText(t))}
                className="text-right tabular-nums"
              />
            </Field>
            <Field label="Paid with">
              <PaymentMethodInput value={row.method} onChange={(method) => set({ method })} />
            </Field>
          </div>
          <Field label="Date">
            <DateInput value={row.date} clearable={false} onChange={(date) => set({ date })} className="bg-surface" aria-label="Date" />
          </Field>
          <Segmented
            aria-label="Money out or in"
            value={row.kind}
            onChange={(kind) => set({ kind, category: kind === 'income' ? 'Transfer' : 'Other' })}
            options={[
              { value: 'expense', label: 'Money out' },
              { value: 'income', label: 'Money in' },
            ]}
          />
          {row.printed && (
            <p className="mt-3 px-1 text-[13px] text-ink-3 wrap-anywhere">
              On the statement: {row.printed.replace(/ \| /g, ', ')}
            </p>
          )}
        </div>
      )}
    </div>
  );
});

// A receipt spend's lines on the Money edit sheet: grouped (Groceries / Meals / Other), each grocery
// linked to its item and each meal to Food. When the spend's total was edited and the lines no longer
// add up, it says so and offers an Other line for the difference.
import { ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '@/app/state';
import { formatRM } from '@/lib/food/money';
import type { Expense, ExpenseLine } from '@/lib/food/types';
import { linesTotalSen } from './model';

const GROUPS: { kind: ExpenseLine['kind']; label: string }[] = [
  { kind: 'grocery', label: 'Groceries' },
  { kind: 'meal', label: 'Meals' },
  { kind: 'other', label: 'Other' },
];

export function ReceiptLinesCard({
  expense,
  lines,
  onAdjust,
  onOpen,
}: {
  expense: Pick<Expense, 'amountSen'>;
  lines: ExpenseLine[];
  /** Add an Other line for the difference. */
  onAdjust: () => void;
  /** A link was followed (close the sheet). */
  onOpen: () => void;
}) {
  const { tables } = useApp();
  const navigate = useNavigate();
  const total = linesTotalSen(lines);
  const diff = (Number(expense.amountSen) || 0) - total;

  const go = (to: string) => {
    onOpen();
    navigate(to);
  };

  return (
    <div className="mt-3">
      {GROUPS.map(({ kind, label }) => {
        const rows = lines.filter((l) => (l.kind ?? 'other') === kind);
        if (!rows.length) return null;
        return (
          <section key={kind} className="mt-3 min-w-0">
            <div className="mb-1.5 flex items-baseline justify-between px-4">
              <h3 className="text-[13px] font-medium text-ink-3">{label}</h3>
              <span className="text-[13px] tabular-nums text-ink-3">{formatRM(linesTotalSen(rows))}</span>
            </div>
            <div className="overflow-hidden rounded-2xl bg-muted">
              {rows.map((l, i) => {
                const item = l.itemId ? tables.items.find((x) => x.id === l.itemId) : undefined;
                const meal = l.mealId ? tables.meals.find((x) => x.id === l.mealId) : undefined;
                const to = item ? `/item/${item.id}` : meal ? '/food' : null;
                const qtyText = l.qty > 1 ? `${l.qty} × ${formatRM(Math.round((Number(l.totalSen) || 0) / l.qty))}` : '';
                const sub = item
                  ? [qtyText, item.name !== l.name ? item.name : ''].filter(Boolean).join(' · ') || 'In inventory'
                  : meal
                    ? `Logged in Food${meal.kcal != null ? ` · ${Math.round(meal.kcal)} kcal` : ''}`
                    : qtyText;
                const body = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] text-ink">{l.name}</span>
                      {sub && <span className="block truncate text-[13px] text-ink-3">{sub}</span>}
                    </span>
                    <span className="shrink-0 text-[17px] tabular-nums text-ink-2">{formatRM(Number(l.totalSen) || 0)}</span>
                    {to && <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden="true" />}
                  </>
                );
                return (
                  <div key={`${kind}-${i}`}>
                    {i > 0 && <div className="ml-4 h-px bg-line" />}
                    {to ? (
                      <button type="button" onClick={() => go(to)} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-1.5 text-left active:opacity-60">
                        {body}
                      </button>
                    ) : (
                      <div className="flex min-h-[52px] items-center gap-3 px-4 py-1.5">{body}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {diff !== 0 && (
        <div className="mt-2 px-4">
          <p className="text-[13px] text-ink-3">
            The lines add up to {formatRM(total)}, {formatRM(Math.abs(diff))} {diff > 0 ? 'less' : 'more'} than this spend.
          </p>
          <button type="button" onClick={onAdjust} className="h-11 text-[15px] font-semibold text-accent active:opacity-60">
            Add {formatRM(Math.abs(diff))} as Other
          </button>
        </div>
      )}
    </div>
  );
}

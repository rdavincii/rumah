// Budgets as gauges: full at the start of the month (or week, or day) and going down as you spend.
import { useState } from 'react';
import { X } from 'lucide-react';
import { Gauge } from '@/components/Dots';
import { GaugeRow, useColumns } from '@/components/Shelf';
import { Button, IconButton, SectionTitle, cx } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import type { budgetProgress } from '@/lib/food/stats';
import type { Budget } from '@/lib/food/types';
import { formatAxisPrice } from '@/lib/price';
import { budgetName, periodWord } from './BudgetsSheet';

type Row = { b: Budget; p: ReturnType<typeof budgetProgress> };

/** Whole ringgit is enough under a gauge. */
const short = (sen: number) => (Math.abs(sen) >= 100000 ? `RM ${formatAxisPrice(sen / 100)}` : `RM ${Math.round(Math.abs(sen) / 100)}`);

export function BudgetShelf({ budgets, onManage, onSpends }: { budgets: Row[]; onManage: () => void; onSpends: (b: Budget) => void }) {
  const [ref, cols] = useColumns(74);
  const [open, setOpen] = useState<string | null>(null);
  const rows: Row[][] = [];
  for (let i = 0; i < budgets.length; i += cols) rows.push(budgets.slice(i, i + cols));
  return (
    <div>
      <SectionTitle
        flush
        action={
          <Button size="sm" variant="ghost" onClick={onManage} className="-mr-3.5">
            {budgets.length ? 'Edit' : 'Set up'}
          </Button>
        }
      >
        Budgets
      </SectionTitle>
      <div className={cx(budgets.length > 0 && 'panel p-3')}>
        <div ref={ref}>
        {budgets.length === 0 ? (
          <button type="button" onClick={onManage} className="press-dim flex w-full items-center gap-4 panel p-4 text-left">
            <Gauge fill={0.6} className="h-14 shrink-0" />
            <span className="min-w-0 flex-1 text-[15px] text-ink-2">Set a limit for a day, a week or a month. Its gauge goes down as you spend, and Rumah warns you at 80%.</span>
          </button>
        ) : (
          <div className="space-y-1">
            {rows.map((row) => {
              const cur = row.find(({ b }) => b.id === open);
              return (
                <div key={row[0]!.b.id}>
                  <GaugeRow cols={cols}>
                    {row.map(({ b, p }) => {
                      const on = open === b.id;
                      const over = p.level === 'over';
                      return (
                        <button
                          key={b.id}
                          type="button"
                          aria-expanded={on}
                          aria-label={`${budgetName(b)}: ${over ? `${formatRM(-p.remainingSen)} over` : `${formatRM(p.remainingSen)} left`}`}
                          onClick={() => setOpen(on ? null : b.id)}
                          className={cx('flex min-w-0 flex-col items-center rounded-xl px-0.5 py-2 text-center hover:bg-muted', on && 'bg-muted')}
                        >
                          <Gauge fill={1 - p.ratio} tone={p.level === 'over' ? 'bad' : p.level === 'warn' ? 'hot' : 'lit'} className="h-[72px]" />
                          <span className={cx('mt-2.5 line-clamp-2 w-full text-[13px] font-medium leading-4', on && 'text-accent')}>{b.category || 'Everything'}</span>
                          <span className={cx('mt-0.5 w-full truncate text-xs', over ? 'text-danger' : p.level === 'warn' ? 'text-warn' : 'text-ink-3')}>
                            {short(p.remainingSen)} {over ? 'over' : 'left'}
                          </span>
                        </button>
                      );
                    })}
                  </GaugeRow>
                  {cur && (
                    <section key={cur.b.id} aria-label={budgetName(cur.b)} className="drawer-in -mx-3 my-2 border-y border-sep p-4">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[17px] font-semibold">{budgetName(cur.b)}</p>
                          <p className="text-[15px] text-ink-2">
                            {formatRM(cur.p.spentSen)} of {formatRM(cur.p.limitSen)} spent {periodWord(cur.b.period)}
                          </p>
                          <p className={cx('text-[13px]', cur.p.level === 'over' ? 'text-danger' : cur.p.level === 'warn' ? 'text-warn' : 'text-ink-3')}>
                            {cur.p.level === 'over' ? `${formatRM(-cur.p.remainingSen)} over the limit` : `${formatRM(cur.p.remainingSen)} left, ${Math.floor(cur.p.ratio * 100)}% used`}
                          </p>
                        </div>
                        <IconButton label="Close" onClick={() => setOpen(null)} className="-mr-2 -mt-2">
                          <X size={18} />
                        </IconButton>
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Button size="sm" onClick={() => onSpends(cur.b)}>
                          See the spends
                        </Button>
                        <Button size="sm" onClick={onManage}>
                          Change the limit
                        </Button>
                      </div>
                    </section>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

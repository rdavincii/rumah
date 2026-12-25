import { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useApp } from '@/app/state';
import { commitWithUndo } from '@/components/toast';
import { Button, Card, SectionTitle, cx } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import { dayKey } from '@/lib/food/time';
import { BILL_FREQUENCIES, billDueLabel, billStatus, monthlyEquivalentSen, type Bill, type BillFrequency } from '@/lib/money';
import { newId } from '@/lib/ops';
import { inView, markBillPaidOps, sortBills, type View } from './model';
import { CatIcon, titleCaseWords } from './rows';
import { TZ, useBudgetCheck, withAlert } from './shared';

const freqLabel = (f: BillFrequency) => BILL_FREQUENCIES.find((x) => x.value === f)?.label ?? 'Monthly';

export function BillsSection({ view, memberId, onEdit }: { view: View; memberId: string; onEdit: (b: Partial<Bill>) => void }) {
  const { tables } = useApp();
  const checkBudget = useBudgetCheck();
  const today = dayKey(Date.now(), TZ);
  const bills = useMemo(() => sortBills((tables.bills ?? []).filter((b) => inView(b, view, memberId))), [tables.bills, view, memberId]);
  const monthlySen = useMemo(() => bills.filter((b) => b.active !== false).reduce((s, b) => s + monthlyEquivalentSen(b), 0), [bills]);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? bills : bills.slice(0, 5);

  function markPaid(b: Bill) {
    const id = newId();
    const ops = markBillPaidOps(b, Date.now(), today, memberId, id);
    const alert = checkBudget({ add: { id, ts: Date.now(), amountSen: b.amountSen, category: b.category || 'Bills & Utilities', scope: b.scope, memberId } });
    const next = ops[1]?.t === 'upsert' ? String(ops[1].row.nextDue ?? '') : '';
    commitWithUndo(ops, withAlert(`${b.name} paid${next ? `, next due ${formatDate(next)}` : ''}`, alert));
  }

  const add = () => onEdit({ scope: view === 'mine' ? 'personal' : 'household' });
  return (
    <>
      <SectionTitle
        flush
        action={
          <Button size="sm" variant="ghost" onClick={add} className="-mr-3.5">
            Add
          </Button>
        }
      >
        Bills
      </SectionTitle>
      {bills.length === 0 ? (
        <button type="button" onClick={add} className="press-dim flex w-full items-center gap-4 panel p-4 text-left">
          <CalendarClock size={22} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-[15px] text-ink-2">Add TNB, water, Unifi, Netflix and other repeat bills, and tick them off when they are paid.</span>
        </button>
      ) : (
        <>
          <Card className="overflow-hidden">
            <ul className="divide-y divide-line [--sep-inset:64px]">
              {shown.map((b) => {
                const st = billStatus(b, today);
                return (
                  <li key={b.id} className="flex items-center gap-2 py-2 pl-4 pr-3">
                    <button type="button" onClick={() => onEdit(b)} className="press-dim flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Edit ${b.name}`}>
                      <CatIcon catKey={b.category || 'Bills & Utilities'} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{titleCaseWords(b.name)}</span>
                        <span className={cx('block truncate text-[13px]', st === 'overdue' ? 'text-danger' : st === 'today' || st === 'soon' ? 'text-warn' : 'text-ink-3')}>
                          {billDueLabel(b, today)}
                          {b.frequency !== 'monthly' && `, ${freqLabel(b.frequency).toLowerCase()}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[15px] font-medium">{formatRM(Number(b.amountSen) || 0)}</span>
                    </button>
                    {b.active !== false && (
                      <Button size="sm" onClick={() => markPaid(b)} aria-label={`Mark ${b.name} paid`}>
                        Paid
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="receipt-rule mx-4 flex min-h-12 items-center justify-between gap-3 text-[15px]">
              <span className="text-ink-2">Every month</span>
              <span className="font-semibold">{formatRM(monthlySen)}</span>
            </div>
          </Card>
          {bills.length > 5 && (
            <Button variant="ghost" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all ${bills.length}`}
            </Button>
          )}
        </>
      )}
    </>
  );
}

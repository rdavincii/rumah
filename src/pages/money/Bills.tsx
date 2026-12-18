import { useMemo, useState } from 'react';
import { BellRing, CalendarClock, Check } from 'lucide-react';
import { useApp } from '@/app/state';
import { commitWithUndo } from '@/components/toast';
import { Badge, Button, Card, SectionTitle } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import { dayKey } from '@/lib/food/time';
import { BILL_FREQUENCIES, billDueLabel, billStatus, monthlyEquivalentSen, type Bill, type BillFrequency } from '@/lib/money';
import { newId } from '@/lib/ops';
import { inView, markBillPaidOps, sortBills, type View } from './model';
import { CatIcon } from './rows';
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
    commitWithUndo(ops, withAlert(`${b.name} paid${next ? ` · next due ${formatDate(next)}` : ''}`, alert));
  }

  return (
    <>
      <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => onEdit({ scope: view === 'mine' ? 'personal' : 'household' })}>Add</Button>}>
        Bills &amp; subscriptions
      </SectionTitle>
      {bills.length === 0 ? (
        <Card className="flex items-center gap-3 p-4">
          <CalendarClock size={22} className="shrink-0 text-accent" />
          <p className="flex-1 text-sm text-ink-2">Track TNB, water, Unifi, Netflix and other repeat bills, and tick them off when paid.</p>
          <Button size="sm" variant="primary" onClick={() => onEdit({ scope: view === 'mine' ? 'personal' : 'household' })}>Add</Button>
        </Card>
      ) : (
        <>
          <Card className="divide-y divide-line overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="text-ink-3">Active bills per month</span>
              <span className="font-semibold tabular-nums">{formatRM(monthlySen)}</span>
            </div>
            {shown.map((b) => {
              const st = billStatus(b, today);
              const tone = st === 'overdue' ? 'danger' : st === 'today' || st === 'soon' ? 'warn' : 'neutral';
              return (
                <div key={b.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <button type="button" onClick={() => onEdit(b)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Edit ${b.name}`}>
                    <CatIcon catKey={b.category || 'Bills & Utilities'} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{b.name}</span>
                      <span className="mt-0.5 flex items-center gap-1.5">
                        <Badge tone={tone}>{billDueLabel(b, today)}</Badge>
                        <span className="truncate text-xs text-ink-3">{freqLabel(b.frequency)}</span>
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{formatRM(Number(b.amountSen) || 0)}</span>
                  </button>
                  {b.active !== false && (
                    <Button size="sm" variant={st === 'later' ? 'soft' : 'primary'} onClick={() => markPaid(b)} aria-label={`Mark ${b.name} paid`}>
                      <Check size={15} /> Paid
                    </Button>
                  )}
                </div>
              );
            })}
          </Card>
          {bills.length > 5 && (
            <Button variant="ghost" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all (${bills.length})`}
            </Button>
          )}
          <p className="mt-1 flex items-center gap-1 px-1 text-[11px] text-ink-3">
            <BellRing size={11} aria-hidden="true" /> Get a daily “Bills due” reminder: Settings › Notifications.
          </p>
        </>
      )}
    </>
  );
}

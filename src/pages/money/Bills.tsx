import { useMemo, useState } from 'react';
import { BellRing, CalendarClock, Check, Trash2 } from 'lucide-react';
import { useApp } from '@/app/state';
import { StoreInput } from '@/components/BuySheet';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { commitWithUndo } from '@/components/toast';
import { Badge, Button, Card, DateInput, Field, Input, Segmented, Select, SectionTitle, Sheet } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { dayKey } from '@/lib/food/time';
import { EXPENSE_CATEGORIES, type SpendScope } from '@/lib/food/types';
import { useExpenseCategories } from '@/lib/categoryOrder';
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

export function BillSheet({ initial, memberId, onClose }: { initial: Partial<Bill>; memberId: string; onClose: () => void }) {
  const isNew = !initial.id;
  const today = dayKey(Date.now(), TZ);
  const [name, setName] = useState(initial.name ?? '');
  const [amount, setAmount] = useState(initial.amountSen ? senToInput(initial.amountSen) : '');
  const [category, setCategory] = useState(initial.category || 'Bills & Utilities');
  const [merchant, setMerchant] = useState(initial.merchant ?? '');
  const [paymentMethod, setPaymentMethod] = useState(initial.paymentMethod ?? '');
  const [frequency, setFrequency] = useState<BillFrequency>(initial.frequency ?? 'monthly');
  const [nextDue, setNextDue] = useState(initial.nextDue || today);
  const [scope, setScope] = useState<SpendScope>(initial.scope ?? 'household');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [paused, setPaused] = useState(initial.active === false);
  const [err, setErr] = useState<string | null>(null);
  const ordered = useExpenseCategories().list;
  const cats = EXPENSE_CATEGORIES.includes(category as (typeof EXPENSE_CATEGORIES)[number]) ? ordered : [...ordered, category];

  function save() {
    if (!name.trim()) return setErr('Name the bill, e.g. TNB');
    const sen = parseToSen(amount);
    if (!sen || sen <= 0) return setErr('Enter an amount, e.g. 120.00');
    const row = {
      id: initial.id ?? newId(),
      name: name.trim(),
      amountSen: sen,
      category,
      merchant: merchant.trim(),
      paymentMethod: paymentMethod.trim(),
      frequency,
      nextDue,
      dueDay: Number(nextDue.slice(8, 10)) || 1,
      active: !paused,
      scope,
      memberId: initial.memberId || memberId,
      notes: notes.trim(),
      ...(isNew ? { createdAt: new Date().toISOString() } : {}),
    };
    commitWithUndo([{ t: 'upsert', table: 'bills', row }], isNew ? `${row.name} added` : 'Bill updated');
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'Add a bill' : 'Edit bill'}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button
              variant="danger"
              aria-label="Delete bill"
              onClick={() => {
                commitWithUndo([{ t: 'delete', table: 'bills', id: initial.id! }], 'Bill deleted');
                onClose();
              }}
            >
              <Trash2 size={16} />
            </Button>
          )}
          <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
        </div>
      }
    >
      <Field label="Name">
        <Input name="name" autoComplete="off" value={name} placeholder="e.g. TNB, Unifi, Netflix…" onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Amount (RM)">
          <Input inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="How often">
          <Select value={frequency} onChange={(e) => setFrequency(e.target.value as BillFrequency)}>
            {BILL_FREQUENCIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Next due">
          <DateInput value={nextDue} onChange={setNextDue} clearable={false} aria-label="Next due" />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Merchant (optional)">
        <StoreInput value={merchant} onChange={setMerchant} aria-label="Merchant" />
      </Field>
      <Field label="Paid with">
        <PaymentMethodInput value={paymentMethod} onChange={setPaymentMethod} />
      </Field>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Whose bill?</span>
        <Segmented aria-label="Whose bill?" value={scope} onChange={setScope} options={[{ value: 'household', label: 'Household' }, { value: 'personal', label: 'Mine' }]} />
      </div>
      <Field label="Note (optional)">
        <Input name="notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <label className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-muted px-3 py-2.5 text-sm">
        <span>
          <span className="block font-medium">Paused</span>
          <span className="block text-xs text-ink-3">Hide from reminders and the monthly total.</span>
        </span>
        <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
      </label>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

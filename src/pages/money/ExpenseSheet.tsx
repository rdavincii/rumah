import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '@/app/state';
import { StoreInput } from '@/components/BuySheet';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { commitWithUndo } from '@/components/toast';
import { Button, DateInput, Field, Input, Segmented, Select, Sheet } from '@/components/ui';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { deleteExpenseOps } from '@/lib/food/ops';
import { dayKey, fromFormFields, toFormFields } from '@/lib/food/time';
import { EXPENSE_CATEGORIES, type Expense, type SpendScope } from '@/lib/food/types';
import { newId } from '@/lib/ops';
import { TZ, useBudgetCheck, withAlert } from './shared';

export function ExpenseSheet({ initial, memberId, onClose }: { initial: Partial<Expense>; memberId: string; onClose: () => void }) {
  const { tables } = useApp();
  const checkBudget = useBudgetCheck();
  const isNew = !initial.id;
  const start = toFormFields(initial.ts ?? Date.now(), TZ);
  const [amount, setAmount] = useState(initial.amountSen ? senToInput(initial.amountSen) : '');
  const [item, setItem] = useState(initial.item ?? '');
  const [merchant, setMerchant] = useState(initial.merchant ?? '');
  const [category, setCategory] = useState(initial.category || 'Food & Drinks');
  const [paymentMethod, setPaymentMethod] = useState(initial.paymentMethod ?? '');
  const [date, setDate] = useState(start.date);
  const [scope, setScope] = useState<SpendScope>(initial.scope ?? 'personal');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const linkedMeals = initial.id ? tables.meals.filter((m) => m.expenseId === initial.id) : [];
  const cats = EXPENSE_CATEGORIES.includes(category as (typeof EXPENSE_CATEGORIES)[number]) ? [...EXPENSE_CATEGORIES] : [...EXPENSE_CATEGORIES, category];

  function save() {
    const sen = parseToSen(amount);
    if (!sen || sen <= 0) return setErr('Enter an amount, e.g. 12.50');
    const ts = fromFormFields(date || start.date, start.time, TZ);
    if (ts == null) return setErr('Pick a valid date');
    const id = initial.id ?? newId();
    const ownerId = initial.memberId || memberId;
    const row = {
      id,
      memberId: ownerId,
      scope,
      ts,
      item: item.trim() || category,
      merchant: merchant.trim(),
      category,
      amountSen: sen,
      currency: 'MYR',
      paymentMethod: paymentMethod.trim(),
      notes: notes.trim(),
      ...(isNew ? { source: 'manual' } : {}),
    };
    const alert = checkBudget({ removeId: id, add: { id, ts, amountSen: sen, category, scope, memberId: ownerId } });
    commitWithUndo([{ t: 'upsert', table: 'expenses', row }], withAlert(isNew ? `Added ${formatRM(sen)}` : 'Spend updated', alert));
    onClose();
  }
  function remove(alsoMeals: boolean) {
    if (!initial.id) return;
    commitWithUndo(deleteExpenseOps(initial.id, tables.meals, alsoMeals), alsoMeals ? 'Spend and meal deleted' : 'Spend deleted');
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'Add a spend' : 'Edit spend'}
      footer={
        asking ? (
          <div className="space-y-2">
            <p className="text-sm text-ink-2">This spend is linked to a logged meal. Delete the meal too?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => remove(false)}>Spend only</Button>
              <Button variant="danger" onClick={() => remove(true)}>Both</Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex gap-2">
            {!isNew && (
              <Button variant="danger" aria-label="Delete spend" onClick={() => (linkedMeals.length ? setAsking(true) : remove(false))}>
                <Trash2 size={16} />
              </Button>
            )}
            <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
          </div>
        )
      }
    >
      <Field label="Amount (RM)">
        <Input inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field label="What">
        <Input name="item" autoComplete="off" value={item} placeholder="e.g. Petrol…" onChange={(e) => setItem(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Date">
          <DateInput value={date} onChange={setDate} max={dayKey(Date.now(), TZ)} clearable={false} aria-label="Date" />
        </Field>
      </div>
      <Field label="Shop (optional)">
        <StoreInput value={merchant} onChange={setMerchant} aria-label="Shop" />
      </Field>
      <Field label="Paid with">
        <PaymentMethodInput value={paymentMethod} onChange={setPaymentMethod} />
      </Field>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Who is it for?</span>
        <Segmented aria-label="Who is it for?" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'Just me' }, { value: 'household', label: 'Household' }]} />
      </div>
      <Field label="Note (optional)">
        <Input name="notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

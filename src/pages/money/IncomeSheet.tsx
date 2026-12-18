import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '@/app/state';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { commitWithUndo } from '@/components/toast';
import { Button, ComboSelect, DateInput, Field, Input, Segmented, Sheet } from '@/components/ui';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { fromFormFields, toFormFields } from '@/lib/food/time';
import type { SpendScope } from '@/lib/food/types';
import { INCOME_SOURCES, type Income } from '@/lib/money';
import { newId } from '@/lib/ops';
import { TZ } from './shared';

export function IncomeSheet({ initial, memberId, onClose }: { initial: Partial<Income>; memberId: string; onClose: () => void }) {
  const { tables } = useApp();
  const isNew = !initial.id;
  const start = toFormFields(initial.ts ?? Date.now(), TZ);
  const [source, setSource] = useState(initial.source ?? 'Salary');
  const [amount, setAmount] = useState(initial.amountSen ? senToInput(initial.amountSen) : '');
  const [date, setDate] = useState(start.date);
  const [paymentMethod, setPaymentMethod] = useState(initial.paymentMethod ?? '');
  const [scope, setScope] = useState<SpendScope>(initial.scope ?? 'personal');
  const [notes, setNotes] = useState(initial.notes ?? '');
  const [err, setErr] = useState<string | null>(null);
  const sources = [...INCOME_SOURCES, ...(tables.incomes ?? []).map((i) => i.source)];

  function save() {
    const sen = parseToSen(amount);
    if (!sen || sen <= 0) return setErr('Enter an amount, e.g. 3500');
    if (!source.trim()) return setErr('Pick a source');
    const ts = fromFormFields(date || start.date, start.time, TZ);
    if (ts == null) return setErr('Pick a valid date');
    const row = {
      id: initial.id ?? newId(),
      ts,
      source: source.trim(),
      amountSen: sen,
      paymentMethod: paymentMethod.trim(),
      scope,
      memberId: initial.memberId || memberId,
      notes: notes.trim(),
    };
    commitWithUndo([{ t: 'upsert', table: 'incomes', row }], isNew ? `Income added: +${formatRM(sen)}` : 'Income updated');
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'Add income' : 'Edit income'}
      footer={
        <div className="flex gap-2">
          {!isNew && (
            <Button
              variant="danger"
              aria-label="Delete income"
              onClick={() => {
                commitWithUndo([{ t: 'delete', table: 'incomes', id: initial.id! }], 'Income deleted');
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
      <Field label="Amount (RM)">
        <Input inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Source">
          <ComboSelect value={source} onChange={setSource} options={sources} addLabel="+ Add source…" placeholder="e.g. Freelance" aria-label="Source" />
        </Field>
        <Field label="Date">
          <DateInput value={date} onChange={setDate} clearable={false} aria-label="Date" />
        </Field>
      </div>
      <Field label="Paid into">
        <PaymentMethodInput value={paymentMethod} onChange={setPaymentMethod} />
      </Field>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Whose income?</span>
        <Segmented aria-label="Whose income?" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'Mine' }, { value: 'household', label: 'Household' }]} />
      </div>
      <Field label="Note (optional)">
        <Input name="notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

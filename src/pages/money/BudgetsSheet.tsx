import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { commit, useApp } from '@/app/state';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, Field, Input, Segmented, Select, Sheet } from '@/components/ui';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { decimalInputProps } from '@/lib/decimal';
import { type Budget, type BudgetPeriod } from '@/lib/food/types';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { newId } from '@/lib/ops';

export const periodWord = (p: BudgetPeriod) => (p === 'daily' ? 'today' : p === 'weekly' ? 'this week' : 'this month');
export const budgetName = (b: Budget) =>
  `${b.memberId ? 'My' : 'Household'} ${b.category || 'spending'} · ${b.period === 'daily' ? 'daily' : b.period === 'weekly' ? 'weekly' : 'monthly'}`;

export function BudgetsSheet({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const { tables } = useApp();
  const list = tables.budgets.filter((b) => !b.memberId || b.memberId === memberId);
  const [edit, setEdit] = useState<Partial<Budget> | null>(null);

  if (edit) return <BudgetEditor initial={edit} memberId={memberId} onDone={() => setEdit(null)} />;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Budgets"
      footer={
        <Button variant="primary" className="w-full" onClick={() => setEdit({ period: 'monthly' })}>
          <Plus size={16} /> Add a budget
        </Button>
      }
    >
      {list.length === 0 ? (
        <p className="py-4 text-sm text-ink-3">No budgets yet. Household budgets count groceries and household spends; personal budgets count only your own spends. You get a heads-up at 80% and when you go over.</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => setEdit(b)} className="flex w-full items-center gap-3 py-3 text-left text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{budgetName(b)}</span>
                <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{formatRM(b.limitSen)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function BudgetEditor({ initial, memberId, onDone }: { initial: Partial<Budget>; memberId: string; onDone: () => void }) {
  const [who, setWho] = useState<'household' | 'me'>(initial.id && !initial.memberId ? 'household' : initial.memberId ? 'me' : 'household');
  const [category, setCategory] = useState(initial.category ?? '');
  const [period, setPeriod] = useState<BudgetPeriod>(initial.period ?? 'monthly');
  const [limit, setLimit] = useState(initial.limitSen ? senToInput(initial.limitSen) : '');
  const [err, setErr] = useState<string | null>(null);
  const expenseCats = useExpenseCategories().list;

  function save() {
    const sen = parseToSen(limit);
    if (!sen || sen <= 0) return setErr('Enter a limit, e.g. 800');
    commit([{ t: 'upsert', table: 'budgets', row: { id: initial.id ?? newId(), memberId: who === 'me' ? memberId : '', category, period, limitSen: sen } }]);
    toast('Budget saved');
    onDone();
  }

  return (
    <Sheet
      open
      onClose={onDone}
      title={initial.id ? 'Edit budget' : 'New budget'}
      footer={
        <div className="flex gap-2">
          {initial.id && (
            <Button
              variant="danger"
              aria-label="Delete budget"
              onClick={() => {
                commitWithUndo([{ t: 'delete', table: 'budgets', id: initial.id! }], 'Budget deleted');
                onDone();
              }}
            >
              <Trash2 size={16} />
            </Button>
          )}
          <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
        </div>
      }
    >
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Whose spending</span>
        <Segmented aria-label="Whose spending" value={who} onChange={setWho} options={[{ value: 'household', label: 'Household' }, { value: 'me', label: 'Just me' }]} />
      </div>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">How often</span>
        <Segmented aria-label="How often" value={period} onChange={setPeriod} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} />
      </div>
      <Field label="Category" hint={who === 'household' ? 'Grocery purchases count as Groceries.' : undefined}>
        <Select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Everything</option>
          {expenseCats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Field>
      <Field label="Limit (RM)">
        <Input {...decimalInputProps} name="limit" autoComplete="off" className="tabular-nums" value={limit} placeholder="e.g. 800…" onChange={(e) => setLimit(e.target.value)} onBlur={() => setLimit((t) => settlePriceText(t))} />
      </Field>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

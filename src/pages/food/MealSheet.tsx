// Edit, duplicate or delete a logged meal.
import { useState } from 'react';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { useApp } from '@/app/state';
import { commitWithUndo } from '@/components/toast';
import { Button, Field, Input, Segmented, Sheet } from '@/components/ui';
import { MEAL_TYPES } from '@/lib/food/model';
import { formatRM } from '@/lib/food/money';
import { deleteMealOps, duplicateMealOps, updateMealOps } from '@/lib/food/ops';
import { fromFormFields, toFormFields } from '@/lib/food/time';
import type { Meal } from '@/lib/food/types';
import { Group, MacroInputs } from './ReviewSheet';
import { TZ } from './useFood';

type Macro = 'kcal' | 'proteinG' | 'carbsG' | 'fatG';

export function MealSheet({ meal, onClose }: { meal: Meal; onClose: () => void }) {
  const { tables } = useApp();
  const expense = meal.expenseId ? tables.expenses.find((e) => e.id === meal.expenseId) : undefined;
  const [m, setM] = useState<Meal>(meal);
  const [nut, setNut] = useState<Record<Macro, number | null>>({
    kcal: meal.kcal ?? null, proteinG: meal.proteinG ?? null, carbsG: meal.carbsG ?? null, fatG: meal.fatG ?? null,
  });
  const [qtyText, setQtyText] = useState(String(meal.quantity ?? 1));
  const [asking, setAsking] = useState(false);
  const when = toFormFields(m.ts, TZ);

  function setMacro(k: Macro, v: string) {
    const n = v.trim() === '' ? null : Number(v);
    setNut((x) => ({ ...x, [k]: n != null && Number.isFinite(n) && n >= 0 ? (k === 'kcal' ? Math.round(n) : Math.round(n * 10) / 10) : null }));
  }
  function save() {
    const q = parseFloat(qtyText);
    const changedNut = (['kcal', 'proteinG', 'carbsG', 'fatG'] as Macro[]).some((k) => (meal[k] ?? null) !== nut[k]);
    // Changing only the amount scales the nutrition with it.
    const f = !changedNut && q > 0 && meal.quantity > 0 && q !== meal.quantity ? q / meal.quantity : 1;
    const scaled = (v: number | null, k: Macro) => (v == null || f === 1 ? v : k === 'kcal' ? Math.round(v * f) : Math.round(v * f * 10) / 10);
    commitWithUndo(
      updateMealOps(meal.id, {
        foodName: m.foodName.trim() || meal.foodName,
        mealType: m.mealType,
        ts: m.ts,
        quantity: q > 0 ? q : meal.quantity,
        note: m.note?.trim() || null,
        kcal: scaled(nut.kcal, 'kcal'),
        proteinG: scaled(nut.proteinG, 'proteinG'),
        carbsG: scaled(nut.carbsG, 'carbsG'),
        fatG: scaled(nut.fatG, 'fatG'),
        ...(changedNut ? { nutritionSource: 'manual', confidence: 'high' } : {}),
      }),
      'Meal updated',
    );
    onClose();
  }
  function remove(alsoExpense: boolean) {
    commitWithUndo(deleteMealOps(meal, alsoExpense), alsoExpense ? 'Meal and spend deleted' : 'Meal deleted');
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit meal"
      footer={
        asking ? (
          <div className="space-y-2">
            <p className="text-sm text-ink-2">This meal is linked to a spend of {formatRM(expense?.amountSen ?? 0)}. Delete the spend too?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => remove(false)}>Meal only</Button>
              <Button variant="danger" onClick={() => remove(true)}>Both</Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button variant="danger" aria-label="Delete meal" onClick={() => (expense ? setAsking(true) : remove(false))}>
              <Trash2 size={16} />
            </Button>
            <Button
              variant="soft"
              onClick={() => {
                commitWithUndo(duplicateMealOps(meal, Date.now()), `Logged ${meal.foodName} again`);
                onClose();
              }}
            >
              <Copy size={16} /> Log again
            </Button>
            <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
          </div>
        )
      }
    >
      <Field label="Food">
        <Input value={m.foodName} onChange={(e) => setM({ ...m, foodName: e.target.value })} />
      </Field>
      <Group label="Meal">
        <Segmented value={m.mealType} onChange={(v) => setM({ ...m, mealType: v })} options={MEAL_TYPES.map((t) => ({ value: t, label: t }))} />
      </Group>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Date">
          <Input type="date" value={when.date} onChange={(e) => { const ts = fromFormFields(e.target.value, when.time, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
        <Field label="Time">
          <Input type="time" value={when.time} onChange={(e) => { const ts = fromFormFields(when.date, e.target.value, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
        <Field label={`Amount (${m.unit && m.unit !== 'serving' ? m.unit : 'servings'})`}>
          <Input inputMode="decimal" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
        </Field>
      </div>
      <MacroInputs values={nut} onChange={setMacro} />
      <p className="-mt-1 mb-3 text-xs text-ink-3">Totals for what you ate. Leave calories empty if you don't know.</p>
      <Field label="Note (optional)">
        <Input value={m.note ?? ''} onChange={(e) => setM({ ...m, note: e.target.value })} />
      </Field>
      {expense && (
        <p className="flex items-center gap-1.5 text-sm text-ink-2">
          <Link2 size={14} /> Paid {formatRM(expense.amountSen)}{expense.merchant ? ` at ${expense.merchant}` : ''}
        </p>
      )}
    </Sheet>
  );
}

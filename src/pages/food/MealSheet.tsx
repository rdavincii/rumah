// Edit, duplicate or delete a logged meal.
import { useRef, useState } from 'react';
import { Camera, Copy, Trash2, X } from 'lucide-react';
import { useApp } from '@/app/state';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, DateInput, Field, Input, Segmented, Sheet, TimeInput } from '@/components/ui';
import { sumComponents } from '@/lib/food/combined';
import { MEAL_TYPES, type MealComponent } from '@/lib/food/model';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { deleteMealOps, duplicateMealOps, mealPriceOps, updateMealOps } from '@/lib/food/ops';
import { fromFormFields, toFormFields } from '@/lib/food/time';
import type { Meal, SpendScope } from '@/lib/food/types';
import { attachPhotoTo, photoUrl, usePendingPhoto } from '@/lib/photos';
import { ComponentsEditor } from './ComponentsEditor';
import { Group, MacroInputs } from './ReviewSheet';
import { TZ, useFood } from './useFood';

type Macro = 'kcal' | 'proteinG' | 'carbsG' | 'fatG';

export function MealSheet({ meal, onClose }: { meal: Meal; onClose: () => void }) {
  const { tables } = useApp();
  const { myFoods } = useFood();
  const expense = meal.expenseId ? tables.expenses.find((e) => e.id === meal.expenseId) : undefined;
  const [m, setM] = useState<Meal>(meal);
  const [nut, setNut] = useState<Record<Macro, number | null>>({
    kcal: meal.kcal ?? null, proteinG: meal.proteinG ?? null, carbsG: meal.carbsG ?? null, fatG: meal.fatG ?? null,
  });
  const [parts, setParts] = useState<MealComponent[] | null>(meal.components?.length ? meal.components : null);
  const [qtyText, setQtyText] = useState(String(meal.quantity ?? 1));
  const [priceText, setPriceText] = useState(expense ? senToInput(expense.amountSen) : '');
  const [scope, setScope] = useState<SpendScope>('personal');
  const [asking, setAsking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const local = usePendingPhoto(meal.id);
  const live = tables.meals.find((x) => x.id === meal.id);
  const img = local ?? photoUrl(live?.photoUrl, 400);
  const when = toFormFields(m.ts, TZ);
  const priceSen = priceText.trim() === '' ? null : parseToSen(priceText);

  function setMacro(k: Macro, v: string) {
    const n = v.trim() === '' ? null : Number(v);
    setNut((x) => ({ ...x, [k]: n != null && Number.isFinite(n) && n >= 0 ? (k === 'kcal' ? Math.round(n) : Math.round(n * 10) / 10) : null }));
  }
  function save() {
    if (priceText.trim() !== '' && priceSen == null) {
      toast('That price doesn\u2019t look right.');
      return;
    }
    const q = parseFloat(qtyText);
    const foodName = m.foodName.trim() || meal.foodName;
    let patch: Record<string, unknown>;
    if (parts) {
      const t = sumComponents(parts);
      const changed = JSON.stringify(parts) !== JSON.stringify(meal.components ?? []);
      patch = { ...t, components: parts.filter((p) => p.name.trim() || p.kcal != null), ...(changed ? { nutritionSource: 'manual', confidence: 'high' } : {}) };
    } else {
      const changedNut = (['kcal', 'proteinG', 'carbsG', 'fatG'] as Macro[]).some((k) => (meal[k] ?? null) !== nut[k]);
      // Changing only the amount scales the nutrition with it.
      const f = !changedNut && q > 0 && meal.quantity > 0 && q !== meal.quantity ? q / meal.quantity : 1;
      const scaled = (v: number | null, k: Macro) => (v == null || f === 1 ? v : k === 'kcal' ? Math.round(v * f) : Math.round(v * f * 10) / 10);
      patch = {
        quantity: q > 0 ? q : meal.quantity,
        kcal: scaled(nut.kcal, 'kcal'),
        proteinG: scaled(nut.proteinG, 'proteinG'),
        carbsG: scaled(nut.carbsG, 'carbsG'),
        fatG: scaled(nut.fatG, 'fatG'),
        ...(changedNut ? { nutritionSource: 'manual', confidence: 'high' } : {}),
      };
    }
    const ops = [
      ...updateMealOps(meal.id, { foodName, mealType: m.mealType, ts: m.ts, note: m.note?.trim() || null, ...patch }),
      ...mealPriceOps({ ...meal, foodName, ts: m.ts }, priceSen, expense, { scope }),
    ];
    commitWithUndo(ops, 'Meal updated');
    onClose();
  }
  function remove(alsoExpense: boolean) {
    commitWithUndo(deleteMealOps(meal, alsoExpense), alsoExpense ? 'Meal and spend deleted' : 'Meal deleted');
    onClose();
  }
  function addPhoto(file: File | undefined) {
    if (!file) return;
    void attachPhotoTo({ table: 'meals', field: 'photoUrl', id: meal.id, name: m.foodName || 'Meal', file, maxSide: 800, quality: 0.7 })
      .catch((e: Error) => toast(`Photo not saved: ${e.message}`));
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
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <Field label="Food">
            <Input name="food" autoComplete="off" value={m.foodName} onChange={(e) => setM({ ...m, foodName: e.target.value })} />
          </Field>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ''; }} />
        {img ? (
          <div className="relative mt-1 shrink-0">
            <button type="button" aria-label="Change photo" onClick={() => fileRef.current?.click()}>
              <img src={img} alt="" width={72} height={72} decoding="async" className="aspect-square h-[72px] w-[72px] rounded-xl bg-muted object-cover" />
            </button>
            <button
              type="button"
              aria-label="Remove photo"
              onClick={() => commitWithUndo(updateMealOps(meal.id, { photoUrl: null }), 'Photo removed')}
              className="absolute -right-0.5 -top-0.5 flex h-9 w-9 items-center justify-center"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white">
                <X size={14} />
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Add photo"
            onClick={() => fileRef.current?.click()}
            className="mt-6 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-ink-3"
          >
            <Camera size={18} />
          </button>
        )}
      </div>
      <Group label="Meal">
        <Segmented aria-label="Meal" value={m.mealType} onChange={(v) => setM({ ...m, mealType: v })} options={MEAL_TYPES.map((t) => ({ value: t, label: t }))} />
      </Group>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Date">
          <DateInput value={when.date} clearable={false} aria-label="Date" onChange={(v) => { const ts = fromFormFields(v, when.time, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
        <Field label="Time">
          <TimeInput aria-label="Time" value={when.time} onChange={(v) => { const ts = fromFormFields(when.date, v, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
      </div>
      {!parts && (
        <Field label={`Amount (${m.unit && m.unit !== 'serving' ? m.unit : 'servings'})`}>
          <Input inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
        </Field>
      )}
      {parts ? (
        <ComponentsEditor parts={parts} onChange={setParts} myFoods={myFoods} />
      ) : (
        <>
          <MacroInputs values={nut} onChange={setMacro} />
          <p className="-mt-1 mb-3 text-xs text-ink-3">Totals for what you ate. Leave calories empty if you don’t know.</p>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Price (RM)">
          <Input inputMode="decimal" name="price" autoComplete="off" className="tabular-nums" value={priceText} placeholder="Optional" onChange={(e) => setPriceText(e.target.value)} onBlur={() => setPriceText((t) => settlePriceText(t))} />
        </Field>
        {!expense && priceSen != null && priceSen > 0 ? (
          <Group label="Spend goes to">
            <Segmented aria-label="Spend goes to" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'Mine' }, { value: 'household', label: 'Home' }]} />
          </Group>
        ) : (
          <p className="mt-6 text-xs text-ink-3">
            {expense ? `Linked spend${expense.merchant ? ` at ${expense.merchant}` : ''}. Clear the price to remove it.` : 'Add a price to log it as a spend.'}
          </p>
        )}
      </div>
      <Field label="Note (optional)">
        <Input name="note" autoComplete="off" value={m.note ?? ''} onChange={(e) => setM({ ...m, note: e.target.value })} />
      </Field>
    </Sheet>
  );
}

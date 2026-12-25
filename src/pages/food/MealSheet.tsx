// Edit, duplicate or delete a logged meal.
import { useState } from 'react';
import { Copy, Loader2, Plus, ReceiptText, Sparkles, Trash2 } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, DateInput, Field, Input, Segmented, Sheet, TimeInput } from '@/components/ui';
import { sumComponents } from '@/lib/food/combined';
import { useEnergy } from '@/lib/food/energy';
import { MEAL_TYPES, type MealComponent } from '@/lib/food/model';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { decimalInputProps } from '@/lib/decimal';
import { cameFromReceipt, deleteMealOps, deleteReceiptLineMealOps, duplicateMealOps, isReceiptLineMeal, mealLinePriceOps, mealPrice, mealPriceOps, updateMealOps } from '@/lib/food/ops';
import { macrosFromPhoto, type PhotoMacros } from '@/lib/food/photoMacros';
import { fromFormFields, toFormFields } from '@/lib/food/time';
import type { Meal, SpendScope } from '@/lib/food/types';
import { attachPhotoTo, photoUrl, usePendingPhoto } from '@/lib/photos';
import { deleteUseOps, inventoryPhotoForMeal } from '@/lib/food/stockMeals';
import { friendlyAiError } from '@/lib/api';
import { blankItem, mealAsItem } from '@/lib/food/items';
import { mealStockBackOps, mealUse, stockUseOps } from '@/lib/food/inventoryParts';
import { usedLabel } from '@/lib/format';
import type { Op } from '@/lib/types';
import { ComponentsEditor } from './ComponentsEditor';
import { PaidWithPicker } from './PaidWithField';
import { PhotoButton } from './PhotoSourceSheet';
import { Group, MacroInputs } from './ReviewSheet';
import { TZ, useFood } from './useFood';

type Macro = 'kcal' | 'proteinG' | 'carbsG' | 'fatG';

type PhotoAi = { s: 'offer'; file: File } | { s: 'busy'; file: File } | { s: 'ready'; file: File; m: PhotoMacros } | { s: 'none' | 'error'; file: File; msg: string };

/**
 * `photo`: a photo just added from the meal's row: offer to update the macros from it.
 */
export function MealSheet({ meal, onClose, photo }: { meal: Meal; onClose: () => void; photo?: File }) {
  const { tables, config } = useApp();
  const { myFoods } = useFood();
  const sheets = useSheets();
  const en = useEnergy();
  const expense = meal.expenseId ? tables.expenses.find((e) => e.id === meal.expenseId) : undefined;
  // One line of a receipt: price edits and deletes go onto the receipt's line and total.
  const lineMode = isReceiptLineMeal(meal, expense);
  const startPrice = mealPrice(meal, expense);
  const [m, setM] = useState<Meal>(meal);
  const [nut, setNut] = useState<Record<Macro, number | null>>({
    kcal: meal.kcal ?? null, proteinG: meal.proteinG ?? null, carbsG: meal.carbsG ?? null, fatG: meal.fatG ?? null,
  });
  // Macros the person took from the photo AI (saved as an AI estimate unless they change them again).
  const [aiNut, setAiNut] = useState<Record<Macro, number | null> | null>(null);
  const [parts, setParts] = useState<MealComponent[] | null>(meal.components?.length ? meal.components : null);
  const [qtyText, setQtyText] = useState(String(meal.quantity ?? 1));
  const [priceText, setPriceText] = useState(startPrice != null ? senToInput(startPrice) : '');
  const [scope, setScope] = useState<SpendScope>('personal');
  const [paidWith, setPaidWith] = useState(expense?.paymentMethod ?? '');
  const [asking, setAsking] = useState(false);
  /** Delete is waiting for an answer: was the food from stock really used? */
  const [askStock, setAskStock] = useState<{ ops: Op[]; done: string } | null>(null);
  const [addedAt, setAddedAt] = useState<number | null>(null);
  const cfg = remoteConfig();
  const canAi = !!cfg && config.hasGemini !== false;
  const [photoAi, setPhotoAi] = useState<PhotoAi | null>(photo && canAi && !meal.components?.length ? { s: 'offer', file: photo } : null);
  const local = usePendingPhoto(meal.id);
  const live = tables.meals.find((x) => x.id === meal.id);
  const rawPhoto = inventoryPhotoForMeal(live ?? meal, tables.items);
  const img = local ?? photoUrl(rawPhoto, 400);
  const keepPhotos = tables.foodProfiles.find((p) => p.id === meal.memberId)?.keepMealPhotos !== false;
  // A receipt meal without a photo: the photo button is tinted to invite one.
  const askPhoto = !img && keepPhotos && cameFromReceipt(live ?? meal);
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
    let stockOps: ReturnType<typeof stockUseOps>['ops'] = [];
    let used = 0;
    if (parts) {
      // Items picked from inventory take stock once; removing one that already did puts it back.
      const stock = stockUseOps(parts, meal.components, tables.items, { memberId: meal.memberId }, tables.events);
      stockOps = stock.ops;
      used = stock.used;
      const kept = stock.parts;
      const t = sumComponents(kept);
      const changed = JSON.stringify(kept) !== JSON.stringify(meal.components ?? []);
      patch = {
        ...t,
        components: kept.filter((p) => p.name.trim() || p.kcal != null),
        ...(changed ? { nutritionSource: 'manual', confidence: 'high' } : {}),
        // A single food just split into items: the items carry the amounts now.
        ...(meal.components?.length ? {} : { quantity: 1, unit: 'serving' }),
      };
    } else {
      const changedNut = (['kcal', 'proteinG', 'carbsG', 'fatG'] as Macro[]).some((k) => (meal[k] ?? null) !== nut[k]);
      // Changing only the amount scales the nutrition with it.
      const f = !changedNut && q > 0 && meal.quantity > 0 && q !== meal.quantity ? q / meal.quantity : 1;
      const scaled = (v: number | null, k: Macro) => (v == null || f === 1 ? v : k === 'kcal' ? Math.round(v * f) : Math.round(v * f * 10) / 10);
      const fromPhoto = aiNut != null && (['kcal', 'proteinG', 'carbsG', 'fatG'] as Macro[]).every((k) => aiNut[k] === nut[k]);
      patch = {
        quantity: q > 0 ? q : meal.quantity,
        kcal: scaled(nut.kcal, 'kcal'),
        proteinG: scaled(nut.proteinG, 'proteinG'),
        carbsG: scaled(nut.carbsG, 'carbsG'),
        fatG: scaled(nut.fatG, 'fatG'),
        ...(changedNut ? (fromPhoto ? { nutritionSource: 'ai', confidence: 'medium' } : { nutritionSource: 'manual', confidence: 'high' }) : {}),
      };
    }
    const priceOps = lineMode
      ? mealLinePriceOps(meal, priceSen, expense, { paymentMethod: paidWith.trim() })
      : mealPriceOps({ ...meal, foodName, ts: m.ts }, priceSen, expense, { scope, paymentMethod: paidWith.trim() });
    // A leftover own price without its receipt (e.g. the spend went missing) would hide the new one.
    if (!lineMode && meal.priceSen != null) patch.priceSen = null;
    const ops = [
      ...updateMealOps(meal.id, { foodName, mealType: m.mealType, ts: m.ts, note: m.note?.trim() || null, ...patch, ...(meal.needsReview ? { needsReview: false } : {}) }),
      ...priceOps,
      ...stockOps,
    ];
    const receiptChanged = lineMode && priceOps.some((o) => o.table === 'expenses');
    commitWithUndo(ops, used || stockOps.length ? 'Meal updated. Stock updated.' : receiptChanged ? 'Meal updated. Receipt total updated.' : 'Meal updated');
    onClose();
  }
  // The "Used" tap that logged this meal: only the person knows if the food was really used, so ask.
  const use = mealUse(live ?? meal, tables);
  function finishRemove(ops: Op[], done: string, putBack = false) {
    const foods = mealStockBackOps(live ?? meal, tables);
    const tap = putBack && use ? deleteUseOps(use.event, [], false) : [];
    commitWithUndo([...ops, ...foods, ...tap], foods.length || tap.length ? `${done}. Stock put back.` : done);
    onClose();
  }
  function remove(alsoExpense: boolean) {
    const ops = deleteMealOps(meal, alsoExpense);
    const done = alsoExpense ? 'Meal and spend deleted' : 'Meal deleted';
    if (use) setAskStock({ ops, done });
    else finishRemove(ops, done);
  }
  function removeFromReceipt() {
    if (!lineMode) return;
    const ops = deleteReceiptLineMealOps(meal, expense);
    const done = 'Meal deleted, receipt total updated';
    if (use) setAskStock({ ops, done });
    else finishRemove(ops, done);
  }
  function addPhoto(file: File | undefined) {
    if (!file) return;
    void attachPhotoTo({ table: 'meals', field: 'photoUrl', id: meal.id, name: m.foodName || 'Meal', file, maxSide: 800, quality: 0.7 })
      .catch((e: Error) => toast(`Photo not saved: ${e.message}`));
    // A receipt meal's calories were guessed from its name: offer a better read from the photo.
    if (canAi && !parts && cameFromReceipt(live ?? meal)) setPhotoAi({ s: 'offer', file });
  }
  const removePhoto = () => commitWithUndo(updateMealOps(meal.id, { photoUrl: null }), 'Photo removed');
  async function readPhoto(file: File) {
    if (!cfg) return;
    setPhotoAi({ s: 'busy', file });
    try {
      const got = await macrosFromPhoto(cfg, file);
      setPhotoAi(got ? { s: 'ready', file, m: got } : { s: 'none', file, msg: 'No food seen in that photo.' });
    } catch (e) {
      setPhotoAi({ s: 'error', file, msg: friendlyAiError((e as Error)?.message, 'Could not read the photo. Try again.') });
    }
  }
  function takePhotoMacros(got: PhotoMacros) {
    const next = { kcal: got.kcal, proteinG: got.proteinG, carbsG: got.carbsG, fatG: got.fatG };
    setNut(next);
    setAiNut(next);
    setPhotoAi(null);
  }
  function addReceipt() {
    // The shared receipt check links its matching line to this meal and gives it the price.
    onClose();
    sheets.openReceipt({ linkMealId: meal.id, from: 'food' });
  }
  const hasSpend = !!(live ?? meal).expenseId;

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit meal"
      footer={
        askStock && use ? (
          <div className="space-y-2">
            <p className="text-[15px] text-ink-2">This meal took {usedLabel(use.item, use.event.qty)} of {use.item.name} from stock. Put it back?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={() => finishRemove(askStock.ops, askStock.done)}>It was used</Button>
              <Button variant="primary" onClick={() => finishRemove(askStock.ops, askStock.done, true)}>Put back</Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => (setAskStock(null), setAsking(false))}>Cancel</Button>
          </div>
        ) : asking ? (
          <div className="space-y-2">
            <p className="text-[15px] text-ink-2">This meal is linked to a spend of {formatRM(expense?.amountSen ?? 0)}. Delete the spend too?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={() => remove(false)}>Meal only</Button>
              <Button variant="danger" onClick={() => remove(true)}>Both</Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button variant="danger" aria-label="Delete meal" onClick={() => (lineMode ? removeFromReceipt() : expense ? setAsking(true) : remove(false))}>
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
      {/* Clip sideways: nothing in the sheet may scroll horizontally on a phone. */}
      <div className="-mx-4 min-w-0 overflow-x-hidden px-4">
      {/* Photo + meal name take three of four columns; price takes the fourth, the same width as the
          macro boxes (kcal, Protein, Carbs, Fat) so their edges line up. */}
      <div className="grid min-w-0 grid-cols-4 items-end gap-2">
        <div className="col-span-3 flex min-w-0 items-end gap-2">
          <PhotoButton src={img ?? null} name={m.foodName || 'this meal'} onPick={addPhoto} onRemove={removePhoto} className={askPhoto ? 'bg-accent-soft' : 'bg-muted'} />
          <div className="min-w-0 flex-1 [&>label]:mb-0">
            <Field label="Meal name">
              <Input name="food" autoComplete="off" enterKeyHint="done" value={m.foodName} onChange={(e) => setM({ ...m, foodName: e.target.value })} />
            </Field>
          </div>
        </div>
        <div className="min-w-0 [&>label]:mb-0">
          <Field label="Price (RM)">
            <Input
              {...decimalInputProps}
              type="text"
              inputMode="decimal"
              pattern="[0-9]*[.,]?[0-9]*"
              enterKeyHint="done"
              id="meal-price"
              name="price"
              autoComplete="off"
              placeholder="0.00"
              maxLength={7}
              className="px-2! text-right tabular-nums"
              value={priceText}
              onChange={(e) => setPriceText(e.target.value)}
              onBlur={() => setPriceText((t) => settlePriceText(t))}
            />
          </Field>
        </div>
      </div>
      <p className="mt-1.5 mb-3 px-1 text-[13px] text-ink-3">
        {lineMode
          ? `Part of a receipt of ${formatRM(expense.amountSen)}. A new price changes the receipt total; clear it to take this meal off the receipt.`
          : expense
            ? 'Linked to a spend. Clear the price to remove it.'
            : askPhoto
              ? 'From a receipt. Add a photo to check the calories.'
              : 'A price also logs a spend.'}
      </p>
      {!hasSpend && (
        // No spend yet: scan its receipt (the receipt check links the line to this meal), or just type a price.
        <div className="-mt-1 mb-3 flex min-w-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="tinted" onClick={addReceipt}>
            <ReceiptText size={16} strokeWidth={1.75} aria-hidden /> Add receipt
          </Button>
          {priceText.trim() === '' && (
            <Button size="sm" variant="plain" onClick={() => document.getElementById('meal-price')?.focus()}>
              Enter price instead
            </Button>
          )}
        </div>
      )}
      {photoAi && (
        <div className="mb-3 min-w-0 rounded-xl bg-muted p-4" aria-live="polite">
          {photoAi.s === 'offer' && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-[15px] text-ink-2">Photo added. Update the calories from it?</p>
              <Button size="sm" variant="tinted" onClick={() => void readPhoto(photoAi.file)}>
                <Sparkles size={16} strokeWidth={1.75} aria-hidden /> Update macros from photo
              </Button>
              <Button size="sm" variant="plain" onClick={() => setPhotoAi(null)}>Not now</Button>
            </div>
          )}
          {photoAi.s === 'busy' && (
            <p role="status" className="flex items-center gap-2 text-[15px] text-ink-2">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Reading your photo…
            </p>
          )}
          {photoAi.s === 'ready' && (
            <>
              <p className="text-[13px] text-ink-3">From the photo</p>
              <p className="text-[15px] tabular-nums text-ink">
                {en.fmt(photoAi.m.kcal)} · {photoAi.m.proteinG ?? '–'} g protein · {photoAi.m.carbsG ?? '–'} g carbs · {photoAi.m.fatG ?? '–'} g fat
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="tinted" onClick={() => takePhotoMacros(photoAi.m)}>Use these</Button>
                <Button size="sm" variant="plain" onClick={() => setPhotoAi(null)}>Keep mine</Button>
              </div>
            </>
          )}
          {(photoAi.s === 'none' || photoAi.s === 'error') && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p role="alert" className="min-w-0 flex-1 text-[15px] text-warn">{photoAi.msg}</p>
              {photoAi.s === 'error' && <Button size="sm" variant="tinted" onClick={() => void readPhoto(photoAi.file)}>Try again</Button>}
              <Button size="sm" variant="plain" onClick={() => setPhotoAi(null)}>Close</Button>
            </div>
          )}
        </div>
      )}
      {priceSen != null && priceSen > 0 && (
        // Payment method and who the spend belongs to share one line, like the Money sheet.
        <div className="mb-3 flex min-h-11 min-w-0 items-center gap-2">
          <div className="min-w-0 max-w-[46%] shrink-0">
            <PaidWithPicker value={paidWith} onChange={setPaidWith} seed={!expense} />
          </div>
          {!expense && (
            <div className="min-w-0 flex-1">
              <Segmented aria-label="Spend goes to" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'My spend' }, { value: 'household', label: 'Home spend' }]} />
            </div>
          )}
        </div>
      )}
      <Group label="Meal">
        <Segmented aria-label="Meal" value={m.mealType} onChange={(v) => setM({ ...m, mealType: v })} options={MEAL_TYPES.map((t) => ({ value: t, label: t }))} />
      </Group>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <Field label="Date">
          <DateInput value={when.date} clearable={false} aria-label="Date" onChange={(v) => { const ts = fromFormFields(v, when.time, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
        <Field label="Time">
          <TimeInput aria-label="Time" value={when.time} onChange={(v) => { const ts = fromFormFields(when.date, v, TZ); if (ts) setM({ ...m, ts }); }} />
        </Field>
      </div>
      {!parts && (
        <Field label={`Amount (${m.unit && m.unit !== 'serving' ? m.unit : 'servings'})`}>
          <Input {...decimalInputProps} type="text" inputMode="decimal" enterKeyHint="done" name="amount" autoComplete="off" className="tabular-nums" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
        </Field>
      )}
      {parts ? (
        <ComponentsEditor parts={parts} onChange={setParts} myFoods={myFoods} startOpen={addedAt ?? undefined} />
      ) : (
        <>
          <MacroInputs values={nut} onChange={setMacro} />
          <p className="-mt-1 mb-2 text-[13px] text-ink-3">Totals for what you ate. Leave calories empty if you don’t know.</p>
          <button
            type="button"
            onClick={() => {
              const q = parseFloat(qtyText);
              setAddedAt(1);
              setParts([mealAsItem(m.foodName || meal.foodName, nut, q > 0 ? q : meal.quantity, m.unit), blankItem()]);
            }}
            className="mb-3 flex h-11 w-full items-center gap-1.5 border-y border-line text-[15px] font-medium text-accent active:opacity-60"
          >
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add item
          </button>
        </>
      )}

      {/* Note: one quiet row. */}
      <div className="mb-3 min-w-0">
        <div className="divide-y divide-line overflow-hidden rounded-xl bg-muted transition-[box-shadow] focus-within:ring-2 focus-within:ring-accent/40">
          <label className="flex h-11 min-w-0 items-center gap-3 px-3">
            <span className="w-12 shrink-0 text-[15px] text-ink-2">Note</span>
            <input
              name="note"
              autoComplete="off"
              aria-label="Note"
              placeholder="Optional"
              value={m.note ?? ''}
              onChange={(e) => setM({ ...m, note: e.target.value })}
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
            />
          </label>
        </div>
      </div>
      </div>
    </Sheet>
  );
}

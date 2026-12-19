// Log portions of one inventory item as a meal; the portions come off stock (with undo).
// An item with no calories gets a suggestion when the sheet opens: the food list first (instant),
// then the free nutrition lookup (Open Food Facts, then the $0 AI proxy). The numbers are marked
// "Suggested" and are saved onto the item only when the person keeps them or logs the meal.
import { useEffect, useRef, useState } from 'react';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, Field, Input, Segmented, Sheet } from '@/components/ui';
import { isCancelled } from '@/lib/api';
import { decimalInputProps, integerInputProps, parseDecimal } from '@/lib/decimal';
import { draftsStockOps, itemComponent, kcalPerPortion, portionWord } from '@/lib/food/inventoryParts';
import { builderToDraft, componentToPart } from '@/lib/food/mealBuilder';
import { MEAL_TYPES, type MealType } from '@/lib/food/model';
import { draftsToOps } from '@/lib/food/ops';
import { useEnergy, type Energy } from '@/lib/food/energy';
import { localPortionGuess, portionFromUnit, saveItemNutritionOps, withPortionMacros, type PortionMacros } from '@/lib/food/stockSuggest';
import { suggestItemNutrition, type SuggestResult } from '@/lib/itemNutritionAi';
import { localNutritionGuess } from '@/lib/itemNutritionQuick';
import type { Item } from '@/lib/types';
import { mealTypeAt } from './ReviewSheet';
import { useFood } from './useFood';

type Macro = keyof PortionMacros;
type Texts = Record<Macro, string>;
const MACROS: [Macro, string][] = [['kcal', 'kcal'], ['proteinG', 'Protein g'], ['carbsG', 'Carbs g'], ['fatG', 'Fat g']];
const EMPTY: Texts = { kcal: '', proteinG: '', carbsG: '', fatG: '' };
/** Texts hold energy in the shown unit (kcal or kJ); values are kcal. */
const toTexts = (m: PortionMacros, en: Energy): Texts => ({
  kcal: m.kcal == null ? '' : String(en.n(m.kcal)),
  proteinG: m.proteinG == null ? '' : String(m.proteinG),
  carbsG: m.carbsG == null ? '' : String(m.carbsG),
  fatG: m.fatG == null ? '' : String(m.fatG),
});
const fromTexts = (t: Texts, en: Energy): PortionMacros => {
  const n = (s: string) => {
    const v = parseDecimal(s);
    return v != null && v >= 0 ? v : null;
  };
  const k = n(t.kcal);
  return { kcal: k == null ? null : en.toKcal(k), proteinG: n(t.proteinG), carbsG: n(t.carbsG), fatG: n(t.fatG) };
};

type Status = 'off' | 'looking' | 'suggested' | 'none' | 'editing' | 'kept';

export function StockMealSheet({ item, onClose }: { item: Item; onClose: () => void }) {
  const { tables, memberId, config, myFoods } = useFood();
  const en = useEnergy();
  const macros = MACROS.map(([k, l]): [Macro, string] => [k, k === 'kcal' ? en.unit : l]);
  const live = tables.items.find((i) => i.id === item.id) ?? item;
  const [qtyText, setQtyText] = useState('1');
  const [mealType, setMealType] = useState<MealType>(() => mealTypeAt(Date.now()));
  // Only items with no calories at open get a suggestion.
  const [status, setStatus] = useState<Status>(() => (kcalPerPortion(item, tables.foods) == null ? 'looking' : 'off'));
  const [texts, setTexts] = useState<Texts>(EMPTY);
  const [basis, setBasis] = useState('');
  const word = portionWord(live);
  const qty = parseDecimal(qtyText);
  const ok = qty != null && qty > 0;
  const vals = status === 'suggested' || status === 'editing' || status === 'none' ? fromTexts(texts, en) : null;
  const effective = vals && vals.kcal != null ? withPortionMacros(live, vals) : live;
  const comp = itemComponent(effective, tables.foods, ok ? qty : 1);

  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    if (statusRef.current !== 'looking') return;
    const ctl = new AbortController();
    const show = (r: SuggestResult | null) => {
      // Never overwrite numbers the person is typing.
      if (!r || ctl.signal.aborted || statusRef.current === 'editing' || statusRef.current === 'kept') return;
      setTexts(toTexts(portionFromUnit(r, item), en));
      setBasis(r.basis);
      setStatus('suggested');
    };
    const req = {
      name: item.name, brand: item.brand, unit: item.unit, barcode: item.barcode,
      portions: item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : undefined, portionName: item.portionName,
    };
    // Instant first guess from the food list (already per portion); a better answer may replace it.
    const quick = localPortionGuess(item, myFoods);
    if (quick) {
      const { basis: b, ...m } = quick;
      setTexts(toTexts(m, en));
      setBasis(b);
      setStatus('suggested');
    }
    if (!config) {
      const local = quick ? null : localNutritionGuess(req, myFoods);
      if (local) show(local);
      else if (!quick) setStatus('none');
      return () => ctl.abort();
    }
    suggestItemNutrition(config, req, { signal: ctl.signal, onQuick: show, foods: myFoods })
      .then((r) => {
        if (r) show(r);
        else if (statusRef.current === 'looking') setStatus('none');
      })
      .catch((e) => {
        if (isCancelled(e) || ctl.signal.aborted) return;
        if (statusRef.current === 'looking') setStatus('none');
      });
    return () => ctl.abort();
    // Runs once per sheet; the item doesn't change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveOps = () => (vals ? saveItemNutritionOps(live, vals) : []);
  function keep() {
    const ops = saveOps();
    if (!ops.length) return toast('Add the calories first.');
    commitWithUndo(ops, `Saved nutrition to ${live.name}`);
    setStatus('kept');
  }
  function log() {
    if (!ok) return;
    const part = { ...componentToPart(comp), itemId: item.id };
    const draft = builderToDraft(live.name, [part], { ts: Date.now(), mealType });
    const stock = draftsStockOps([draft], tables.items, { memberId });
    commitWithUndo(
      [...saveOps(), ...draftsToOps(stock.drafts, { memberId, source: 'text', transcript: live.name }), ...stock.ops],
      `Logged ${live.name}${comp.kcal != null ? ` \u00b7 ${en.fmt(comp.kcal)}` : ''}${stock.used ? '. Stock updated.' : ''}`,
    );
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Log from stock"
      footer={
        <Button variant="primary" className="w-full tabular-nums" disabled={!ok} onClick={log}>
          Log meal{comp.kcal != null ? ` \u00b7 ${en.fmt(comp.kcal)}` : ''}
        </Button>
      }
    >
      <div className="-mx-4 min-w-0 overflow-x-hidden px-4">
        <p className="mb-3 truncate text-[17px] font-semibold">{live.name}</p>
        <div className="grid min-w-0 grid-cols-2 items-end gap-2">
          <Field label={`How many (${word})`}>
            <Input {...decimalInputProps} name="portions" className="text-right tabular-nums" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
          </Field>
          <div className="mb-3 flex h-11 items-center justify-end rounded-xl bg-muted px-3 tabular-nums" aria-label="Calories" role="status">
            <span className="text-[17px] font-medium">{comp.kcal == null ? '\u2013' : en.s(comp.kcal)}</span>
            <span className="ml-1 text-[13px] text-ink-3">{en.unit}</span>
          </div>
        </div>

        {status === 'looking' && (
          <p role="status" className="mb-3 flex min-h-11 items-center px-1 text-[15px] text-ink-3">
            Looking up calories per {word}…
          </p>
        )}
        {(status === 'suggested' || status === 'editing' || status === 'none') && (
          <section aria-label="Suggested nutrition" className="mb-3 min-w-0 rounded-xl bg-muted p-3">
            <div className="mb-2 flex min-w-0 items-baseline gap-2">
              <p className="shrink-0 text-[15px] font-medium">
                {status === 'none' ? `Calories per ${word}` : status === 'editing' ? `Per ${word}` : 'Suggested'}
              </p>
              <p className="min-w-0 flex-1 truncate text-right text-[13px] text-ink-3">
                {status === 'none' ? 'Nothing found. Add them if you know.' : status === 'suggested' ? `per ${word}${basis ? ` \u00b7 ${basis}` : ''}` : 'Saved to the item when you log'}
              </p>
            </div>
            {status === 'suggested' ? (
              <dl className="grid grid-cols-4 gap-2 tabular-nums">
                {macros.map(([k, label]) => (
                  <div key={k} className="min-w-0 rounded-lg bg-surface px-2 py-1.5 text-right">
                    <dt className="truncate text-[13px] text-ink-3">{label}</dt>
                    <dd className="text-[17px] font-medium">{texts[k] || '\u2013'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <div className="grid grid-cols-4 gap-2 [&_label]:mb-0">
                {macros.map(([k, label]) => (
                  <Field key={k} label={label}>
                    <Input
                      {...(k === 'kcal' ? integerInputProps : decimalInputProps)}
                      name={`suggest-${k}`}
                      aria-label={`${label} per ${word}`}
                      className="bg-surface! px-2! text-right tabular-nums"
                      placeholder={'\u2013'}
                      value={texts[k]}
                      onChange={(e) => {
                        setStatus((s) => (s === 'suggested' ? 'editing' : s));
                        setTexts((t) => ({ ...t, [k]: e.target.value }));
                      }}
                    />
                  </Field>
                ))}
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {status === 'suggested' ? (
                <Button variant="soft" className="bg-surface!" onClick={() => setStatus('editing')}>Edit</Button>
              ) : (
                <span />
              )}
              <Button variant="tint" disabled={!vals || vals.kcal == null} onClick={keep}>Keep</Button>
            </div>
          </section>
        )}
        {status === 'kept' && <p className="mb-3 px-1 text-[13px] text-ink-3">Saved to {live.name}. Edit it any time in Inventory.</p>}

        <div className="mb-3">
          <span className="mb-1 block text-[13px] font-medium text-ink-2">Meal</span>
          <Segmented aria-label="Meal" value={mealType} onChange={setMealType} options={MEAL_TYPES.map((t) => ({ value: t, label: t }))} />
        </div>
        <p className="px-1 text-[13px] text-ink-3">Takes {ok ? qty : 1} {word} from your stock.</p>
      </div>
    </Sheet>
  );
}

// Review what the quick log / search / scan found before saving: a spend and/or a meal per entry.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Figure } from '@/components/Dots';
import { DotPhoto } from '@/components/DotPhoto';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useApp } from '@/app/state';
import { useCountUp, useStaggerScanItems } from '@/components/scanMotion';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, Button, DateInput, Field, Input, Segmented, Select, Sheet, TimeInput, SwitchTrack, cx } from '@/components/ui';
import { StoreInput } from '@/components/BuySheet';
import { PaidWithPicker } from './PaidWithField';
import { PhotoButton } from './PhotoSourceSheet';
import { convertQty, foodByKey, scaleByUnit, servingGrams, unitOptions } from '@/lib/food/foods';
import { CATEGORIES, MEAL_TYPES, type Category, type Draft, type FoodRef, type Portion } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { parseToSen, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { decimalInputProps } from '@/lib/decimal';
import { foodsToRemember } from '@/lib/food/myFoods';
import { draftsToOps, saveFoodOps } from '@/lib/food/ops';
import { fromFormFields, toFormFields } from '@/lib/food/time';
import { mealTypeAt } from './mealType';
import type { FoodRow, InputSource, SpendScope } from '@/lib/food/types';
import { inboxDoneOps, type SentPhoto } from '@/lib/inbox';
import { newId } from '@/lib/ops';
import { attachPhotoTo } from '@/lib/photos';
import { withComponents } from '@/lib/food/combined';
import { seenKey } from '@/lib/food/scanMemory';
import { play } from '@/lib/sfx';
import { draftsStockOps } from '@/lib/food/inventoryParts';
import { blankItem, mealAsItem } from '@/lib/food/items';
import { ComponentsEditor } from './ComponentsEditor';
import { FoodPicker } from './FoodPicker';
import { TZ } from './useFood';

export interface ReviewState {
  drafts: Draft[];
  source: InputSource;
  transcript?: string;
  /** Made from a photo that was waiting: saving takes it off the list. */
  sent?: SentPhoto;
}

export { mealTypeAt };

export function blankMeal(item: string, ts: number): NonNullable<Draft['meal']> {
  return {
    eaten: true, foodName: item, servingLabel: '1 serving', quantity: 1, unit: 'serving', portion: 'regular',
    kcal: null, proteinG: null, carbsG: null, fatG: null, nutritionSource: 'unknown', confidence: 'none', mealType: mealTypeAt(ts),
  };
}

export function blankDraft(now: number, item = ''): Draft {
  return { draftId: newId(), text: '', item, expense: null, meal: blankMeal(item, now), ts: now, tsInferred: true, warnings: [] };
}

export function ReviewSheet({
  state, memberId, myFoods, foodRows, onClose,
}: {
  state: ReviewState; memberId: string; myFoods: FoodRef[]; foodRows: FoodRow[]; onClose: () => void;
}) {
  const { tables } = useApp();
  const keepDefault = tables.foodProfiles.find((p) => p.id === memberId)?.keepMealPhotos !== false;
  const [drafts, setDrafts] = useState<Draft[]>(state.drafts.length ? state.drafts : [blankDraft(Date.now(), state.transcript ?? '')]);
  const [scope, setScope] = useState<SpendScope>('personal');
  const [paidWith, setPaidWith] = useState('');
  const [keepPhoto, setKeepPhoto] = useState(keepDefault);
  const [error, setError] = useState<string | null>(null);
  const empty = state.drafts.length === 0;
  const paid = (d: Draft) => !!d.expense && d.expense.amountSen > 0;
  const anySpend = drafts.some(paid);
  const anyPhoto = drafts.some((d) => d.photo && d.meal?.eaten);
  const listRef = useRef<HTMLDivElement>(null);
  useStaggerScanItems(listRef, state);
  const en = useEnergy();
  /** The draft a photo belongs to: the first meal, else the first entry. */
  const photoAt = Math.max(0, drafts.findIndex((d) => d.meal?.eaten));
  const shot = drafts[photoAt];
  /** Fresh from a photo scan: the photo in dots and the foods come first, the rest of the form after them. */
  const scanned = !!shot?.scan && !!shot.photo && !!shot.meal?.eaten && !!shot.meal.components;
  const [openFood, setOpenFood] = useState<number | null>(null);
  // The total waits until every food is lit, then counts up.
  const [lit, setLit] = useState(!scanned);
  useEffect(() => {
    if (lit) return;
    const id = window.setTimeout(() => setLit(true), 3500);
    return () => window.clearTimeout(id);
  }, [lit]);

  const macroTotals = useMemo(() => {
    let kcal = 0;
    let p = 0;
    let c = 0;
    let f = 0;
    let has = false;
    for (const d of drafts) {
      if (d.meal?.eaten && d.meal.kcal != null) {
        has = true;
        kcal += d.meal.kcal || 0;
        p += d.meal.proteinG || 0;
        c += d.meal.carbsG || 0;
        f += d.meal.fatG || 0;
      }
    }
    return has ? { kcal: Math.round(kcal), p: Math.round(p * 10) / 10, c: Math.round(c * 10) / 10, f: Math.round(f * 10) / 10 } : null;
  }, [drafts]);
  const count = !!macroTotals && lit;
  const animKcal = useCountUp(macroTotals?.kcal ?? 0, count);
  const animP = useCountUp(macroTotals?.p ?? 0, count);
  const animC = useCountUp(macroTotals?.c ?? 0, count);
  const animF = useCountUp(macroTotals?.f ?? 0, count);

  const set = (i: number, d: Draft) => setDrafts((all) => all.map((x, j) => (j === i ? d : x)));

  function save() {
    const useful = drafts
      .filter((d) => paid(d) || d.meal?.eaten)
      .map((d) => (d.photo && keepPhoto && d.meal?.eaten ? { ...d, mealId: newId() } : d));
    if (!useful.length) return setError('Nothing to save yet. Add a price or tick “I ate this”.');
    // Items picked from inventory take their portions from stock in the same commit (one Undo).
    const stock = draftsStockOps(useful, tables.items, { memberId });
    const baseOps = [...draftsToOps(stock.drafts, { memberId, scope, source: state.source, transcript: state.transcript }), ...stock.ops];
    const method = paidWith.trim();
    const ops = method
      ? baseOps.map((o) => (o.t === 'upsert' && o.table === 'expenses' ? { ...o, row: { ...o.row, paymentMethod: method } } : o))
      : baseOps;
    const remember = foodsToRemember(useful, myFoods).flatMap((f) => saveFoodOps(f, memberId, foodRows));
    const meals = useful.filter((d) => d.meal?.eaten).length;
    const spends = useful.filter(paid).length;
    const msg = [meals && `${meals} meal${meals > 1 ? 's' : ''}`, spends && `${spends} spend${spends > 1 ? 's' : ''}`].filter(Boolean).join(' and ');
    commitWithUndo([...ops, ...remember, ...inboxDoneOps(tables, state.sent?.inboxId)], `Saved ${msg}${stock.used ? '. Stock updated.' : ''}`);
    for (const d of useful) {
      if (d.mealId && d.photo) {
        void attachPhotoTo({ table: 'meals', field: 'photoUrl', id: d.mealId, name: d.meal?.foodName || d.item || 'Meal', file: d.photo, maxSide: 800, quality: 0.7 })
          .catch((e: Error) => toast(`Photo not saved: ${e.message}`));
      }
    }
    onClose();
  }

  const grams = (v: number, whole: number) => `${(Math.round(v * 10) / 10).toFixed(whole % 1 ? 1 : 0)} g`;
  const totals = macroTotals && (
    <div className={cx('mb-3 flex items-end justify-between gap-2', scanned ? 'px-1 pt-1' : 'rounded-2xl bg-muted px-4 py-3.5')}>
      <Figure>{`${Math.round(en.n(animKcal))} ${en.unit}`}</Figure>
      <dl className="flex items-baseline gap-3 text-[13px] text-ink-2">
        {(
          [
            ['P', animP, macroTotals.p],
            ['C', animC, macroTotals.c],
            ['F', animF, macroTotals.f],
          ] as const
        ).map(([k, v, whole]) => (
          <div key={k} className="flex gap-1">
            <dt className="font-semibold text-ink">{k}</dt>
            <dd>{grams(v, whole)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  const spendRow = anySpend && (
    // Payment method and who the spends belong to share one line, like the Money sheet.
    <div className="mb-3 flex min-h-11 min-w-0 items-center gap-2">
      <div className="min-w-0 max-w-[46%] shrink-0">
        <PaidWithPicker value={paidWith} onChange={setPaidWith} />
      </div>
      <div className="min-w-0 flex-1">
        <Segmented aria-label="Spends go to" value={scope} onChange={setScope} options={[{ value: 'personal', label: 'My spend' }, { value: 'household', label: 'Home spend' }]} />
      </div>
    </div>
  );
  const photoRow = anyPhoto && <Toggle label="Save the photo with the meal" on={keepPhoto} onToggle={setKeepPhoto} />;

  return (
    <Sheet
      open
      onClose={onClose}
      title="Check and save"
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save}>
          Save{drafts.length > 1 ? ' all' : ''}
        </Button>
      }
    >
      {scanned && (
        <FoundPhoto
          d={shot}
          open={openFood}
          onOpen={(i) => {
            setOpenFood(i);
            if (i != null) window.setTimeout(() => document.getElementById(`food-row-${i}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
          }}
          onLit={() => {
            setLit(true);
            play('done');
          }}
        />
      )}
      {!scanned && (
        <TitleLine
          text={state.transcript || drafts[0]?.item || ''}
          photo={shot?.photo}
          onPhoto={(file) => {
            if (!shot) return;
            // A new photo is not the scanned one, so what the scan said about places no longer fits.
            set(photoAt, { ...shot, scan: undefined, photo: file ?? undefined, meal: shot.meal && file ? { ...shot.meal, eaten: true } : shot.meal });
            if (file) setKeepPhoto(true);
          }}
        />
      )}
      {empty && state.transcript && <p className="mb-3 text-[15px] text-warn">I couldn’t find a price or a food in that. Add the details below.</p>}
      {scanned && totals}
      {!scanned && spendRow}
      {!scanned && photoRow}
      {!scanned && totals}
      <div ref={listRef} className="space-y-3">
        {drafts.map((d, i) => (
          <div key={d.draftId} data-scan-item={scanned && i === photoAt ? undefined : ''}>
            <DraftEditor d={d} myFoods={myFoods} {...(scanned && i === photoAt ? { open: openFood, onOpen: setOpenFood } : {})} onChange={(x) => set(i, x)} onRemove={drafts.length > 1 ? () => setDrafts((all) => all.filter((_, j) => j !== i)) : undefined} />
          </div>
        ))}
      </div>
      {scanned && (
        <div className="mt-3">
          {photoRow}
          {spendRow}
        </div>
      )}
      <Button variant="ghost" className="mt-2 w-full" onClick={() => setDrafts((all) => [...all, blankDraft(all[all.length - 1]?.ts ?? Date.now())])}>
        <Plus size={16} /> Add another entry
      </Button>
      {error && <p role="alert" className="mt-2 text-[15px] text-danger">{error}</p>}
    </Sheet>
  );
}

const fmt = (n: number | null | undefined) => (n == null ? '' : String(n));
const num = (v: string): number | null => {
  if (v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : null;
};

function DraftEditor({
  d, myFoods, onChange, onRemove, open, onOpen,
}: {
  d: Draft;
  myFoods: FoodRef[];
  onChange: (d: Draft) => void;
  onRemove?: () => void;
  /** Which food is open: only for the draft the photo on top belongs to. */
  open?: number | null;
  onOpen?: (i: number | null) => void;
}) {
  const [amountText, setAmountText] = useState(d.expense && d.expense.amountSen > 0 ? senToInput(d.expense.amountSen) : '');
  const [qtyText, setQtyText] = useState(String(d.meal?.quantity ?? 1));
  const [picking, setPicking] = useState(false);
  const [addedAt, setAddedAt] = useState<number | null>(null);
  const when = toFormFields(d.ts, TZ);
  const meal = d.meal;
  const unit = meal?.unit ?? 'serving';
  const baseFood = meal?.baseKey ? foodByKey(meal.baseKey, myFoods) : undefined;
  const photoSrc = useMemo(() => (d.photo ? URL.createObjectURL(d.photo) : null), [d.photo]);
  useEffect(() => () => { if (photoSrc) URL.revokeObjectURL(photoSrc); }, [photoSrc]);

  function setWhen(date: string, time: string) {
    const ts = fromFormFields(date, time, TZ);
    if (ts !== null) onChange({ ...d, ts, tsInferred: false });
  }
  function rescale(portion: Portion, quantity: number, u = unit) {
    if (!meal) return;
    if (baseFood) {
      const n = scaleByUnit(baseFood, quantity, u, portion);
      onChange({ ...d, meal: { ...meal, portion, quantity, unit: u, ...n } });
    } else onChange({ ...d, meal: { ...meal, portion, quantity, unit: u } });
  }
  function changeUnit(u: string) {
    if (!meal || !baseFood) return;
    const q = convertQty(baseFood, meal.quantity, unit, u);
    setQtyText(String(q));
    rescale(meal.portion, q, u);
  }
  function typeQty(v: string) {
    setQtyText(v);
    const q = parseFloat(v);
    if (meal && q > 0 && q <= (unit === 'serving' || unit === 'piece' ? 50 : 5000)) rescale(meal.portion, q);
  }
  function setMacro(k: 'kcal' | 'proteinG' | 'carbsG' | 'fatG', v: string) {
    if (!meal) return;
    const n = num(v);
    onChange({ ...d, meal: { ...meal, [k]: k === 'kcal' && n != null ? Math.round(n) : n, nutritionSource: 'manual', confidence: 'high', note: 'Edited by you.' } });
  }
  function applyFood(f: FoodRef) {
    const per100 = !!f.source && servingGrams(f) === 100;
    const qty = per100 ? 100 : meal?.quantity || 1;
    const u = per100 ? 'g' : 'serving';
    const portion = meal?.portion || 'regular';
    const n = scaleByUnit(f, qty, u, portion);
    setQtyText(String(qty));
    setPicking(false);
    onChange({
      ...d,
      item: d.expense ? d.item || f.name : f.name,
      warnings: [],
      meal: {
        ...(meal ?? blankMeal(f.name, d.ts)),
        eaten: true, foodName: f.name, servingLabel: f.serving, quantity: qty, unit: u, portion, ...n, baseKey: f.key,
        nutritionSource: f.source ?? 'reference-estimate',
        confidence: f.source === 'ai' ? 'low' : f.source === 'web' ? 'medium' : 'high',
        note: f.note ?? `Approximate: typically ${f.kcalLow}–${f.kcalHigh} kcal per serving.`,
      },
    });
  }

  const foods = meal?.eaten && meal.components && (
    <ComponentsEditor
      card
      parts={meal.components}
      myFoods={myFoods}
      startOpen={addedAt ?? undefined}
      onChange={(parts) => onChange(withComponents(d, parts))}
      {...(onOpen ? { notes: d.scan ?? {}, open, onOpen } : {})}
    />
  );

  return (
    <div className="rounded-2xl bg-muted p-3">
      {onOpen && foods}
      {/* Meal name takes three of four columns and price the fourth: the same width as the macro
          boxes below, so their edges line up. A price makes it a spend, empty means none. */}
      <div className="grid min-w-0 grid-cols-4 gap-2">
        <div className="col-span-3 min-w-0 [&>label]:mb-0">
          <Field label="Meal name">
            <Input name="item" autoComplete="off" enterKeyHint="done" value={d.item} placeholder="e.g. Nasi lemak…" onChange={(e) => onChange({ ...d, item: e.target.value, meal: meal && !meal.baseKey ? { ...meal, foodName: e.target.value } : meal })} />
          </Field>
        </div>
        <div className="min-w-0 [&>label]:mb-0">
          <Field label="Price (RM)">
            <Input
              {...decimalInputProps}
              type="text"
              inputMode="decimal"
              pattern="[0-9]*[.,]?[0-9]*"
              enterKeyHint="done"
              name="price"
              autoComplete="off"
              className="px-2! text-right"
              maxLength={7}
              value={amountText}
              placeholder="0.00"
              onChange={(e) => {
                setAmountText(e.target.value);
                onChange({ ...d, expense: { category: 'Food & Drinks', ...(d.expense ?? {}), amountSen: parseToSen(e.target.value) ?? 0 } });
              }}
              onBlur={() => setAmountText((t) => settlePriceText(t))}
            />
          </Field>
        </div>
      </div>
      <p className="mt-1.5 mb-3 px-1 text-[13px] text-ink-3">A price also logs a spend.</p>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <Field label="Date">
          <DateInput value={when.date} clearable={false} aria-label="Date" onChange={(v) => setWhen(v, when.time)} />
        </Field>
        <Field label="Time">
          <TimeInput aria-label="Time" value={when.time} onChange={(v) => setWhen(when.date, v)} />
        </Field>
      </div>

      {d.expense && d.expense.amountSen > 0 && (
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <Field label="Category">
            <Select value={d.expense.category} onChange={(e) => onChange({ ...d, expense: { ...d.expense!, category: e.target.value as Category } })}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Shop (optional)">
            <StoreInput value={d.expense.merchant ?? ''} aria-label="Shop" onChange={(v) => onChange({ ...d, expense: { ...d.expense!, merchant: v } })} />
          </Field>
        </div>
      )}

      {/* Meal */}
      <Toggle label="I ate this" on={!!meal?.eaten} onToggle={(on) => onChange({ ...d, meal: on ? { ...(meal ?? blankMeal(d.item, d.ts)), eaten: true } : meal ? { ...meal, eaten: false } : null })} />
      {meal?.eaten && meal.components && (
        <div className="mt-2">
          {photoSrc && !onOpen && (
            <img src={photoSrc} alt="" width={96} height={96} className="mb-3 aspect-square w-24 rounded-xl object-cover" />
          )}
          <Group label="Meal">
            <Segmented aria-label="Meal" value={meal.mealType} onChange={(v) => onChange({ ...d, meal: { ...meal, mealType: v } })} options={MEAL_TYPES.map((m) => ({ value: m, label: m }))} />
          </Group>
          {!onOpen && foods}
          {meal.note && <p className="text-[13px] text-ink-3">{meal.note}</p>}
        </div>
      )}
      {meal?.eaten && !meal.components && (
        <div className="mt-2">
          <div className="mb-3 flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-[15px]">
              <span className="font-medium">{meal.foodName || d.item || 'Food'}</span>
              <span className="text-ink-3">, {meal.servingLabel}</span>
            </p>
            <ConfidenceBadge c={meal.confidence} src={meal.nutritionSource} />
            <Button size="sm" variant="soft" onClick={() => setPicking((p) => !p)}>
              <Search size={14} /> {picking ? 'Close' : 'Find food'}
            </Button>
          </div>
          {picking && (
            <div className="mb-3 rounded-xl bg-muted/50 p-2">
              <FoodPicker myFoods={myFoods} initial={meal.foodName || d.item} onPick={applyFood} />
            </div>
          )}
          <Group label="Meal">
            <Segmented aria-label="Meal" value={meal.mealType} onChange={(v) => onChange({ ...d, meal: { ...meal, mealType: v } })} options={MEAL_TYPES.map((m) => ({ value: m, label: m }))} />
          </Group>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Amount">
              <Input {...decimalInputProps} inputMode="decimal" name="amount" autoComplete="off" className="tabular-nums" value={qtyText} onChange={(e) => typeQty(e.target.value)} />
            </Field>
            <Field label="Unit">
              {baseFood ? (
                <Select value={unit} onChange={(e) => changeUnit(e.target.value)}>
                  {unitOptions(baseFood).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input value="serving" disabled />
              )}
            </Field>
          </div>
          <Group label="Portion">
            <Segmented
              aria-label="Portion"
              value={meal.portion}
              onChange={(p) => rescale(p, meal.quantity)}
              options={[{ value: 'small', label: 'Small' }, { value: 'regular', label: 'Regular' }, { value: 'large', label: 'Large' }]}
            />
          </Group>
          <MacroInputs
            values={meal}
            onChange={setMacro}
          />
          {meal.note && <p className="text-[13px] text-ink-3">{meal.note}</p>}
          <button
            type="button"
            onClick={() => {
              setAddedAt(1);
              onChange(withComponents(d, [mealAsItem(meal.foodName || d.item, meal, meal.quantity, meal.unit), blankItem()]));
            }}
            className="mt-2 flex h-11 w-full items-center gap-1.5 border-y border-line text-[15px] font-medium text-accent active:opacity-60"
          >
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add item
          </button>
        </div>
      )}
      {d.warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {d.warnings.map((w, i) => (
            <li key={i} className="text-[13px] text-warn">
              {w}
            </li>
          ))}
        </ul>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} className="mt-2 flex h-11 items-center gap-1.5 text-[15px] text-danger active:opacity-60">
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Remove entry
        </button>
      )}
    </div>
  );
}

export function MacroInputs({
  values, onChange,
}: {
  values: { kcal?: number | null; proteinG?: number | null; carbsG?: number | null; fatG?: number | null };
  onChange: (k: 'kcal' | 'proteinG' | 'carbsG' | 'fatG', v: string) => void;
}) {
  // Uncontrolled-ish text inputs keyed on the value, so "0." can be typed.
  const en = useEnergy();
  return (
    <div className="grid grid-cols-4 gap-2">
      {([
        ['kcal', en.unit],
        ['proteinG', 'Protein g'],
        ['carbsG', 'Carbs g'],
        ['fatG', 'Fat g'],
      ] as const).map(([k, label]) => (
        <Field key={k} label={label}>
          <MacroBox
            label={label}
            value={values[k]}
            onChange={(v) => onChange(k, v)}
            placeholder={k === 'kcal' ? '?' : '–'}
            {...(k === 'kcal' && en.kj ? { show: en.n, read: en.toKcal } : {})}
          />
        </Field>
      ))}
    </div>
  );
}

/** `show` / `read` convert between the stored value and the typed one (kcal ↔ kJ). */
function MacroBox({
  label, value, onChange, placeholder, show = (v) => v, read = (v) => v,
}: {
  label: string;
  value: number | null | undefined;
  onChange: (v: string) => void;
  placeholder: string;
  show?: (v: number) => number;
  read?: (v: number) => number;
}) {
  const shown = (v: number | null | undefined) => fmt(v == null ? v : show(v));
  const [text, setText] = useState(shown(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    const t = num(text);
    if ((t == null ? null : read(t)) !== (value ?? null)) setText(shown(value));
  }
  return (
    <Input
      {...decimalInputProps}
      inputMode="decimal"
      value={text}
      name={label}
      autoComplete="off"
      placeholder={placeholder}
      className="px-2 text-center"
      onChange={(e) => {
        setText(e.target.value);
        const t = num(e.target.value);
        onChange(t == null ? e.target.value : String(read(t)));
      }}
    />
  );
}

export function ConfidenceBadge({ c, src }: { c: string; src: string }) {
  if (src === 'unknown' || c === 'none') return <Badge tone="warn">No data</Badge>;
  if (src === 'manual') return <Badge tone="ok">Yours</Badge>;
  if (src === 'ai') return <Badge tone="warn">AI guess</Badge>;
  if (src === 'web') return <Badge>Online</Badge>;
  return <Badge tone="accent">Estimate</Badge>;
}

export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <span className="mb-1 block text-[13px] font-medium text-ink-2">{label}</span>
      {children}
    </div>
  );
}

export function Toggle({ label, on, onToggle }: { label: string; on: boolean; onToggle: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onToggle(!on)} className="mt-1 flex w-full items-center justify-between py-2 text-[15px] font-medium">
      {label}
      <SwitchTrack on={on} />
    </button>
  );
}

/** The scanned photo in dots with each food lit up. Tapping a food opens its row. */
function FoundPhoto({ d, open, onOpen, onLit }: { d: Draft; open: number | null; onOpen: (i: number | null) => void; onLit: () => void }) {
  const parts = d.meal?.components ?? [];
  const spots = parts.map((p) => (p.seen ? (d.scan?.[seenKey(p.seen)]?.spot ?? null) : null));
  return (
    <DotPhoto
      src={d.photo}
      alt={`Your photo in dots. Found: ${parts.map((p) => p.name).filter(Boolean).join(', ')}`}
      mode="found"
      round
      spots={spots}
      active={open != null && spots[open] ? open : null}
      onSpot={(i) => onOpen(open === i ? null : i)}
      onLit={onLit}
      maxHeight={280}
      className="mb-2"
    />
  );
}

/** What was typed or said, in quotes, with the meal photo (or a camera to add one) on its left. */
function TitleLine({ text, photo, onPhoto }: { text: string; photo?: Blob; onPhoto: (file: File | null) => void }) {
  const src = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  return (
    <div className="mb-3 flex min-w-0 items-center gap-3 rounded-xl bg-muted py-1.5 pr-3 pl-1.5">
      <PhotoButton src={src} name={text || 'this meal'} onPick={onPhoto} onRemove={() => onPhoto(null)} className="bg-surface" />
      <p className="min-w-0 flex-1 truncate text-[15px] text-ink-2">{text ? `\u201c${text}\u201d` : 'New meal'}</p>
    </div>
  );
}

// Edit the items inside a meal. Each item is one row: name with its portion in muted text
// underneath, calories on the right. Tap a row to edit it inline (name, amount, unit, calories);
// swipe left for Edit and Delete (or swipe all the way to delete, with undo). "Add item" adds a
// row and suggests foods from the local table while you type. Totals follow the items.
import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui';
import { SwipeActions } from '@/components/SwipeActions';
import { toast } from '@/components/toast';
import { componentFromFood, sumComponents } from '@/lib/food/combined';
import { blankItem, itemSuggestions } from '@/lib/food/items';
import { componentToPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart } from '@/lib/food/mealBuilder';
import type { FoodRef, MealComponent } from '@/lib/food/model';
import { FoodPicker } from './FoodPicker';
import { PortionRow, portionText } from './PortionFields';

export function ComponentsEditor({
  parts, onChange, myFoods, startOpen,
}: {
  parts: MealComponent[];
  onChange: (parts: MealComponent[]) => void;
  myFoods: FoodRef[];
  /** Open this item for editing straight away (a just-added item). */
  startOpen?: number;
}) {
  const [open, setOpen] = useState<number | null>(startOpen ?? null);
  /** The open item was just added: suggest foods for its name. */
  const [fresh, setFresh] = useState(startOpen != null);
  const [picking, setPicking] = useState(false);
  const t = sumComponents(parts);
  const set = (i: number, c: MealComponent) => onChange(parts.map((p, j) => (j === i ? c : p)));
  const close = () => {
    setOpen(null);
    setFresh(false);
    setPicking(false);
  };
  const edit = (i: number) => {
    setOpen(i);
    setFresh(false);
    setPicking(false);
  };
  const remove = (i: number) => {
    const before = parts;
    const name = parts[i]?.name.trim() || 'Item';
    close();
    onChange(parts.filter((_, j) => j !== i));
    toast(`Removed ${name}`, () => onChange(before));
  };

  return (
    <div className="mb-4 min-w-0">
      <span className="mb-1 block text-[13px] font-medium text-ink-2">What’s in it</span>
      <ul className="divide-y divide-line border-y border-line">
        {parts.map((p, i) => (
          <li key={i} className="min-w-0">
            {open === i ? (
              <PartEditor
                part={p}
                index={i}
                myFoods={myFoods}
                fresh={fresh}
                onPicked={() => setFresh(false)}
                picking={picking}
                onPicking={setPicking}
                onChange={(c) => set(i, c)}
                onRemove={() => remove(i)}
                onDone={close}
              />
            ) : (
              <SwipeActions
                label={p.name || `item ${i + 1}`}
                contentClassName="bg-surface"
                actions={[
                  { label: 'Edit', tone: 'grey', icon: <Pencil size={18} strokeWidth={1.75} aria-hidden />, onPress: () => edit(i) },
                  { label: 'Delete', tone: 'danger', icon: <Trash2 size={18} strokeWidth={1.75} aria-hidden />, onPress: () => remove(i) },
                ]}
                onFullSwipe={() => remove(i)}
              >
                <button
                  type="button"
                  onClick={() => edit(i)}
                  className="flex min-h-14 w-full min-w-0 items-center gap-3 py-2 text-left active:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{p.name || `Item ${i + 1}`}</span>
                    <span className="block truncate text-[13px] text-ink-3 tabular-nums">{portionText(p.qty, p.unit) || 'Tap to set portion'}</span>
                  </span>
                  <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
                    <span className={p.kcal == null ? 'text-[15px] text-warn' : 'text-[15px]'}>{p.kcal ?? '–'}</span>
                    <span className="ml-1 text-[13px] text-ink-3">kcal</span>
                  </span>
                </button>
              </SwipeActions>
            )}
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => {
              onChange([...parts, blankItem()]);
              setOpen(parts.length);
              setFresh(true);
              setPicking(false);
            }}
            className="flex h-11 w-full items-center gap-1.5 text-[15px] font-medium text-accent active:opacity-60"
          >
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add item
          </button>
        </li>
      </ul>
      <p className="flex min-w-0 items-baseline gap-3 pt-2 text-[13px] tabular-nums">
        <span className="shrink-0 text-ink-2">Total</span>
        <span className="min-w-0 flex-1 truncate text-right text-ink-3">
          P {t.proteinG ?? '–'} · C {t.carbsG ?? '–'} · F {t.fatG ?? '–'} g
        </span>
        <span className="shrink-0 text-[15px] font-medium text-ink">{t.kcal ?? '–'} kcal</span>
      </p>
    </div>
  );
}

/** One item opened for editing; calories rescale with the amount. */
function PartEditor({
  part, index, myFoods, fresh, onPicked, picking, onPicking, onChange, onRemove, onDone,
}: {
  part: MealComponent;
  index: number;
  myFoods: FoodRef[];
  fresh: boolean;
  onPicked: () => void;
  picking: boolean;
  onPicking: (v: boolean) => void;
  onChange: (c: MealComponent) => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  // Keep exact per-unit values while editing so repeated changes don't drift from rounding.
  const [bp, setBp] = useState(() => componentToPart(part, myFoods));
  const [seen, setSeen] = useState(part);
  if (part !== seen) {
    setSeen(part);
    // Replaced from outside (picked a food): start again from the part. A rename keeps the maths.
    if (part.kcal !== partNutrition(bp).kcal || part.qty !== bp.qty || part.unit !== bp.unit) setBp(componentToPart(part, myFoods));
    else if (part.name !== bp.name) setBp({ ...bp, name: part.name });
  }
  const apply = (fn: (x: BuilderPart) => BuilderPart) => {
    const next = fn(bp);
    setBp(next);
    onChange({ ...part, ...partNutrition(next), qty: next.qty, unit: next.unit });
  };
  const label = part.name || `item ${index + 1}`;
  const n = partNutrition(bp);
  const macros = [n.proteinG != null && `P ${n.proteinG}`, n.carbsG != null && `C ${n.carbsG}`, n.fatG != null && `F ${n.fatG} g`].filter(Boolean).join(' · ');
  const suggestions = useMemo(() => (fresh ? itemSuggestions(part.name, myFoods) : []), [fresh, part.name, myFoods]);

  return (
    <div className="min-w-0 space-y-2 py-3">
      <Input
        aria-label={`Item ${index + 1}`}
        name={`part-${index + 1}`}
        value={part.name}
        placeholder="e.g. Roti canai telur…"
        autoComplete="off"
        enterKeyHint="done"
        className="font-medium"
        onChange={(e) => onChange({ ...part, name: e.target.value })}
      />
      {suggestions.length > 0 && (
        <ul aria-label="Suggestions" className="min-w-0 overflow-hidden rounded-xl bg-muted">
          {suggestions.map((s) => (
            <li key={s.name}>
              <button
                type="button"
                onClick={() => {
                  onChange(s);
                  onPicked();
                }}
                className="flex h-11 w-full min-w-0 items-center gap-3 px-3 text-left active:opacity-60"
              >
                <span className="min-w-0 flex-1 truncate text-[15px]">
                  {s.name}
                  <span className="text-ink-3"> · {portionText(s.qty, s.unit)}</span>
                </span>
                <span className="shrink-0 text-[15px] tabular-nums">
                  {s.kcal ?? '–'}
                  <span className="ml-1 text-[13px] text-ink-3">kcal</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <PortionRow
        label={label}
        qty={bp.qty}
        maxQty={bp.unit === 'g' ? 5000 : 50}
        onQty={(q) => apply((x) => setPartQty(x, q))}
        unit={bp.unit}
        units={unitChoices(bp)}
        onUnit={(u) => apply((x) => setPartUnit(x, u))}
        kcal={n.kcal}
        onKcal={(k) => apply((x) => setPartKcal(x, k))}
      />
      {picking && (
        <div className="rounded-xl bg-muted/60 p-2">
          <FoodPicker
            myFoods={myFoods}
            initial={part.name}
            onPick={(f) => {
              onChange(componentFromFood(f));
              onPicking(false);
              onPicked();
            }}
          />
        </div>
      )}
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-3 active:opacity-60"
        >
          <Trash2 size={18} strokeWidth={1.75} aria-hidden />
        </button>
        <button
          type="button"
          aria-expanded={picking}
          onClick={() => onPicking(!picking)}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-2 text-[15px] text-ink-2 active:opacity-60"
        >
          <Search size={18} strokeWidth={1.75} aria-hidden /> {picking ? 'Close list' : 'Search'}
        </button>
        <span className="min-w-0 flex-1 truncate text-right text-[13px] text-ink-3 tabular-nums">{macros}</span>
        <button
          type="button"
          onClick={onDone}
          className="h-11 shrink-0 rounded-xl px-3 text-[15px] font-medium text-accent active:opacity-60"
        >
          Done
        </button>
      </div>
    </div>
  );
}

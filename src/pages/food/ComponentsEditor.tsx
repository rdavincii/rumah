// Edit the foods inside a combined meal. Each part is one row: name with its portion in muted
// text underneath, calories on the right. Tap a row to edit it inline (name, amount, unit,
// calories); calories follow the amount unless typed. Totals are recalculated from the parts.
import { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui';
import { componentFromFood, sumComponents } from '@/lib/food/combined';
import { componentToPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart } from '@/lib/food/mealBuilder';
import type { FoodRef, MealComponent } from '@/lib/food/model';
import { FoodPicker } from './FoodPicker';
import { KcalInput, QtyInput, UnitSelect, portionText } from './PortionFields';

const blank = (): MealComponent => ({ name: '', kcal: null, proteinG: null, carbsG: null, fatG: null });

export function ComponentsEditor({
  parts, onChange, myFoods,
}: {
  parts: MealComponent[];
  onChange: (parts: MealComponent[]) => void;
  myFoods: FoodRef[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const t = sumComponents(parts);
  const set = (i: number, c: MealComponent) => onChange(parts.map((p, j) => (j === i ? c : p)));
  const close = () => {
    setOpen(null);
    setPicking(false);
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
                picking={picking}
                onPicking={setPicking}
                onChange={(c) => set(i, c)}
                onRemove={() => {
                  close();
                  onChange(parts.filter((_, j) => j !== i));
                }}
                onDone={close}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setOpen(i);
                  setPicking(false);
                }}
                className="flex min-h-14 w-full min-w-0 items-center gap-3 py-2 text-left transition-colors active:bg-muted/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{p.name || `Food ${i + 1}`}</span>
                  <span className="block truncate text-[13px] text-ink-3 tabular-nums">{portionText(p.qty, p.unit) || 'Tap to set portion'}</span>
                </span>
                <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
                  <span className={p.kcal == null ? 'text-[15px] text-warn' : 'text-[15px]'}>{p.kcal ?? '–'}</span>
                  <span className="ml-1 text-[13px] text-ink-3">kcal</span>
                </span>
              </button>
            )}
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => {
              onChange([...parts, blank()]);
              setOpen(parts.length);
              setPicking(true);
            }}
            className="flex h-11 w-full items-center gap-1.5 text-[15px] font-medium text-accent transition-colors active:bg-muted/60"
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden /> Add a food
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

/** One part opened for editing; calories rescale with the amount. */
function PartEditor({
  part, index, myFoods, picking, onPicking, onChange, onRemove, onDone,
}: {
  part: MealComponent;
  index: number;
  myFoods: FoodRef[];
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
  const label = part.name || `food ${index + 1}`;
  const n = partNutrition(bp);
  const macros = [n.proteinG != null && `P ${n.proteinG}`, n.carbsG != null && `C ${n.carbsG}`, n.fatG != null && `F ${n.fatG} g`].filter(Boolean).join(' · ');

  return (
    <div className="min-w-0 space-y-2 py-3">
      <Input
        aria-label={`Food ${index + 1}`}
        name={`part-${index + 1}`}
        value={part.name}
        placeholder="e.g. Telur goreng…"
        autoComplete="off"
        className="font-medium"
        onChange={(e) => onChange({ ...part, name: e.target.value })}
      />
      <div className="flex min-w-0 items-center gap-2">
        <QtyInput label={`Amount of ${label}`} value={bp.qty} max={bp.unit === 'g' ? 5000 : 50} onChange={(q) => apply((x) => setPartQty(x, q))} />
        <UnitSelect
          label={`Unit of ${label}`}
          value={bp.unit}
          choices={unitChoices(bp)}
          onChange={(u) => apply((x) => setPartUnit(x, u))}
          className="min-w-0 flex-1"
        />
        <KcalInput label={`Calories of ${label}`} value={n.kcal} onChange={(k) => apply((x) => setPartKcal(x, k))} />
      </div>
      {picking && (
        <div className="rounded-xl bg-muted/60 p-2">
          <FoodPicker
            myFoods={myFoods}
            initial={part.name}
            onPick={(f) => {
              onChange(componentFromFood(f));
              onPicking(false);
            }}
          />
        </div>
      )}
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-3 transition-colors hover:bg-muted active:bg-muted"
        >
          <Trash2 size={16} strokeWidth={1.5} aria-hidden />
        </button>
        <button
          type="button"
          aria-expanded={picking}
          onClick={() => onPicking(!picking)}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-2 text-[15px] text-ink-2 transition-colors hover:bg-muted active:bg-muted"
        >
          <Search size={16} strokeWidth={1.5} aria-hidden /> {picking ? 'Close list' : 'Find food'}
        </button>
        <span className="min-w-0 flex-1 truncate text-right text-[13px] text-ink-3 tabular-nums">{macros}</span>
        <button
          type="button"
          onClick={onDone}
          className="h-11 shrink-0 rounded-xl px-3 text-[15px] font-medium text-accent transition-colors hover:bg-muted active:bg-muted"
        >
          Done
        </button>
      </div>
    </div>
  );
}

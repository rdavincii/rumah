// Edit the foods inside a combined meal: rename, fix calories, swap for a known food,
// add or remove. Totals are recalculated from the parts.
import { useState } from 'react';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { componentFromFood, setComponentKcal, sumComponents } from '@/lib/food/combined';
import { componentToPart, partNutrition, setPartQty, setPartUnit, unitChoices, type BuilderPart } from '@/lib/food/mealBuilder';
import type { FoodRef, MealComponent } from '@/lib/food/model';
import { FoodPicker } from './FoodPicker';
import { KcalInput, QtyInput, UnitSelect, portionText } from './PortionFields';

export function ComponentsEditor({
  parts, onChange, myFoods,
}: {
  parts: MealComponent[];
  onChange: (parts: MealComponent[]) => void;
  myFoods: FoodRef[];
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const [portion, setPortion] = useState<number | null>(null);
  const t = sumComponents(parts);
  const set = (i: number, c: MealComponent) => onChange(parts.map((p, j) => (j === i ? c : p)));

  return (
    <div className="mb-3">
      <span className="mb-1 block text-[13px] font-medium text-ink-2">What’s in it</span>
      <ul className="space-y-2">
        {parts.map((p, i) => (
          <li key={i}>
            <div className="flex items-center gap-2">
              <Input
                aria-label={`Food ${i + 1}`}
                value={p.name}
                placeholder="e.g. Fried egg…"
                autoComplete="off"
                className="min-w-0 flex-1"
                onChange={(e) => set(i, { ...p, name: e.target.value })}
              />
              <KcalInput
                label={`Calories of ${p.name || `food ${i + 1}`}`}
                value={p.kcal}
                onChange={(k) => set(i, setComponentKcal(p, k))}
              />
              <button
                type="button"
                aria-label={`Find ${p.name || 'food'}`}
                onClick={() => setPicking(picking === i ? null : i)}
                className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl text-ink-3 active:bg-muted"
              >
                <Search size={17} />
              </button>
              <button
                type="button"
                aria-label={`Remove ${p.name || 'food'}`}
                onClick={() => {
                  setPicking(null);
                  setPortion(null);
                  onChange(parts.filter((_, j) => j !== i));
                }}
                className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl text-ink-3 active:bg-muted"
              >
                <X size={17} />
              </button>
            </div>
            {portion === i ? (
              <PortionRow part={p} index={i} myFoods={myFoods} onChange={(c) => set(i, c)} onDone={() => setPortion(null)} />
            ) : (
              <button
                type="button"
                aria-label={`Edit portion of ${p.name || `food ${i + 1}`}`}
                onClick={() => setPortion(i)}
                className="mt-1 flex h-8 items-center gap-1 rounded-lg px-1 text-[13px] text-ink-3 tabular-nums transition-colors active:bg-muted"
              >
                {portionText(p.qty, p.unit) || 'Set portion'}
                <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
              </button>
            )}
            {picking === i && (
              <div className="mt-2 rounded-xl bg-muted/50 p-2">
                <FoodPicker
                  myFoods={myFoods}
                  initial={p.name}
                  onPick={(f) => {
                    set(i, componentFromFood(f));
                    setPicking(null);
                  }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        className="mt-1"
        onClick={() => {
          onChange([...parts, { name: '', kcal: null, proteinG: null, carbsG: null, fatG: null }]);
          setPicking(parts.length);
        }}
      >
        <Plus size={14} /> Add a food
      </Button>
      <p className="mt-1 rounded-xl bg-muted px-3 py-2 text-sm tabular-nums">
        <span className="font-semibold">{t.kcal ?? '?'} kcal</span>
        <span className="text-ink-2">
          {' '}· Protein {t.proteinG ?? '–'} g · Carbs {t.carbsG ?? '–'} g · Fat {t.fatG ?? '–'} g
        </span>
      </p>
    </div>
  );
}

/** Inline amount + unit editor for one part; calories rescale with the amount. */
function PortionRow({
  part, index, myFoods, onChange, onDone,
}: {
  part: MealComponent;
  index: number;
  myFoods: FoodRef[];
  onChange: (c: MealComponent) => void;
  onDone: () => void;
}) {
  // Keep exact per-unit values while editing so repeated changes don't drift from rounding.
  const [bp, setBp] = useState(() => componentToPart(part, myFoods));
  const [seen, setSeen] = useState(part);
  if (part !== seen) {
    setSeen(part);
    // Calories or name changed elsewhere (typed kcal, picked food): restart from the part.
    if (part.kcal !== partNutrition(bp).kcal || part.name !== bp.name || part.qty !== bp.qty || part.unit !== bp.unit) setBp(componentToPart(part, myFoods));
  }
  const apply = (fn: (x: BuilderPart) => BuilderPart) => {
    const next = fn(bp);
    setBp(next);
    onChange({ ...part, ...partNutrition(next), qty: next.qty, unit: next.unit });
  };
  const label = part.name || `food ${index + 1}`;
  return (
    <div className="mt-2 flex items-center gap-2">
      <QtyInput
        label={`Amount of ${label}`}
        value={bp.qty}
        max={bp.unit === 'g' ? 5000 : 50}
        onChange={(q) => apply((x) => setPartQty(x, q))}
      />
      <UnitSelect
        label={`Unit of ${label}`}
        value={bp.unit}
        choices={unitChoices(bp)}
        onChange={(u) => apply((x) => setPartUnit(x, u))}
      />
      <button
        type="button"
        onClick={onDone}
        className="ml-auto h-11 rounded-xl px-3 text-[15px] font-medium text-accent transition-colors active:bg-muted"
      >
        Done
      </button>
    </div>
  );
}

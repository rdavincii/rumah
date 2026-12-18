// Edit the foods inside a combined meal: rename, fix calories, swap for a known food,
// add or remove. Totals are recalculated from the parts.
import { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { componentFromFood, setComponentKcal, sumComponents } from '@/lib/food/combined';
import type { FoodRef, MealComponent } from '@/lib/food/model';
import { FoodPicker } from './FoodPicker';

export function ComponentsEditor({
  parts, onChange, myFoods,
}: {
  parts: MealComponent[];
  onChange: (parts: MealComponent[]) => void;
  myFoods: FoodRef[];
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const t = sumComponents(parts);
  const set = (i: number, c: MealComponent) => onChange(parts.map((p, j) => (j === i ? c : p)));

  return (
    <div className="mb-3">
      <span className="mb-1 block text-[13px] font-medium text-ink-2">What’s in it</span>
      <ul className="space-y-2">
        {parts.map((p, i) => (
          <li key={i}>
            <div className="flex items-center gap-1.5">
              <Input
                aria-label={`Food ${i + 1}`}
                value={p.name}
                placeholder="e.g. Fried egg…"
                autoComplete="off"
                className="min-w-0 flex-1"
                onChange={(e) => set(i, { ...p, name: e.target.value })}
              />
              <KcalBox value={p.kcal} onChange={(k) => set(i, setComponentKcal(p, k))} />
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
                  onChange(parts.filter((_, j) => j !== i));
                }}
                className="flex h-11 w-9 shrink-0 items-center justify-center rounded-xl text-ink-3 active:bg-muted"
              >
                <X size={17} />
              </button>
            </div>
            {p.qty != null && p.unit && <p className="mt-0.5 pl-1 text-xs text-ink-3 tabular-nums">{Math.round(p.qty * 100) / 100} {p.unit}</p>}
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

function KcalBox({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if ((text.trim() === '' ? null : Math.round(Number(text))) !== value) setText(value == null ? '' : String(value));
  }
  return (
    <div className="relative w-22 shrink-0">
      <Input
        aria-label="Calories"
        inputMode="numeric"
        value={text}
        placeholder="?"
        autoComplete="off"
        className="pr-9 text-right tabular-nums"
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          const n = Number(v);
          if (v === '') onChange(null);
          else if (Number.isFinite(n) && n >= 0 && n <= 5000) onChange(Math.round(n));
        }}
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-3">kcal</span>
    </div>
  );
}

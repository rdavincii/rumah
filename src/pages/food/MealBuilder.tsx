// The meal breakdown under the quick log box: title and total on top, then each part with
// an editable portion (amount + unit) and calories that follow it. MyFitnessPal style.
import { useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { Button, Input, Select, cx } from '@/components/ui';
import type { FoodRef } from '@/lib/food/model';
import { formatRM } from '@/lib/food/money';
import {
  localPartFor, manualPart, parseQty, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart,
} from '@/lib/food/mealBuilder';
import type { MealBuilderState } from './useMealBuilder';

export function MealBuilder({
  b, myFoods, onLog, onReview,
}: {
  b: MealBuilderState;
  myFoods: FoodRef[];
  onLog: () => void;
  onReview: () => void;
}) {
  const t = b.totals;
  const set = (id: string, fn: (p: BuilderPart) => BuilderPart) => b.setParts((all) => all.map((p) => (p.id === id ? fn(p) : p)));
  const canLog = b.parts.some((p) => p.name.trim());

  return (
    <section aria-label="Meal breakdown" className="mt-3 rounded-2xl bg-muted/50 p-3">
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">{b.title}</p>
        <p className="shrink-0 whitespace-nowrap tabular-nums">
          <span className="text-[22px] font-semibold leading-none">{t.kcal ?? '–'}</span>
          <span className="ml-1 text-xs text-ink-3">kcal</span>
        </p>
      </div>
      <p className="mt-0.5 text-xs text-ink-3 tabular-nums">
        Protein {t.proteinG ?? '–'} g · Carbs {t.carbsG ?? '–'} g · Fat {t.fatG ?? '–'} g
        {b.priceSen ? ` · ${formatRM(b.priceSen)}` : ''}
      </p>
      <AiLine b={b} />

      <ul className="mt-2 divide-y divide-line border-t border-line">
        {b.parts.map((p, i) => (
          <PartRow
            key={p.id}
            p={p}
            index={i}
            onChange={(fn) => set(p.id, fn)}
            onRemove={() => b.setParts((all) => all.filter((x) => x.id !== p.id))}
            onNameDone={(name) => {
              if (p.per.kcal != null) return;
              const hit = localPartFor(name, myFoods);
              if (hit) set(p.id, () => ({ ...hit, id: p.id, name: p.name }));
            }}
          />
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="mt-1 -ml-1" onClick={() => b.setParts((all) => [...all, manualPart()])}>
        <Plus size={15} /> Add food
      </Button>

      <div className="mt-2 flex gap-2">
        <Button variant="primary" className="flex-1" onClick={onLog} disabled={!canLog}>
          Log meal{t.kcal != null ? ` · ${t.kcal} kcal` : ''}
        </Button>
        <Button variant="soft" onClick={onReview} disabled={!canLog}>
          More
        </Button>
      </div>
    </section>
  );
}

function AiLine({ b }: { b: MealBuilderState }) {
  if (b.stale)
    return (
      <button type="button" onClick={b.resuggest} className="mt-1 text-xs font-medium text-accent">
        Title changed · suggest parts again
      </button>
    );
  if (b.aiReady)
    return (
      <button type="button" onClick={b.useAi} className="mt-1 text-xs font-medium text-accent">
        AI breakdown ready · use it
      </button>
    );
  if (b.ai === 'loading')
    return (
      <p role="status" className="mt-1 flex items-center gap-1 text-xs text-ink-3">
        <Loader2 size={12} className="animate-spin motion-reduce:animate-none" /> Refining with AI…
      </p>
    );
  if (b.edited) return <p className="mt-1 text-xs text-ink-3">Edited by you</p>;
  if (b.ai === 'done') return <p className="mt-1 text-xs text-ink-3">AI estimate · tap a number to change it</p>;
  if (b.ai === 'error') return <p className="mt-1 text-xs text-ink-3">Typical portions · AI couldn’t help this time</p>;
  return <p className="mt-1 text-xs text-ink-3">Typical portions · tap a number to change it</p>;
}

const fmtQty = (q: number) => String(Math.round(q * 100) / 100);

function PartRow({
  p, index, onChange, onRemove, onNameDone,
}: {
  p: BuilderPart;
  index: number;
  onChange: (fn: (p: BuilderPart) => BuilderPart) => void;
  onRemove: () => void;
  onNameDone: (name: string) => void;
}) {
  const n = partNutrition(p);
  // Free text so "1." or "1/2" can be typed; synced when the amount changes elsewhere (unit switch).
  const [qtyText, setQtyText] = useState(fmtQty(p.qty));
  const [lastQty, setLastQty] = useState(p.qty);
  if (p.qty !== lastQty) {
    setLastQty(p.qty);
    if (parseQty(qtyText) !== p.qty) setQtyText(fmtQty(p.qty));
  }
  const label = p.name || `food ${index + 1}`;
  const macros = [n.proteinG != null && `P ${n.proteinG}`, n.carbsG != null && `C ${n.carbsG}`, n.fatG != null && `F ${n.fatG}`].filter(Boolean).join(' · ');

  return (
    <li className="py-2">
      <div className="flex items-center gap-1.5">
        <Input
          aria-label={`Food ${index + 1}`}
          value={p.name}
          placeholder="e.g. Telur goreng…"
          autoComplete="off"
          autoFocus={!p.name && p.source === 'manual'}
          className="min-w-0 flex-1 px-2.5 font-medium"
          onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))}
          onBlur={(e) => onNameDone(e.target.value)}
        />
        <KcalBox value={n.kcal} label={label} onChange={(k) => onChange((x) => setPartKcal(x, k))} />
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className="flex h-11 w-8 shrink-0 items-center justify-center rounded-xl text-ink-3 active:bg-muted"
        >
          <X size={16} />
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <Input
          aria-label={`Amount of ${label}`}
          inputMode="decimal"
          value={qtyText}
          autoComplete="off"
          className="w-16 shrink-0 px-2 text-center tabular-nums"
          onChange={(e) => {
            setQtyText(e.target.value);
            const q = parseQty(e.target.value);
            if (q != null && q <= (p.unit === 'g' ? 5000 : 50)) onChange((x) => setPartQty(x, q));
          }}
        />
        <Select
          aria-label={`Unit of ${label}`}
          value={p.unit}
          onChange={(e) => onChange((x) => setPartUnit(x, e.target.value))}
          className="w-28 shrink-0 px-2.5"
          disabled={unitChoices(p).length < 2}
        >
          {unitChoices(p).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </Select>
        <span className={cx('min-w-0 flex-1 truncate text-right text-xs tabular-nums', n.kcal == null ? 'text-warn' : 'text-ink-3')}>
          {n.kcal == null ? 'Add calories' : macros}
        </span>
      </div>
    </li>
  );
}

function KcalBox({ value, label, onChange }: { value: number | null; label: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if ((text.trim() === '' ? null : Math.round(Number(text))) !== value) setText(value == null ? '' : String(value));
  }
  return (
    <div className="relative w-[5.75rem] shrink-0">
      <Input
        aria-label={`Calories of ${label}`}
        inputMode="numeric"
        value={text}
        placeholder="?"
        autoComplete="off"
        className="pl-2 pr-9 text-right font-semibold tabular-nums"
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

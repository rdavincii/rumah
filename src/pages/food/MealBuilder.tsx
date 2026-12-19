// The meal breakdown under the quick log box: title and total on top, then each part with
// an editable portion (amount + unit) and calories that follow it. MyFitnessPal style.
import { Loader2, Plus, X } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import type { FoodRef } from '@/lib/food/model';
import { formatRM } from '@/lib/food/money';
import {
  localPartFor, manualPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart,
} from '@/lib/food/mealBuilder';
import { KcalInput, QtyInput, UnitSelect } from './PortionFields';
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
    <section aria-label="Meal breakdown" className="mt-3 rounded-2xl border border-line bg-surface px-4 pt-4 pb-3">
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">{b.title}</p>
        <p className="shrink-0 whitespace-nowrap tabular-nums">
          <span className="text-[22px] leading-none font-semibold">{t.kcal ?? '–'}</span>
          <span className="ml-1 text-[13px] text-ink-3">kcal</span>
        </p>
      </div>
      <div className="mt-1 flex items-baseline gap-3">
        <p className="min-w-0 flex-1 text-[13px] text-ink-2 tabular-nums">
          Protein {t.proteinG ?? '–'} g · Carbs {t.carbsG ?? '–'} g · Fat {t.fatG ?? '–'} g
        </p>
        {b.priceSen ? <p className="shrink-0 text-[13px] text-ink-2 tabular-nums">{formatRM(b.priceSen)}</p> : null}
      </div>
      <AiLine b={b} />

      <ul className="mt-3 divide-y divide-line border-y border-line">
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
      <button
        type="button"
        onClick={() => b.setParts((all) => [...all, manualPart()])}
        className="mt-1 flex h-11 items-center gap-2 rounded-xl px-1 text-[15px] font-medium text-accent transition-colors active:bg-muted"
      >
        <Plus size={16} strokeWidth={1.5} /> Add food
      </button>

      <div className="mt-2 flex gap-2">
        <Button variant="primary" className="flex-1 tabular-nums" onClick={onLog} disabled={!canLog}>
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
  const action = 'mt-1 block h-6 text-[13px] font-medium text-accent';
  const quiet = 'mt-1 flex h-6 items-center gap-1.5 text-[13px] text-ink-3';
  if (b.stale)
    return (
      <button type="button" onClick={b.resuggest} className={action}>
        Title changed · suggest parts again
      </button>
    );
  if (b.aiReady)
    return (
      <button type="button" onClick={b.useAi} className={action}>
        AI breakdown ready · use it
      </button>
    );
  if (b.ai === 'loading')
    return (
      <p role="status" className={quiet}>
        <Loader2 size={12} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" /> Refining with AI…
      </p>
    );
  if (b.edited) return <p className={quiet}>Edited by you</p>;
  if (b.ai === 'done') return <p className={quiet}>AI estimate · tap a number to change it</p>;
  if (b.ai === 'error') return <p className={quiet}>Typical portions · AI couldn’t help this time</p>;
  return <p className={quiet}>Typical portions · tap a number to change it</p>;
}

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
  const label = p.name || `food ${index + 1}`;
  const macros = [n.proteinG != null && `P ${n.proteinG}`, n.carbsG != null && `C ${n.carbsG}`, n.fatG != null && `F ${n.fatG}`]
    .filter(Boolean)
    .join(' · ');

  // Two rows on one grid: name | kcal | remove, then amount + unit | macros | (empty), so the
  // calories and macros share one right edge.
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-2 gap-y-2 py-3">
      <Input
        aria-label={`Food ${index + 1}`}
        value={p.name}
        placeholder="e.g. Telur goreng"
        autoComplete="off"
        autoFocus={!p.name && p.source === 'manual'}
        className="min-w-0 font-medium"
        onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))}
        onBlur={(e) => onNameDone(e.target.value)}
      />
      <KcalInput label={`Calories of ${label}`} value={n.kcal} onChange={(k) => onChange((x) => setPartKcal(x, k))} />
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="flex size-11 items-center justify-center rounded-xl text-ink-3 transition-colors active:bg-muted"
      >
        <X size={16} strokeWidth={1.5} />
      </button>

      <div className="col-span-2 flex min-w-0 items-center gap-2">
        <QtyInput
          label={`Amount of ${label}`}
          value={p.qty}
          max={p.unit === 'g' ? 5000 : 50}
          onChange={(q) => onChange((x) => setPartQty(x, q))}
        />
        <UnitSelect label={`Unit of ${label}`} value={p.unit} choices={unitChoices(p)} onChange={(u) => onChange((x) => setPartUnit(x, u))} />
        <span className={n.kcal == null ? 'min-w-0 flex-1 truncate text-right text-[13px] text-warn' : 'min-w-0 flex-1 truncate text-right text-[13px] text-ink-3 tabular-nums'}>
          {n.kcal == null ? 'Add calories' : macros}
        </span>
      </div>
    </li>
  );
}

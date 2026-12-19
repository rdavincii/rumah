// The meal breakdown under the quick log box: title and total on top, then each part with
// an editable portion (amount + unit) and calories that follow it. MyFitnessPal style.
import { useState } from 'react';
import { Loader2, Package, Plus, X } from 'lucide-react';
import { useApp } from '@/app/state';
import { Button, Input } from '@/components/ui';
import { itemComponent } from '@/lib/food/inventoryParts';
import type { FoodRef } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { formatRM } from '@/lib/food/money';
import {
  componentToPart, localPartFor, manualPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart,
} from '@/lib/food/mealBuilder';
import { InventoryPicker } from './InventoryPicker';
import { PortionRow } from './PortionFields';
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
  const { tables } = useApp();
  const [stock, setStock] = useState(false);
  const en = useEnergy();

  return (
    <section aria-label="Meal breakdown" className="mt-3 min-w-0 rounded-2xl bg-surface px-4 pt-4 pb-3">
      <div className="flex items-baseline gap-3">
        <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">{b.title}</p>
        <p className="shrink-0 whitespace-nowrap tabular-nums">
          <span className="text-[22px] leading-none font-semibold">{t.kcal == null ? '–' : en.s(t.kcal)}</span>
          <span className="ml-1 text-[13px] text-ink-3">{en.unit}</span>
        </p>
      </div>
      <div className="mt-1 flex items-baseline gap-3">
        <p className="min-w-0 flex-1 text-[13px] text-ink-2 tabular-nums">
          Protein {t.proteinG ?? '–'} g · Carbs {t.carbsG ?? '–'} g · Fat {t.fatG ?? '–'} g
        </p>
        {b.priceSen ? <p className="shrink-0 text-[13px] text-ink-2 tabular-nums">{formatRM(b.priceSen)}</p> : null}
      </div>
      <AiLine b={b} />

      <ul className="mt-2 min-w-0 divide-y divide-line">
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
      <div className="mt-1 flex min-w-0 items-center gap-4">
        <button
          type="button"
          onClick={() => b.setParts((all) => [...all, manualPart()])}
          className="flex h-11 items-center gap-1.5 text-[15px] font-medium text-accent active:opacity-60"
        >
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Add food
        </button>
        <button
          type="button"
          aria-expanded={stock}
          onClick={() => setStock((v) => !v)}
          className="flex h-11 items-center gap-1.5 text-[15px] font-medium text-accent active:opacity-60"
        >
          <Package size={18} strokeWidth={1.75} aria-hidden /> From inventory
        </button>
      </div>
      {stock && (
        <InventoryPicker
          onPick={(item) => {
            b.setParts((all) => [...all, { ...componentToPart(itemComponent(item, tables.foods)), itemId: item.id }]);
            setStock(false);
          }}
        />
      )}

      <div className="mt-2 flex gap-2">
        <Button variant="primary" className="flex-1 tabular-nums" onClick={onLog} disabled={!canLog}>
          Log meal{t.kcal != null ? ` · ${en.fmt(t.kcal)}` : ''}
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

  // Row 1: name | remove. Row 2: qty | unit | kcal on a fixed 3-column grid. Row 3: macros.
  // Every cell is min-w-0 so nothing is pushed past the right edge at 375px.
  return (
    <li className="min-w-0 space-y-2 py-3">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-2">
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
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="flex size-11 items-center justify-center rounded-xl text-ink-3 transition-colors active:bg-muted"
      >
        <X size={16} strokeWidth={1.5} />
      </button>
      </div>
      <PortionRow
        label={label}
        qty={p.qty}
        maxQty={p.unit === 'g' ? 5000 : 50}
        onQty={(q) => onChange((x) => setPartQty(x, q))}
        unit={p.unit}
        units={p.itemId ? [p.unit] : unitChoices(p)}
        onUnit={(u) => onChange((x) => setPartUnit(x, u))}
        kcal={n.kcal}
        onKcal={(k) => onChange((x) => setPartKcal(x, k))}
      />
      {(n.kcal == null || macros) && (
        <p className={n.kcal == null ? 'truncate text-right text-[13px] text-warn' : 'truncate text-right text-[13px] text-ink-3 tabular-nums'}>
          {n.kcal == null ? 'Add calories' : macros}
        </p>
      )}
    </li>
  );
}

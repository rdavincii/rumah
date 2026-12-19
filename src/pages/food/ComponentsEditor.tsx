// Edit the items inside a meal. Each item is one row: name with its portion in muted text
// underneath, calories on the right. Tap a row to edit it inline (name, amount, unit, calories);
// swipe left for Edit and Delete (or swipe all the way to delete, with undo). Typing an item name
// suggests foods live: your inventory and the local table at once, online results a moment later.
// The globe button next to the name looks it up online and fills that same row. "From inventory"
// adds a stock item; saving the meal takes those portions from stock. Totals follow the items.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Loader2, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { Input } from '@/components/ui';
import { SwipeActions } from '@/components/SwipeActions';
import { toast } from '@/components/toast';
import { aiEstimator } from '@/lib/food/ai';
import { sumComponents } from '@/lib/food/combined';
import { rememberFood } from '@/lib/food/foods';
import { inventoryFoods, itemComponent, kcalPerPortion, portionWord } from '@/lib/food/inventoryParts';
import { bestOnlineMatch, blankItem, foodItem, itemSuggestions, replaceItem } from '@/lib/food/items';
import { componentToPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart } from '@/lib/food/mealBuilder';
import type { FoodRef, MealComponent } from '@/lib/food/model';
import type { FoodRow } from '@/lib/food/types';
import { searchWebFoods } from '@/lib/food/webFood';
import type { Item } from '@/lib/types';
import { InventoryPicker } from './InventoryPicker';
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
  const { tables } = useApp();
  const [open, setOpen] = useState<number | null>(startOpen ?? null);
  /** The open item was just added: suggest foods as soon as its name is typed. */
  const [fresh, setFresh] = useState(startOpen != null);
  const [stockOpen, setStockOpen] = useState(false);
  const t = sumComponents(parts);
  const set = (i: number, c: MealComponent) => onChange(replaceItem(parts, i, c));
  const close = () => {
    setOpen(null);
    setFresh(false);
  };
  const edit = (i: number) => {
    setOpen(i);
    setFresh(false);
    setStockOpen(false);
  };
  const remove = (i: number) => {
    const before = parts;
    const name = parts[i]?.name.trim() || 'Item';
    close();
    onChange(parts.filter((_, j) => j !== i));
    toast(`Removed ${name}`, () => onChange(before));
  };
  const addFromStock = (item: Item) => {
    onChange([...parts, itemComponent(item, tables.foods)]);
    setStockOpen(false);
    close();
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
                items={tables.items}
                foods={tables.foods}
                fresh={fresh}
                onChange={(c) => set(i, c)}
                onPickStock={(item) => set(i, itemComponent(item, tables.foods))}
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
                    <span className="block truncate text-[13px] text-ink-3 tabular-nums">
                      {portionText(p.qty, p.unit) || 'Tap to set portion'}
                      {p.itemId ? (p.eventId ? ' · taken from stock' : ' · from stock') : ''}
                    </span>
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
        <li className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => {
              onChange([...parts, blankItem()]);
              setOpen(parts.length);
              setFresh(true);
              setStockOpen(false);
            }}
            className="flex h-11 min-w-0 flex-1 items-center gap-1.5 text-[15px] font-medium text-accent active:opacity-60"
          >
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add item
          </button>
          <button
            type="button"
            aria-expanded={stockOpen}
            onClick={() => {
              setStockOpen((v) => !v);
              close();
            }}
            className="flex h-11 shrink-0 items-center gap-1.5 text-[15px] font-medium text-accent active:opacity-60"
          >
            <Package size={18} strokeWidth={1.75} aria-hidden /> {stockOpen ? 'Close' : 'From inventory'}
          </button>
        </li>
        {stockOpen && (
          <li className="min-w-0 pb-2">
            <InventoryPicker onPick={addFromStock} />
          </li>
        )}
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

const ONLINE_DEBOUNCE = 150;

/** One item opened for editing; calories rescale with the amount. */
function PartEditor({
  part, index, myFoods, items, foods, fresh, onChange, onPickStock, onRemove, onDone,
}: {
  part: MealComponent;
  index: number;
  myFoods: FoodRef[];
  items: Item[];
  foods: FoodRow[];
  fresh: boolean;
  onChange: (c: MealComponent) => void;
  onPickStock: (item: Item) => void;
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

  // Suggestions show live once the name is typed in this editor, and hide after a pick.
  const [typed, setTyped] = useState(fresh);
  const q = part.name.trim();
  const local = useMemo(() => (typed ? itemSuggestions(q, myFoods) : []), [typed, q, myFoods]);
  const stock = useMemo(() => (typed && q.length >= 2 ? inventoryFoods(items, q).slice(0, 2) : []), [typed, q, items]);
  const [web, setWeb] = useState<{ q: string; foods: FoodRef[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // Online suggestions a beat after typing stops (no AI here: that waits for the globe button).
  useEffect(() => {
    if (!typed || q.length < 3) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      searchWebFoods(q, ctl.signal).then(
        (foods) => !ctl.signal.aborted && setWeb({ q, foods }),
        () => {
          /* offline or blocked: local suggestions still work */
        },
      );
    }, ONLINE_DEBOUNCE);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [typed, q]);

  const localNames = new Set(local.map((s) => s.name.toLowerCase()));
  const online = web && web.q === q ? web.foods.filter((f) => !localNames.has(f.name.toLowerCase())).slice(0, 3) : [];

  const pickFood = (f: FoodRef) => {
    rememberFood(f);
    setTyped(false);
    setWeb(null);
    setErr(null);
    onChange(foodItem(f));
  };

  /** Globe button: look the name up online (AI as a last resort) and fill this row with the best match. */
  async function searchNow() {
    if (q.length < 2) {
      setErr('Type a food name first.');
      return;
    }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setErr(null);
    try {
      const est = aiEstimator(remoteConfig());
      let foods = await searchWebFoods(q, ctl.signal, est);
      if (!foods.length && est) {
        const e = await est(q);
        if (e) foods = [e];
      }
      if (ctl.signal.aborted) return;
      if (!foods.length) {
        setErr('Nothing found online. Enter the calories yourself.');
        return;
      }
      const at = bestOnlineMatch(q, foods);
      if (at < 0) {
        // No clear match: list what was found and let the person pick (the row stays as typed).
        setWeb({ q, foods });
        setTyped(true);
        setErr('No exact match online. Pick the closest one below.');
        return;
      }
      const best = foods[at]!;
      const rest = foods.filter((_, j) => j !== at);
      rememberFood(best);
      const next = foodItem(best);
      onChange(next);
      // Keep the other matches one tap away, under the new name.
      setWeb(rest.length ? { q: next.name.trim(), foods: rest } : null);
      setTyped(rest.length > 0);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr(navigator.onLine ? 'Online search failed. Try again.' : 'You’re offline.');
    } finally {
      if (abort.current === ctl) setBusy(false);
    }
  }

  const showList = typed && (stock.length > 0 || local.length > 0 || online.length > 0);

  return (
    <div className="min-w-0 space-y-2 py-3">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_2.75rem] items-center gap-2">
        <Input
          aria-label={`Item ${index + 1}`}
          name={`part-${index + 1}`}
          value={part.name}
          placeholder="e.g. Roti canai telur…"
          autoComplete="off"
          enterKeyHint="done"
          className="min-w-0 font-medium"
          aria-autocomplete="list"
          aria-expanded={showList}
          onChange={(e) => {
            setTyped(true);
            setErr(null);
            onChange({ ...part, name: e.target.value });
          }}
        />
        <button
          type="button"
          aria-label={`Search online for ${label}`}
          onClick={() => void searchNow()}
          disabled={busy}
          className="flex size-11 items-center justify-center rounded-xl bg-muted text-ink-2 active:opacity-60 disabled:opacity-60"
        >
          {busy ? (
            <Loader2 size={18} strokeWidth={1.75} className="animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Globe size={18} strokeWidth={1.75} aria-hidden />
          )}
        </button>
      </div>
      {busy && <p role="status" className="sr-only">Searching online…</p>}
      {err && <p role="alert" className="px-1 text-[13px] text-warn">{err}</p>}
      {showList && (
        <ul aria-label="Suggestions" className="min-w-0 divide-y divide-line overflow-hidden rounded-xl bg-muted">
          {stock.map((item) => (
            <SuggestionRow
              key={'s' + item.id}
              name={item.name}
              portion={portionText(1, portionWord(item))}
              tag="In stock"
              kcal={kcalPerPortion(item, foods)}
              onPick={() => {
                setTyped(false);
                onPickStock(item);
              }}
            />
          ))}
          {local.map((s) => (
            <SuggestionRow
              key={'l' + s.name}
              name={s.name}
              portion={portionText(s.qty, s.unit)}
              kcal={s.kcal}
              onPick={() => {
                setTyped(false);
                setWeb(null);
                onChange(s);
              }}
            />
          ))}
          {online.map((f) => (
            <SuggestionRow key={'w' + f.key} name={f.name} portion={f.serving} tag={f.source === 'ai' ? 'AI guess' : 'Online'} kcal={f.kcal} onPick={() => pickFood(f)} />
          ))}
        </ul>
      )}
      <PortionRow
        label={label}
        qty={bp.qty}
        maxQty={bp.unit === 'g' ? 5000 : 50}
        onQty={(qq) => apply((x) => setPartQty(x, qq))}
        unit={bp.unit}
        // A stock item counts its own portions (slices of the loaf), so its unit stays put.
        units={part.itemId ? [bp.unit] : unitChoices(bp)}
        onUnit={(u) => apply((x) => setPartUnit(x, u))}
        kcal={n.kcal}
        onKcal={(k) => apply((x) => setPartKcal(x, k))}
      />
      {part.itemId && part.eventId !== undefined && (
        <p className="px-1 text-[13px] text-ink-3">Already taken from stock. Changing the amount won’t change stock again.</p>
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

function SuggestionRow({ name, portion, tag, kcal, onPick }: { name: string; portion: string; tag?: string; kcal: number | null; onPick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onPick} className="flex min-h-11 w-full min-w-0 items-center gap-3 px-3 py-1.5 text-left active:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px]">{name}</span>
          <span className="block truncate text-[13px] text-ink-3">{[portion, tag].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="shrink-0 text-[15px] tabular-nums">
          {kcal ?? '–'}
          <span className="ml-1 text-[13px] text-ink-3">kcal</span>
        </span>
      </button>
    </li>
  );
}

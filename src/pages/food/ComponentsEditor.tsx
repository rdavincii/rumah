// The foods inside a meal. Each one is a row: its name and amount, its calories, Small / Normal / Big, and
// a button to take it out. Tap the name to swap it for another food or type exact numbers; when a photo
// scan was not sure, the other foods it could be sit right in the row. Swiping works too: left for Edit,
// right for Delete (with undo). Typing a name suggests foods live: your inventory and the local table at
// once, online results a moment later. The globe button looks the name up online and fills that same row.
// "From inventory" adds a stock item; saving the meal takes those portions from stock. Totals follow the foods.
import { useEffect, useMemo, useRef, useState } from 'react';
import { DotSpinner } from '@/components/Dots';
import { Globe, Package, Plus, Trash2, X } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { Chip, ChipRow, Input, Segmented, cx } from '@/components/ui';
import { SwipeActions } from '@/components/SwipeActions';
import { toast } from '@/components/toast';
import { aiEstimator } from '@/lib/food/ai';
import { useEnergy } from '@/lib/food/energy';
import { sumComponents } from '@/lib/food/combined';
import { PORTION_FACTOR, rememberFood } from '@/lib/food/foods';
import { inventoryFoods, itemComponent, kcalPerPortion, portionWord } from '@/lib/food/inventoryParts';
import { bestOnlineMatch, blankItem, foodItem, itemSuggestions, replaceItem } from '@/lib/food/items';
import { componentToPart, partNutrition, setPartKcal, setPartQty, setPartUnit, unitChoices, type BuilderPart } from '@/lib/food/mealBuilder';
import type { FoodRef, MealComponent, Portion, ScanNote } from '@/lib/food/model';
import { setSize, sizeOf } from '@/lib/food/portionSize';
import { seenKey } from '@/lib/food/scanMemory';
import type { FoodRow } from '@/lib/food/types';
import { searchWebFoods } from '@/lib/food/webFood';
import type { Item } from '@/lib/types';
import { InventoryPicker } from './InventoryPicker';
import { PortionRow, portionText } from './PortionFields';

const SIZES: { value: Portion; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'regular', label: 'Normal' },
  { value: 'large', label: 'Big' },
];

export function ComponentsEditor({
  parts, onChange, myFoods, startOpen, card, notes, open: openProp, onOpen,
}: {
  parts: MealComponent[];
  onChange: (parts: MealComponent[]) => void;
  myFoods: FoodRef[];
  /** Open this item for editing straight away (a just-added item). */
  startOpen?: number;
  /** It sits in a grey card, so what is grey on a sheet turns dark here. */
  card?: boolean;
  /** What the photo scan said about each food, by seenKey. */
  notes?: Record<string, ScanNote>;
  /** Which row is open, when something outside (the photo) can open one too. */
  open?: number | null;
  onOpen?: (i: number | null) => void;
}) {
  const { tables } = useApp();
  const en = useEnergy();
  const [openHere, setOpenHere] = useState<number | null>(startOpen ?? null);
  const open = onOpen ? (openProp ?? null) : openHere;
  const setOpen = onOpen ?? setOpenHere;
  /** The open item was just added: suggest foods as soon as its name is typed. */
  const [fresh, setFresh] = useState(startOpen != null);
  const [stockOpen, setStockOpen] = useState(false);
  const t = sumComponents(parts);
  /** A swapped food keeps the name the scan gave it, so the swap is remembered. */
  const set = (i: number, c: MealComponent) => onChange(replaceItem(parts, i, parts[i]?.seen ? { ...c, seen: parts[i].seen } : c));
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
  const noteOf = (p: MealComponent) => (notes && p.seen ? notes[seenKey(p.seen)] : undefined);
  /** The other foods it could be, without the one it is now. */
  const swaps = (p: MealComponent) => (noteOf(p)?.alts ?? []).filter((a) => seenKey(a.name) !== seenKey(p.name));

  return (
    <div className="mb-4 min-w-0">
      <span className="mb-1 block text-[13px] font-medium text-ink-2">What’s in it</span>
      <ul className="divide-y divide-line border-y border-line">
        {parts.map((p, i) => {
          const note = noteOf(p);
          const grams = note?.grams && seenKey(p.name) === seenKey(p.seen) ? Math.round((note.grams * PORTION_FACTOR[sizeOf(p)]) / 10) * 10 : 0;
          const label = p.name || `item ${i + 1}`;
          return (
            <li key={i} id={notes ? `food-row-${i}` : undefined} className="min-w-0" data-scan-item={notes ? '' : undefined}>
              {open === i ? (
                <PartEditor
                  part={p}
                  index={i}
                  myFoods={myFoods}
                  items={tables.items}
                  foods={tables.foods}
                  fresh={fresh}
                  swaps={swaps(p)}
                  onChange={(c) => set(i, c)}
                  onPickStock={(item) => set(i, itemComponent(item, tables.foods))}
                  onRemove={() => remove(i)}
                  onDone={close}
                />
              ) : (
                <SwipeActions label={label} contentClassName={card ? 'bg-muted-solid' : 'bg-surface'} onEdit={() => edit(i)} onDelete={() => remove(i)}>
                  <button
                    type="button"
                    onClick={() => edit(i)}
                    aria-label={`Change ${label}`}
                    className="flex min-h-13 w-full min-w-0 items-center gap-3 pt-2 pb-1 text-left active:opacity-60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px]">{p.name || `Item ${i + 1}`}</span>
                      <span className="block truncate text-[13px] text-ink-3">
                        {[portionText(p.qty, p.unit), grams >= 20 && p.unit !== 'g' && `about ${grams} g`].filter(Boolean).join(', ') || 'Tap to set portion'}
                        {p.itemId ? (p.eventId ? ', taken from stock' : ', from stock') : ''}
                        {note?.learned && ', like last time'}
                      </span>
                    </span>
                    <span className="shrink-0 text-right whitespace-nowrap">
                      <span className={p.kcal == null ? 'text-[17px] text-warn' : 'text-[17px] font-medium'}>{p.kcal == null ? '–' : en.s(p.kcal)}</span>
                      <span className="ml-1 text-[13px] text-ink-3">{en.unit}</span>
                    </span>
                  </button>
                  {note?.unsure && swaps(p).length > 0 && (
                    <div className="pb-2">
                      <p className="pb-1.5 text-[13px] text-ink-2">Not sure about this one. Is it one of these?</p>
                      <ChipRow aria-label={`Other foods ${label} could be`}>
                        {swaps(p).map((a) => (
                          <Chip key={a.name} className={cx('max-w-full', card && 'bg-surface!')} onClick={() => set(i, a)}>
                            <span className="truncate">{a.name}</span>
                          </Chip>
                        ))}
                      </ChipRow>
                    </div>
                  )}
                  {/* A stock item counts its own portions, so it has no small or big. */}
                  {!p.itemId && (
                    <div className="flex items-center gap-1 pb-2">
                      <div className={cx('min-w-0 flex-1', card && '[&>div]:bg-surface')}>
                        <Segmented aria-label={`Portion of ${label}`} value={sizeOf(p)} options={SIZES} onChange={(v) => set(i, setSize(p, v))} />
                      </div>
                      <button type="button" aria-label={`Take out ${label}`} onClick={() => remove(i)} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-3 active:opacity-60">
                        <X size={18} strokeWidth={1.75} aria-hidden />
                      </button>
                    </div>
                  )}
                </SwipeActions>
              )}
            </li>
          );
        })}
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
      {/* The review screen shows the total on top, next to the photo. */}
      {!notes && (
        <p className="flex min-w-0 items-baseline gap-3 pt-2 text-[13px]">
          <span className="shrink-0 text-ink-2">Total</span>
          <span className="min-w-0 flex-1 truncate text-right text-ink-3">
            P {t.proteinG ?? '–'}, C {t.carbsG ?? '–'}, F {t.fatG ?? '–'} g
          </span>
          <span className="shrink-0 text-[15px] font-medium text-ink">{t.kcal == null ? '– ' + en.unit : en.fmt(t.kcal)}</span>
        </p>
      )}
    </div>
  );
}

const ONLINE_DEBOUNCE = 150;

/** One item opened for editing; calories rescale with the amount. */
function PartEditor({
  part, index, myFoods, items, foods, fresh, swaps, onChange, onPickStock, onRemove, onDone,
}: {
  part: MealComponent;
  index: number;
  myFoods: FoodRef[];
  items: Item[];
  foods: FoodRow[];
  fresh: boolean;
  /** Other foods the photo scan said it could be. */
  swaps: MealComponent[];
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
  const apply = (fn: (x: BuilderPart) => BuilderPart, typed = part.typed) => {
    const next = fn(bp);
    setBp(next);
    onChange({ ...part, ...partNutrition(next), qty: next.qty, unit: next.unit, ...(typed ? { typed } : {}) });
  };
  const label = part.name || `item ${index + 1}`;
  const n = partNutrition(bp);
  const macros = [n.proteinG != null && `P ${n.proteinG}`, n.carbsG != null && `C ${n.carbsG}`, n.fatG != null && `F ${n.fatG} g`].filter(Boolean).join(', ');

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
            <DotSpinner size={18} />
          ) : (
            <Globe size={18} strokeWidth={1.75} aria-hidden />
          )}
        </button>
      </div>
      {!showList && swaps.length > 0 && (
        <ChipRow aria-label={`Other foods ${label} could be`}>
          {swaps.map((a) => (
            <Chip key={a.name} className="max-w-full" onClick={() => onChange(a)}>
              <span className="truncate">{a.name}</span>
            </Chip>
          ))}
        </ChipRow>
      )}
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
        onKcal={(k) => apply((x) => setPartKcal(x, k), true)}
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
        <span className="min-w-0 flex-1 truncate text-right text-[13px] text-ink-3">{macros}</span>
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
  const en = useEnergy();
  return (
    <li>
      <button type="button" onClick={onPick} className="flex min-h-11 w-full min-w-0 items-center gap-3 px-3 py-1.5 text-left active:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px]">{name}</span>
          <span className="block truncate text-[13px] text-ink-3">{[portion, tag].filter(Boolean).join(', ')}</span>
        </span>
        <span className="shrink-0 text-[15px]">
          {kcal == null ? '–' : en.s(kcal)}
          <span className="ml-1 text-[13px] text-ink-3">{en.unit}</span>
        </span>
      </button>
    </li>
  );
}

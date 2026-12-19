// Search foods: built-in Malaysian table, My foods / recipes, and online (Open Food Facts, USDA, AI).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Package, Search } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { Badge, Button, Input, cx } from '@/components/ui';
import { stockLabel } from '@/lib/format';
import { aiEstimator } from '@/lib/food/ai';
import { FOODS, rememberFood, suggestFoods } from '@/lib/food/foods';
import { inventoryFoods, kcalPerPortion, portionWord } from '@/lib/food/inventoryParts';
import type { FoodRef } from '@/lib/food/model';
import { useEnergy } from '@/lib/food/energy';
import { searchWebFoods } from '@/lib/food/webFood';
import type { Item } from '@/lib/types';
import { InventoryPicker } from './InventoryPicker';

export function FoodPicker({
  myFoods, onPick, onPickItem, initial = '',
}: {
  myFoods: FoodRef[];
  onPick: (f: FoodRef) => void;
  /** Set to offer inventory food too: in-stock matches in the results and an Inventory button. */
  onPickItem?: (item: Item) => void;
  initial?: string;
  /** Ignored: auto-focusing pops the iOS keyboard mid sheet animation. */ autoFocus?: boolean;
}) {
  const { tables } = useApp();
  const [q, setQ] = useState(initial);
  const [web, setWeb] = useState<FoodRef[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const stock = useMemo(
    () => (onPickItem && q.trim().length >= 2 ? inventoryFoods(tables.items, q).filter((i) => i.qty > 0).slice(0, 4) : []),
    [onPickItem, q, tables.items],
  );

  const local = useMemo(() => {
    const query = q.trim();
    if (!query) return myFoods.slice(0, 8).map((food) => ({ food }));
    return suggestFoods(query, [...myFoods, ...FOODS], 8, 0.45);
  }, [q, myFoods]);
  const mineKeys = useMemo(() => new Set(myFoods.map((f) => f.key)), [myFoods]);

  async function searchOnline() {
    const query = q.trim();
    if (!query) return;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setErr(null);
    try {
      const res = await searchWebFoods(query, ctl.signal, aiEstimator(remoteConfig()));
      setWeb(res);
      if (!res.length) setErr('Nothing found online. You can enter the calories yourself.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr(navigator.onLine ? 'Online search failed. Try again.' : 'You’re offline.');
    } finally {
      setBusy(false);
    }
  }

  const pick = (f: FoodRef) => {
    rememberFood(f);
    onPick(f);
  };

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input
            value={q}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            name="food-search"
            aria-label="Search foods"
            placeholder="Search a food, e.g. roti canai…"
            className="pl-9"
            onChange={(e) => {
              setQ(e.target.value);
              setWeb(null);
              setErr(null);
              setBrowsing(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && local.length === 0 && searchOnline()}
          />
        </div>
        <Button variant="soft" className="shrink-0 px-3!" onClick={searchOnline} disabled={!q.trim() || busy} aria-label="Search online">
          <Globe size={17} strokeWidth={1.75} aria-hidden /> {busy ? '…' : 'Online'}
        </Button>
        {onPickItem && (
          <Button
            variant="soft"
            className={cx('w-11 shrink-0 px-0!', browsing && 'bg-accent-soft!')}
            aria-label="Pick from inventory"
            aria-pressed={browsing}
            onClick={() => setBrowsing((b) => !b)}
          >
            <Package size={18} strokeWidth={1.75} aria-hidden />
          </Button>
        )}
      </div>
      {browsing && onPickItem ? (
        <div className="mt-2 min-w-0">
          <p className="text-[13px] font-medium text-ink-3">From inventory</p>
          <InventoryPicker onPick={onPickItem} />
        </div>
      ) : (
        <>
      {!q.trim() && myFoods.length > 0 && <p className="mt-3 text-[13px] font-medium text-ink-3">Your foods</p>}
      <ul className="mt-2 min-w-0 divide-y divide-line">
        {stock.map((item) => (
          <StockRowBtn key={'s' + item.id} item={item} kcal={kcalPerPortion(item, tables.foods)} onClick={() => onPickItem?.(item)} />
        ))}
        {local.map(({ food }) => (
          <FoodRowBtn key={'l' + food.key} f={food} mine={mineKeys.has(food.key)} onClick={() => pick(food)} />
        ))}
        {web?.map((food) => <FoodRowBtn key={'w' + food.key} f={food} onClick={() => pick(food)} />)}
      </ul>
      {q.trim() && local.length === 0 && stock.length === 0 && !web && !busy && <p className="py-3 text-[15px] text-ink-3">No match in your list. Tap Online to look it up.</p>}
      {busy && <p role="status" className="py-3 text-[15px] text-ink-3">Searching online…</p>}
      {err && <p role="alert" className="py-2 text-[15px] text-warn">{err}</p>}
        </>
      )}
    </div>
  );
}

function StockRowBtn({ item, kcal, onClick }: { item: Item; kcal: number | null; onClick: () => void }) {
  const sub = [item.brand?.trim(), `per ${portionWord(item)}`, `${stockLabel(item)} left`].filter(Boolean).join(' \u00b7 ');
  const en = useEnergy();
  return (
    <li className="min-w-0">
      <button type="button" onClick={onClick} className="flex min-h-11 w-full min-w-0 items-center gap-3 py-2 text-left active:opacity-60">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{item.name}</p>
          <p className="truncate text-[13px] text-ink-3 tabular-nums">{sub}</p>
        </div>
        <Badge tone="accent">In stock</Badge>
        <span className="min-w-16 shrink-0 whitespace-nowrap text-right text-[15px] font-semibold tabular-nums">{kcal == null ? `\u2013 ${en.unit}` : en.fmt(kcal)}</span>
      </button>
    </li>
  );
}

function FoodRowBtn({ f, mine, onClick }: { f: FoodRef; mine?: boolean; onClick: () => void }) {
  const en = useEnergy();
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-11 w-full min-w-0 items-center gap-3 py-2 text-left active:opacity-60">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{f.name}</p>
          <p className="truncate text-[13px] text-ink-3 tabular-nums">
            {f.serving} · P {f.proteinG}g · C {f.carbsG}g · F {f.fatG}g
          </p>
        </div>
        {f.ingredients?.length ? <Badge tone="accent">Recipe</Badge> : mine ? <Badge>Mine</Badge> : f.source === 'ai' ? <Badge tone="warn">AI guess</Badge> : f.source === 'web' ? <Badge>Online</Badge> : null}
        <span className="min-w-16 shrink-0 whitespace-nowrap text-right text-[15px] font-semibold tabular-nums">{en.fmt(f.kcal)}</span>
      </button>
    </li>
  );
}

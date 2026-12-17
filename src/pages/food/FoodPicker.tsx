// Search foods: built-in Malaysian table, My foods / recipes, and online (Open Food Facts, USDA, AI).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Search } from 'lucide-react';
import { remoteConfig } from '@/app/state';
import { Badge, Button, Input } from '@/components/ui';
import { aiEstimator } from '@/lib/food/ai';
import { FOODS, rememberFood, suggestFoods } from '@/lib/food/foods';
import type { FoodRef } from '@/lib/food/model';
import { searchWebFoods } from '@/lib/food/webFood';

export function FoodPicker({ myFoods, onPick, initial = '' }: { myFoods: FoodRef[]; onPick: (f: FoodRef) => void; initial?: string; /** Ignored: auto-focusing pops the iOS keyboard mid sheet animation. */ autoFocus?: boolean }) {
  const [q, setQ] = useState(initial);
  const [web, setWeb] = useState<FoodRef[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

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
    <div>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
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
            }}
            onKeyDown={(e) => e.key === 'Enter' && local.length === 0 && searchOnline()}
          />
        </div>
        <Button variant="outline" onClick={searchOnline} disabled={!q.trim() || busy} aria-label="Search online">
          <Globe size={16} /> {busy ? '…' : 'Online'}
        </Button>
      </div>
      {!q.trim() && myFoods.length > 0 && <p className="mt-3 text-xs font-medium text-ink-3">Your foods</p>}
      <ul className="mt-2 divide-y divide-line">
        {local.map(({ food }) => (
          <FoodRowBtn key={'l' + food.key} f={food} mine={mineKeys.has(food.key)} onClick={() => pick(food)} />
        ))}
        {web?.map((food) => <FoodRowBtn key={'w' + food.key} f={food} onClick={() => pick(food)} />)}
      </ul>
      {q.trim() && local.length === 0 && !web && !busy && <p className="py-3 text-sm text-ink-3">No match in your list. Tap Online to look it up.</p>}
      {busy && <p role="status" className="py-3 text-sm text-ink-3">Searching online…</p>}
      {err && <p role="alert" className="py-2 text-sm text-warn">{err}</p>}
    </div>
  );
}

function FoodRowBtn({ f, mine, onClick }: { f: FoodRef; mine?: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 py-2.5 text-left active:bg-muted">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{f.name}</p>
          <p className="truncate text-xs text-ink-3 tabular-nums">
            {f.serving} · P {f.proteinG}g · C {f.carbsG}g · F {f.fatG}g
          </p>
        </div>
        {f.ingredients?.length ? <Badge tone="accent">Recipe</Badge> : mine ? <Badge>Mine</Badge> : f.source === 'ai' ? <Badge tone="warn">AI guess</Badge> : f.source === 'web' ? <Badge>Online</Badge> : null}
        <span className="min-w-16 shrink-0 whitespace-nowrap text-right text-sm font-semibold tabular-nums">{f.kcal} kcal</span>
      </button>
    </li>
  );
}

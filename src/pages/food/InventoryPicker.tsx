// "From inventory": food items in stock, shown as a 3x photo grid by default (with a toggle for details view).
// Picking one adds it to the meal linked to the stock row; saving the meal takes the portions.
import { useMemo, useState } from 'react';
import { LayoutGrid, List, Package, Search } from 'lucide-react';
import { useApp } from '@/app/state';
import { InventoryPickerTile } from '@/components/InventoryItemSelect';
import { Input } from '@/components/ui';
import { stockLabel } from '@/lib/format';
import { inventoryFoods, kcalPerPortion, portionWord } from '@/lib/food/inventoryParts';
import { useEnergy } from '@/lib/food/energy';
import type { Item } from '@/lib/types';

export function InventoryPicker({ onPick, inset = false }: { onPick: (item: Item) => void; inset?: boolean }) {
  const { tables } = useApp();
  const en = useEnergy();
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'grid' | 'details'>('grid');
  const all = useMemo(() => inventoryFoods(tables.items), [tables.items]);
  const list = useMemo(() => inventoryFoods(all, q), [all, q]);

  if (!all.length)
    return (
      <p className="flex items-center gap-2 py-3 text-[15px] text-ink-3">
        <Package size={18} strokeWidth={1.75} aria-hidden /> No food in your inventory yet.
      </p>
    );
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input
            type="search"
            name="inventory-search"
            aria-label="Search inventory"
            autoComplete="off"
            enterKeyHint="search"
            placeholder="Search your inventory"
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <button
          type="button"
          aria-label={mode === 'grid' ? 'Switch to details view' : 'Switch to 3x grid view'}
          onClick={() => setMode((m) => (m === 'grid' ? 'details' : 'grid'))}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-ink-2 active:opacity-60"
        >
          {mode === 'grid' ? <List size={18} strokeWidth={1.75} /> : <LayoutGrid size={18} strokeWidth={1.75} />}
        </button>
      </div>
      {!list.length ? (
        <p className="py-3 text-[15px] text-ink-3">Nothing matches that.</p>
      ) : mode === 'grid' ? (
        <div role="listbox" aria-label="Inventory food" className="grid grid-cols-3 gap-2">
          {list.map((item) => {
            const kcal = kcalPerPortion(item, tables.foods);
            const sub = kcal != null ? `${en.s(kcal)} ${en.unit} / ${portionWord(item)}` : `per ${portionWord(item)}`;
            return <InventoryPickerTile key={item.id} item={item} subtitle={sub} onPick={() => onPick(item)} />;
          })}
        </div>
      ) : (
        <ul aria-label="Inventory food" className="min-w-0 divide-y divide-line">
          {list.map((item) => (
            <InventoryRow key={item.id} item={item} kcal={kcalPerPortion(item, tables.foods)} inset={inset} onPick={() => onPick(item)} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function InventoryRow({ item, kcal, onPick, inset }: { item: Item; kcal: number | null; onPick: () => void; inset?: boolean }) {
  const out = item.qty <= 0;
  const en = useEnergy();
  const sub = [item.brand?.trim(), `per ${portionWord(item)}`, out ? 'Out of stock' : `${stockLabel(item)} left`].filter(Boolean).join(' · ');
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onPick}
        className={`flex min-h-14 w-full min-w-0 items-center gap-3 py-2 text-left active:opacity-60 ${inset ? 'px-4' : ''}`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-[15px] font-medium ${out ? 'text-ink-3' : ''}`}>{item.name}</span>
          <span className="block truncate text-[13px] text-ink-3 tabular-nums">{sub}</span>
        </span>
        <span className="shrink-0 text-right whitespace-nowrap tabular-nums">
          <span className="text-[15px]">{kcal == null ? '–' : en.s(kcal)}</span>
          <span className="ml-1 text-[13px] text-ink-3">{en.unit}</span>
        </span>
      </button>
    </li>
  );
}

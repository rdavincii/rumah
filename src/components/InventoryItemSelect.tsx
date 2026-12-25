// Searchable inventory product selector with a 3x Photo Grid view (default) and Details list view,
// matching the Home Inventory grid. Used in Skincare steps, Habits, Food, and Receipt matching.
import { useMemo, useState } from 'react';
import { Check, LayoutGrid, List, Package, Search, X } from 'lucide-react';
import { useApp } from '@/app/state';
import { ItemThumb } from '@/components/ItemCard';
import { cx } from '@/components/ui';
import { categoryInfo } from '@/lib/categories';
import { itemDisplayParts, stockLabel } from '@/lib/format';
import { photoUrl, usePendingPhoto } from '@/lib/photos';
import type { Category, Item } from '@/lib/types';

export function InventoryPickerTile({
  item,
  active,
  subtitle,
  onPick,
}: {
  item: Item;
  active?: boolean;
  subtitle?: string;
  onPick: () => void;
}) {
  const pending = usePendingPhoto(item.id);
  const src = pending ?? photoUrl(item.imageUrl, 240);
  const cat = categoryInfo(item.category);
  const CatIcon = cat.icon;
  const { title, sizeLabel } = itemDisplayParts(item);
  const out = item.qty <= 0;
  return (
    <button
      type="button"
      onClick={onPick}
      className={cx(
        'relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-surface text-left transition-transform active:scale-97',
        active && 'ring-2 ring-accent',
      )}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
        {src ? (
          <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        ) : (
          <span
            className="flex h-full w-full items-center justify-center"
            style={{ backgroundColor: `color-mix(in srgb, ${cat.color} 16%, var(--muted))`, color: cat.color }}
          >
            <CatIcon size={26} strokeWidth={1.5} />
          </span>
        )}
        <span
          className={cx(
            'absolute right-1 top-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-3.5 tabular-nums shadow-xs backdrop-blur-md',
            out ? 'bg-danger-soft text-danger' : 'bg-surface/90 text-ink',
          )}
        >
          {stockLabel(item)}
        </span>
        {active && (
          <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-ink shadow-xs">
            <Check size={14} strokeWidth={2.5} />
          </span>
        )}
      </div>
      <div className="flex min-h-[2.6em] items-start justify-between gap-1 px-2 pb-1.5 pt-1.5">
        <p className={cx('line-clamp-2 max-h-[2.5em] min-w-0 flex-1 overflow-hidden text-[12px] font-medium leading-[1.25] break-words', out && 'text-ink-3')}>
          {title}
        </p>
        {sizeLabel && <span className="shrink-0 pt-0.5 text-[11px] text-ink-3 tabular-nums">{sizeLabel}</span>}
      </div>
      {subtitle && <p className="truncate px-2 pb-1.5 text-[11px] text-ink-3 tabular-nums">{subtitle}</p>}
    </button>
  );
}

export function InventoryItemSelect({
  valueId,
  valueText,
  onSelect,
  onTextChange,
  categories,
  placeholder = 'Search your inventory…',
  ariaLabel = 'Search inventory',
}: {
  valueId?: string | null;
  valueText?: string;
  onSelect: (item: Item | null) => void;
  onTextChange?: (text: string, matchedItem: Item | null) => void;
  categories?: readonly Category[];
  placeholder?: string;
  ariaLabel?: string;
}) {
  const { tables } = useApp();
  const allItems = useMemo(() => {
    const active = tables.items.filter((i) => !i.archived);
    const catSet = categories?.length ? new Set(categories) : null;
    const filtered = catSet ? active.filter((i) => catSet.has(i.category)) : active;
    const pool = filtered.length > 0 ? filtered : active;
    return [...pool].sort((a, b) => a.name.localeCompare(b.name));
  }, [tables.items, categories]);

  const selectedItem = useMemo(
    () => (valueId ? tables.items.find((i) => i.id === valueId) ?? null : null),
    [tables.items, valueId],
  );

  const [query, setQuery] = useState(valueText ?? selectedItem?.name ?? '');
  const [typing, setTyping] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'details'>('grid');

  const shownValue = onTextChange ? (valueText ?? '') : typing ? query : (selectedItem?.name ?? query);
  const q = shownValue.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!q || browsing) return allItems;
    // When typing a search query, search category items first, then any other inventory items matching the query
    const inCat = allItems.filter((i) => `${i.name} ${i.brand ?? ''} ${i.category}`.toLowerCase().includes(q));
    if (inCat.length > 0) return inCat;
    return tables.items
      .filter((i) => !i.archived && `${i.name} ${i.brand ?? ''} ${i.category}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allItems, tables.items, q, browsing]);

  const showSuggestions = (typing && q.length >= 1 && matches.length > 0) || browsing;

  const handleInput = (next: string) => {
    setQuery(next);
    setTyping(true);
    const exact = allItems.find((i) => i.name.toLowerCase() === next.trim().toLowerCase()) ?? null;
    if (onTextChange) {
      onTextChange(next, exact);
    } else if (!next.trim()) {
      onSelect(null);
    } else if (exact) {
      onSelect(exact);
    }
  };

  const pickItem = (item: Item) => {
    setQuery(item.name);
    setTyping(false);
    setBrowsing(false);
    if (onTextChange) onTextChange(item.name, item);
    onSelect(item);
  };

  const clear = () => {
    setQuery('');
    setTyping(false);
    setBrowsing(false);
    if (onTextChange) onTextChange('', null);
    onSelect(null);
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            type="text"
            autoComplete="off"
            value={shownValue}
            placeholder={placeholder}
            aria-label={ariaLabel}
            onFocus={() => {
              if (shownValue.trim()) setTyping(true);
            }}
            onChange={(e) => handleInput(e.target.value)}
            className="h-11 w-full min-w-0 rounded-xl bg-muted pl-9 pr-9 text-base text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent/40"
          />
          {shownValue && (
            <button
              type="button"
              aria-label="Clear product"
              onClick={clear}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 active:opacity-60"
            >
              <X size={15} />
            </button>
          )}
        </div>
        {showSuggestions && (
          <button
            type="button"
            aria-label={viewMode === 'grid' ? 'Switch to details view' : 'Switch to 3x grid view'}
            onClick={() => setViewMode((m) => (m === 'grid' ? 'details' : 'grid'))}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-ink-2 active:opacity-60"
          >
            {viewMode === 'grid' ? <List size={18} strokeWidth={1.75} /> : <LayoutGrid size={18} strokeWidth={1.75} />}
          </button>
        )}
        <button
          type="button"
          aria-label="Browse inventory"
          aria-pressed={browsing}
          onClick={() => {
            setBrowsing((b) => !b);
            setTyping(false);
          }}
          className={cx(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors active:opacity-60',
            browsing || selectedItem ? 'bg-accent-soft text-accent' : 'bg-muted text-ink-2',
          )}
        >
          <Package size={18} strokeWidth={1.75} aria-hidden />
        </button>
      </div>

      {showSuggestions && (
        <div className="max-h-[60dvh] overflow-y-auto overscroll-contain rounded-2xl bg-muted p-2">
          {matches.length === 0 ? (
            <p className="px-2 py-2.5 text-center text-sm text-ink-3">No matching items in inventory</p>
          ) : viewMode === 'grid' ? (
            <div role="listbox" aria-label="Inventory items" className="grid grid-cols-3 gap-2">
              {matches.map((item) => (
                <InventoryPickerTile
                  key={item.id}
                  item={item}
                  active={selectedItem?.id === item.id}
                  onPick={() => pickItem(item)}
                />
              ))}
            </div>
          ) : (
            <ul aria-label="Inventory items" className="divide-y divide-line">
              {matches.map((item) => {
                const { title, sizeLabel } = itemDisplayParts(item);
                const active = selectedItem?.id === item.id;
                const out = item.qty <= 0;
                const sub = [item.brand?.trim(), sizeLabel, out ? 'Out of stock' : `${stockLabel(item)} left`].filter(Boolean).join(' · ');
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => pickItem(item)}
                      className="flex min-h-12 w-full items-center gap-2.5 px-2 py-2 text-left active:bg-line/50"
                    >
                      <ItemThumb item={item} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className={cx('block truncate text-[15px] font-medium', out ? 'text-ink-3' : 'text-ink')}>
                          {title}
                        </span>
                        <span className="block truncate text-xs text-ink-3 tabular-nums">{sub}</span>
                      </span>
                      {active && <Check size={16} className="shrink-0 text-accent" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

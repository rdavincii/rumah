// Searchable inventory product selector, styled like FoodPicker / InventoryPicker in recipe editing:
// type to see matching inventory items live, or tap the Package button to browse all items.
import { useMemo, useState } from 'react';
import { Check, Package, Search, X } from 'lucide-react';
import { useApp } from '@/app/state';
import { ItemThumb } from '@/components/ItemCard';
import { cx } from '@/components/ui';
import { itemDisplayParts, stockLabel } from '@/lib/format';
import type { Category, Item } from '@/lib/types';

export function InventoryItemSelect({
  valueId,
  valueText,
  onSelect,
  onTextChange,
  categories,
  placeholder = 'Search your inventory…',
  ariaLabel = 'Search inventory',
}: {
  /** Currently linked inventory item ID, if any. */
  valueId?: string | null;
  /** Displayed text when allowCustomText is used (e.g. Skincare step product name). */
  valueText?: string;
  /** Called when the user picks an inventory item (or clears it with null). */
  onSelect: (item: Item | null) => void;
  /** Optional: if provided, typing also updates free-form product text (used in Skincare steps). */
  onTextChange?: (text: string, matchedItem: Item | null) => void;
  /** Optional category filter (e.g. ['skincare', 'bath'] to prioritize those items first). */
  categories?: readonly Category[];
  placeholder?: string;
  ariaLabel?: string;
}) {
  const { tables } = useApp();
  const allItems = useMemo(() => {
    const active = tables.items.filter((i) => !i.archived);
    const catSet = categories?.length ? new Set(categories) : null;
    return [...active].sort((a, b) => {
      if (catSet) {
        const aIn = catSet.has(a.category) ? 0 : 1;
        const bIn = catSet.has(b.category) ? 0 : 1;
        if (aIn !== bIn) return aIn - bIn;
      }
      return a.name.localeCompare(b.name);
    });
  }, [tables.items, categories]);

  const selectedItem = useMemo(
    () => (valueId ? allItems.find((i) => i.id === valueId) ?? null : null),
    [allItems, valueId],
  );

  const [query, setQuery] = useState(valueText ?? selectedItem?.name ?? '');
  const [typing, setTyping] = useState(false);
  const [browsing, setBrowsing] = useState(false);

  const shownValue = onTextChange ? (valueText ?? '') : typing ? query : (selectedItem?.name ?? query);
  const q = shownValue.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!q) return allItems.slice(0, 8);
    return allItems
      .filter((i) => `${i.name} ${i.brand ?? ''} ${i.category}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [allItems, q]);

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
    <div className="min-w-0 space-y-1.5">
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
        <ul aria-label="Inventory items" className="max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl bg-muted">
          {matches.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-ink-3">No matching items in inventory</li>
          ) : (
            matches.map((item) => {
              const { title, sizeLabel } = itemDisplayParts(item);
              const active = selectedItem?.id === item.id;
              const out = item.qty <= 0;
              const sub = [item.brand?.trim(), sizeLabel, out ? 'Out of stock' : `${stockLabel(item)} left`].filter(Boolean).join(' · ');
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => pickItem(item)}
                    className="flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left active:bg-line/50"
                  >
                    <ItemThumb item={item} size={32} />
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
            })
          )}
        </ul>
      )}
    </div>
  );
}

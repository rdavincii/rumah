import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { useApp } from '@/app/state';
import type { Item } from '@/lib/types';
import { useMemberId } from '@/lib/me/data';
import { inRoutine, memberSkincare } from '@/lib/me/skincareUsage';
import { Card } from '@/features/me/ui/Card';
import { SortToggle } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';
import { applyOrder, useListOrder } from '@/lib/order';


/** Rough routine order from the product name, so the list reads like the steps. */
const ORDER: [RegExp, number, string][] = [
  [/oil cleanser|cleansing (oil|balm)|micellar|makeup remover/i, 0, 'Cleanse'],
  [/clean|wash|foam/i, 1, 'Cleanse'],
  [/toner|essence|mist/i, 2, 'Tone'],
  [/vitamin c|vit c|ascorb/i, 3, 'Serum'],
  [/retin|tretinoin|adapalene/i, 3, 'Treatment'],
  [/serum|niacinamide|ampoule|acid|aha|bha|treatment/i, 3, 'Serum'],
  [/eye/i, 4, 'Eye'],
  [/moistur|cream|lotion|gel|emulsion/i, 5, 'Moisturise'],
  [/sunscreen|spf|sun block|sunblock|uv/i, 6, 'Protect'],
];
function stepOf(name: string): { order: number; label: string } {
  for (const [re, order, label] of ORDER) if (re.test(name)) return { order, label };
  return { order: 5.5, label: '' };
}

export { inRoutine };

/** The member's skincare products from the household inventory (their own plus shared ones). */
export function useMyProducts() {
  const { tables } = useApp();
  const memberId = useMemberId();
  return useMemo(() => memberSkincare(tables.items, memberId), [tables.items, memberId]);
}

export function routineProducts(items: readonly Item[], period: 'am' | 'pm', weekday: number, order?: readonly string[]) {
  const sorted = items.filter(i => inRoutine(i, period, weekday))
    .map(i => ({ item: i, ...stepOf(i.name) }))
    .filter(x => !(period === 'pm' && x.order === 6))
    .sort((a, b) => a.order - b.order || a.item.name.localeCompare(b.item.name));
  // Your own step order (Sort on the skincare page, saved per device) wins over the guessed one.
  return order?.length ? applyOrder(sorted, order, x => x.item.id) : sorted;
}

/** "Your products tonight / this morning" from the inventory. */
export function MyProducts({ period, weekday, compact }: { period: 'am' | 'pm'; weekday: number; compact?: boolean }) {
  const items = useMyProducts();
  const memberId = useMemberId();
  const stepOrder = useListOrder(`skincare.${memberId}.${period}`);
  const [sorting, setSorting] = useState(false);
  const list = routineProducts(items, period, weekday, stepOrder.order);
  const unplanned = items.filter(i => !i.routine);

  if (items.length === 0) {
    if (compact) return null;
    return (
      <Card className="p-4 text-sm text-ink-2">
        Add your skincare products in <Link to="/inventory" className="font-medium text-accent">Stock</Link> (category Skincare, with a routine of morning, night or both) and they'll show up here in order.
      </Card>
    );
  }

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Package size={18} className="text-accent" aria-hidden />
        <p className="font-semibold text-sm">Your products {period === 'am' ? 'this morning' : 'tonight'}</p>
        {!compact && list.length > 1 && <SortToggle className="ml-auto" on={sorting} onChange={setSorting} />}
      </div>
      {sorting && !compact && list.length > 1 ? (
        <SortableList
          as="ol"
          className="-mx-2 divide-y divide-line rounded-2xl bg-muted/40"
          itemClassName={SORT_ITEM}
          items={list}
          getId={(x) => x.item.id}
          getLabel={(x) => x.item.name}
          onReorder={(ids) => stepOrder.save(ids)}
          renderItem={({ item, label }, { handle }) => <SortRow title={item.name} subtitle={label} handle={handle} />}
        />
      ) : list.length === 0 ? (
        <p className="text-sm text-ink-2">None of your products are set for this {period === 'am' ? 'morning' : 'night'}.</p>
      ) : (
        <ol className="space-y-2">
          {list.map(({ item, label }) => (
            <li key={item.id} className="flex items-center gap-3">
              {item.imageUrl
                ? <img src={item.imageUrl} alt="" width={36} height={36} loading="lazy" decoding="async" className="size-9 shrink-0 rounded-lg object-cover bg-muted" />
                : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-ink-2"><Package size={16} aria-hidden /></span>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-ink-2">{[label, item.brand, item.qty <= item.lowThreshold ? 'running low' : ''].filter(Boolean).join(', ')}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {!compact && unplanned.length > 0 && (
        <p className="text-[13px] leading-[18px] text-ink-2">{unplanned.length} product{unplanned.length === 1 ? ' has' : 's have'} no routine set. Pick morning, night or both in <Link to="/inventory" className="hit-44 font-medium text-accent">Stock</Link>.</p>
      )}
    </Card>
  );
}

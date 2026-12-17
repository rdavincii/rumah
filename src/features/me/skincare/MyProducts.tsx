import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { useApp } from '@/app/state';
import type { Item } from '@/lib/types';
import { useMemberId } from '@/lib/me/data';
import { Card } from '@/features/me/ui/Card';

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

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

/** Does this item belong in the routine for `period` on `weekday` (0 = Sunday)? */
export function inRoutine(item: Pick<Item, 'routine' | 'routineDays'>, period: 'am' | 'pm', weekday: number): boolean {
  const r = item.routine;
  if (!r || (r !== 'both' && r !== period)) return false;
  const days = (item.routineDays ?? '').split(/[,\s]+/).map(d => d.trim().slice(0, 3).toLowerCase()).filter(Boolean);
  return days.length === 0 || days.includes(DAY_NAMES[weekday] ?? '');
}

/** The member's skincare products from the household inventory (their own plus shared ones). */
export function useMyProducts() {
  const { tables } = useApp();
  const memberId = useMemberId();
  return useMemo(() => tables.items.filter(i =>
    i.category === 'skincare' && !i.archived && (!i.ownerId || i.ownerId === memberId),
  ), [tables.items, memberId]);
}

export function routineProducts(items: readonly Item[], period: 'am' | 'pm', weekday: number) {
  return items.filter(i => inRoutine(i, period, weekday))
    .map(i => ({ item: i, ...stepOf(i.name) }))
    .filter(x => !(period === 'pm' && x.order === 6))
    .sort((a, b) => a.order - b.order || a.item.name.localeCompare(b.item.name));
}

/** "Your products tonight / this morning" from the inventory. */
export function MyProducts({ period, weekday, compact }: { period: 'am' | 'pm'; weekday: number; compact?: boolean }) {
  const items = useMyProducts();
  const list = routineProducts(items, period, weekday);
  const unplanned = items.filter(i => !i.routine);

  if (items.length === 0) {
    if (compact) return null;
    return (
      <Card className="p-4 text-sm text-ink-2">
        Add your skincare products in <Link to="/inventory" className="font-medium text-accent">Inventory</Link> (category Skincare, with a routine of morning, night or both) and they'll show up here in order.
      </Card>
    );
  }

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Package size={18} className="text-accent" aria-hidden />
        <p className="font-semibold text-sm">Your products {period === 'am' ? 'this morning' : 'tonight'}</p>
      </div>
      {list.length === 0 ? (
        <p className="text-sm text-ink-2">None of your products are set for this {period === 'am' ? 'morning' : 'night'}.</p>
      ) : (
        <ol className="space-y-2">
          {list.map(({ item, label }) => (
            <li key={item.id} className="flex items-center gap-3">
              {item.imageUrl
                ? <img src={item.imageUrl} alt="" className="size-9 shrink-0 rounded-lg object-cover bg-muted" />
                : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-ink-2"><Package size={16} aria-hidden /></span>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-ink-2">{[label, item.brand, item.qty <= item.lowThreshold ? 'running low' : ''].filter(Boolean).join(' · ')}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {!compact && unplanned.length > 0 && (
        <p className="text-xs text-ink-2">{unplanned.length} product{unplanned.length === 1 ? ' has' : 's have'} no routine set. Pick morning, night or both in <Link to="/inventory" className="text-accent">Inventory</Link>.</p>
      )}
    </Card>
  );
}

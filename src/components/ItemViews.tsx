import { useMemo, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, useLocationsMap, useMembersMap, type ItemWithForecast } from '@/app/state';
import { categoryInfo } from '@/lib/categories';
import { fmtQty, stockLabel } from '@/lib/format';
import { photoUrl, usePendingPhoto } from '@/lib/photos';
import type { Item, Purchase } from '@/lib/types';
import { ItemThumb, RowQuickButtons, StatusBadge } from './ItemCard';
import { Card, cx } from './ui';
import { SortableGrid } from './SortableGrid';
import { itemFacts, lastPurchaseByItem } from './viewMode';

// One "last purchase" map per purchases array, shared by every list on screen.
const lastCache = new WeakMap<readonly Purchase[], Map<string, Purchase>>();
function useLastPurchases(): Map<string, Purchase> {
  const { tables } = useApp();
  const purchases = tables.purchases;
  return useMemo(() => {
    let m = lastCache.get(purchases);
    if (!m) {
      m = lastPurchaseByItem(purchases);
      lastCache.set(purchases, m);
    }
    return m;
  }, [purchases]);
}

function useOpenItem() {
  const navigate = useNavigate();
  return (id: string) => navigate(`/item/${id}`);
}

function onActivate(fn: () => void) {
  return (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };
}

/** Square photo filling its box, or the category icon on a tinted background. */
function TilePhoto({ item, iconSize = 40 }: { item: Item; iconSize?: number }) {
  const pending = usePendingPhoto(item.id);
  const src = pending ?? photoUrl(item.imageUrl, iconSize < 40 ? 240 : 400);
  const cat = categoryInfo(item.category);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="aspect-square w-full bg-muted object-cover"
      />
    );
  }
  const Icon = cat.icon;
  return (
    <span
      className="flex aspect-square w-full items-center justify-center bg-muted"
      style={{ backgroundColor: `color-mix(in srgb, ${cat.color} 16%, var(--muted))`, color: cat.color }}
    >
      <Icon size={iconSize} strokeWidth={1.5} />
    </span>
  );
}

function ItemTile({ item, f, sorting }: ItemWithForecast & { sorting?: boolean }) {
  const open = useOpenItem();
  if (sorting) {
    return (
      <div className="pointer-events-none relative overflow-hidden rounded-2xl bg-surface ring-1 ring-black/[0.04] dark:ring-white/[0.06]">
        <TilePhoto item={item} />
        <div className="px-2.5 pb-2.5 pt-2">
          <p className="line-clamp-2 min-h-[2.5em] text-[14px] font-medium leading-[1.25] break-words">{item.name}</p>
          <p className="mt-1 truncate text-xs text-ink-3 tabular-nums">{stockLabel(item)}</p>
          <div className="mt-1.5 min-h-[20px]">
            <StatusBadge f={f} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-2xl bg-surface ring-1 ring-black/[0.04] dark:ring-white/[0.06]">
      <div
        role="button"
        tabIndex={0}
        aria-label={`${item.name}, ${stockLabel(item)}`}
        className="block cursor-pointer transition-transform active:scale-[0.98]"
        onClick={() => open(item.id)}
        onKeyDown={onActivate(() => open(item.id))}
      >
        <TilePhoto item={item} />
        <div className="px-2.5 pb-2.5 pt-2">
          <p className="line-clamp-2 min-h-[2.5em] text-[14px] font-medium leading-[1.25] break-words">{item.name}</p>
          <p className="mt-1 truncate text-xs text-ink-3 tabular-nums">{stockLabel(item)}</p>
          <div className="mt-1.5 min-h-[20px]">
            <StatusBadge f={f} />
          </div>
        </div>
      </div>
      <RowQuickButtons
        item={item}
        f={f}
        small
        className="absolute right-1.5 top-1.5 rounded-full bg-surface/80 p-0.5 shadow-sm backdrop-blur"
      />
    </div>
  );
}

/** Photo tiles: 2 columns on a phone, 3 from 640px. Pass `onReorder` (sort mode) to drag the tiles in place. */
export function ItemGrid({ items, className, onReorder }: { items: ItemWithForecast[]; className?: string; onReorder?: (ids: string[]) => void }) {
  if (onReorder) {
    return (
      <SortableGrid
        className={cx('grid grid-cols-2 gap-2.5 sm:grid-cols-3', className)}
        itemClassName="rounded-2xl"
        items={items}
        getId={(x) => x.item.id}
        getLabel={(x) => x.item.name}
        onReorder={onReorder}
        renderItem={(x) => <ItemTile {...x} sorting />}
      />
    );
  }
  return (
    <div className={cx('grid grid-cols-2 gap-2.5 sm:grid-cols-3', className)}>
      {items.map((x) => (
        <ItemTile key={x.item.id} {...x} />
      ))}
    </div>
  );
}

/** Small tile: square photo and name only, with a tiny stock badge. Tap opens the item. */
function SmallTile({ item, f, sorting }: ItemWithForecast & { sorting?: boolean }) {
  const open = useOpenItem();
  const tone = f.status === 'out' ? 'bg-danger-soft text-danger' : f.status === 'low' ? 'bg-warn-soft text-warn' : 'bg-surface/85 text-ink backdrop-blur';
  return (
    <div
      role={sorting ? undefined : 'button'}
      tabIndex={sorting ? undefined : 0}
      aria-label={sorting ? undefined : `${item.name}, ${stockLabel(item)}`}
      className={cx(
        'relative min-w-0 overflow-hidden rounded-xl bg-surface ring-1 ring-black/[0.04] dark:ring-white/[0.06]',
        sorting ? 'pointer-events-none' : 'cursor-pointer transition-transform active:scale-[0.97]',
      )}
      onClick={sorting ? undefined : () => open(item.id)}
      onKeyDown={sorting ? undefined : onActivate(() => open(item.id))}
    >
      <TilePhoto item={item} iconSize={28} />
      <span
        aria-hidden="true"
        className={cx('absolute right-1 top-1 min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-semibold leading-5 tabular-nums shadow-sm', tone)}
      >
        {fmtQty(item.qty)}
      </span>
      <p className="truncate px-2 py-1.5 text-[13px] font-medium leading-tight">{item.name}</p>
    </div>
  );
}

/** Small photo tiles: 3 columns on a phone, 4 from 640px. Pass `onReorder` (sort mode) to drag the tiles in place. */
export function ItemSmallGrid({ items, className, onReorder }: { items: ItemWithForecast[]; className?: string; onReorder?: (ids: string[]) => void }) {
  if (onReorder) {
    return (
      <SortableGrid
        className={cx('grid grid-cols-3 gap-2 sm:grid-cols-4', className)}
        itemClassName="rounded-xl"
        items={items}
        getId={(x) => x.item.id}
        getLabel={(x) => x.item.name}
        onReorder={onReorder}
        renderItem={(x) => <SmallTile {...x} sorting />}
      />
    );
  }
  return (
    <div className={cx('grid grid-cols-3 gap-2 sm:grid-cols-4', className)}>
      {items.map((x) => (
        <SmallTile key={x.item.id} {...x} />
      ))}
    </div>
  );
}

function ItemDetailsRow({ item, f, last, location, owner }: ItemWithForecast & { last?: Purchase; location?: string; owner?: string }) {
  const open = useOpenItem();
  const facts = itemFacts(item, f, { last, location, owner });
  return (
    <div
      role="button"
      tabIndex={0}
      className="flex cursor-pointer items-start gap-3 px-3.5 py-3 transition hover:bg-muted/50"
      onClick={() => open(item.id)}
      onKeyDown={onActivate(() => open(item.id))}
    >
      <ItemThumb item={item} size={42} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 text-[15px] font-medium break-words">{item.name}</p>
          <StatusBadge f={f} />
        </div>
        {item.brand && <p className="text-xs text-ink-3 break-words">{item.brand}</p>}
        <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs tabular-nums">
          {facts.map((fact) => (
            <div key={fact.label} className="contents">
              <dt className="text-ink-3">{fact.label}</dt>
              <dd
                className={cx(
                  'min-w-0 break-words',
                  fact.tone === 'danger' ? 'text-danger' : fact.tone === 'warn' ? 'text-warn' : 'text-ink-2',
                )}
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <RowQuickButtons item={item} f={f} small />
    </div>
  );
}

/** Dense rows with stock, location, owner, dates, last price, store and predicted run-out. */
export function ItemDetailsList({
  items,
  hideLocation,
  hideOwner,
  className,
}: {
  items: ItemWithForecast[];
  hideLocation?: boolean;
  hideOwner?: boolean;
  className?: string;
}) {
  const last = useLastPurchases();
  const locations = useLocationsMap();
  const members = useMembersMap();
  return (
    <Card className={cx('divide-y divide-line overflow-hidden', className)}>
      {items.map((x) => (
        <ItemDetailsRow
          key={x.item.id}
          {...x}
          last={last.get(x.item.id)}
          location={hideLocation ? undefined : locations.get(x.item.locationId ?? '')}
          owner={hideOwner || !x.item.ownerId ? undefined : members.get(x.item.ownerId)?.name}
        />
      ))}
    </Card>
  );
}

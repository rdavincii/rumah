import { useMemo, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp, useLocationsMap, useMembersMap, type ItemWithForecast } from '@/app/state';
import { categoryInfo } from '@/lib/categories';
import { itemDisplayParts, stockLabel } from '@/lib/format';
import { openPackPercent, type Forecast } from '@/lib/predict';
import { photoUrl, usePendingPhoto } from '@/lib/photos';
import type { Item, Purchase } from '@/lib/types';
import { ItemThumb, NeedsDetailsBadge, RowQuickButtons, StatusBadge, TileActions, usesShort } from './ItemCard';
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

/**
 * Percentage bar + number badge on top of a tile image:
 * Red = low (<=25% or low/out), Orange = medium (26–60%), Yellow = max (>60%).
 */
function PackPercentBadge({ item, f, compact }: { item: Item; f: Forecast; compact?: boolean }) {
  const pct = openPackPercent(item, f);
  const level = pct <= 25 || f.status === 'out' || f.status === 'low' ? 'low' : pct <= 60 ? 'mid' : 'high';
  const fillCls = level === 'low' ? 'bg-red-500' : level === 'mid' ? 'bg-orange-500' : 'bg-yellow-400';
  const textCls = level === 'low' ? 'text-red-500 dark:text-red-400' : level === 'mid' ? 'text-orange-500 dark:text-orange-400' : 'text-yellow-600 dark:text-yellow-300';
  return (
    <span
      aria-label={`${pct}% left`}
      className={cx(
        'inline-flex items-center gap-1 rounded-full bg-surface/90 font-semibold tabular-nums shadow-sm backdrop-blur-md',
        compact ? 'px-1.5 py-0.5 text-[10px] leading-3.5' : 'px-2 py-0.5 text-[11px] leading-4',
      )}
    >
      <span className={cx('overflow-hidden rounded-full bg-ink/15', compact ? 'h-1.5 w-5' : 'h-1.5 w-7')}>
        <span className={cx('block h-full rounded-full transition-[width]', fillCls)} style={{ width: `${pct}%` }} />
      </span>
      <span className={textCls}>{pct}%</span>
    </span>
  );
}

function ItemTile({ item, f, sorting }: ItemWithForecast & { sorting?: boolean }) {
  const open = useOpenItem();
  const { title, sizeLabel } = itemDisplayParts(item);
  if (sorting) {
    return (
      <div className="pointer-events-none relative overflow-hidden rounded-2xl bg-surface">
        <div className="relative">
          <TilePhoto item={item} />
          <span className="absolute right-1.5 top-1.5 z-10">
            <PackPercentBadge item={item} f={f} />
          </span>
        </div>
        <div className="px-2.5 pb-2.5 pt-2">
          <p className="line-clamp-2 min-h-[2.5em] text-[15px] font-medium leading-[1.25] break-words">
            {title}
            {sizeLabel && <span className="ml-1 text-xs font-normal text-ink-3">{sizeLabel}</span>}
          </p>
          <p className="mt-1 truncate text-xs text-ink-3 tabular-nums">{stockLabel(item)}</p>
          <div className="mt-1.5 min-h-[20px]">
            <StatusBadge f={f} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative overflow-hidden rounded-2xl bg-surface">
      <div className="relative">
        <div
          role="button"
          tabIndex={0}
          aria-label={`${item.name}, ${stockLabel(item)}`}
          className="block cursor-pointer transition-transform active:opacity-60"
          onClick={() => open(item.id)}
          onKeyDown={onActivate(() => open(item.id))}
        >
          <TilePhoto item={item} />
        </div>
        <span className="pointer-events-none absolute right-1.5 top-1.5 z-10">
          <PackPercentBadge item={item} f={f} />
        </span>
        <TileActions item={item} f={f} className="absolute inset-x-1.5 bottom-1.5 z-10" />
      </div>
      <div
        role="button"
        tabIndex={-1}
        className="cursor-pointer px-2.5 pb-2.5 pt-2 active:opacity-60"
        onClick={() => open(item.id)}
      >
        <p className="line-clamp-2 min-h-[2.5em] text-[15px] font-medium leading-[1.25] break-words">
          {title}
          {sizeLabel && <span className="ml-1 text-xs font-normal text-ink-3">{sizeLabel}</span>}
        </p>
        <p className="mt-1 truncate text-xs text-ink-3 tabular-nums">{tileSubtitle(item, f)}</p>
        <div className="mt-1.5 flex min-h-[20px] flex-wrap gap-1">
          <StatusBadge f={f} />
          <NeedsDetailsBadge item={item} />
        </div>
      </div>
    </div>
  );
}

/** Stock, then uses left ("Count uses") or "Skipped this trip" when they apply. */
function tileSubtitle(item: Item, f: ItemWithForecast['f']): string {
  return [stockLabel(item), usesShort(f), f.skipped ? 'Skipped this trip' : ''].filter(Boolean).join(' · ');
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

/** Small tile: square photo with percentage bar at top, Used/Buy icons at bottom of photo, and name below. */
function SmallTile({ item, f, sorting }: ItemWithForecast & { sorting?: boolean }) {
  const open = useOpenItem();
  const { title, sizeLabel } = itemDisplayParts(item);
  return (
    <div className={cx('relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-surface', sorting && 'pointer-events-none')}>
      <div className="relative">
        <div
          role={sorting ? undefined : 'button'}
          tabIndex={sorting ? undefined : 0}
          aria-label={sorting ? undefined : `${item.name}, ${stockLabel(item)}`}
          className={cx('relative min-w-0', !sorting && 'cursor-pointer transition-transform active:opacity-60')}
          onClick={sorting ? undefined : () => open(item.id)}
          onKeyDown={sorting ? undefined : onActivate(() => open(item.id))}
        >
          <TilePhoto item={item} iconSize={28} />
        </div>
        <span className="pointer-events-none absolute right-1 top-1 z-10">
          <PackPercentBadge item={item} f={f} compact />
        </span>
        {!sorting && <TileActions item={item} f={f} noCount className="absolute inset-x-1 bottom-1 z-10" />}
      </div>
      <p
        onClick={sorting ? undefined : () => open(item.id)}
        className={cx('line-clamp-2 min-h-[2.5em] px-2 pb-2 pt-1.5 text-[13px] font-medium leading-[1.25] break-words', !sorting && 'cursor-pointer active:opacity-60')}
      >
        {title}
        {sizeLabel && <span className="ml-1 text-[11px] font-normal text-ink-3">{sizeLabel}</span>}
      </p>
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
  if (usesShort(f)) facts.splice(1, 0, { label: 'Uses', value: usesShort(f) });
  if (f.skipped) facts.push({ label: 'Shopping', value: 'Skipped this trip' });
  return (
    <div
      role="button"
      tabIndex={0}
      className="flex cursor-pointer items-start gap-3 px-4 py-3 transition hover:bg-muted/50"
      onClick={() => open(item.id)}
      onKeyDown={onActivate(() => open(item.id))}
    >
      <ItemThumb item={item} size={42} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="min-w-0 text-[15px] font-medium break-words">{item.name}</p>
          <StatusBadge f={f} />
          <NeedsDetailsBadge item={item} />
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
    <Card className={cx('divide-y divide-line overflow-hidden [--sep-inset:68px]', className)}>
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

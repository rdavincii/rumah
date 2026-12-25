import { Check, ListPlus, Plus, ShoppingCart, SkipForward, Undo2 } from 'lucide-react';
import { memo, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { appStore, useAppSelector, useMe, type ItemWithForecast } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { addToShopping, deleteItemOps, finishItem, finishUnit, openItem, tapAmount } from '@/lib/actions';
import { categoryInfo } from '@/lib/categories';
import { itemDisplayParts, stockLabel } from '@/lib/format';
import { itemIcon } from '@/lib/itemIcon';
import { photoUrl, usePendingPhoto } from '@/lib/photos';
import { daysLeftLabel, openPackPercent, routineLabel, stockLevel, suggestedBuyQty, type Forecast } from '@/lib/predict';
import { skipTripOps, unskipOps } from '@/lib/shoppingTrip';
import { itemsWithUsage, missingDetails, needsDetails, type DetailField } from '@/lib/completeness';
import type { Item, ItemEvent, Member } from '@/lib/types';
import { countUseOps, packUses } from '@/lib/uses';
import { Avatar, Badge, Button, Card, ProgressBar, cx } from './ui';
import { SwipeActions } from './SwipeActions';
import { commitWithUndo, toast } from './toast';
import { tapUsed } from '@/pages/food/stockLog';
import { askConfirm } from '@/features/me/ui/Confirm';

export function ItemThumb({ item, size = 48 }: { item: Item; size?: number }) {
  const cat = categoryInfo(item.category);
  const Icon = itemIcon(item.name, cat.icon);
  const pending = usePendingPhoto(item.id);
  const src = pending ?? photoUrl(item.imageUrl, size * 3);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="aspect-square shrink-0 rounded-xl border border-line bg-muted object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-xl bg-muted text-ink-2"
      style={{ width: size, height: size }}
    >
      <Icon size={size * 0.44} strokeWidth={1.6} />
    </span>
  );
}

export function StatusBadge({ f }: { f: Forecast }) {
  if (f.expiry === 'expired') return <Badge tone="danger">Expired</Badge>;
  if (f.status === 'out') return <Badge tone="danger">Out</Badge>;
  if (f.expiry === 'expiring')
    return <Badge tone="warn">{f.daysToExpiry === 0 ? 'Expires today' : `Expires in ${f.daysToExpiry}d`}</Badge>;
  if (f.status === 'low') return <Badge tone="warn">Low</Badge>;
  if (f.status === 'soon') return <Badge tone="accent">Buy soon</Badge>;
  return null;
}

// One "has usage history" set per events array, shared by every row on screen.
const usageCache = new WeakMap<readonly ItemEvent[], Set<string>>();

/** What each item is missing (see lib/completeness), with usage history from the events. */
export function useMissing(): (item: Item) => DetailField[] {
  const events = useAppSelector((s) => s.tables.events);
  let known = usageCache.get(events);
  if (!known) {
    known = itemsWithUsage(events);
    usageCache.set(events, known);
  }
  const k = known;
  return useMemo(() => (item: Item) => missingDetails(item, { hasHistory: k.has(item.id) }), [k]);
}

/** Quiet grey "Needs details" pill for items added quickly or missing key details. */
export function NeedsDetailsBadge({ item }: { item: Item }) {
  const missing = useMissing();
  return needsDetails(item, missing(item)) ? <Badge>Needs details</Badge> : null;
}

function barTone(f: Forecast): 'accent' | 'warn' | 'danger' {
  if (f.status === 'out') return 'danger';
  if (f.status === 'low') return 'warn';
  return 'accent';
}

export function useQuickActions() {
  const me = useMe();
  const { openBuy } = useSheets();
  const ctx = { memberId: me?.id };
  return {
    used: (item: Item) => tapUsed(item, me?.id),
    finished: async (item: Item) => {
      if (item.qty > tapAmount(item) && !(await askConfirm({ title: `Finished all of ${item.name}?`, message: `You still have ${stockLabel(item)}. It will all be marked as finished.`, confirmLabel: 'All finished' }))) return;
      commitWithUndo(finishItem(item, ctx), `${item.name} finished. Added to shopping.`);
    },
    /** Days-in-use items: start a new one. */
    open: (item: Item) => commitWithUndo(openItem(item, ctx), `Opened a new ${item.name}`),
    /** Days-in-use items: the one in use ran out (the next is opened automatically). */
    finishOne: (item: Item) => {
      const next = item.qty - 1 >= 1;
      commitWithUndo(finishUnit(item, ctx), next ? `Finished one ${item.name}. Opened the next.` : `${item.name} finished.`);
    },
    bought: (item: Item) => openBuy(item.id),
    /** "Count uses" items: one more use of the pack in use. */
    countUse: (item: Item) => countUseWithUndo(item, me?.id),
  };
}

/** +1 use with an Undo toast that says how many this pack has had. */
export function countUseWithUndo(item: Item, memberId?: string, uses = 1) {
  const { tables } = appStore.getState();
  const n = packUses(item, tables.events).current + uses;
  commitWithUndo(countUseOps(item, { memberId }, uses), `${item.name}: ${n} use${n === 1 ? '' : 's'} this pack`);
}

/** "Skip next shopping": off the auto list until this trip ends. */
export function skipNextShopping(item: Item) {
  commitWithUndo(skipTripOps(item, appStore.getState().tables.shopping), 'Skipped this trip');
}

/** Bring a skipped item back for the next shopping trip. */
export function unskipShopping(item: Item) {
  commitWithUndo(unskipOps(item), `${item.name} is back for the next shop`);
}

/** "42 uses left" for row and tile subtitles; empty when it can't be worked out yet. */
export function usesShort(f: Forecast): string {
  const left = f.uses?.usesLeft;
  if (left == null || f.status === 'out') return '';
  const n = Math.round(left);
  return `${n} use${n === 1 ? '' : 's'} left`;
}

export function QuickActions({ item, f, compact }: { item: Item; f?: Forecast; compact?: boolean }) {
  const q = useQuickActions();
  const out = item.qty <= 0;
  const low = out || item.qty <= item.lowThreshold || Boolean(f?.needsRestock);
  const size = compact ? 'sm' : 'md';
  return (
    <div className={cx('grid grid-cols-2 gap-2', compact && 'gap-1.5')} onClick={(e) => e.stopPropagation()}>
      <Button size={size} aria-label={`Used ${item.name}`} onClick={() => q.used(item)} disabled={out}>
        <Check size={16} strokeWidth={2.2} />
      </Button>
      <Button size={size} aria-label={`Bought ${item.name}`} variant={low ? 'tint' : 'soft'} onClick={() => q.bought(item)}>
        <ShoppingCart size={16} strokeWidth={1.9} />
      </Button>
    </div>
  );
}

/** Large card used on Home for items needing attention. */
export function ItemCard({ item, f }: ItemWithForecast) {
  const navigate = useNavigate();
  return (
    <Card className="p-4" onClick={() => navigate(`/item/${item.id}`)}>
      <div className="mb-3 flex items-center gap-3">
        <ItemThumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 truncate font-medium">{item.name}</p>
            <span className="shrink-0 text-xs text-ink-3">{daysLeftLabel(f)}</span>
          </div>
          <div className="mt-2">
            <ProgressBar value={stockLevel(item, f)} tone={barTone(f)} />
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            {stockLabel(item)} left
          </p>
        </div>
      </div>
      <QuickActions item={item} f={f} />
    </Card>
  );
}

/** Add to shopping list (swipe right). */
export function addItemToList(item: Item, f: Forecast, memberId?: string) {
  const { tables } = appStore.getState();
  if (tables.shopping.some((s) => s.itemId === item.id && !s.checked)) {
    toast(`${item.name} is already on the shopping list`);
    return;
  }
  const ops = addToShopping({ itemId: item.id, qty: suggestedBuyQty(item, f), store: item.defaultStore }, { memberId });
  commitWithUndo(ops, `Added ${item.name} to shopping list`);
}

/** Delete with Undo (swipe right). */
export function deleteItemWithUndo(item: Item) {
  commitWithUndo(deleteItemOps(item, appStore.getState().tables), `Deleted ${item.name}`);
}

/** Compact list row used in Inventory. Swipe right = delete; swipe left = shopping list and edit. */
export const ItemRow = memo(ItemRowImpl);
function ItemRowImpl({ item, f, location, owner }: ItemWithForecast & { location?: string; owner?: Member }) {
  const navigate = useNavigate();
  const me = useMe();
  const { openItemForm } = useSheets();
  const duration = f.mode === 'duration';
  return (
    <SwipeActions
      label={item.name}
      onDelete={() => deleteItemWithUndo(item)}
      onEdit={() => openItemForm({ itemId: item.id })}
      trailing={[
        {
          label: 'Shopping list',
          tone: 'tint',
          icon: <ListPlus size={18} strokeWidth={1.75} aria-hidden />,
          onPress: () => addItemToList(item, f, me?.id),
        },
        f.skipped
          ? { label: 'Unskip', tone: 'grey', icon: <Undo2 size={18} strokeWidth={1.75} aria-hidden />, onPress: () => unskipShopping(item) }
          : { label: 'Skip next shopping', tone: 'grey', icon: <SkipForward size={18} strokeWidth={1.75} aria-hidden />, onPress: () => skipNextShopping(item) },
      ]}
    >
      <div
        role="button"
        tabIndex={0}
        className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-3 active:bg-muted"
        onClick={() => navigate(`/item/${item.id}`)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigate(`/item/${item.id}`);
          }
        }}
      >
        <ItemThumb item={item} size={42} />
        <div className="min-w-0 flex-1">
          {/* The name gets the whole line; badges sit on their own line below, so a long name is readable. */}
          {(() => {
            const { title, sizeLabel } = itemDisplayParts(item);
            return (
              <p className="min-w-0 truncate text-[15px] font-medium">
                {title}
                {sizeLabel && <span className="ml-1.5 text-xs font-normal text-ink-3">{sizeLabel}</span>}
              </p>
            );
          })()}
          <p className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-xs text-ink-3">
            {owner && <Avatar member={owner} size={14} />}
            <span className="min-w-0 truncate">
              {stockLabel(item)}
              {duration && item.routine ? `, ${routineLabel(item, true)}` : ''}
              {usesShort(f) ? `, ${usesShort(f)}` : f.daysLeft != null && f.status !== 'out' ? `, ${daysLeftLabel(f)}` : ''}
              {f.skipped ? ', Skipped this trip' : ''}
              {location ? `, ${location}` : ''}
            </span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
            <StatusBadge f={f} />
            <NeedsDetailsBadge item={item} />
          </div>
        </div>
        <RowQuickButtons item={item} f={f} />
      </div>
    </SwipeActions>
  );
}

/**
 * Circular SVG donut badge (32x32) showing open-pack percentage in the center:
 * 100% = solid green circle; under 100% = donut ring: yellow (over 60%), orange (26–60%),
 * red (25% or less, or low/out). The ring carries the colour, the number stays in ink so it is
 * readable at 11px, and the "%" is left to the label for screen readers (it does not fit).
 */
export function PackPercentDonut({ item, f }: { item: Item; f: Forecast }) {
  const pct = openPackPercent(item, f);
  const full = pct >= 100 && f.status !== 'out' && f.status !== 'low';
  if (full) {
    return (
      <span
        aria-label="100% left"
        className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ok text-white shadow-sm dark:text-black"
      >
        <span className="text-xs font-semibold leading-none">100</span>
      </span>
    );
  }
  const level = pct <= 25 || f.status === 'out' || f.status === 'low' ? 'low' : pct <= 60 ? 'mid' : 'high';
  const strokeCls = level === 'low' ? 'text-level-low' : level === 'mid' ? 'text-level-mid' : 'text-level-high';
  const r = 13;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
  return (
    <span
      aria-label={`${pct}% left`}
      className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface shadow-sm"
    >
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" className="absolute inset-0 -rotate-90">
        <circle cx="16" cy="16" r={r} fill="none" stroke="currentColor" strokeWidth="2.75" className="text-ink/15" />
        {pct > 0 && (
          <circle
            cx="16"
            cy="16"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={strokeCls}
          />
        )}
      </svg>
      <span className="relative text-xs font-semibold leading-none text-ink">{pct}</span>
    </span>
  );
}

/**
 * Floating icon buttons on top of the bottom of a grid tile image:
 * Circular percentage donut on the left of Tick (Used) and Trolley (Bought).
 */
export function TileActions({ item, f, className, noCount }: ItemWithForecast & { className?: string; noCount?: boolean }) {
  const q = useQuickActions();
  const out = item.qty <= 0;
  const count = item.countUses && !noCount;
  const btn = 'hit-44 flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm active:opacity-60 disabled:opacity-35';
  return (
    <div className={cx('flex items-center justify-end gap-1', className)} onClick={(e) => e.stopPropagation()}>
      <PackPercentDonut item={item} f={f} />
      {count && (
        <button
          type="button"
          aria-label={`Add 1 use of ${item.name}`}
          disabled={out}
          onClick={() => q.countUse(item)}
          className={cx(btn, 'bg-surface/90 text-xs font-semibold text-ink')}
        >
          +1
        </button>
      )}
      <button
        type="button"
        aria-label={`Used ${item.name}`}
        disabled={out}
        onClick={() => q.used(item)}
        className={cx(btn, 'bg-surface/90 text-ink')}
      >
        <Check size={15} strokeWidth={2.2} />
      </button>
      <button
        type="button"
        aria-label={`Bought ${item.name}`}
        onClick={() => q.bought(item)}
        className={cx(btn, 'bg-accent text-accent-ink')}
      >
        <ShoppingCart size={15} strokeWidth={2} />
      </button>
    </div>
  );
}

/** Round icon quick actions (Used or Open/Finished one, plus Bought). Used by list, details and grid views. */
export function RowQuickButtons({ item, small, className }: ItemWithForecast & { small?: boolean; className?: string }) {
  const q = useQuickActions();
  const btn = small ? 'h-8 w-8' : 'h-9 w-9';
  const icon = small ? 15 : 16;
  return (
        <div className={cx('flex shrink-0 gap-1', className)} onClick={(e) => e.stopPropagation()}>
          {item.countUses && (
            <button
              type="button"
              aria-label={`Add 1 use of ${item.name}`}
              disabled={item.qty <= 0}
              onClick={() => q.countUse(item)}
              className={cx(btn, 'hit-44 flex items-center justify-center rounded-full bg-muted text-ink-2 active:opacity-60 disabled:opacity-30')}
            >
              <Plus size={icon} strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            aria-label={`Used ${item.name}`}
            disabled={item.qty <= 0}
            onClick={() => q.used(item)}
            className={cx(btn, 'hit-44 flex items-center justify-center rounded-full bg-muted text-ink-2 active:opacity-60 disabled:opacity-30')}
          >
            <Check size={icon} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label={`Bought ${item.name}`}
            onClick={() => q.bought(item)}
            className={cx(btn, 'hit-44 flex items-center justify-center rounded-full bg-accent-soft text-accent active:opacity-60')}
          >
            <ShoppingCart size={icon} />
          </button>
        </div>
  );
}


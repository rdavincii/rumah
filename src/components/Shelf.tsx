// The stock board: every item is a gauge you read at a glance. Tap one and it opens right under its row;
// press and pull its level down to use some.
import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ListPlus, PackageOpen, Plus, Shapes, ShoppingCart, X } from 'lucide-react';
import { useMe, type ItemWithForecast } from '@/app/state';
import { itemDisplayParts, stockLabel, usedLabel } from '@/lib/format';
import { tapAmount } from '@/lib/actions';
import { daysLeftLabel, type Forecast } from '@/lib/predict';
import { jarFill, pourFor, type Pour } from '@/lib/pour';
import { shapeOf } from '@/lib/shapes';
import type { Item } from '@/lib/types';
import { tapUsed } from '@/pages/food/stockLog';
import { addItemToList, countUseWithUndo, ItemThumb, NeedsDetailsBadge, StatusBadge, useQuickActions, usesShort } from './ItemCard';
import type { Tone } from './Dots';
import { ItemPicture, ShapeGauge } from './ItemGauge';
import { ShapeSheet } from './ShapeSheet';
import { usePull } from './usePull';
import { Button, IconButton, cx } from './ui';

/** Splits items into rows of as many as fit the width. */
export function useColumns(min: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(() => (typeof window === 'undefined' ? 4 : Math.max(3, Math.floor((Math.min(window.innerWidth, 576) - 58) / min))));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCols(Math.max(3, Math.floor(el.clientWidth / min)));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, cols] as const;
}

/** What is said under the name, and how loudly. */
export function tagFor(item: Item, f: Forecast): { text: string; tone: string } {
  if (f.expiry === 'expired') return { text: 'Expired', tone: 'text-danger' };
  if (f.status === 'out') return { text: 'Out', tone: 'text-danger' };
  if (f.expiry === 'expiring') return { text: f.daysToExpiry === 0 ? 'Use today' : `Use in ${f.daysToExpiry}d`, tone: 'text-warn' };
  return { text: stockLabel(item), tone: f.status === 'low' ? 'text-warn' : 'text-ink-3' };
}

/** White dots for enough, gold when it needs you, red when it is past its date. */
const gaugeTone = (f: Forecast): Tone => (f.expiry === 'expired' ? 'bad' : f.expiry === 'expiring' || f.status === 'low' ? 'hot' : 'lit');

export function useTake() {
  const me = useMe();
  const q = useQuickActions();
  return (item: Item, p: Pour, steps: number) => {
    if (p.kind === 'uses') countUseWithUndo(item, me?.id, steps);
    else if (p.kind === 'finish') q.finishOne(item);
    else tapUsed(item, me?.id, steps * p.step);
  };
}

/** What letting go now would do, in words. */
function pullText(item: Item, p: Pour, steps: number): string {
  if (steps === 0) return 'Pull down';
  if (p.kind === 'uses') return `${steps} use${steps === 1 ? '' : 's'}`;
  if (p.kind === 'finish') return 'Finished';
  return usedLabel(item, Math.min(item.qty, steps * p.step));
}

const ItemCell = memo(function ItemCell({ item, f, open, onOpen }: ItemWithForecast & { open: boolean; onOpen: (id: string | null) => void }) {
  const take = useTake();
  const { pull, bind } = usePull({ item, f, hold: true, onTake: (p, n) => take(item, p, n) });
  const p = pull ? pourFor(item, f) : null;
  const tag = tagFor(item, f);
  return (
    <button
      type="button"
      {...bind}
      aria-expanded={open}
      aria-label={`${item.name}, ${tag.text}`}
      onClick={() => onOpen(open ? null : item.id)}
      className={cx(
        'relative flex min-w-0 select-none flex-col items-center rounded-xl px-0.5 py-2 text-center touch-pan-y [-webkit-touch-callout:none] hover:bg-muted',
        open && 'bg-muted',
        // The gauge itself reacts to the finger, not the whole column.
        pull ? 'z-10 scale-100! opacity-100!' : '',
      )}
    >
      <ShapeGauge shape={shapeOf(item)} fill={pull ? pull.level : jarFill(item, f)} live={!!pull} tone={gaugeTone(f)} className="h-[72px]" />
      <span className={cx('mt-2.5 line-clamp-2 w-full text-[13px] font-medium leading-4', open && 'text-accent')}>{itemDisplayParts(item).title}</span>
      <span className={cx('mt-0.5 w-full truncate text-xs', tag.tone)}>{tag.text}</span>
      {pull && p && (
        <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[13px] font-semibold text-bg">{pullText(item, p, pull.steps)}</span>
      )}
    </button>
  );
});

/** A big gauge to pull down. The item page and the drawer share it. */
export function PullGauge({ item, f, className }: ItemWithForecast & { className?: string }) {
  const take = useTake();
  const { pull, bind } = usePull({ item, f, onTake: (p, n) => take(item, p, n) });
  const pour = pourFor(item, f);
  const out = item.qty <= 0;
  return (
    <div {...bind} className={cx('shrink-0 touch-none select-none [-webkit-touch-callout:none]', !out && 'cursor-ns-resize', className)}>
      <ItemPicture item={item} fill={pull ? pull.level : jarFill(item, f)} live={!!pull} tone={gaugeTone(f)} />
      <p className={cx('mt-2 text-center text-[13px] leading-4', pull?.steps ? 'font-semibold text-accent' : 'text-ink-3')} aria-hidden="true">
        {out ? 'Empty' : pull && pour ? pullText(item, pour, pull.steps) : 'Pull down'}
      </p>
    </div>
  );
}

/** The item you tapped, opened in place: a big gauge to pull down, and every action it has. */
function ItemDrawer({ item, f, onClose }: ItemWithForecast & { onClose: () => void }) {
  const navigate = useNavigate();
  const me = useMe();
  const q = useQuickActions();
  const [shaping, setShaping] = useState(false);
  const out = item.qty <= 0;
  const duration = f.mode === 'duration';
  const { title, sizeLabel } = itemDisplayParts(item);
  const facts = [usesShort(f) || (f.status !== 'out' && f.daysLeft != null ? daysLeftLabel(f).replace('~', 'about ') : ''), item.brand].filter(Boolean);
  return (
    <section aria-label={item.name} className="drawer-in -mx-3 my-2 flex gap-4 border-y border-sep px-4 py-4">
      <PullGauge item={item} f={f} className="w-28 self-center" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-2">
          {item.imageUrl && <ItemThumb item={item} size={36} />}
          <button type="button" onClick={() => navigate(`/item/${item.id}`)} className="min-w-0 flex-1 text-left">
            <span className="block break-words text-[17px] font-semibold leading-[22px]">
              {title}
              {sizeLabel && <span className="font-normal text-ink-3"> {sizeLabel}</span>}
            </span>
          </button>
          <IconButton label="Close" onClick={onClose} className="-mr-2 -mt-2">
            <X size={18} />
          </IconButton>
        </div>
        <p className="text-[15px] text-ink-2">{stockLabel(item)}</p>
        {facts.map((x) => (
          <p key={x} className="text-[13px] leading-[18px] text-ink-3">
            {x}
          </p>
        ))}
        <div className="mt-1.5 flex flex-wrap gap-1 empty:hidden">
          <StatusBadge f={f} />
          <NeedsDetailsBadge item={item} />
        </div>
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {item.countUses && !out && (
            <Button size="sm" variant="filled" onClick={() => q.countUse(item)}>
              <Plus size={16} aria-hidden="true" /> 1 use
            </Button>
          )}
          {!item.countUses && !duration && !out && (
            <Button size="sm" variant="filled" onClick={() => q.used(item)}>
              <Check size={16} aria-hidden="true" /> Used {usedLabel(item, Math.min(item.qty, tapAmount(item)))}
            </Button>
          )}
          {duration && !out && (
            <Button size="sm" variant={item.countUses ? 'tinted' : 'filled'} onClick={() => (item.openedAt ? q.finishOne(item) : q.open(item))}>
              {item.openedAt ? <Check size={16} aria-hidden="true" /> : <PackageOpen size={16} aria-hidden="true" />} {item.openedAt ? 'Finished it' : 'Start one'}
            </Button>
          )}
          <Button size="sm" variant={out ? 'filled' : 'tinted'} onClick={() => q.bought(item)}>
            <ShoppingCart size={16} aria-hidden="true" /> Bought
          </Button>
          <Button size="sm" onClick={() => addItemToList(item, f, me?.id)}>
            <ListPlus size={16} aria-hidden="true" /> To list
          </Button>
          <Button size="sm" onClick={() => setShaping(true)}>
            <Shapes size={16} aria-hidden="true" /> Shape
          </Button>
          <Button size="sm" variant="plain" onClick={() => navigate(`/item/${item.id}`)}>
            Details <ArrowRight size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>
      {shaping && <ShapeSheet item={item} onClose={() => setShaping(false)} />}
    </section>
  );
}

/** A panel of gauges. One item is open at a time, right under the row it is in. */
export function Shelf({ items, min = 74, max, className }: { items: readonly ItemWithForecast[]; /** Narrowest an item's place may be. */ min?: number; /** Show only this many rows. */ max?: number; className?: string }) {
  const [ref, cols] = useColumns(min);
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = useMemo(() => {
    const out: ItemWithForecast[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols) as ItemWithForecast[]);
    return max ? out.slice(0, max) : out;
  }, [items, cols, max]);
  if (rows.length === 0) return null;
  return (
    <div className={cx('panel p-3', className)}>
      <div ref={ref} className="space-y-1">
        {rows.map((row) => {
          const opened = row.find((x) => x.item.id === openId);
          return (
            <div key={row[0]!.item.id}>
              <GaugeRow cols={cols}>
                {row.map((x) => (
                  <ItemCell key={x.item.id} item={x.item} f={x.f} open={x.item.id === openId} onOpen={setOpenId} />
                ))}
              </GaugeRow>
              {opened && <ItemDrawer key={opened.item.id} {...opened} onClose={() => setOpenId(null)} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** One row of gauges in equal columns. */
export function GaugeRow({ cols, className, children }: { cols: number; className?: string; children: ReactNode }) {
  return (
    <div className={cx('grid gap-x-1', className)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {children}
    </div>
  );
}

import { CheckCheck, Minus, ShoppingCart } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMe, type ItemWithForecast } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { finishItem, consumeItem } from '@/lib/actions';
import { categoryInfo } from '@/lib/categories';
import { fmtQty } from '@/lib/format';
import { daysLeftLabel, stockLevel, type Forecast } from '@/lib/predict';
import type { Item } from '@/lib/types';
import { Badge, Button, Card, ProgressBar, cx } from './ui';
import { commitWithUndo } from './toast';

export function ItemThumb({ item, size = 48 }: { item: Item; size?: number }) {
  const cat = categoryInfo(item.category);
  const Icon = cat.icon;
  if (item.imageUrl) {
    return (
      <img
        src={item.imageUrl}
        alt=""
        loading="lazy"
        className="shrink-0 rounded-xl border border-line bg-white object-contain"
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

function barTone(f: Forecast): 'accent' | 'warn' | 'danger' {
  if (f.status === 'out') return 'danger';
  if (f.status === 'low') return 'warn';
  return 'accent';
}

export function useQuickActions() {
  const me = useMe();
  const { openBuy } = useSheets();
  return {
    used: (item: Item) => {
      const step = item.useStep > 0 ? item.useStep : 1;
      commitWithUndo(consumeItem(item, { memberId: me?.id }), `Used ${fmtQty(Math.min(step, item.qty))} ${item.unit} of ${item.name}`);
    },
    finished: (item: Item) => {
      if (item.qty > (item.useStep || 1) && !confirm(`Mark all ${fmtQty(item.qty)} ${item.unit} of ${item.name} as finished?`)) return;
      commitWithUndo(finishItem(item, { memberId: me?.id }), `${item.name} finished. Added to shopping.`);
    },
    bought: (item: Item) => openBuy(item.id),
  };
}

export function QuickActions({ item, compact }: { item: Item; compact?: boolean }) {
  const q = useQuickActions();
  const out = item.qty <= 0;
  const low = out || item.qty <= item.lowThreshold;
  return (
    <div className={cx('grid grid-cols-3 gap-2', compact && 'gap-1.5')} onClick={(e) => e.stopPropagation()}>
      <Button size={compact ? 'sm' : 'md'} onClick={() => q.used(item)} disabled={out}>
        Used <Minus size={15} />
      </Button>
      <Button size={compact ? 'sm' : 'md'} onClick={() => q.finished(item)} disabled={out}>
        Finished <CheckCheck size={15} />
      </Button>
      <Button size={compact ? 'sm' : 'md'} variant={low ? 'primary' : 'soft'} onClick={() => q.bought(item)}>
        Bought <ShoppingCart size={15} />
      </Button>
    </div>
  );
}

/** Large card used on Home for items needing attention. */
export function ItemCard({ item, f }: ItemWithForecast) {
  const navigate = useNavigate();
  return (
    <Card className="p-3.5" onClick={() => navigate(`/item/${item.id}`)}>
      <div className="mb-3 flex items-center gap-3">
        <ItemThumb item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate font-medium">{item.name}</p>
            <span className="shrink-0 text-xs text-ink-3">{daysLeftLabel(f)}</span>
          </div>
          <div className="mt-2">
            <ProgressBar value={stockLevel(item, f)} tone={barTone(f)} />
          </div>
          <p className="mt-1.5 text-xs text-ink-3">
            {fmtQty(item.qty)} {item.unit} left
          </p>
        </div>
      </div>
      <QuickActions item={item} />
    </Card>
  );
}

/** Compact list row used in Inventory. */
export function ItemRow({ item, f, location }: ItemWithForecast & { location?: string }) {
  const navigate = useNavigate();
  const q = useQuickActions();
  return (
    <div
      className="flex cursor-pointer items-center gap-3 px-3.5 py-3 transition hover:bg-muted/50"
      onClick={() => navigate(`/item/${item.id}`)}
    >
      <ItemThumb item={item} size={42} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-[15px] font-medium">{item.name}</p>
          <StatusBadge f={f} />
        </div>
        <p className="mt-0.5 truncate text-xs text-ink-3">
          {fmtQty(item.qty)} {item.unit}
          {f.daysLeft != null && f.status !== 'out' ? ` · ${daysLeftLabel(f)}` : ''}
          {location ? ` · ${location}` : ''}
        </p>
      </div>
      <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={`Used ${item.name}`}
          disabled={item.qty <= 0}
          onClick={() => q.used(item)}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-ink-2 active:scale-95 disabled:opacity-30"
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          aria-label={`Bought ${item.name}`}
          onClick={() => q.bought(item)}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-accent active:scale-95"
        >
          <ShoppingCart size={16} />
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { GripVertical } from 'lucide-react';
import { moveItem } from '@/lib/order';
import { cx } from './ui';

/**
 * A touch-friendly list you can sort by dragging each row's handle.
 *
 * - Only the handle starts a drag (touch-action: none on it), so the rest of the row still
 *   scrolls, taps and swipes as before.
 * - The list scrolls by itself when you drag near the top or bottom edge.
 * - The lifted row gets a shadow and a small scale; a short vibration where supported.
 * - Keyboard: focus a handle and press ArrowUp / ArrowDown. VoiceOver: each row also has
 *   hidden "Move up" / "Move down" buttons.
 */
export interface SortableRenderCtx {
  /** The drag handle. Put it where it fits the row (usually at the end). */
  handle: ReactNode;
  index: number;
  dragging: boolean;
}

interface Props<T> {
  items: readonly T[];
  getId: (item: T) => string;
  /** Called once on drop (or keyboard move) with the full new id order of this list. */
  onReorder: (ids: string[], from: number, to: number) => void;
  renderItem: (item: T, ctx: SortableRenderCtx) => ReactNode;
  /** Used for accessible names: "Reorder Milk". */
  getLabel?: (item: T) => string;
  as?: 'ul' | 'ol' | 'div';
  className?: string;
  itemClassName?: string;
}

interface Drag {
  pointerId: number;
  from: number;
  to: number;
  startY: number;
  lastY: number;
  tops: number[];
  heights: number[];
  gap: number;
  scroller: HTMLElement | null;
  startScroll: number;
  raf: number;
}

const EDGE = 72;
const TAB_BAR = 88;

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null; // the window
}

const scrollTopOf = (s: HTMLElement | null) => (s ? s.scrollTop : window.scrollY);

export function SortableList<T>({ items, getId, onReorder, renderItem, getLabel, as = 'ul', className, itemClassName }: Props<T>) {
  const rows = useRef(new Map<string, HTMLElement>());
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const drag = useRef<Drag | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const focusAfter = useRef<string | null>(null);
  const ids = items.map(getId);
  const label = (i: number) => (getLabel ? getLabel(items[i]!) : `item ${i + 1}`);

  // Keep keyboard focus on the moved row's handle.
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    handles.current.get(id)?.focus();
  });

  useEffect(() => () => {
    if (drag.current) cancelAnimationFrame(drag.current.raf);
  }, []);

  const elAt = (i: number) => rows.current.get(ids[i]!);

  const paint = () => {
    const d = drag.current;
    if (!d) return;
    const dy = d.lastY - d.startY + (scrollTopOf(d.scroller) - d.startScroll);
    // Where is the lifted row's middle now?
    const mid = d.tops[d.from]! + d.heights[d.from]! / 2 + dy;
    let to = d.from;
    for (let i = d.from + 1; i < ids.length; i++) if (mid > d.tops[i]! + d.heights[i]! / 2) to = i;
    for (let i = d.from - 1; i >= 0; i--) if (mid < d.tops[i]! + d.heights[i]! / 2) to = i;
    if (to !== d.to) {
      d.to = to;
      navigator.vibrate?.(5);
    }
    const shift = d.heights[d.from]! + d.gap;
    ids.forEach((_, i) => {
      const el = elAt(i);
      if (!el) return;
      if (i === d.from) {
        el.style.transform = `translate3d(0, ${dy}px, 0) scale(1.03)`;
        return;
      }
      const y = d.from < to && i > d.from && i <= to ? -shift : d.from > to && i < d.from && i >= to ? shift : 0;
      el.style.transform = y ? `translate3d(0, ${y}px, 0)` : '';
    });
  };

  const autoScroll = () => {
    const d = drag.current;
    if (!d) return;
    const top = d.scroller ? d.scroller.getBoundingClientRect().top : 0;
    const bottom = d.scroller ? d.scroller.getBoundingClientRect().bottom : window.innerHeight - TAB_BAR;
    let v = 0;
    if (d.lastY < top + EDGE) v = -Math.ceil(((top + EDGE - d.lastY) / EDGE) * 14);
    else if (d.lastY > bottom - EDGE) v = Math.ceil(((d.lastY - (bottom - EDGE)) / EDGE) * 14);
    if (v) {
      if (d.scroller) d.scroller.scrollTop += v;
      else window.scrollBy(0, v);
      paint();
    }
    d.raf = requestAnimationFrame(autoScroll);
  };

  const clearStyles = () => {
    for (const el of rows.current.values()) {
      el.style.transition = '';
      el.style.transform = '';
      el.style.zIndex = '';
      el.style.boxShadow = '';
      el.style.position = '';
      el.style.borderRadius = '';
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* already gone */
    }
    const rects = ids.map((_, i) => elAt(i)?.getBoundingClientRect());
    const tops = rects.map((r) => r?.top ?? 0);
    const heights = rects.map((r) => r?.height ?? 0);
    const r0 = rects[index];
    const nb = rects[index + 1] ?? rects[index - 1];
    const gap = r0 && nb ? Math.max(0, nb.top > r0.top ? nb.top - r0.bottom : r0.top - nb.bottom) : 0;
    const scroller = scrollParent(elAt(index) ?? null);
    drag.current = { pointerId: e.pointerId, from: index, to: index, startY: e.clientY, lastY: e.clientY, tops, heights, gap, scroller, startScroll: scrollTopOf(scroller), raf: 0 };
    ids.forEach((_, i) => {
      const el = elAt(i);
      if (!el) return;
      el.style.position = 'relative';
      if (i === index) {
        el.style.zIndex = '20';
        el.style.borderRadius = '16px';
        el.style.transition = 'box-shadow 150ms';
        el.style.boxShadow = '0 12px 28px rgba(0,0,0,0.22)';
      } else el.style.transition = 'transform 180ms cubic-bezier(.2,.8,.2,1)';
    });
    navigator.vibrate?.(12);
    setDragId(ids[index]!);
    drag.current.raf = requestAnimationFrame(autoScroll);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    d.lastY = e.clientY;
    paint();
  };

  const finish = (e: ReactPointerEvent, commitMove: boolean) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    const { from, to } = d;
    // Commit the new order first, then drop the transforms, so nothing jumps.
    for (const el of rows.current.values()) el.style.transition = 'none';
    if (commitMove && from !== to) {
      const next = moveItem(ids, from, to);
      flushSync(() => onReorder(next, from, to));
      setAnnounce(`Moved ${label(from)} to position ${to + 1} of ${ids.length}`);
    }
    clearStyles();
    setDragId(null);
  };

  const keyMove = (index: number, dir: -1 | 1) => {
    const to = index + dir;
    if (to < 0 || to >= ids.length) return;
    focusAfter.current = ids[index]!;
    onReorder(moveItem(ids, index, to), index, to);
    setAnnounce(`Moved ${label(index)} to position ${to + 1} of ${ids.length}`);
    navigator.vibrate?.(5);
  };

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      keyMove(index, e.key === 'ArrowUp' ? -1 : 1);
    }
  };

  const List = as;
  const Item = as === 'div' ? 'div' : 'li';
  return (
    <>
      <List className={className}>
        {items.map((item, index) => {
          const id = ids[index]!;
          const name = label(index);
          const handle = (
            <span className="flex shrink-0 items-center">
              <button
                type="button"
                ref={(el) => {
                  if (el) handles.current.set(id, el);
                  else handles.current.delete(id);
                }}
                aria-label={`Reorder ${name}`}
                aria-description="Drag, or use the up and down arrow keys"
                title="Drag to reorder"
                className={cx(
                  'grid h-11 w-10 cursor-grab touch-none select-none place-items-center rounded-xl text-ink-3 [-webkit-touch-callout:none] active:cursor-grabbing',
                  dragId === id && 'text-accent',
                )}
                onPointerDown={(e) => onPointerDown(e, index)}
                onPointerMove={onPointerMove}
                onPointerUp={(e) => finish(e, true)}
                onPointerCancel={(e) => finish(e, false)}
                onLostPointerCapture={(e) => finish(e, true)}
                onKeyDown={(e) => onKeyDown(e, index)}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => e.preventDefault()}
              >
                <GripVertical size={20} aria-hidden="true" />
              </button>
              <button type="button" className="sr-only" disabled={index === 0} onClick={() => keyMove(index, -1)}>
                Move {name} up
              </button>
              <button type="button" className="sr-only" disabled={index === items.length - 1} onClick={() => keyMove(index, 1)}>
                Move {name} down
              </button>
            </span>
          );
          return (
            <Item
              key={id}
              ref={(el: HTMLElement | null) => {
                if (el) rows.current.set(id, el);
                else rows.current.delete(id);
              }}
              className={cx(dragId && 'select-none', itemClassName)}
            >
              {renderItem(item, { handle, index, dragging: dragId === id })}
            </Item>
          );
        })}
      </List>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </>
  );
}

/** Classes for items of a sortable list inside a Card: solid background so the lifted row looks like a row. */
export const SORT_ITEM = 'bg-surface first:rounded-t-2xl last:rounded-b-2xl';

/** A plain row for sort mode: optional leading visual, title, subtitle and the handle. */
export function SortRow({ leading, title, subtitle, handle, trailing, className }: { leading?: ReactNode; title: ReactNode; subtitle?: ReactNode; handle: ReactNode; trailing?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex min-h-14 items-center gap-3 py-1.5 pl-3.5 pr-1', className)}>
      {leading}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{title}</p>
        {subtitle && <p className="truncate text-xs text-ink-3">{subtitle}</p>}
      </div>
      {trailing}
      {handle}
    </div>
  );
}

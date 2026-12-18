import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { moveItem } from '@/lib/order';
import { cx } from './ui';

/**
 * A grid you can sort by dragging the tiles themselves (no handle). Only use it while a
 * "Sort" mode is on: tiles get touch-action: none, so a swipe on a tile drags it instead of
 * scrolling the page (the gaps and headers still scroll, and the page scrolls by itself near
 * the top and bottom edges while dragging).
 *
 * - The lifted tile follows the finger; the others slide out of the way as it passes over them.
 * - The new order is saved once, on drop.
 * - Keyboard: focus a tile and use the arrow keys (left / up = earlier, right / down = later).
 */
interface Props<T> {
  items: readonly T[];
  getId: (item: T) => string;
  onReorder: (ids: string[]) => void;
  renderItem: (item: T, ctx: { dragging: boolean }) => ReactNode;
  getLabel?: (item: T) => string;
  /** Grid classes, e.g. "grid grid-cols-3 gap-2". */
  className?: string;
  itemClassName?: string;
}

interface Drag {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offLeft: number;
  offTop: number;
  scroller: HTMLElement | null;
  startScroll: number;
  raf: number;
  moved: boolean;
}

const EDGE = 72;
const TAB_BAR = 88;
const SLOP = 4;

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
const scrollTopOf = (s: HTMLElement | null) => (s ? s.scrollTop : window.scrollY);

export function SortableGrid<T>({ items, getId, onReorder, renderItem, getLabel, className, itemClassName }: Props<T>) {
  const tiles = useRef(new Map<string, HTMLElement>());
  const drag = useRef<Drag | null>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);
  const focusAfter = useRef<string | null>(null);
  const [live, setLiveState] = useState<string[] | null>(null);
  const liveRef = useRef<string[] | null>(null);
  const pending = useRef(false);
  const setLive = (v: string[] | null) => {
    liveRef.current = v;
    pending.current = v !== null;
    setLiveState(v);
  };
  const listRef = useRef<HTMLUListElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');

  const byId = new Map(items.map((t) => [getId(t), t]));
  const baseIds = items.map(getId);
  // While dragging, show the live order (ignoring ids that vanished meanwhile).
  const ids = live ? live.filter((id) => byId.has(id)) : baseIds;
  const name = (id: string) => (getLabel && byId.has(id) ? getLabel(byId.get(id)!) : 'item');

  /** Keep the lifted tile under the finger, whatever slot it currently sits in. */
  const follow = () => {
    const d = drag.current;
    const el = d && tiles.current.get(d.id);
    if (!d || !el) return;
    const dx = d.x - d.startX - (el.offsetLeft - d.offLeft);
    const dy = d.y - d.startY - (el.offsetTop - d.offTop) + (scrollTopOf(d.scroller) - d.startScroll);
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.05)`;
  };

  const snapshot = () => {
    const m = new Map<string, DOMRect>();
    for (const [id, el] of tiles.current) if (id !== drag.current?.id) m.set(id, el.getBoundingClientRect());
    before.current = m;
  };

  // FLIP: tiles that changed slot slide from where they were.
  useLayoutEffect(() => {
    pending.current = false;
    const prev = before.current;
    before.current = null;
    if (prev) {
      for (const [id, r] of prev) {
        const el = tiles.current.get(id);
        if (!el) continue;
        const now = el.getBoundingClientRect();
        const dx = r.left - now.left;
        const dy = r.top - now.top;
        if (!dx && !dy) continue;
        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        void el.offsetWidth;
        el.style.transition = 'transform 180ms ease';
        el.style.transform = '';
      }
    }
    follow();
    const f = focusAfter.current;
    if (f) {
      focusAfter.current = null;
      tiles.current.get(f)?.focus();
    }
  });

  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.raf);
    },
    [],
  );

  /** Move the lifted tile into the slot of whichever tile is under the finger (by layout slot, ignoring animations). */
  const retarget = () => {
    const d = drag.current;
    const list = listRef.current;
    if (!d || !list || pending.current) return;
    const cur = liveRef.current ?? baseIds;
    const box = list.getBoundingClientRect();
    for (const [id, el] of tiles.current) {
      if (id === d.id) continue;
      const left = box.left + el.offsetLeft;
      const top = box.top + el.offsetTop;
      if (d.x >= left && d.x <= left + el.offsetWidth && d.y >= top && d.y <= top + el.offsetHeight) {
        const from = cur.indexOf(d.id);
        const to = cur.indexOf(id);
        if (from < 0 || to < 0 || from === to) return;
        snapshot();
        navigator.vibrate?.(5);
        setLive(moveItem(cur, from, to));
        return;
      }
    }
  };

  const autoScroll = () => {
    const d = drag.current;
    if (!d) return;
    const top = d.scroller ? d.scroller.getBoundingClientRect().top : 0;
    const bottom = d.scroller ? d.scroller.getBoundingClientRect().bottom : window.innerHeight - TAB_BAR;
    let v = 0;
    if (d.y < top + EDGE) v = -Math.ceil(((top + EDGE - d.y) / EDGE) * 14);
    else if (d.y > bottom - EDGE) v = Math.ceil(((d.y - (bottom - EDGE)) / EDGE) * 14);
    if (v && d.moved) {
      if (d.scroller) d.scroller.scrollTop += v;
      else window.scrollBy(0, v);
      follow();
      retarget();
    }
    d.raf = requestAnimationFrame(autoScroll);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag.current) return;
    const el = tiles.current.get(id);
    if (!el) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    const scroller = scrollParent(el);
    drag.current = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      offLeft: el.offsetLeft,
      offTop: el.offsetTop,
      scroller,
      startScroll: scrollTopOf(scroller),
      raf: 0,
      moved: false,
    };
    el.style.transition = 'none';
    navigator.vibrate?.(12);
    setLive(baseIds);
    setDragId(id);
    drag.current.raf = requestAnimationFrame(autoScroll);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.moved && Math.hypot(d.x - d.startX, d.y - d.startY) < SLOP) return;
    d.moved = true;
    follow();
    retarget();
  };

  const finish = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    cancelAnimationFrame(d.raf);
    drag.current = null;
    const el = tiles.current.get(d.id);
    if (el) {
      el.style.transition = 'transform 180ms ease';
      el.style.transform = '';
    }
    const next = (liveRef.current ?? baseIds).filter((id) => byId.has(id));
    const changed = next.some((id, i) => id !== baseIds[i]);
    if (changed) {
      onReorder(next);
      setAnnounce(`Moved ${name(d.id)} to position ${next.indexOf(d.id) + 1} of ${next.length}`);
    }
    setLive(null);
    setDragId(null);
  };

  const keyMove = (id: string, dir: -1 | 1) => {
    const i = baseIds.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= baseIds.length) return;
    snapshot();
    focusAfter.current = id;
    onReorder(moveItem(baseIds, i, j));
    setAnnounce(`Moved ${name(id)} to position ${j + 1} of ${baseIds.length}`);
  };

  const onKeyDown = (e: KeyboardEvent, id: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      keyMove(id, -1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      keyMove(id, 1);
    }
  };

  return (
    <>
      <ul ref={listRef} className={cx('relative', className)} aria-label="Drag tiles to reorder">
        {ids.map((id) => {
          const item = byId.get(id)!;
          const dragging = dragId === id;
          return (
            <li
              key={id}
              ref={(el) => {
                if (el) tiles.current.set(id, el);
                else tiles.current.delete(id);
              }}
              tabIndex={0}
              aria-label={`Reorder ${name(id)}`}
              aria-description="Drag, or use the arrow keys"
              className={cx(
                'relative min-w-0 cursor-grab touch-none select-none [-webkit-touch-callout:none] [will-change:transform] focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing',
                dragging && 'z-10 shadow-xl',
                itemClassName,
              )}
              onPointerDown={(e) => onPointerDown(e, id)}
              onPointerMove={onPointerMove}
              onPointerUp={finish}
              onPointerCancel={finish}
              onLostPointerCapture={finish}
              onKeyDown={(e) => onKeyDown(e, id)}
              onContextMenu={(e) => e.preventDefault()}
            >
              {renderItem(item, { dragging })}
            </li>
          );
        })}
      </ul>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </>
  );
}

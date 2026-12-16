import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cx } from './ui';

/** How far (px) to drag before letting go triggers the action. */
const TRIGGER = 88;

interface SwipeAction {
  label: string;
  icon: ReactNode;
  className: string;
  onTrigger: () => void;
}

/**
 * A list row you can swipe sideways (iPhone Mail style). Vertical scrolling
 * still works: the gesture only takes over once the finger clearly moves
 * sideways.
 */
export function SwipeRow({
  children,
  right,
  left,
}: {
  children: ReactNode;
  /** Swipe right (finger moves left-to-right). */
  right?: SwipeAction;
  /** Swipe left. */
  left?: SwipeAction;
}) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const g = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, moved: false };
  };

  const onPointerMove = (e: PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      s.axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y';
      if (s.axis === 'x') {
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* pointer already gone */
        }
        setDragging(true);
      }
    }
    if (s.axis !== 'x') return;
    s.moved = true;
    let x = mx;
    if ((x > 0 && !right) || (x < 0 && !left)) x = x / 6; // nothing that way: just a little give
    else if (Math.abs(x) > TRIGGER) x = Math.sign(x) * (TRIGGER + (Math.abs(x) - TRIGGER) * 0.35);
    setDx(x);
  };

  const end = (e: PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    setDragging(false);
    if (s.moved) {
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 50);
    }
    const x = dx;
    setDx(0);
    if (x >= TRIGGER && right) right.onTrigger();
    else if (x <= -TRIGGER && left) left.onTrigger();
  };

  const armed = Math.abs(dx) >= TRIGGER;
  const action = dx > 0 ? right : dx < 0 ? left : undefined;

  return (
    <div className="relative overflow-hidden">
      {action && (
        <div
          className={cx(
            'absolute inset-0 flex items-center px-5 text-sm font-semibold transition-colors',
            dx > 0 ? 'justify-start' : 'justify-end',
            armed ? action.className : 'bg-muted text-ink-3',
          )}
        >
          <span className={cx('flex items-center gap-2 transition-transform', armed && 'scale-110')}>
            {action.icon}
            {action.label}
          </span>
        </div>
      )}
      <div
        className={cx('relative bg-surface', !dragging && 'transition-transform duration-200')}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.stopPropagation();
            e.preventDefault();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

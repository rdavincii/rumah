// iOS-style swipe-to-reveal row: swipe left to show actions (e.g. Edit, Delete), snap open or
// closed, tap outside to close, and optionally swipe all the way to run the last action.
// Also opens with a long press, a right click, or the hidden "More actions" button, so the
// actions are reachable without a swipe (VoiceOver, keyboard, desktop).
// Unlike SwipeRow (swipe-and-let-go triggers), this one reveals buttons.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cx } from './ui';
import { dragOffset, restOffset, settle } from '@/lib/swipe';

export interface RevealAction {
  label: string;
  icon?: ReactNode;
  tone: 'grey' | 'danger';
  onPress: () => void;
}

const ACTION_W = 76;
const LONG_PRESS_MS = 500;

/** Only one row is open at a time across the app. */
let closeCurrent: (() => void) | null = null;

export function SwipeActions({
  children, actions, onFullSwipe, label, className, contentClassName = 'bg-surface',
}: {
  children: ReactNode;
  actions: RevealAction[];
  /** Swiping past most of the row runs this (usually the delete). */
  onFullSwipe?: () => void;
  /** Names the row for the hidden "More actions" button. */
  label: string;
  className?: string;
  contentClassName?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [open, setOpen] = useState(false);
  const g = useRef<{
    id: number; x: number; y: number; start: number; axis: 'x' | 'y' | null;
    lastX: number; lastT: number; v: number; width: number;
  } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppress = useRef(false);
  /** A long press opened the row: swallow the click that follows the finger lifting. */
  const pressFired = useRef(false);
  const aw = actions.length * ACTION_W;
  const full = !!onFullSwipe;

  const close = () => {
    setOpen(false);
    setOffset(0);
    if (closeCurrent === close) closeCurrent = null;
  };
  const show = () => {
    if (closeCurrent && closeCurrent !== close) closeCurrent();
    closeCurrent = close;
    setOpen(true);
    setOffset(-aw);
  };
  const quiet = () => {
    suppress.current = true;
    setTimeout(() => (suppress.current = false), 60);
  };
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };

  // Tap anywhere outside closes the open row.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => () => {
    cancelPress();
    if (closeCurrent === close) closeCurrent = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pressFired.current = false;
    g.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, start: open ? -aw : 0, axis: null,
      lastX: e.clientX, lastT: e.timeStamp, v: 0, width: rootRef.current?.offsetWidth ?? 320,
    };
    cancelPress();
    if (!open) {
      press.current = setTimeout(() => {
        press.current = null;
        g.current = null;
        pressFired.current = true;
        show();
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      cancelPress();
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
    const dt = e.timeStamp - s.lastT;
    if (dt > 0) s.v = 0.6 * ((e.clientX - s.lastX) / dt) + 0.4 * s.v;
    s.lastX = e.clientX;
    s.lastT = e.timeStamp;
    setOffset(dragOffset(s.start, mx, aw, s.width, full));
  };

  const end = (e: PointerEvent) => {
    cancelPress();
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    setDragging(false);
    if (s.axis !== 'x') return;
    quiet();
    const to = settle(offset, s.v, aw, s.width, full);
    if (to === 'full' && onFullSwipe) {
      setOffset(restOffset('full', aw, s.width));
      setTimeout(() => {
        close();
        onFullSwipe();
      }, 200);
    } else if (to === 'open') show();
    else close();
  };

  const revealed = Math.max(0, -offset);
  return (
    <div ref={rootRef} className={cx('relative min-w-0 overflow-hidden', className)}>
      <div
        className="absolute inset-y-0 right-0 flex"
        style={{ width: Math.max(aw, revealed) }}
        aria-hidden={!open}
      >
        {actions.map((a, i) => (
          <button
            key={a.label}
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={() => {
              close();
              a.onPress();
            }}
            className={cx(
              'flex h-full flex-col items-center justify-center gap-1 text-[13px] font-medium text-white',
              i === actions.length - 1 ? 'min-w-[76px] flex-1' : 'w-[76px] shrink-0',
              a.tone === 'danger' ? 'bg-[#ff3b30] dark:bg-[#ff453a]' : 'bg-[#8e8e93] dark:bg-[#636366]',
            )}
          >
            {a.icon}
            {a.label}
          </button>
        ))}
      </div>
      <div
        className={cx(
          'relative select-none [-webkit-touch-callout:none]',
          contentClassName,
          !dragging && 'transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none',
        )}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelPress();
          show();
        }}
        onClickCapture={(e) => {
          if (pressFired.current) {
            pressFired.current = false;
            e.stopPropagation();
            e.preventDefault();
            return;
          }
          if (suppress.current || open) {
            e.stopPropagation();
            e.preventDefault();
            if (open && !suppress.current) close();
          }
        }}
      >
        {children}
      </div>
      <button
        type="button"
        onClick={() => (open ? close() : show())}
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-1/2 focus-visible:right-2 focus-visible:-translate-y-1/2 focus-visible:rounded-lg focus-visible:bg-muted focus-visible:px-2 focus-visible:py-1 focus-visible:text-[13px]"
      >
        {open ? 'Close actions' : `More actions for ${label}`}
      </button>
    </div>
  );
}

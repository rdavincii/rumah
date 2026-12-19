// iOS-style swipe-to-reveal row. App rule (DESIGN.md, Swipe actions):
//   swipe RIGHT -> leading actions on the left edge: Delete, red. A long swipe right deletes.
//   swipe LEFT  -> trailing actions on the right edge: Edit, grey (plus any extras, e.g. Shopping list).
// Rows snap open or closed, a tap outside closes them, and only one row is open at a time.
// A long press or right click opens the trailing side. Every action also has a hidden button, so
// VoiceOver and keyboard users reach them without a swipe.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { cx } from './ui';
import { dragOffset, restOffset, settle, type SwipeEnd, type SwipeSide } from '@/lib/swipe';
import { isLateMount } from '@/lib/motion';

/** No motion in tests (no matchMedia) or when the user asks for reduced motion. */
const motionOff = () =>
  typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface RevealAction {
  label: string;
  icon?: ReactNode;
  /** grey = Edit and neutral actions, danger = Delete, tint = the tab colour (e.g. Shopping list). */
  tone: 'grey' | 'danger' | 'tint';
  onPress: () => void;
}

export interface SwipeActionsProps {
  children: ReactNode;
  /** Names the row for the hidden action buttons ("Edit Milk", "Delete Milk"). */
  label: string;
  /** Shortcut: adds a red Delete on the leading edge (swipe right). A long swipe right runs it. */
  onDelete?: () => void;
  /** Shortcut: adds a grey Edit on the trailing edge (swipe left). */
  onEdit?: () => void;
  /** Extra leading actions (swipe right), shown after Delete. */
  leading?: RevealAction[];
  /** Extra trailing actions (swipe left), shown before Edit, nearest the content. */
  trailing?: RevealAction[];
  /** A long swipe right runs onDelete (default true when onDelete is set). */
  fullSwipeDelete?: boolean;
  /**
   * @deprecated Use onEdit / onDelete. Kept so older callers follow the rule: actions with
   * tone 'danger' go on the leading edge, the rest on the trailing edge.
   */
  actions?: RevealAction[];
  /** @deprecated Use onDelete with fullSwipeDelete. Runs on a long swipe right. */
  onFullSwipe?: () => void;
  className?: string;
  contentClassName?: string;
}

const ACTION_W = 76;
const LONG_PRESS_MS = 500;
const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true } as const;

const toneCls: Record<RevealAction['tone'], string> = {
  // iOS accessible red / grey so white labels pass 4.5:1 in both themes.
  danger: 'bg-[#d70015] text-white',
  grey: 'bg-[#6c6c70] text-white dark:bg-[#636366]',
  tint: 'bg-accent text-accent-ink',
};

/** Only one row is open at a time across the app. */
let closeCurrent: (() => void) | null = null;

export function SwipeActions({
  children, label, onDelete, onEdit, leading = [], trailing = [], fullSwipeDelete,
  actions, onFullSwipe, className, contentClassName = 'bg-surface',
}: SwipeActionsProps) {
  // Build each side. Delete sits on the outer left edge; Edit on the outer right edge.
  const lead: RevealAction[] = [
    ...(onDelete ? [{ label: 'Delete', tone: 'danger' as const, icon: <Trash2 {...ICON} />, onPress: onDelete }] : []),
    ...leading,
    ...(actions ?? []).filter((a) => a.tone === 'danger'),
  ];
  const trail: RevealAction[] = [
    ...trailing,
    ...(actions ?? []).filter((a) => a.tone !== 'danger'),
    ...(onEdit ? [{ label: 'Edit', tone: 'grey' as const, icon: <Pencil {...ICON} />, onPress: onEdit }] : []),
  ];
  const fullLead = onFullSwipe ?? (onDelete && fullSwipeDelete !== false ? onDelete : undefined);
  const L: SwipeSide = { width: lead.length * ACTION_W, full: !!fullLead };
  const T: SwipeSide = { width: trail.length * ACTION_W, full: false };

  const rootRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  /** After a release the row settles on a soft spring; taps and closes use the plain iOS curve. */
  const [springy, setSpringy] = useState(false);
  /** Rows added after the page settled (e.g. Undo) grow in. */
  const [entering] = useState(() => isLateMount());
  const [open, setOpen] = useState<'leading' | 'trailing' | null>(null);
  const g = useRef<{
    id: number; x: number; y: number; start: number; axis: 'x' | 'y' | null;
    lastX: number; lastT: number; v: number; width: number;
  } | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppress = useRef(false);
  /** A long press opened the row: swallow the click that follows the finger lifting. */
  const pressFired = useRef(false);

  const close = () => {
    setOpen(null);
    setOffset(0);
    if (closeCurrent === close) closeCurrent = null;
  };
  const show = (side: 'leading' | 'trailing') => {
    const s = side === 'leading' ? L : T;
    if (s.width <= 0) return close();
    if (closeCurrent && closeCurrent !== close) closeCurrent();
    closeCurrent = close;
    setOpen(side);
    setOffset(side === 'leading' ? L.width : -T.width);
  };
  const quiet = () => {
    suppress.current = true;
    setTimeout(() => (suppress.current = false), 60);
  };
  const cancelPress = () => {
    if (press.current) clearTimeout(press.current);
    press.current = null;
  };
  /** Long press and right click open the trailing side (Edit), or the leading one if that is all there is. */
  const menuSide = (): 'leading' | 'trailing' => (T.width > 0 ? 'trailing' : 'leading');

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
    setSpringy(false);
    g.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      start: open === 'leading' ? L.width : open === 'trailing' ? -T.width : 0, axis: null,
      lastX: e.clientX, lastT: e.timeStamp, v: 0, width: rootRef.current?.offsetWidth ?? 320,
    };
    cancelPress();
    if (!open) {
      press.current = setTimeout(() => {
        press.current = null;
        g.current = null;
        pressFired.current = true;
        show(menuSide());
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
    setOffset(dragOffset(s.start, mx, L, T, s.width));
  };

  const end = (e: PointerEvent) => {
    cancelPress();
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    g.current = null;
    setDragging(false);
    if (s.axis !== 'x') return;
    quiet();
    setSpringy(true);
    const to: SwipeEnd = settle(offset, s.v, L, T, s.width);
    if (to === 'fullLeading' && fullLead) {
      setSpringy(false);
      setOffset(restOffset(to, L, T, s.width));
      setTimeout(() => collapseThen(fullLead), 160);
    } else if (to === 'leading' || to === 'trailing') show(to);
    else close();
  };

  /** Delete: the row folds its height away, then the action runs. Restores itself if the row stays. */
  const collapseThen = (fn: () => void) => {
    const el = rootRef.current;
    if (!el || motionOff()) {
      close();
      fn();
      return;
    }
    el.style.height = `${el.offsetHeight}px`;
    void el.offsetHeight;
    el.classList.add('row-out');
    setTimeout(() => {
      fn();
      setTimeout(() => {
        if (!el.isConnected) return;
        el.classList.remove('row-out');
        el.style.height = '';
        close();
      }, 120);
    }, 220);
  };

  const run = (a: RevealAction) => {
    if (a.tone === 'danger') return collapseThen(a.onPress);
    close();
    a.onPress();
  };
  const button = (a: RevealAction, grow: boolean, side: 'leading' | 'trailing') => (
    <button
      key={a.label}
      type="button"
      tabIndex={-1}
      aria-hidden={open !== side}
      onClick={() => run(a)}
      className={cx(
        'flex h-full flex-col items-center justify-center gap-1 text-[13px] font-medium',
        grow ? 'min-w-[76px] flex-1' : 'w-[76px] shrink-0',
        toneCls[a.tone],
      )}
    >
      {a.icon}
      {a.label}
    </button>
  );

  const shownLead = Math.max(0, offset);
  const shownTrail = Math.max(0, -offset);
  return (
    <div ref={rootRef} className={cx('relative min-w-0 overflow-hidden', entering && 'row-in', className)}>
      {lead.length > 0 && shownLead > 0 && (
        // Leading edge: the first action (Delete) is outermost and stretches on a long swipe.
        <div className="absolute inset-y-0 left-0 flex" style={{ width: Math.max(L.width, shownLead) }}>
          {lead.map((a, i) => button(a, i === 0, 'leading'))}
        </div>
      )}
      {trail.length > 0 && shownTrail > 0 && (
        // Trailing edge: the last action (Edit) is outermost.
        <div className="absolute inset-y-0 right-0 flex" style={{ width: Math.max(T.width, shownTrail) }}>
          {trail.map((a, i) => button(a, i === trail.length - 1, 'trailing'))}
        </div>
      )}
      <div
        className={cx(
          'relative select-none [-webkit-touch-callout:none]',
          contentClassName,
          !dragging && 'transition-transform motion-reduce:transition-none',
          !dragging && (springy ? 'duration-(--duration-page) ease-(--ease-spring)' : 'duration-(--duration-base) ease-(--ease-ios)'),
        )}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelPress();
          show(menuSide());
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
      {/* Screen reader and keyboard access: each action as its own button, no swipe needed. */}
      {[...lead, ...trail].map((a) => (
        <button
          key={`sr-${a.label}`}
          type="button"
          onClick={() => run(a)}
          className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-1/2 focus-visible:right-2 focus-visible:z-10 focus-visible:-translate-y-1/2 focus-visible:rounded-lg focus-visible:bg-surface focus-visible:px-2 focus-visible:py-1 focus-visible:text-[13px] focus-visible:text-accent"
        >
          {`${a.label} ${label}`}
        </button>
      ))}
    </div>
  );
}

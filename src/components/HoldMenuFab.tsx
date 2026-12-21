// Shared hold-to-open floating pill menu for the round main button on every tab.
// Tap runs the currently saved default option; press and hold (~400 ms) fans out the pill stack
// (slide onto an option and release, or let go and tap one). Picking an option runs it immediately
// and makes it the new default button until changed.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, X, type LucideIcon } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { cx } from './ui';

export interface HoldFabOption<T extends string = string> {
  id: T;
  label: string;
  icon: LucideIcon;
}

const LONG_PRESS_MS = 400;

function itemAt<T extends string>(x: number, y: number): T | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-fab-item]');
  return (el?.dataset.fabItem as T | undefined) ?? null;
}

function readSaved<T extends string>(key: string, items: readonly HoldFabOption<T>[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    if (v && items.some((i) => i.id === v)) return v;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function HoldMenuFab<T extends string>({
  storageKey,
  items,
  defaultId,
  menuLabel,
  onRun,
  className,
  hideWhen,
  children,
}: {
  storageKey: string;
  items: readonly HoldFabOption<T>[];
  defaultId: T;
  menuLabel: string;
  onRun: (id: T) => void;
  className: string;
  /** Optional predicate to hide the closed button (e.g. when already on the target Me page). */
  hideWhen?: (activeId: T) => boolean;
  children?: ReactNode;
}) {
  const [activeId, setActiveId] = useState<T>(() => readSaved(storageKey, items, defaultId));
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<T | null>(null);
  const press = useRef<{ timer: number; long: boolean; x: number; y: number } | null>(null);
  const skipClick = useRef(false);

  useEffect(() => {
    setActiveId(readSaved(storageKey, items, defaultId));
  }, [storageKey, items, defaultId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function choose(id: T) {
    setOpen(false);
    setHover(null);
    setActiveId(id);
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      // ignore
    }
    haptic(8);
    onRun(id);
  }

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    if (open) return;
    const p = { timer: 0, long: false, x: e.clientX, y: e.clientY };
    p.timer = window.setTimeout(() => {
      p.long = true;
      haptic(15);
      setOpen(true);
    }, LONG_PRESS_MS);
    press.current = p;
  };

  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.long) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14) {
        window.clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    const id = itemAt<T>(e.clientX, e.clientY);
    if (id !== hover) {
      setHover(id);
      if (id) haptic(5);
    }
  };

  const up = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    window.clearTimeout(p.timer);
    if (!p.long) return;
    skipClick.current = true;
    const id = itemAt<T>(e.clientX, e.clientY);
    setHover(null);
    if (id) choose(id);
  };

  const cancel = () => {
    const p = press.current;
    press.current = null;
    if (p) window.clearTimeout(p.timer);
    setHover(null);
  };

  const activeItem = items.find((i) => i.id === activeId) ?? items[0]!;
  const ActiveIcon = activeItem.icon;

  if (!open && hideWhen?.(activeItem.id)) return <>{children}</>;

  return (
    <>
      {children}
      <button
        type="button"
        aria-label={open ? 'Close menu' : `${activeItem.label}. Press and hold for more options`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cx(className, 'touch-none')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!press.current) setOpen(true);
        }}
        onClick={() => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          if (open) return setOpen(false);
          onRun(activeItem.id);
        }}
      >
        {open ? <X size={24} /> : <ActiveIcon size={24} />}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[35]">
            <div className="animate-fade absolute inset-0 bg-black/35 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-hidden="true" />
            <div
              role="menu"
              aria-label={menuLabel}
              className="absolute bottom-[calc(76px+56px+14px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-288px+16px))] flex flex-col items-end gap-2"
            >
              {items.map(({ id, label, icon: Icon }, i) => {
                const on = hover === id;
                const isDefault = id === activeItem.id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    data-fab-item={id}
                    onClick={() => choose(id)}
                    style={{ animationDelay: `${(items.length - 1 - i) * 22}ms` }}
                    className={cx(
                      'animate-fab-item flex h-12 select-none items-center gap-2.5 rounded-full py-1.5 pl-4 pr-1.5 text-[15px] font-semibold shadow-lg shadow-black/15 transition-[transform,background-color,color] duration-150 [-webkit-touch-callout:none]',
                      on ? 'scale-105 bg-accent text-accent-ink' : 'bg-surface/95 text-ink backdrop-blur-xl',
                    )}
                  >
                    {isDefault && <Check size={14} className={on ? 'text-accent-ink' : 'text-accent'} aria-hidden="true" />}
                    <span>{label}</span>
                    <span className={cx('flex h-9 w-9 items-center justify-center rounded-full', on ? 'bg-black/10' : 'bg-accent-soft text-accent')}>
                      <Icon size={19} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

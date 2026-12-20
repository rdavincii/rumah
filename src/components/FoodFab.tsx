// The Food tab's round camera button. Tap: photo scan (as before). Press and hold: a menu of every
// way to log (Photo, Gallery, Voice, Type it, Barcode, Receipt). Keep holding and slide onto an
// option, then let go to pick it (like iOS quick actions), or let go and tap one.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Camera, ImagePlus, Keyboard, Mic, Receipt, ScanBarcode, X, type LucideIcon } from 'lucide-react';
import { useSheets } from '@/app/sheets';
import { haptic } from '@/lib/haptics';
import { setFabPhoto } from '@/pages/food/fabPhoto';
import { cx } from './ui';

export type FoodFabAction = 'photo' | 'gallery' | 'voice' | 'type' | 'barcode' | 'receipt';

export const FOOD_FAB_ITEMS: { id: FoodFabAction; label: string; icon: LucideIcon }[] = [
  { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'gallery', label: 'Gallery', icon: ImagePlus },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'type', label: 'Type it', icon: Keyboard },
  { id: 'barcode', label: 'Barcode', icon: ScanBarcode },
  { id: 'receipt', label: 'Receipt', icon: Receipt },
];

const LONG_PRESS_MS = 400;

function itemAt(x: number, y: number): FoodFabAction | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-fab-item]');
  return (el?.dataset.fabItem as FoodFabAction | undefined) ?? null;
}

export function FoodFab({ className }: { className: string }) {
  const navigate = useNavigate();
  const { openReceipt } = useSheets();
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<FoodFabAction | null>(null);
  const press = useRef<{ timer: number; long: boolean; x: number; y: number } | null>(null);
  const skipClick = useRef(false);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function choose(id: FoodFabAction) {
    setOpen(false);
    setHover(null);
    haptic(8);
    switch (id) {
      // File pickers must open inside the user's gesture (iOS), so they live here, not on the Food page.
      case 'photo':
        return camRef.current?.click();
      case 'gallery':
        return galRef.current?.click();
      case 'receipt':
        return openReceipt({ from: 'home' });
      default:
        return navigate(`/food?add=${id}`);
    }
  }

  function onPicked(file: File | undefined) {
    if (!file) return;
    setFabPhoto(file);
    navigate('/food?add=photo');
  }

  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    if (open) return; // a tap on the button while the menu is open closes it (onClick)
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
      // Moved a lot before the menu opened: treat as a scroll / cancel.
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14) {
        window.clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    const id = itemAt(e.clientX, e.clientY);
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
    if (!p.long) return; // short tap: onClick does the photo scan
    skipClick.current = true;
    const id = itemAt(e.clientX, e.clientY);
    setHover(null);
    if (id) choose(id); // slid onto an option and let go
    // otherwise the menu stays open for a tap
  };
  const cancel = () => {
    const p = press.current;
    press.current = null;
    if (p) window.clearTimeout(p.timer);
    setHover(null);
  };

  return (
    <>
      <button
        type="button"
        aria-label={open ? 'Close menu' : 'Scan a meal or receipt. Press and hold for more ways to log'}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cx(className, 'touch-none')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onContextMenu={(e) => {
          e.preventDefault();
          // Right-click on a computer opens the menu too.
          if (!press.current) setOpen(true);
        }}
        onClick={() => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          if (open) return setOpen(false);
          navigate('/food?scan=1');
        }}
      >
        {open ? <X size={24} /> : <Camera size={24} />}
      </button>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onPicked(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={galRef} type="file" accept="image/*" hidden onChange={(e) => { onPicked(e.target.files?.[0]); e.target.value = ''; }} />
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[35]">
            <div className="animate-fade absolute inset-0 bg-black/35 backdrop-blur-[2px]" onClick={() => setOpen(false)} aria-hidden="true" />
            <div
              role="menu"
              aria-label="Ways to log food"
              className="absolute bottom-[calc(76px+56px+14px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-288px+16px))] flex flex-col items-end gap-2"
            >
              {FOOD_FAB_ITEMS.map(({ id, label, icon: Icon }, i) => {
                const on = hover === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    data-fab-item={id}
                    onClick={() => choose(id)}
                    style={{ animationDelay: `${(FOOD_FAB_ITEMS.length - 1 - i) * 22}ms` }}
                    className={cx(
                      'animate-fab-item flex h-12 select-none items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5 text-[15px] font-semibold shadow-lg shadow-black/15 transition-[transform,background-color,color] duration-150 [-webkit-touch-callout:none]',
                      on ? 'scale-105 bg-accent text-accent-ink' : 'bg-surface/95 text-ink backdrop-blur-xl',
                    )}
                  >
                    {label}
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

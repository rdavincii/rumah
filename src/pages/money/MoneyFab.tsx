// The Money tab's round FAB. Tap runs the chosen default action (Add manually, Scan from camera,
// or Scan from gallery); press and hold (~450 ms) lets you pick any of the three and makes it the
// new default button.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Check, Image as ImageIcon, Plus } from 'lucide-react';
import { Sheet, cx } from '@/components/ui';
import { setPendingReceipt } from './receiptHandoff';

const HOLD_MS = 450;
/** A finger that moves this far is scrolling, not holding. */
const SLOP_PX = 10;
const MODE_KEY = 'rumah.moneyFabMode';

export type MoneyFabMode = 'add' | 'camera' | 'gallery';

function readMode(): MoneyFabMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    if (v === 'camera' || v === 'gallery' || v === 'add') return v;
  } catch {
    // ignore storage errors
  }
  return 'add';
}

function saveMode(mode: MoneyFabMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function MoneyFab({ className }: { className: string }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<MoneyFabMode>(readMode);
  const [held, setHeld] = useState(false);
  const [sheet, setSheet] = useState(false);
  const press = useRef<{ timer: number; long: boolean; x: number; y: number } | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    setHeld(false);
  };

  const runMode = (m: MoneyFabMode) => {
    if (m === 'camera') camRef.current?.click();
    else if (m === 'gallery') galRef.current?.click();
    else navigate('/spending?add=spend');
  };

  const chooseMode = (m: MoneyFabMode) => {
    setMode(m);
    saveMode(m);
    setSheet(false);
    runMode(m);
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setPendingReceipt(f);
    navigate('/spending?add=receipt');
  };

  const label =
    mode === 'camera'
      ? 'Scan receipt from camera'
      : mode === 'gallery'
        ? 'Scan receipt from gallery'
        : 'Add an expense, income or bill';

  const Icon = mode === 'camera' ? Camera : mode === 'gallery' ? ImageIcon : Plus;

  return (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
      <button
        type="button"
        aria-label={label}
        aria-description="Press and hold to switch default button"
        className={cx(className, 'touch-manipulation')}
        style={{
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
          transform: held ? 'scale(0.92)' : undefined,
          transition: 'transform var(--duration-fast) var(--ease-out), opacity var(--duration-fast) var(--ease-out)',
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const p = { timer: 0, long: false, x: e.clientX, y: e.clientY };
          p.timer = window.setTimeout(() => {
            p.long = true;
            setHeld(false);
            navigator.vibrate?.(15);
            setSheet(true);
          }, HOLD_MS);
          press.current = p;
          setHeld(true);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p && !p.long && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) cancel();
        }}
        onPointerUp={cancel}
        onPointerLeave={cancel}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          const wasLong = press.current?.long;
          press.current = null;
          if (!wasLong) runMode(mode);
        }}
      >
        <Icon size={mode === 'add' ? 26 : 23} />
      </button>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Choose default Money button">
        <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
          {[
            { id: 'camera' as const, label: 'Scan from camera', sub: 'Take a photo of a receipt', icon: Camera },
            { id: 'gallery' as const, label: 'Scan from gallery', sub: 'Pick a receipt photo', icon: ImageIcon },
            { id: 'add' as const, label: 'Add manually (+)', sub: 'Type an expense, income or bill', icon: Plus },
          ].map((opt) => {
            const OptIcon = opt.icon;
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => chooseMode(opt.id)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-muted"
              >
                <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full', active ? 'bg-accent text-white' : 'bg-muted text-ink-2')}>
                  <OptIcon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-ink">{opt.label}</span>
                  <span className="block text-xs text-ink-3">{opt.sub}</span>
                </span>
                {active && <Check size={18} className="shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}

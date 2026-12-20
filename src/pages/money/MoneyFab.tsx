// The Money tab's round + button. A tap adds an expense as before; press and hold (~450 ms) opens
// Take photo / Choose photo and goes straight into a receipt scan in the money sheet.
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { cx } from '@/components/ui';
import { PhotoSourceSheet } from '@/pages/food/PhotoSourceSheet';
import { setPendingReceipt } from './receiptHandoff';

const HOLD_MS = 450;
/** A finger that moves this far is scrolling, not holding. */
const SLOP_PX = 10;

export function MoneyFab({ className }: { className: string }) {
  const navigate = useNavigate();
  const [held, setHeld] = useState(false);
  const [sheet, setSheet] = useState(false);
  const press = useRef<{ timer: number; long: boolean; x: number; y: number } | null>(null);

  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    setHeld(false);
  };

  return (
    <>
      <button
        type="button"
        aria-label="Add an expense, income or bill"
        aria-description="Press and hold to scan a receipt"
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
          if (!wasLong) navigate('/spending?add=spend');
        }}
      >
        <Plus size={26} />
      </button>
      <PhotoSourceSheet
        open={sheet}
        title="Scan a receipt"
        onClose={() => setSheet(false)}
        onPick={(file) => {
          setPendingReceipt(file);
          navigate('/spending?add=receipt');
        }}
      />
    </>
  );
}

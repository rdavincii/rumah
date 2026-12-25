// The top of the receipt screen: the photo in dots with its lines lit, whether the lines make the printed
// total, and one card for each line that is worth a look. Which lines those are: src/lib/receiptCheck.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, MoreHorizontal } from 'lucide-react';
import { DotPhoto } from '@/components/DotPhoto';
import { Figure } from '@/components/Dots';
import { NumberInput, cx } from '@/components/ui';
import type { Spot } from '@/lib/dotPhoto';
import { formatRM } from '@/lib/food/money';
import type { CheckReason } from '@/lib/receiptCheck';
import type { DraftLine } from '@/lib/receiptSave';

const small = 'h-11 min-w-0 truncate rounded-xl px-2 text-[15px] font-semibold active:opacity-70';
const quiet = cx(small, 'bg-surface text-ink');

export function ReceiptHead({
  photoUrl, spots, active, onSpot, onLit, shownSen, totalSen, printedSen, where, onAddGap,
}: {
  photoUrl: string | null;
  spots: (Spot | null)[];
  active: number | null;
  onSpot: (i: number) => void;
  onLit: () => void;
  /** The total while it counts up. */
  shownSen: number;
  totalSen: number;
  printedSen: number | null;
  /** Shop and day. */
  where: string;
  onAddGap: () => void;
}) {
  const gap = printedSen == null ? 0 : printedSen - totalSen;
  const located = !!photoUrl && spots.some(Boolean);
  return (
    <div className="flex items-center gap-4 pt-2">
      {photoUrl && (
        <div className="w-[38%] max-w-[170px] shrink-0">
          <DotPhoto
            src={photoUrl}
            mode="found"
            alt={located ? 'Your receipt in dots, with its lines lit' : 'Your receipt in dots'}
            spots={spots}
            active={active}
            onSpot={onSpot}
            onLit={onLit}
          />
        </div>
      )}
      <div className={cx('min-w-0 flex-1', !photoUrl && 'flex flex-col items-center text-center')}>
        <p aria-label={`Total ${formatRM(totalSen)}`}>
          <Figure size={photoUrl ? 'lg' : 'xl'}>{`RM ${(shownSen / 100).toFixed(2)}`}</Figure>
        </p>
        {where && <p className="mt-2.5 text-[15px] text-ink-2">{where}</p>}
        {printedSen == null ? (
          <p className="mt-2 text-[13px] text-ink-3">No total was printed to check against.</p>
        ) : gap === 0 ? (
          <p className="mt-2 flex items-center gap-1.5 text-[15px] text-ink">
            <Check size={16} strokeWidth={2.5} className="shrink-0 text-ok" aria-hidden="true" />
            The lines add up
          </p>
        ) : (
          <div role="status" className="mt-2">
            <p className="flex items-start gap-1.5 text-[15px] text-ink">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <span>
                {formatRM(Math.abs(gap))} {gap > 0 ? 'missing' : 'too much'}. The receipt says {formatRM(printedSen)}.
              </span>
            </p>
            <button type="button" onClick={onAddGap} className="h-11 text-left text-[15px] font-semibold text-accent active:opacity-60">
              {gap > 0 ? 'Add it as Other' : 'Take it off as a discount'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The piece of the photo a line was read from, so it can be checked without looking for the receipt. */
function LineCrop({ photoUrl, spot, alt }: { photoUrl: string; spot: Spot; alt: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ok, setOk] = useState(true);
  useEffect(() => {
    let on = true;
    const img = new Image();
    img.onerror = () => on && setOk(false);
    img.onload = () => {
      const c = ref.current;
      const ctx = c?.getContext('2d');
      if (!on || !c || !ctx) return;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = w * dpr;
      c.height = h * dpr;
      // The full width of the paper; a line above and below it shows as far as the strip is high.
      const sw = spot.w * img.naturalWidth;
      const sh = (sw * h) / w;
      const mid = (spot.y + spot.h / 2) * img.naturalHeight;
      ctx.drawImage(img, spot.x * img.naturalWidth, Math.min(img.naturalHeight - sh, Math.max(0, mid - sh / 2)), sw, sh, 0, 0, c.width, c.height);
    };
    img.src = photoUrl;
    return () => {
      on = false;
    };
  }, [photoUrl, spot]);
  return ok ? <canvas ref={ref} role="img" aria-label={alt} className="mb-3 block h-14 w-full rounded-lg bg-surface" /> : null;
}

export function CheckCard({
  line, reason, itemName, photoUrl, onPatch, onPick, onMore,
}: {
  line: DraftLine;
  reason: CheckReason;
  itemName: string;
  photoUrl: string | null;
  onPatch: (p: Partial<DraftLine>) => void;
  onPick: () => void;
  onMore: () => void;
}) {
  const each = line.qty > 1 ? `${line.qty} × ${formatRM(Math.round(line.amountSen / line.qty))}` : '';
  const sumSen = Math.round(line.qty * (line.odd ?? 0));
  const right = (label: string, patch: Partial<DraftLine> = {}) => (
    <button type="button" data-sfx="tick" onClick={() => onPatch({ checked: true, ...patch })} className={cx(small, 'bg-accent text-accent-ink')}>
      {label}
    </button>
  );
  let ask: ReactNode;
  let buttons: ReactNode;
  switch (reason.why) {
    case 'match':
      ask = `Is this “${itemName}” from your stock?`;
      buttons = (
        <>
          {right('Yes', { confirm: false, learn: true })}
          <button type="button" onClick={onPick} className={quiet}>
            Another
          </button>
          <button type="button" data-sfx="tick" onClick={() => onPatch({ checked: true, confirm: false, itemId: undefined, addNew: true, learn: false })} className={quiet}>
            New item
          </button>
        </>
      );
      break;
    case 'sum':
      ask = `${line.qty} × ${formatRM(line.odd ?? 0)} makes ${formatRM(sumSen)}, but the line says ${formatRM(line.amountSen)}.`;
      buttons = (
        <>
          {right(`Keep ${formatRM(line.amountSen)}`)}
          <button type="button" data-sfx="tick" onClick={() => onPatch({ checked: true, amountSen: sumSen })} className={quiet}>
            Use {formatRM(sumSen)}
          </button>
        </>
      );
      break;
    case 'price':
      ask = `One was ${formatRM(reason.was)} last time.`;
      buttons = (
        <>
          {right('The price is right')}
          <button type="button" onClick={onPick} className={quiet}>
            Another item
          </button>
        </>
      );
      break;
    default:
      ask = reason.why === 'noPrice' ? 'No price could be read.' : 'Part of this line was hard to read.';
      buttons = (
        <>
          {right('It’s right')}
          <button type="button" onClick={onMore} className={quiet}>
            Change
          </button>
        </>
      );
  }
  return (
    <li className="rounded-2xl bg-muted p-3">
      {photoUrl && line.spot && <LineCrop photoUrl={photoUrl} spot={line.spot} alt={`This line on the receipt: ${line.rawName || line.name}`} />}
      <div className="flex min-w-0 items-center gap-2">
        <div className="min-w-0 flex-1 pl-1">
          <p className="truncate text-[17px] text-ink">{line.name}</p>
          {each && <p className="truncate text-[13px] text-ink-3">{each}</p>}
        </div>
        <div className="w-[92px] shrink-0">
          <NumberInput
            money
            value={line.amountSen / 100}
            onChange={(n) => onPatch({ amountSen: Math.round((n ?? 0) * 100) })}
            aria-label={`Price of ${line.name} in RM`}
            className="bg-surface! px-2! text-right"
          />
        </div>
        <button type="button" onClick={onMore} aria-label={`More for ${line.name}`} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-3 active:opacity-60">
          <MoreHorizontal size={18} />
        </button>
      </div>
      <p className="mt-2 px-1 text-[15px] text-ink-2">{ask}</p>
      <div className={cx('mt-2.5 grid gap-2', reason.why === 'match' ? 'grid-cols-3' : 'grid-cols-2')}>{buttons}</div>
    </li>
  );
}

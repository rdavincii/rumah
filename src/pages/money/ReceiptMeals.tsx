// The "Log as meal" cards under a scanned receipt in the money sheet: one per food line, with the
// suggested nutrition counting up like the scanned amount, tap to check or edit before saving.
import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { NumberInput, Switch, cx } from '@/components/ui';
import type { Energy } from '@/lib/food/energy';
import type { Macros, ReceiptMealLine } from '@/lib/food/fromReceipt';
import { formatRM } from '@/lib/food/money';
import { PhotoButton } from '@/pages/food/PhotoSourceSheet';
import { countUp } from './entryHelpers';

export type MealLookup = 'looking' | 'suggested' | 'editing' | 'none';
export interface ReceiptMealRow extends ReceiptMealLine {
  lookup: MealLookup;
  /** Where the suggestion came from, e.g. "1 plate · AI estimate". */
  basis?: string;
  /** A photo of the dish: its nutrition is read from it and it is attached to the meal on save. */
  photo?: File;
  photoUrl?: string;
  /** Reading the dish photo, or a short note when that failed. */
  photoState?: 'reading' | 'failed';
  /** Numbers the person typed (kept when a photo estimate arrives). */
  typed?: (keyof Macros)[];
}

type MacroKey = keyof Macros;
const KEYS: MacroKey[] = ['kcal', 'proteinG', 'carbsG', 'fatG'];

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A number that counts up from 0 when it first arrives (the same eased count as the scanned amount). */
function CountUp({ value, decimals }: { value: number | null; decimals: number }) {
  const [shown, setShown] = useState<number | null>(value);
  const raf = useRef<number | undefined>(undefined);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (value == null) {
      last.current = null;
      setShown(null);
      return;
    }
    if (last.current === value) return;
    last.current = value;
    if (reducedMotion()) return setShown(value);
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = (now - t0) / 700;
      if (t >= 1) {
        raf.current = undefined;
        setShown(value);
        return;
      }
      setShown(countUp(value, t));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [value]);
  if (shown == null) return <>{'\u2013'}</>;
  const f = 10 ** decimals;
  return <>{(Math.round(shown * f) / f).toLocaleString('en-MY', { maximumFractionDigits: decimals })}</>;
}

export function ReceiptMeals({
  rows,
  en,
  onChange,
  onPhoto,
}: {
  rows: ReceiptMealRow[];
  en: Energy;
  onChange: (key: string, patch: Partial<ReceiptMealRow>) => void;
  /** A photo of the dish was taken / chosen (null = removed). */
  onPhoto: (key: string, file: File | null) => void;
}) {
  const label = (k: MacroKey) => (k === 'kcal' ? en.unit : k === 'proteinG' ? 'Protein g' : k === 'carbsG' ? 'Carbs g' : 'Fat g');
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.key} className="min-w-0 overflow-hidden rounded-2xl bg-muted">
          <div className="flex min-h-[52px] items-center gap-3 py-2 pr-4 pl-3">
            <PhotoButton src={r.photoUrl ?? null} name={r.name} onPick={(f) => onPhoto(r.key, f)} onRemove={() => onPhoto(r.key, null)} className="bg-surface" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] text-ink">{r.name}</p>
              <p className="truncate text-[13px] tabular-nums text-ink-3">
                {r.qty > 1 ? `${r.qty} × ${formatRM(Math.round(r.amountSen / r.qty))} · ${formatRM(r.amountSen)}` : formatRM(r.amountSen)}
              </p>
            </div>
            <span className="shrink-0 text-[15px] text-ink-2">Log as meal</span>
            <Switch checked={r.on} onChange={(on) => onChange(r.key, { on })} aria-label={`Log ${r.name} as a meal`} />
          </div>
          {r.on && (
            <section aria-label={`Nutrition for ${r.name}`} className="px-4 pb-4">
              {r.photoState === 'reading' ? (
                <p role="status" className="mb-1 flex min-h-8 items-center gap-2 text-[13px] text-ink-3">
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                  Reading the photo…
                </p>
              ) : r.photoState === 'failed' ? (
                <p role="status" className="mb-1 flex min-h-8 items-center text-[13px] text-ink-3">
                  Couldn’t read the photo. Kept the earlier estimate.
                </p>
              ) : null}
              {r.lookup === 'looking' ? (
                <p role="status" className="flex min-h-11 items-center gap-2 text-[15px] text-ink-3">
                  <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                  Looking up calories…
                </p>
              ) : (
                <>
                  <div className="mb-2 flex min-w-0 items-baseline gap-2">
                    <p className="shrink-0 text-[15px] font-medium">{r.lookup === 'none' ? 'Nutrition' : r.lookup === 'editing' ? 'Your numbers' : 'Suggested'}</p>
                    <p className="min-w-0 flex-1 truncate text-right text-[13px] text-ink-3">
                      {r.lookup === 'none' ? 'Nothing found. Add them if you know.' : r.lookup === 'editing' ? 'Saved with the meal' : r.basis || 'Tap to check'}
                    </p>
                  </div>
                  {r.lookup === 'suggested' ? (
                    <button
                      type="button"
                      onClick={() => onChange(r.key, { lookup: 'editing' })}
                      aria-label={`Edit the nutrition for ${r.name}`}
                      className="grid w-full grid-cols-4 gap-2 text-left tabular-nums active:opacity-70"
                    >
                      {KEYS.map((k) => (
                        <span key={k} className="min-w-0 rounded-lg bg-surface px-2 py-1.5 text-right">
                          <span className="block truncate text-[13px] text-ink-3">{label(k)}</span>
                          <span className="block text-[17px] font-medium text-ink">
                            <CountUp value={k === 'kcal' ? (r.kcal == null ? null : en.n(r.kcal)) : r[k]} decimals={k === 'kcal' ? 0 : 1} />
                          </span>
                        </span>
                      ))}
                    </button>
                  ) : (
                    <div className="grid grid-cols-4 gap-2">
                      {KEYS.map((k) => (
                        <label key={k} className="block min-w-0">
                          <span className="mb-1 block truncate px-1 text-[13px] text-ink-3">{label(k)}</span>
                          <NumberInput
                            value={k === 'kcal' ? (r.kcal == null ? undefined : en.n(r.kcal)) : (r[k] ?? undefined)}
                            inputMode={k === 'kcal' ? 'numeric' : 'decimal'}
                            placeholder={'\u2013'}
                            aria-label={`${label(k)} for ${r.name}`}
                            className={cx('bg-surface! px-2! text-right tabular-nums')}
                            onChange={(n) =>
                              onChange(r.key, {
                                lookup: 'editing',
                                nutritionSource: 'manual',
                                typed: r.typed?.includes(k) ? r.typed : [...(r.typed ?? []), k],
                                [k]: n == null || n < 0 ? null : k === 'kcal' ? en.toKcal(n) : n,
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      ))}
    </div>
  );
}

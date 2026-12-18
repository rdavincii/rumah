// iPhone-style date picker: three scroll wheels (day / month / year) in a small bottom pop-up.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { clampYmd, daysIn, MONTHS_SHORT, parseYmd, toIso, yearRange, type YMD } from '@/lib/wheelDate';

const ROW = 40;
const VISIBLE = 5;
const PAD = ((VISIBLE - 1) / 2) * ROW;

function todayIso(): string {
  const d = new Date();
  return toIso({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
}

function Wheel({
  items,
  index,
  onChange,
  label,
  isDisabled,
  className,
}: {
  items: string[];
  index: number;
  onChange: (i: number) => void;
  label: string;
  isDisabled?: (i: number) => boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  // Latest index, read after onChange: the parent may clamp the pick (min/max) to the value it
  // already had, which doesn't re-render, so the wheel has to snap back by itself.
  const indexRef = useRef(index);

  useLayoutEffect(() => {
    indexRef.current = index;
    const el = ref.current;
    if (!el) return;
    const target = index * ROW;
    if (Math.abs(el.scrollTop - target) > 1) {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollTo({ top: target, behavior: mounted.current && !reduce ? 'smooth' : 'auto' });
    }
    mounted.current = true;
  }, [index, items.length]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const snapBack = () => {
    window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const want = indexRef.current * ROW;
      if (Math.abs(el.scrollTop - want) > 1) el.scrollTo({ top: want, behavior: 'smooth' });
    }, 60);
  };

  const settle = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ROW)));
      if (i !== indexRef.current) {
        onChange(i);
        snapBack();
      } else if (Math.abs(el.scrollTop - i * ROW) > 1) el.scrollTo({ top: i * ROW, behavior: 'smooth' });
    }, 110);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.min(items.length - 1, index + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.max(0, index - 1));
    }
  };

  return (
    <div
      ref={ref}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={`${label}-${index}`}
      onScroll={settle}
      onKeyDown={onKey}
      className={`scrollbar-none relative z-10 touch-pan-y snap-y snap-mandatory overflow-y-scroll overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-xl ${className ?? ''}`}
      style={{
        height: ROW * VISIBLE,
        paddingTop: PAD,
        paddingBottom: PAD,
        maskImage: 'linear-gradient(to bottom, transparent, #000 32%, #000 68%, transparent)',
        WebkitMaskImage: 'linear-gradient(to bottom, transparent, #000 32%, #000 68%, transparent)',
      }}
    >
      {items.map((t, i) => {
        const off = isDisabled?.(i);
        return (
          <div
            key={t + i}
            id={`${label}-${i}`}
            role="option"
            aria-selected={i === index}
            aria-disabled={off || undefined}
            onClick={() => {
              onChange(i);
              snapBack();
            }}
            className={`flex snap-center items-center justify-center text-[20px] tabular-nums select-none ${
              i === index ? 'font-semibold text-ink' : off ? 'text-ink-3/40' : 'text-ink-2'
            }`}
            style={{ height: ROW }}
          >
            {t}
          </div>
        );
      })}
    </div>
  );
}

export function WheelDatePicker({
  open,
  value,
  min,
  max,
  title = 'Choose date',
  clearable = true,
  onClose,
  onDone,
}: {
  open: boolean;
  value: string;
  min?: string;
  max?: string;
  title?: string;
  clearable?: boolean;
  onClose: () => void;
  onDone: (iso: string) => void;
}) {
  const [draft, setDraft] = useState<YMD>(() => clampYmd(parseYmd(value) ?? parseYmd(todayIso())!, min, max));

  useEffect(() => {
    if (open) setDraft(clampYmd(parseYmd(value) ?? parseYmd(todayIso())!, min, max));
  }, [open, value, min, max]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const years = yearRange(new Date().getFullYear(), draft.y, min, max);
  const days = Array.from({ length: daysIn(draft.y, draft.m) }, (_, i) => String(i + 1));
  const set = (patch: Partial<YMD>) => setDraft((d) => clampYmd({ ...d, ...patch }, min, max));
  const out = (iso: string) => (min && iso < min) || (max && iso > max);

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex touch-none items-end justify-center overscroll-contain sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      // React bubbles portal events to the field's ancestors (labels, swipe rows); keep them here.
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="animate-fade absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="animate-sheet pb-safe relative w-full rounded-t-[22px] bg-surface shadow-xl sm:max-w-sm sm:rounded-[22px]">
        <div className="flex items-center justify-between px-3 pt-2">
          <button type="button" onClick={onClose} className="h-11 rounded-lg px-3 text-[16px] text-ink-2">
            Cancel
          </button>
          <h3 className="min-w-0 flex-1 truncate px-1 text-center text-[16px] font-semibold">{title}</h3>
          <button type="button" onClick={() => onDone(toIso(draft))} className="h-11 rounded-lg px-3 text-[16px] font-semibold text-accent">
            Done
          </button>
        </div>
        <div className="relative mx-4 mt-1 grid grid-cols-[1fr_1.3fr_1.2fr] gap-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 rounded-xl bg-muted"
            style={{ top: PAD, height: ROW }}
          />
          <Wheel
            label="Day"
            items={days}
            index={draft.d - 1}
            onChange={(i) => set({ d: i + 1 })}
            isDisabled={(i) => !!out(toIso({ ...draft, d: i + 1 }))}
          />
          <Wheel
            label="Month"
            items={MONTHS_SHORT}
            index={draft.m - 1}
            onChange={(i) => set({ m: i + 1, d: Math.min(draft.d, daysIn(draft.y, i + 1)) })}
            isDisabled={(i) => {
              const first = toIso({ y: draft.y, m: i + 1, d: 1 });
              const last = toIso({ y: draft.y, m: i + 1, d: daysIn(draft.y, i + 1) });
              return !!((max && first > max) || (min && last < min));
            }}
          />
          <Wheel
            label="Year"
            items={years.map(String)}
            index={Math.max(0, years.indexOf(draft.y))}
            onChange={(i) => { const y = years[i] ?? draft.y; set({ y, d: Math.min(draft.d, daysIn(y, draft.m)) }); }}
          />
        </div>
        <div className="flex items-center justify-center gap-2 px-4 pb-4 pt-3">
          <button
            type="button"
            onClick={() => setDraft(clampYmd(parseYmd(todayIso())!, min, max))}
            className="h-9 rounded-full bg-muted px-4 text-[14px] font-medium text-ink-2"
          >
            Today
          </button>
          {clearable && value && (
            <button
              type="button"
              onClick={() => onDone('')}
              className="h-9 rounded-full bg-danger-soft px-4 text-[14px] font-medium text-danger"
            >
              Clear date
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

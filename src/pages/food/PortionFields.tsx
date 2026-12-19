// Portion controls shared by the meal builder and the meal parts editor. All three are 44px
// tall, 16px text (no iOS zoom), grey fill with no border or tint ring, right-aligned tabular
// numbers. Tapping an amount selects it, so typing replaces the value.
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from '@/components/ui';
import { parseQty } from '@/lib/food/mealBuilder';
import { selectOnFocusProps } from '@/lib/decimal';
import { useEnergy } from '@/lib/food/energy';

const field =
  'block h-11 w-full rounded-xl border-0 bg-muted text-base text-ink outline-none placeholder:text-ink-3';

const fmtQty = (q: number) => String(Math.round(q * 100) / 100);

/** Native select with a quiet chevron; text vertically centred and never clipped. */
export function UnitSelect({
  value, choices, onChange, label, className, labels,
}: {
  value: string;
  choices: string[];
  onChange: (unit: string) => void;
  label: string;
  className?: string;
  /** Display names for unit ids (cup -> cawan). */
  labels?: Record<string, string>;
}) {
  return (
    <div className={cx('relative', className ?? 'w-28 shrink-0')}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cx(field, 'min-w-0 max-w-full appearance-none truncate py-0 pr-9 pl-3 leading-[normal]')}
      >
        {choices.map((u) => (
          <option key={u} value={u}>
            {labels?.[u] ?? u}
          </option>
        ))}
      </select>
      <ChevronDown
        size={16}
        strokeWidth={1.5}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-3"
      />
    </div>
  );
}

/** Amount as free text so "1.", "1/2" and "½" can be typed; follows outside changes (unit switch). */
export function QtyInput({
  value, max, onChange, label, className,
}: {
  value: number;
  max: number;
  onChange: (q: number) => void;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(fmtQty(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if (parseQty(text) !== value) setText(fmtQty(value));
  }
  return (
    <input
      aria-label={label}
      {...selectOnFocusProps}
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const q = parseQty(e.target.value);
        if (q != null && q <= max) onChange(q);
      }}
      className={cx(field, 'px-3 text-right tabular-nums', className ?? 'w-16 shrink-0')}
    />
  );
}

/** Calories for the current portion, with a quiet "kcal" (or "kJ") suffix inside the field. Value is kcal. */
export function KcalInput({
  value, onChange, label, className,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  className?: string;
}) {
  const en = useEnergy();
  const show = (v: number | null) => (v == null ? '' : String(en.n(v)));
  const [text, setText] = useState(() => show(value));
  const [last, setLast] = useState(value);
  const [lastUnit, setLastUnit] = useState(en.unit);
  if (value !== last || en.unit !== lastUnit) {
    setLast(value);
    setLastUnit(en.unit);
    // Keep what's being typed when it already means this value (kJ rounds to whole kcal).
    if (en.unit !== lastUnit || (text.trim() === '' ? null : en.toKcal(Number(text))) !== value) setText(show(value));
  }
  return (
    <div className={cx('relative', className ?? 'w-24 shrink-0')}>
      <input
        aria-label={label}
        {...selectOnFocusProps}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        enterKeyHint="done"
        autoComplete="off"
        placeholder="–"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          const n = Number(v);
          if (v === '') onChange(null);
          else if (Number.isFinite(n) && n >= 0) {
            const k = en.toKcal(n);
            // "1" kJ is 0 kcal: wait for the next digit rather than zeroing the macros.
            if (k <= 5000 && !(k === 0 && n > 0)) onChange(k);
          }
        }}
        className={cx(field, 'pr-10 pl-2 text-right font-medium tabular-nums')}
      />
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[13px] text-ink-3">{en.unit}</span>
    </div>
  );
}

/**
 * Qty, unit and kcal on one 3-column grid [72px | 1fr | 88px]. Every cell is min-w-0 and the
 * fields fill their cell, so nothing can push past the right edge at 375px.
 */
export function PortionRow({
  label, qty, maxQty, onQty, unit, units, onUnit, kcal, onKcal,
}: {
  label: string;
  qty: number;
  maxQty: number;
  onQty: (q: number) => void;
  unit: string;
  units: string[];
  onUnit: (u: string) => void;
  kcal: number | null;
  onKcal: (k: number | null) => void;
}) {
  return (
    <div className="grid w-full min-w-0 grid-cols-[72px_minmax(0,1fr)_88px] items-center gap-2">
      <QtyInput label={`Amount of ${label}`} value={qty} max={maxQty} onChange={onQty} className="min-w-0" />
      <UnitSelect label={`Unit of ${label}`} value={unit} choices={units} onChange={onUnit} className="min-w-0" />
      <KcalInput label={`Calories of ${label}`} value={kcal} onChange={onKcal} className="min-w-0" />
    </div>
  );
}

/** "2 senduk", "150 g". */
export function portionText(qty: number | undefined, unit: string | undefined): string {
  return qty != null && unit ? `${fmtQty(qty)} ${unit}` : '';
}

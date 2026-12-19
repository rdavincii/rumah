// Portion controls shared by the meal builder and the meal parts editor. All three are 44px
// tall, 16px text (no iOS zoom), quiet hairline border and right-aligned tabular numbers.
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from '@/components/ui';
import { parseQty } from '@/lib/food/mealBuilder';

const field =
  'block h-11 w-full rounded-xl border border-line bg-bg text-base text-ink outline-none transition-[border-color,box-shadow] focus:border-accent focus:ring-2 focus:ring-accent/20 placeholder:text-ink-3';

const fmtQty = (q: number) => String(Math.round(q * 100) / 100);

/** Native select with a quiet chevron; text vertically centred and never clipped. */
export function UnitSelect({
  value, choices, onChange, label, className,
}: {
  value: string;
  choices: string[];
  onChange: (unit: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={cx('relative', className ?? 'w-28 shrink-0')}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cx(field, 'appearance-none truncate py-0 pr-9 pl-3 leading-[normal]')}
      >
        {choices.map((u) => (
          <option key={u} value={u}>
            {u}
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

/** Calories for the current portion, with a quiet "kcal" suffix inside the field. */
export function KcalInput({
  value, onChange, label, className,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  label: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if ((text.trim() === '' ? null : Math.round(Number(text))) !== value) setText(value == null ? '' : String(value));
  }
  return (
    <div className={cx('relative', className ?? 'w-24 shrink-0')}>
      <input
        aria-label={label}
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
          else if (Number.isFinite(n) && n >= 0 && n <= 5000) onChange(Math.round(n));
        }}
        className={cx(field, 'pr-11 pl-3 text-right font-medium tabular-nums')}
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-ink-3">kcal</span>
    </div>
  );
}

/** "2 senduk", "150 g". */
export function portionText(qty: number | undefined, unit: string | undefined): string {
  return qty != null && unit ? `${fmtQty(qty)} ${unit}` : '';
}

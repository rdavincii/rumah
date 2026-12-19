import { useRef, useState } from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import { isoDate } from '@/lib/dates';
import { DateTimeWheelSheet } from '@/components/DateTimeWheelSheet';
import { clampValue, wheelFieldLabel, type WheelMode } from '@/components/wheelDates';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// Same look as the form fields in ui.tsx (kept here so ui.tsx can import this file without a cycle).
const fieldCls =
  'h-11 w-full min-w-0 rounded-xl border-0 bg-muted px-3 text-[17px] text-ink outline-none transition-[box-shadow] focus-visible:ring-2 focus-visible:ring-accent/40';

/**
 * Date / time field that opens an iPhone-style wheel picker in a bottom sheet (never a calendar).
 * Drop-in for `DateTimeInput` in ui.tsx: same props, same look.
 * Values: date YYYY-MM-DD, time HH:mm, datetime YYYY-MM-DDTHH:mm (min / max in the same format).
 */
export function DateTimeField({
  mode,
  value,
  onChange,
  min,
  max,
  placeholder,
  clearable = false,
  disabled,
  variant = 'field',
  className,
  'aria-label': ariaLabel,
}: {
  mode: WheelMode;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  /** true = shows an × to clear the value. */
  clearable?: boolean;
  disabled?: boolean;
  variant?: 'field' | 'pill';
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const label = wheelFieldLabel(mode, value, isoDate()) || placeholder || (mode === 'time' ? 'Choose time' : 'Choose date');
  const Icon = mode === 'time' ? Clock : CalendarDays;
  const showClear = clearable && !!value && !disabled;
  const pill = variant === 'pill';

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };

  return (
    <div className={cx('relative', pill ? 'inline-flex shrink-0' : 'block', disabled && 'opacity-50', className)}>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}: ${label}` : label}
        onClick={() => setOpen(true)}
        className={cx(
          'flex items-center text-left',
          pill
            ? 'h-8 gap-2 rounded-lg bg-muted px-3 text-[17px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent/40'
            : cx(fieldCls, 'gap-2'),
          showClear && (pill ? 'pr-9' : 'pr-11'),
          !value && 'text-ink-3',
          disabled ? 'cursor-default' : 'cursor-pointer',
        )}
      >
        {!pill && <Icon size={16} className="shrink-0 text-ink-3" />}
        <span className="truncate tabular-nums">{label}</span>
      </button>
      {showClear && (
        <button
          type="button"
          aria-label={mode === 'time' ? 'Clear time' : 'Clear date'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
          }}
          className={cx(
            'absolute top-1/2 z-10 flex -translate-y-1/2 items-center justify-center rounded-full bg-muted text-ink-2',
            pill ? 'right-1 h-6 w-6' : 'right-2 h-7 w-7',
          )}
        >
          <X size={pill ? 12 : 14} />
        </button>
      )}
      {open && (
        <DateTimeWheelSheet
          mode={mode}
          value={value}
          min={min}
          max={max}
          title={ariaLabel}
          onCancel={close}
          onDone={(v) => {
            const next = clampValue(v, min, max);
            close();
            if (next !== value) onChange(next);
          }}
        />
      )}
    </div>
  );
}

export default DateTimeField;

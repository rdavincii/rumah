import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import { isoDate } from '@/lib/dates';
import {
  anchorDate,
  buildDayOptions,
  clampValue,
  wheelFieldLabel,
  type DateWheelStyle,
  type WheelMode,
} from '@/components/wheelDates';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * The native control lies transparently over the grey pill, so a tap opens iPhone's own picker:
 * `<select>` opens the real date wheel, `<input type="time">` the real time wheel.
 * 16px text keeps iOS from zooming when the picker opens.
 */
const nativeCls = 'absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-[inherit] text-base opacity-0 disabled:cursor-default';

// Same look as the form fields in ui.tsx (kept here so ui.tsx can import this file without a cycle).
const fieldCls =
  'relative flex h-11 w-full min-w-0 items-center gap-2 rounded-xl bg-muted px-3 text-[17px] text-ink transition-[box-shadow,color] focus-within:text-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40';
// iOS Calendar's date / time buttons.
const pillCls =
  'relative inline-flex h-[34px] shrink-0 items-center rounded-lg bg-muted px-3 text-[17px] text-ink transition-[box-shadow,color] focus-within:text-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40';

const TIME_RE = /^\d{2}:\d{2}$/;
const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * A transparent native `<select>` of days ("Today", "Yesterday", "Sat 20 Dec"), so a tap opens
 * iPhone's own date wheel. Place it over a visible label (it fills its positioned parent).
 * Value YYYY-MM-DD or ''.
 */
export function NativeDaySelect({
  value,
  onChange,
  min,
  max,
  placeholder = 'Choose date',
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const today = isoDate();
  const options = useMemo(() => buildDayOptions(value, today, min, max, placeholder), [value, today, min, max, placeholder]);
  return (
    <select
      value={value.slice(0, 10)}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => {
        const v = e.target.value;
        if (v && v !== value) onChange(v);
      }}
      className={cx(nativeCls, className)}
    >
      {options.map((o) => (
        <option key={o.value || 'blank'} value={o.value} disabled={!o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function isoToDmy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.slice(0, 10));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function dmyDigitsToIso(digits: string, allowTwoDigitYear = false): string | null {
  let d = digits;
  if (allowTwoDigitYear && d.length === 6) {
    const yy = Number(d.slice(4, 6));
    const fullYear = yy <= 69 ? 2000 + yy : 1900 + yy;
    d = `${d.slice(0, 4)}${fullYear}`;
  }
  if (d.length !== 8) return null;
  const dd = Number(d.slice(0, 2));
  const mm = Number(d.slice(2, 4));
  const yyyy = Number(d.slice(4, 8));
  if (yyyy < 1900 || yyyy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const dt = new Date(yyyy, mm - 1, dd);
  if (dt.getFullYear() !== yyyy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null;
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function formatDmyDraft(digits: string, growing: boolean): string {
  if (digits.length <= 2) return growing && digits.length === 2 ? `${digits}/` : digits;
  if (digits.length <= 4) {
    const base = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    return growing && digits.length === 4 ? `${base}/` : base;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
}

/**
 * Numeric `DD/MM/YYYY` date input with automatic `/` slashes.
 * Emits `YYYY-MM-DD` (or `''` when cleared).
 */
export function NumericDateInput({
  value,
  onChange,
  min,
  max,
  placeholder = 'DD/MM/YYYY',
  disabled,
  clearable,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState(() => isoToDmy(value));
  const [focused, setFocused] = useState(false);
  const prevDigits = useRef(value ? value.replace(/\D/g, '') : '');

  useEffect(() => {
    if (!focused) {
      const next = isoToDmy(value);
      setDraft(next);
      prevDigits.current = next.replace(/\D/g, '');
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
    const growing = digits.length > prevDigits.current.length;
    prevDigits.current = digits;
    setDraft(formatDmyDraft(digits, growing));
    if (!digits && clearable) {
      onChange('');
      return;
    }
    const iso = dmyDigitsToIso(digits);
    if (iso) {
      const clamped = clampValue(iso, min, max);
      if (clamped !== value) onChange(clamped);
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      maxLength={10}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      onFocus={(e) => {
        setFocused(true);
        prevDigits.current = draft.replace(/\D/g, '');
        e.currentTarget.select();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          const digits = draft.replace(/\D/g, '');
          const iso = dmyDigitsToIso(digits, true);
          if (iso) {
            const clamped = clampValue(iso, min, max);
            if (clamped !== value) onChange(clamped);
            setDraft(isoToDmy(clamped));
            prevDigits.current = isoToDmy(clamped).replace(/\D/g, '');
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        const digits = draft.replace(/\D/g, '');
        if (!digits && clearable) {
          if (value) onChange('');
          setDraft('');
          return;
        }
        const iso = dmyDigitsToIso(digits, true);
        if (iso) {
          const clamped = clampValue(iso, min, max);
          if (clamped !== value) onChange(clamped);
          setDraft(isoToDmy(clamped));
        } else {
          setDraft(isoToDmy(value));
        }
      }}
      onChange={handleChange}
      className={cx('min-w-0 bg-transparent text-base tabular-nums text-ink outline-none placeholder:text-ink-3', className)}
    />
  );
}

/**
 * Date / time field using iPhone's own pickers (never a calendar): the date is a native `<select>`
 * (the system date wheel), the time a native `<input type="time">` (the system time wheel).
 * Drop-in for `DateTimeInput` in ui.tsx: same props, same look.
 * Values: date YYYY-MM-DD, time HH:mm, datetime YYYY-MM-DDTHH:mm (min / max in the same format).
 * `dateWheel`: 'days' = one wheel of days, 'parts' = Day / Month / Year wheels (birth dates),
 * 'auto' (default) = days unless the range is longer than about 6 years.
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
  dateWheel: _dateWheel = 'auto',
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
  dateWheel?: DateWheelStyle;
  className?: string;
  'aria-label'?: string;
}) {
  const today = isoDate();
  const pill = variant === 'pill';
  const showClear = clearable && !!value && !disabled;
  const datePart = mode === 'time' ? '' : value.slice(0, 10);
  const timePart = mode === 'date' ? '' : mode === 'time' ? value.slice(0, 5) : value.slice(11, 16);
  const minDate = mode === 'time' ? undefined : min?.slice(0, 10);
  const maxDate = mode === 'time' ? undefined : max?.slice(0, 10);
  const timePlaceholder = (mode === 'time' && placeholder) || 'Choose time';

  const emit = (next: string) => {
    const v = clampValue(next, min, max);
    if (v !== value) onChange(v);
  };
  const setDate = (d: string) => {
    if (!d) {
      if (clearable) onChange('');
      return;
    }
    emit(mode === 'datetime' ? `${d}T${timePart || nowTime()}` : d);
  };
  const setTime = (raw: string) => {
    const t = raw.slice(0, 5);
    if (!t) {
      if (clearable) onChange('');
      return;
    }
    if (!TIME_RE.test(t)) return;
    emit(mode === 'datetime' ? `${datePart || anchorDate('', today, minDate, maxDate)}T${t}` : t);
  };

  const timeLabel = timePart ? wheelFieldLabel('time', timePart, today) : timePlaceholder;
  const named = (what: string, shown: string) => (ariaLabel ? `${ariaLabel} ${what}: ${shown}` : shown);
  const todayAllowed = clampValue(today, minDate, maxDate) === today;
  const showToday = mode !== 'time' && !disabled && todayAllowed && datePart !== today;

  const dateControl =
    mode === 'time' ? null : (
      <span className={cx(pill ? pillCls : fieldCls, mode === 'datetime' && !pill && 'flex-1', pill && 'gap-1.5')}>
        {!pill && <CalendarDays size={16} aria-hidden="true" className="shrink-0 text-ink-3" />}
        <NumericDateInput
          value={datePart}
          onChange={setDate}
          min={minDate}
          max={maxDate}
          placeholder="DD/MM/YYYY"
          disabled={disabled}
          clearable={clearable && mode === 'date'}
          aria-label={ariaLabel || (mode === 'datetime' ? 'Date (DD/MM/YYYY)' : 'Date')}
          className={pill ? 'w-[104px]' : 'w-full'}
        />
        {showToday && (
          <button
            type="button"
            onClick={() => setDate(today)}
            className="shrink-0 rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent active:opacity-60"
          >
            Today
          </button>
        )}
      </span>
    );

  const timeControl =
    mode === 'date' ? null : (
      <span className={cx(pill ? pillCls : fieldCls, mode === 'datetime' && !pill && 'w-auto shrink-0', !timePart && 'text-ink-3')}>
        {!pill && <Clock size={16} aria-hidden="true" className="shrink-0 text-ink-3" />}
        <span aria-hidden="true" className="truncate tabular-nums">{timeLabel}</span>
        <input
          type="time"
          value={timePart}
          min={mode === 'time' ? min : undefined}
          max={mode === 'time' ? max : undefined}
          disabled={disabled}
          required={!clearable}
          aria-label={mode === 'datetime' ? named('time', timeLabel) : ariaLabel ? `${ariaLabel}: ${timeLabel}` : timeLabel}
          onChange={(e) => setTime(e.target.value)}
          className={nativeCls}
        />
      </span>
    );

  return (
    <div
      className={cx(
        'relative',
        pill ? 'inline-flex shrink-0 gap-1.5' : mode === 'datetime' ? 'flex gap-2' : 'block',
        showClear && (pill ? 'pr-8' : '[&>span:last-of-type]:pr-11'),
        disabled && 'opacity-50',
        className,
      )}
    >
      {dateControl}
      {timeControl}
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
            pill ? 'right-0 h-7 w-7' : 'right-2 h-7 w-7',
          )}
        >
          <X size={pill ? 12 : 14} />
        </button>
      )}
    </div>
  );
}

export default DateTimeField;

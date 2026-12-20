import { useMemo } from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import { isoDate } from '@/lib/dates';
import {
  MONTHS_LONG,
  MONTHS_SHORT,
  anchorDate,
  buildDayOptions,
  clampValue,
  dayOfMonthOptions,
  monthOptions,
  partsFromIso,
  wantsPartsWheel,
  wheelFieldLabel,
  withDatePart,
  yearOptions,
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

/** Day / Month / Year native wheels for far ranges (birth dates, a min many years back). */
function DatePartsPills({
  value,
  onChange,
  min,
  max,
  disabled,
  pill,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  pill: boolean;
  ariaLabel?: string;
}) {
  const today = isoDate();
  const has = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const base = anchorDate(value, today, min, max);
  const { y, m, d } = partsFromIso(base);
  const years = useMemo(() => yearOptions(value, today, min, max), [value, today, min, max]);
  const months = useMemo(() => monthOptions(y, min, max), [y, min, max]);
  const days = useMemo(() => dayOfMonthOptions(y, m, min, max), [y, m, min, max]);
  const pick = (part: 'y' | 'm' | 'd') => (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!e.target.value) return;
    const next = withDatePart(base, part, Number(e.target.value), min, max);
    if (next !== value) onChange(next);
  };
  const seg = (label: string, sel: React.ReactNode, grow?: boolean) => (
    <span className={cx(pill ? pillCls : cx(fieldCls, 'w-auto justify-center'), grow && 'flex-1', !has && 'text-ink-3')}>
      <span className="truncate tabular-nums">{label}</span>
      {sel}
    </span>
  );
  const blank = (t: string) => !has && <option value="">{t}</option>;
  const name = ariaLabel ? `${ariaLabel} ` : '';
  return (
    <span className={cx('flex min-w-0 gap-1.5', pill ? 'inline-flex' : 'w-full')}>
      {seg(
        has ? String(d) : 'Day',
        <select value={has ? String(d) : ''} disabled={disabled} aria-label={`${name}day`} onChange={pick('d')} className={nativeCls}>
          {blank('Day')}
          {days.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>,
      )}
      {seg(
        has ? MONTHS_SHORT[m - 1]! : 'Month',
        <select value={has ? String(m) : ''} disabled={disabled} aria-label={`${name}month`} onChange={pick('m')} className={nativeCls}>
          {blank('Month')}
          {months.map((n) => <option key={n} value={n}>{MONTHS_LONG[n - 1]}</option>)}
        </select>,
        !pill,
      )}
      {seg(
        has ? String(y) : 'Year',
        <select value={has ? String(y) : ''} disabled={disabled} aria-label={`${name}year`} onChange={pick('y')} className={nativeCls}>
          {blank('Year')}
          {years.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>,
      )}
    </span>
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
  dateWheel = 'auto',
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
  const datePlaceholder = placeholder || 'Choose date';
  const timePlaceholder = (mode === 'time' && placeholder) || 'Choose time';

  const emit = (next: string) => {
    const v = clampValue(next, min, max);
    if (v !== value) onChange(v);
  };
  const setDate = (d: string) => emit(mode === 'datetime' ? `${d}T${timePart || nowTime()}` : d);
  const setTime = (raw: string) => {
    const t = raw.slice(0, 5);
    if (!t) {
      if (clearable) onChange('');
      return;
    }
    if (!TIME_RE.test(t)) return;
    emit(mode === 'datetime' ? `${datePart || anchorDate('', today, minDate, maxDate)}T${t}` : t);
  };

  const parts = mode !== 'time' && wantsPartsWheel(dateWheel, datePart, today, minDate, maxDate);
  const dateLabel = datePart ? wheelFieldLabel('date', datePart, today) : datePlaceholder;
  const timeLabel = timePart ? wheelFieldLabel('time', timePart, today) : timePlaceholder;
  const named = (what: string, shown: string) => (ariaLabel ? `${ariaLabel} ${what}: ${shown}` : shown);

  const dateControl =
    mode === 'time' ? null : parts ? (
      <DatePartsPills value={datePart} onChange={setDate} min={minDate} max={maxDate} disabled={disabled} pill={pill} ariaLabel={ariaLabel} />
    ) : (
      <span className={cx(pill ? pillCls : fieldCls, mode === 'datetime' && !pill && 'flex-1', !datePart && 'text-ink-3')}>
        {!pill && <CalendarDays size={16} aria-hidden="true" className="shrink-0 text-ink-3" />}
        <span aria-hidden="true" className="truncate tabular-nums">{dateLabel}</span>
        <NativeDaySelect
          value={datePart}
          onChange={setDate}
          min={minDate}
          max={maxDate}
          placeholder={datePlaceholder}
          disabled={disabled}
          aria-label={mode === 'datetime' ? named('date', dateLabel) : ariaLabel ? `${ariaLabel}: ${dateLabel}` : dateLabel}
        />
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

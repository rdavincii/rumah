import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { CalendarDays, Clock, X } from 'lucide-react';
import { isoDate } from '@/lib/dates';
import { cleanDecimalTyping, decimalInputProps, parseDecimal } from '@/lib/decimal';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Thu, 18 Dec 2026" from YYYY-MM-DD, without time-zone surprises. */
function formatDateLong(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd}, ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}
import { formatPriceInput, initials } from '@/lib/format';
import type { Member } from '@/lib/types';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cx(
        'rounded-2xl bg-surface ring-1 ring-black/[0.04] dark:ring-white/[0.06]',
        onClick && 'cursor-pointer transition-transform active:scale-[0.99]',
        className,
      )}
    >
      {children}
    </div>
  );
}

type Variant = 'primary' | 'tint' | 'soft' | 'ghost' | 'danger' | 'outline';

export function Button({
  variant = 'soft',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-[transform,background-color,filter,opacity] select-none',
        'disabled:opacity-40 disabled:pointer-events-none active:scale-[0.97]',
        size === 'sm' && 'h-9 px-3 text-[13px]',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'lg' && 'h-12 px-5 text-[15px]',
        variant === 'primary' && 'bg-accent text-accent-ink hover:brightness-110',
        variant === 'tint' && 'bg-accent-soft text-accent hover:brightness-110',
        // 'outline' is kept for old call sites; DESIGN.md has no outlined buttons, so it renders as soft.
        (variant === 'soft' || variant === 'outline') && 'bg-muted text-ink-2 hover:bg-line',
        variant === 'ghost' && 'text-ink-2 hover:bg-muted',
        variant === 'danger' && 'bg-danger-soft text-danger hover:brightness-95',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({ className, children, label, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx('inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-2 hover:bg-muted active:scale-95', className)}
    >
      {children}
    </button>
  );
}

export function Chip({
  active,
  children,
  onClick,
  className,
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active === undefined ? undefined : active}
      className={cx(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors',
        active ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2 hover:bg-line',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'warn' | 'danger' | 'accent' | 'ok'; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap',
        tone === 'neutral' && 'bg-muted text-ink-2',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'danger' && 'bg-danger-soft text-danger',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'ok' && 'bg-ok-soft text-ok',
      )}
    >
      {children}
    </span>
  );
}

export function ProgressBar({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'warn' | 'danger' }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cx('h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none', tone === 'accent' && 'bg-accent', tone === 'warn' && 'bg-warn', tone === 'danger' && 'bg-danger')}
        style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }}
      />
    </div>
  );
}

export function Avatar({ member, size = 28, ring }: { member?: Member; size?: number; ring?: boolean }) {
  if (!member) return null;
  return (
    <span
      title={member.name}
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', ring && 'ring-2 ring-bg')}
      style={{ width: size, height: size, background: member.color, fontSize: size * 0.38 }}
    >
      {initials(member.name)}
    </span>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-6 flex items-center justify-between gap-3">
      <h2 className="min-w-0 text-[20px] font-semibold tracking-tight">{children}</h2>
      {action}
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <div className="mb-3 text-ink-3">{icon}</div>}
      <p className="font-medium">{title}</p>
      {body && <p className="mt-1 max-w-xs text-sm text-ink-3">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Open sheets, oldest first. */
const sheetStack: object[] = [];

/** Bottom sheet on phones, centred dialog on wider screens. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  header,
  tall,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Replaces the title row (e.g. Cancel / title / Save). `title` is still the dialog's label. */
  header?: ReactNode;
  /** Fixed full height, so the top doesn't move when the content changes (e.g. switching tabs). */
  tall?: boolean;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const token = {};
    sheetStack.push(token);
    // Only the top-most sheet closes on Escape (sheets can open inside sheets).
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && sheetStack[sheetStack.length - 1] === token && closeRef.current();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = sheetStack.indexOf(token);
      if (i >= 0) sheetStack.splice(i, 1);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="animate-fade absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        className={cx(
          'animate-sheet relative flex w-full max-w-lg flex-col rounded-t-[20px] bg-surface shadow-[0_-4px_24px_rgba(0,0,0,0.12)] sm:rounded-[20px]',
          tall ? 'h-[92dvh]' : 'max-h-[92dvh]',
        )}
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-ink-3/40 sm:hidden" aria-hidden="true" />
        {header ?? (
          <div className="flex items-center justify-between px-5 pb-2 pt-2">
            <h3 className="text-[17px] font-semibold">{title}</h3>
            <IconButton label="Close" onClick={onClose} className="-mr-1 h-8! w-8! bg-muted text-ink-3">
              <X size={16} strokeWidth={2} />
            </IconButton>
          </div>
        )}
        <div className={cx('min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-4', tall && 'flex-1')}>
          {children}
        </div>
        {footer && <div className="pb-safe border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label
      className="mb-3 block"
      onClick={(e) => {
        // A <label> forwards taps on its text to the first control inside it. When that control is a
        // button (presets, Segmented), tapping the label would silently pick the first option.
        const t = e.target as HTMLElement;
        if (t.closest('input,select,textarea,button')) return;
        if (e.currentTarget.querySelector('input,select,textarea,button')?.tagName === 'BUTTON') e.preventDefault();
      }}
    >
      <span className="mb-1 block text-[13px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}
    </label>
  );
}

const inputCls =
  'h-11 w-full rounded-xl border border-line bg-bg px-3 text-base outline-none transition-[border-color,box-shadow] focus:border-accent focus:ring-2 focus:ring-accent/20 placeholder:text-ink-3';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}

/** Number input that keeps a free-text draft so partial values like "0." are allowed. */
export function NumberInput({
  value,
  onChange,
  placeholder,
  className,
  inputMode = 'decimal',
  name,
  money = false,
  'aria-label': ariaLabel,
}: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  step?: number;
  min?: number;
  placeholder?: string;
  className?: string;
  inputMode?: 'decimal' | 'numeric';
  name?: string;
  /** A price: shows and settles to exactly two decimals ("3.60") when the field loses focus. */
  money?: boolean;
  'aria-label'?: string;
}) {
  const show = (n: number | undefined) => (n == null ? '' : money ? formatPriceInput(n) : String(n));
  const [draft, setDraft] = useState(() => show(value));
  useEffect(() => {
    if (value === undefined && draft !== '') return;
    if (value !== undefined && parseDecimal(draft) !== value) setDraft(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const integer = inputMode === 'numeric';
  // Text field + inputMode: iOS shows the right keypad, and a comma ("3,60") is read as a decimal point.
  return (
    <input
      {...decimalInputProps}
      inputMode={inputMode}
      pattern={integer ? '[0-9]*' : decimalInputProps.pattern}
      name={name}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => {
        const text = integer ? e.target.value.replace(/\D/g, '') : cleanDecimalTyping(e.target.value);
        setDraft(text);
        const n = text === '' ? undefined : parseDecimal(text);
        onChange(n == null ? undefined : n);
      }}
      onBlur={
        money
          ? () => {
              const parsed = parseDecimal(draft);
              if (parsed == null) return;
              const n = Math.round(parsed * 100) / 100;
              setDraft(formatPriceInput(n));
              if (n !== value) onChange(n);
            }
          : () => {
              // Tidy "3," or "3." back to the stored number.
              const parsed = parseDecimal(draft);
              if (parsed != null && draft !== String(parsed)) setDraft(String(parsed));
            }
      }
      className={cx(inputCls, money && 'tabular-nums', className)}
    />
  );
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cx(inputCls, 'appearance-none pr-8', props.className)}>
      {children}
    </select>
  );
}

const NEW = '__new__';

/**
 * Dropdown of known values (presets + ones already used) with "+ Add new…", which switches to a
 * text box. Anything typed becomes an option next time because options come from saved data.
 */
export function ComboSelect({
  value,
  onChange,
  options,
  emptyLabel,
  addLabel = '+ Add new…',
  placeholder,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  /** Label for the blank choice; omit to make a value required. */
  emptyLabel?: string;
  addLabel?: string;
  placeholder?: string;
  'aria-label'?: string;
}) {
  const list = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const o of [...options, value]) {
      const t = o?.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
    }
    return out;
  }, [options, value]);
  const [typing, setTyping] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (typing) ref.current?.focus();
  }, [typing]);

  if (typing) {
    return (
      <div className="relative">
        <input
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => value.trim() && setTyping(false)}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), setTyping(false))}
          placeholder={placeholder ?? 'Type a new one'}
          aria-label={ariaLabel}
          className={cx(inputCls, 'pr-16')}
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!value.trim()) onChange(list[0] && !emptyLabel ? list[0] : '');
            setTyping(false);
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-medium text-accent"
        >
          {value.trim() ? 'Done' : 'Cancel'}
        </button>
      </div>
    );
  }
  return (
    <Select
      value={value.trim()}
      aria-label={ariaLabel}
      onChange={(e) => {
        if (e.target.value === NEW) {
          onChange('');
          setTyping(true);
        } else onChange(e.target.value);
      }}
    >
      {(emptyLabel !== undefined || !value.trim()) && <option value="">{emptyLabel ?? 'Choose…'}</option>}
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      <option value={NEW}>{addLabel}</option>
    </Select>
  );
}

/** "Today" / "Yesterday" / "Tomorrow", else "Thu, 18 Dec 2026". */
export function friendlyDate(iso: string): string {
  const today = isoDate();
  if (iso === today) return 'Today';
  const shift = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return isoDate(d);
  };
  if (iso === shift(-1)) return 'Yesterday';
  if (iso === shift(1)) return 'Tomorrow';
  return formatDateLong(iso);
}

/** Open the native picker on desktop browsers too (iOS opens it on tap by itself). */
export function openNativePicker(e: { currentTarget: HTMLInputElement }) {
  try {
    e.currentTarget.showPicker?.();
  } catch {
    /* not allowed here; the tap still focuses the input */
  }
}

/** "10:29 AM" from "HH:mm". */
export function time12(time: string): string {
  const [h = NaN, m = NaN] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export type PickerMode = 'date' | 'time' | 'datetime';
const PICKER_RE: Record<PickerMode, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  time: /^\d{2}:\d{2}$/,
  datetime: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
};

/** Readable text for a native picker value: "Today", "6:58 PM" or "Today, 6:58 PM". */
export function pickerLabel(mode: PickerMode, value: string, today = isoDate()): string {
  if (!value) return '';
  const dayText = (d: string) => (d === today ? 'Today' : friendlyDate(d));
  if (mode === 'date') return dayText(value.slice(0, 10));
  if (mode === 'time') return time12(value.slice(0, 5));
  const [d = '', t = ''] = value.split('T');
  return t ? `${dayText(d)}, ${time12(t.slice(0, 5))}` : dayText(d);
}

/**
 * Clean up what the native picker sends: seconds dropped, values outside min / max pulled back in,
 * and '' or junk turned into null (keep the old value) unless clearing is allowed.
 */
export function normalizePick(mode: PickerMode, raw: string, opts: { min?: string; max?: string; clearable?: boolean } = {}): string | null {
  const v = mode === 'date' ? raw.slice(0, 10) : mode === 'time' ? raw.slice(0, 5) : raw.slice(0, 16);
  if (!v) return opts.clearable ? '' : null;
  if (!PICKER_RE[mode].test(v)) return null;
  if (opts.min && v < opts.min) return opts.min;
  if (opts.max && v > opts.max) return opts.max;
  return v;
}

/**
 * The phone's own date / time picker. A real `<input type="date" | "time" | "datetime-local">` lies
 * transparently over a readable label, so a tap opens Safari's wheel picker. `variant="field"` is a
 * full-width form field, `variant="pill"` a compact pill for a settings-style row.
 * Values: date YYYY-MM-DD, time HH:mm, datetime YYYY-MM-DDTHH:mm (min / max in the same format).
 */
export function DateTimeInput({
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
  mode: PickerMode;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  /** true = shows an × and accepts the picker's "Clear". */
  clearable?: boolean;
  disabled?: boolean;
  variant?: 'field' | 'pill';
  className?: string;
  'aria-label'?: string;
}) {
  const label = pickerLabel(mode, value) || placeholder || (mode === 'time' ? 'Choose time' : 'Choose date');
  const Icon = mode === 'time' ? Clock : CalendarDays;
  const showClear = clearable && !!value && !disabled;
  const pill = variant === 'pill';
  return (
    <div className={cx('relative', pill ? 'inline-flex shrink-0' : 'block', disabled && 'opacity-50', className)}>
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none flex items-center',
          pill ? 'h-8 gap-2 rounded-lg bg-bg px-3 text-base text-ink' : cx(inputCls, 'gap-2'),
          showClear && (pill ? 'pr-9' : 'pr-11'),
          !value && 'text-ink-3',
        )}
      >
        {!pill && <Icon size={16} className="shrink-0 text-ink-3" />}
        <span className="truncate tabular-nums">{label}</span>
      </div>
      <input
        type={mode === 'datetime' ? 'datetime-local' : mode}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        required={!clearable}
        aria-label={ariaLabel ? `${ariaLabel}: ${label}` : label}
        onClick={openNativePicker}
        onChange={(e) => {
          const v = normalizePick(mode, e.target.value, { min, max, clearable });
          if (v != null && v !== value) onChange(v);
        }}
        // 16px keeps iOS from zooming when the picker opens.
        className={cx('absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0', pill ? 'rounded-lg' : 'rounded-xl')}
      />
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
            'absolute top-1/2 z-10 flex -translate-y-1/2 items-center justify-center rounded-full text-ink-2',
            pill ? 'right-1 h-6 w-6 bg-muted' : 'right-2 h-7 w-7 bg-muted',
          )}
        >
          <X size={pill ? 12 : 14} />
        </button>
      )}
    </div>
  );
}

/** Date field with the phone's own date picker. Value is YYYY-MM-DD or ''. */
export function DateInput({
  value,
  onChange,
  max,
  min,
  placeholder = 'Choose date',
  clearable = true,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  max?: string;
  min?: string;
  placeholder?: string;
  /** false = a date is required (no × and no "Clear date"). */
  clearable?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  return <DateTimeInput mode="date" value={value} onChange={onChange} min={min} max={max} placeholder={placeholder} clearable={clearable} className={className} aria-label={ariaLabel} />;
}

/** Time field with the phone's own time picker. Value is HH:mm or ''. */
export function TimeInput({
  value,
  onChange,
  placeholder = 'Choose time',
  clearable = false,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  return <DateTimeInput mode="time" value={value} onChange={onChange} placeholder={placeholder} clearable={clearable} disabled={disabled} className={className} aria-label={ariaLabel} />;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  'aria-label': ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  'aria-label'?: string;
}) {
  return (
    <div className="flex rounded-xl bg-muted p-1" role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 min-w-0 flex-1 truncate rounded-lg px-1 text-[13px] font-medium transition-[background-color,color,box-shadow]',
            value === o.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-3',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A group of chips that wraps onto more lines; never scrolls sideways. */
export function ChipRow({ children, className, 'aria-label': ariaLabel }: { children: ReactNode; className?: string; 'aria-label'?: string }) {
  return (
    <div className={cx('flex flex-wrap gap-2', className)} role={ariaLabel ? 'group' : undefined} aria-label={ariaLabel}>
      {children}
    </div>
  );
}

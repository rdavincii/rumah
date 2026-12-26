import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { markRouteChange } from '@/lib/motion';
import { ChevronRight } from 'lucide-react';
import { EmptyFigure, type EmptyFigureName } from './EmptyFigure';
import { Gauge } from './Dots';
import { DateTimeField } from '@/components/DateTimeField';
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
        // One panel on the board: a hairline edge, no shadow, never inside another Card.
        'panel min-w-0',
        onClick && 'cursor-pointer transition-opacity active:opacity-60',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * One button system (DESIGN.md: Buttons).
 * - filled: accent fill, accent-ink text. The one main action on a screen or sheet.
 * - tinted: quiet fill, plain text. Secondary actions.
 * - plain: accent text only. Tertiary actions, links in rows.
 * - destructive: red text on a soft red fill.
 * Older names still work: primary = filled, tint/soft/outline = tinted, ghost = plain, danger = destructive.
 */
export type ButtonVariant = 'filled' | 'tinted' | 'plain' | 'destructive' | 'primary' | 'tint' | 'soft' | 'ghost' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLS: Record<ButtonVariant, string> = {
  filled: 'bg-accent text-accent-ink',
  primary: 'bg-accent text-accent-ink',
  tinted: 'bg-muted text-ink',
  tint: 'bg-muted text-ink',
  soft: 'bg-muted text-ink',
  outline: 'bg-muted text-ink',
  plain: 'text-accent',
  ghost: 'text-accent',
  destructive: 'bg-danger-soft text-danger',
  danger: 'bg-danger-soft text-danger',
};
const SIZE_CLS: Record<ButtonSize, string> = {
  // 36 compact (with a 44 hit area), 44 regular, 52 for the main action in a sheet.
  sm: 'hit-44 h-9 px-3.5 text-[15px]',
  md: 'h-11 px-4 text-[17px]',
  lg: 'h-13 px-5 text-[17px]',
};

/** Class string for anything that should look like a Button (e.g. a Link or a file label). */
export function buttonClass(variant: ButtonVariant = 'tinted', size: ButtonSize = 'md', className?: string) {
  return cx(
    'inline-flex min-w-0 select-none items-center justify-center gap-1.5 rounded-xl font-semibold',
    'transition-[background-color,opacity,scale] duration-(--duration-fast) ease-(--ease-out)',
    'active:scale-[0.97] active:opacity-70 active:duration-(--duration-press) disabled:pointer-events-none disabled:opacity-40',
    SIZE_CLS[size],
    VARIANT_CLS[variant],
    className,
  );
}

export function Button({
  variant = 'tinted',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button type="button" {...rest} className={buttonClass(variant, size, className)}>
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
      className={cx('hit-44 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-2 transition-[background-color,opacity,scale] duration-(--duration-fast) ease-(--ease-out) hover:bg-muted active:scale-[0.94] active:opacity-70 disabled:opacity-35', className)}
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
        'hit-44 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[15px] font-medium transition-[background-color,color,scale] duration-(--duration-fast) ease-(--ease-out) active:scale-[0.96]',
        active ? 'bg-accent text-accent-ink' : 'bg-muted text-ink',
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
        'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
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

/** A level as one line of dots. `dots`: how many fit well in its width. */
export function ProgressBar({ value, tone = 'accent', dots = 32 }: { value: number; tone?: 'accent' | 'warn' | 'danger' | 'plain'; dots?: number }) {
  return <Gauge fill={value} cols={dots} rows={1} dir="right" tone={tone === 'danger' ? 'bad' : tone === 'plain' ? 'lit' : 'hot'} className="w-full" />;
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

export function SectionTitle({ children, action, flush }: { children: ReactNode; action?: ReactNode; /** No space above: the section is placed by its parent. */ flush?: boolean }) {
  return (
    <div className={cx('mb-2.5 flex min-h-8 items-center justify-between gap-3', !flush && 'mt-8')}>
      <h2 className="min-w-0 text-lg font-semibold">{children}</h2>
      {action}
    </div>
  );
}

/** `figure` swaps the icon for a line drawing: only for a whole tab with nothing in it yet. */
export function Empty({ icon, figure, title, body, action }: { icon?: ReactNode; figure?: EmptyFigureName; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className={cx('flex flex-col items-center px-6 text-center', figure ? 'pb-8 pt-5' : 'py-10')}>
      {figure ? <EmptyFigure name={figure} fallback={icon} /> : icon && <div className="mb-3 text-ink-3">{icon}</div>}
      <p className="font-medium">{title}</p>
      {body && <p className="mt-1 max-w-xs text-sm text-ink-3">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Open sheets, oldest first. */
const sheetStack: object[] = [];

/** Sheet close duration; matches --duration-sheet in index.css. */
export const SHEET_MS = 340;
/** No animation in test DOMs (no matchMedia), so closed sheets leave the tree at once. */
export function motionOff() {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function' || /jsdom/i.test(navigator.userAgent);
}

/**
 * Most callers unmount a sheet the moment it closes (`{open && <XSheet />}`), which would cut it off
 * mid-screen. On that unmount, a lifeless copy of the sheet is left in its place and slides down.
 */
export function playSheetExit(root: HTMLElement, fromY: number) {
  const ghost = root.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('role');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('pointer-events-none');
  ghost.inert = true;
  const scrolled = [...root.querySelectorAll<HTMLElement>('*')].map((el) => el.scrollTop);
  document.body.appendChild(ghost);
  [...ghost.querySelectorAll<HTMLElement>('*')].forEach((el, i) => {
    if (scrolled[i]) el.scrollTop = scrolled[i];
  });
  const panel = ghost.querySelector<HTMLElement>('.sheet-panel');
  const backdrop = ghost.querySelector<HTMLElement>('.sheet-backdrop');
  if (panel && fromY) {
    panel.dataset.dragging = '';
    panel.style.transform = `translateY(${fromY}px)`;
  }
  ghost.getBoundingClientRect();
  if (panel) {
    delete panel.dataset.dragging;
    panel.style.transform = '';
    panel.dataset.state = 'closed';
  }
  if (backdrop) backdrop.dataset.state = 'closed';
  window.setTimeout(() => ghost.remove(), SHEET_MS + 40);
}

/**
 * Where sheets are drawn: the page itself, so the tab bar can never cover one that was opened from a
 * header or a card. Inside a native <dialog> (My day) it is that dialog, which sits above everything else.
 */
export const SheetHost = createContext<HTMLElement | null>(null);

/**
 * Bottom sheet on phones, centred dialog on wider screens. Slides up with a backdrop fade, slides down
 * on close (it keeps showing its last content while it leaves), and can be dragged down by the grabber
 * or nav bar: a fast flick or a drag past 30% closes it, anything less springs back.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  header,
  tall,
  closeLabel = 'Cancel',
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
  /** On the left, when there is a footer. Something else when closing keeps the work. */
  closeLabel?: string;
}) {
  const host = useContext(SheetHost);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Set while the sheet is fully open, so an unmount knows to play the exit. */
  const live = useRef(false);
  /** Where a drag let go, so the exit starts from the finger, not from the top. */
  const releasedAt = useRef(0);
  // While closing, keep rendering what was on screen (callers often clear the data with the flag).
  const last = useRef({ title, children, footer, header });
  if (open) last.current = { title, children, footer, header };
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  if (open && !mounted) {
    setMounted(true);
    // The sheet's rows are all new at once: don't play the "row inserted" animation for each.
    markRouteChange();
  }
  live.current = open && shown;
  if (open) releasedAt.current = 0;

  useLayoutEffect(
    () => () => {
      const root = rootRef.current;
      if (live.current && root && !motionOff()) playSheetExit(root, releasedAt.current);
    },
    [],
  );

  useEffect(() => {
    if (open) {
      if (!mounted) return;
      // Commit the closed position first, then move to open so the transition runs.
      if (panelRef.current) panelRef.current.style.transform = '';
      const resetTop = () => {
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        panelRef.current?.querySelectorAll<HTMLElement>('.overflow-y-auto').forEach((el) => {
          el.scrollTop = 0;
        });
      };
      resetTop();
      panelRef.current?.getBoundingClientRect();
      // The timer covers tabs where animation frames are paused and ensures children mounted inside start at top.
      const go = () => {
        resetTop();
        setShown(true);
      };
      const id = requestAnimationFrame(go);
      const t = setTimeout(go, 50);
      return () => {
        cancelAnimationFrame(id);
        clearTimeout(t);
      };
    }
    setShown(false);
    if (!mounted) return;
    if (motionOff()) {
      setMounted(false);
      return;
    }
    const t = setTimeout(() => setMounted(false), SHEET_MS);
    return () => clearTimeout(t);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    const token = {};
    const wasEmpty = sheetStack.length === 0;
    const savedY = wasEmpty ? window.scrollY : 0;
    const lockedAt = location.href;
    sheetStack.push(token);
    // Only the top-most sheet closes on Escape (sheets can open inside sheets).
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && sheetStack[sheetStack.length - 1] === token && closeRef.current();
    window.addEventListener('keydown', onKey);
    const body = document.body;
    const docEl = document.documentElement;
    if (wasEmpty) {
      docEl.style.overflow = 'hidden';
      body.style.overflow = 'hidden';
      body.style.position = 'fixed';
      body.style.top = `-${savedY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = sheetStack.indexOf(token);
      if (i >= 0) sheetStack.splice(i, 1);
      if (sheetStack.length === 0) {
        docEl.style.overflow = '';
        body.style.overflow = '';
        body.style.position = '';
        body.style.top = '';
        body.style.left = '';
        body.style.right = '';
        body.style.width = '';
        // If the sheet took you to another page, that page starts at the top.
        window.scrollTo(0, location.href === lockedAt ? savedY : 0);
      }
    };
  }, [open]);

  const dragHandlers = useSheetDrag(panelRef, closeRef, releasedAt);

  if (!mounted) return null;
  const c = last.current;
  const state = open && shown ? 'open' : 'closed';
  return createPortal(
    <div
      ref={rootRef}
      className={cx('fixed inset-0 z-50 flex items-end justify-center overscroll-contain sm:items-center', !open && 'pointer-events-none')}
      role="dialog"
      aria-modal="true"
      aria-label={c.title}
    >
      <div data-state={state} className="sheet-backdrop touch-none absolute inset-0 bg-scrim" onClick={onClose} />
      <div
        ref={panelRef}
        data-state={state}
        className={cx(
          'sheet-panel relative flex w-full min-w-0 max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface sm:rounded-3xl',
          tall ? 'h-[92dvh]' : 'max-h-[92dvh]',
        )}
      >
        <div className="shrink-0 touch-none" {...dragHandlers}>
          <div className="mx-auto mt-2 h-[5px] w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
          {c.header ?? (
            // Sheet title row: Cancel on the left for forms (the footer holds Save), Done on the right otherwise.
            <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-4 pb-1">
              <div className="min-w-0">
                {c.footer && (
                  <button type="button" onClick={onClose} className="-ml-1 h-11 px-1 text-[17px] text-ink-2">
                    {closeLabel}
                  </button>
                )}
              </div>
              <h3 className="max-w-[60vw] truncate text-center text-[17px] font-semibold">{c.title}</h3>
              <div className="flex min-w-0 justify-end">
                {!c.footer && (
                  <button type="button" onClick={onClose} className="-mr-1 h-11 px-1 text-[17px] font-semibold text-accent">
                    Done
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div ref={bodyRef} className={cx('min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4', c.footer ? 'pb-4' : 'pb-[max(1rem,env(safe-area-inset-bottom))]', tall && 'flex-1')}>
          {c.children}
        </div>
        {c.footer && <div className="hairline-t px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">{c.footer}</div>}
      </div>
    </div>,
    host ?? document.body,
  );
}

/**
 * Drag a sheet down by its grabber / nav bar to dismiss it. Position is written straight to the
 * panel's style (no React render per move). Past 30% of the height or a quick flick it closes,
 * carrying on down from the finger; otherwise it springs back. Spread the result on the drag area.
 */
export function useSheetDrag(
  panelRef: React.RefObject<HTMLElement | null>,
  closeRef: React.RefObject<() => void>,
  releasedAt: React.RefObject<number>,
) {
  const drag = useRef<{ id: number; y: number; dy: number; lastY: number; lastT: number; v: number; on: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    drag.current = { id: e.pointerId, y: e.clientY, dy: 0, lastY: e.clientY, lastT: e.timeStamp, v: 0, on: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const panel = panelRef.current;
    if (!d || d.id !== e.pointerId || !panel) return;
    const raw = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(raw) < 6) return;
      d.on = true;
      panel.dataset.dragging = '';
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointer already gone */
      }
    }
    // 1:1 downwards; upwards only a little rubber band.
    d.dy = raw > 0 ? raw : raw / 6;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = 0.7 * ((e.clientY - d.lastY) / dt) + 0.3 * d.v;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    panel.style.transform = `translateY(${d.dy}px)`;
  };
  const onPointerUp = () => {
    const d = drag.current;
    const panel = panelRef.current;
    drag.current = null;
    if (!d?.on || !panel) return;
    delete panel.dataset.dragging;
    if (d.dy > panel.offsetHeight * 0.3 || (d.v > 0.5 && d.dy > 24)) {
      releasedAt.current = d.dy;
      // Carry on down from the finger; cleared again when the sheet next opens.
      panel.style.transform = 'translateY(100%)';
      closeRef.current();
    } else {
      panel.style.transform = '';
      panel.dataset.settle = '';
      window.setTimeout(() => panel && delete panel.dataset.settle, 300);
    }
  };
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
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
      <span className="mb-1.5 block px-1 text-[13px] text-ink-3">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block px-1 text-[13px] text-ink-3">{hint}</span>}
    </label>
  );
}

const inputCls =
  'h-11 w-full min-w-0 rounded-xl border-0 bg-muted px-3.5 text-[17px] text-ink outline-none transition-[box-shadow] focus:ring-2 focus:ring-accent/60 placeholder:text-ink-3';

/** Number fields: the same grey tile, and on focus it stays grey with no tint ring (value is selected). */
const numberCls =
  'h-11 w-full min-w-0 rounded-xl border-0 bg-muted px-3 text-[17px] text-ink outline-none placeholder:text-ink-3 focus:bg-muted';

export function Input(props: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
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
      className={cx(numberCls, money && 'tabular-nums', className)}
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
          className="absolute inset-y-0 right-0 px-3.5 text-xs font-medium text-accent"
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

/** Readable text for a picker value: "Today", "6:58 PM" or "Today, 6:58 PM". */
export function pickerLabel(mode: PickerMode, value: string, today = isoDate()): string {
  if (!value) return '';
  const dayText = (d: string) => (d === today ? 'Today' : friendlyDate(d));
  if (mode === 'date') return dayText(value.slice(0, 10));
  if (mode === 'time') return time12(value.slice(0, 5));
  const [d = '', t = ''] = value.split('T');
  return t ? `${dayText(d)}, ${time12(t.slice(0, 5))}` : dayText(d);
}

/**
 * Clean up a picked value: seconds dropped, values outside min / max pulled back in,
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
 * Date / time field with iPhone's own pickers (`DateTimeField`): the date is a native `<select>`
 * (the system date wheel), the time a native `<input type="time">` (the system time wheel).
 * `variant="field"` is a full-width form field, `variant="pill"` a compact pill for a settings-style row.
 * `dateWheel="parts"` gives Day / Month / Year wheels (birth dates); 'auto' picks them for ranges over ~6 years.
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
  dateWheel,
  className,
  'aria-label': ariaLabel,
}: {
  mode: PickerMode;
  value: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  /** true = shows an × to clear the value. */
  clearable?: boolean;
  disabled?: boolean;
  variant?: 'field' | 'pill';
  dateWheel?: 'auto' | 'days' | 'parts';
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <DateTimeField
      mode={mode}
      value={value}
      onChange={onChange}
      min={min}
      max={max}
      placeholder={placeholder}
      clearable={clearable}
      disabled={disabled}
      variant={variant}
      dateWheel={dateWheel}
      className={className}
      aria-label={ariaLabel}
    />
  );
}

/** Date field with the phone's own date wheel. Value is YYYY-MM-DD or ''. */
export function DateInput({
  value,
  onChange,
  max,
  min,
  placeholder = 'Choose date',
  clearable = true,
  dateWheel,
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
  dateWheel?: 'auto' | 'days' | 'parts';
  className?: string;
  'aria-label'?: string;
}) {
  return <DateTimeInput mode="date" value={value} onChange={onChange} min={min} max={max} placeholder={placeholder} clearable={clearable} dateWheel={dateWheel} className={className} aria-label={ariaLabel} />;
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

/**
 * The selected-segment thumb for a segmented control: one surface that slides between segments
 * (transform only) instead of each segment fading its own background.
 */
export function SegmentThumb({ index, count }: { index: number; count: number }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0.5 left-0.5 rounded-[9px] bg-thumb shadow-[0_1px_3px_var(--shade)] transition-transform duration-(--duration-base) ease-(--ease-out) motion-reduce:transition-none"
      style={{ width: `calc((100% - 4px) / ${count})`, transform: `translateX(${index * 100}%)` }}
    />
  );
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
  const index = options.findIndex((o) => o.value === value);
  return (
    <div className="relative flex min-w-0 rounded-xl bg-muted p-0.5" role="radiogroup" aria-label={ariaLabel}>
      {index >= 0 && <SegmentThumb index={index} count={options.length} />}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'hit-44 h-9 min-w-0 flex-1 truncate rounded-[9px] px-1 text-[15px] transition-[opacity,scale,color] active:scale-100',
            value === o.value ? 'font-semibold text-ink' : 'font-medium text-ink-2',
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

/** One line of chips that you push sideways with a finger, edge to edge on a phone. Only the line moves, never the page. */
export function ChipStrip({ children, className, 'aria-label': ariaLabel }: { children: ReactNode; className?: string; 'aria-label'?: string }) {
  return (
    <div className={cx('scrollbar-none -mx-4 flex gap-2 overflow-x-auto overflow-y-hidden px-4 py-1 touch-pan-x [&>*]:shrink-0 md:mx-0 md:flex-wrap md:px-0', className)} role={ariaLabel ? 'group' : undefined} aria-label={ariaLabel}>
      {children}
    </div>
  );
}

/** The look of every on/off switch: gold with a dark knob when on. The button around it carries the role and label. */
export function SwitchTrack({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cx('relative block h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', on ? 'bg-accent' : 'bg-line')}>
      <span
        className={cx(
          'absolute left-0.5 top-0.5 h-[27px] w-[27px] rounded-full transition-[translate,background-color] duration-200 ease-ios',
          on ? 'translate-x-5 bg-pop-ink' : 'bg-white',
        )}
      />
    </span>
  );
}

/** On / off switch (51 x 31), in the accent when on. */
export function Switch({
  checked,
  onChange,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('shrink-0 rounded-full disabled:opacity-40', className)}
    >
      <SwitchTrack on={checked} />
    </button>
  );
}

/** Inset grouped list: rows sit in one rounded section with hairlines that start at the text. */
export function Group({ children, header, footer, className, inset }: { children: ReactNode; header?: ReactNode; footer?: ReactNode; className?: string; /** Separator start, e.g. 60 when rows have a leading icon. */ inset?: number }) {
  return (
    <section className={cx('min-w-0', className)}>
      {header && <h3 className="mb-1.5 px-4 text-[13px] text-ink-3">{header}</h3>}
      <div className="ios-list min-w-0 overflow-hidden panel" style={inset ? ({ '--sep-inset': `${inset}px` } as CSSProperties) : undefined}>
        {children}
      </div>
      {footer && <p className="mt-1.5 px-4 text-[13px] text-ink-3">{footer}</p>}
    </section>
  );
}

/** One 44pt row in a Group: optional leading icon, title, secondary value on the right, tertiary chevron when tappable. */
export function ListRow({
  icon,
  title,
  subtitle,
  value,
  trailing,
  onClick,
  chevron,
  destructive,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  className?: string;
}) {
  const body = (
    <>
      {icon && <span className="flex h-7 w-7 shrink-0 items-center justify-center">{icon}</span>}
      <span className="min-w-0 flex-1 py-2.5 text-left">
        <span className={cx('block truncate text-[17px]', destructive ? 'text-danger' : 'text-ink')}>{title}</span>
        {subtitle && <span className="block truncate text-[13px] text-ink-3">{subtitle}</span>}
      </span>
      {value != null && <span className="max-w-[45%] shrink-0 truncate text-[17px] text-ink-3">{value}</span>}
      {trailing}
      {(chevron ?? !!onClick) && <ChevronRight size={18} strokeWidth={2} className="-mr-1 shrink-0 text-ink-3/70" aria-hidden="true" />}
    </>
  );
  const cls = cx('relative flex min-h-11 w-full min-w-0 items-center gap-3 px-4', className);
  return onClick ? (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
